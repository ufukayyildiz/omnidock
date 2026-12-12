import type { ConversionEvent } from '../../shared/contracts';
import { sha256 } from '../crypto';
import { HttpError, readJson } from '../http';
import { validateEventTime, type MetaEvent, type MetaPayload, type ProviderResult } from './meta';

export const LINKEDIN_API_VERSION = '202609';
export function linkedInHeaders(token: string, version: string) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'LinkedIn-Version': version, 'X-Restli-Protocol-Version': '2.0.0' };
}

export async function normalizeLinkedInEvent(event: ConversionEvent, websiteUrl: string): Promise<MetaEvent> {
  validateEventTime(event.event_time);
  if (event.event_source_url && new URL(event.event_source_url).origin !== new URL(websiteUrl).origin)
    throw new HttpError(422, 'Olay URL adresi veri kaynağının alan adıyla eşleşmeli.', 'SOURCE_URL_MISMATCH');
  if (event.opt_out || event.data_processing_options?.length)
    throw new HttpError(422, 'LinkedIn gönderiminde opt_out veya Meta LDU bayrağı kullanılamaz. İzin yoksa consent: false gönderin.', 'LINKEDIN_CONSENT_INVALID');
  const user_data: Record<string, string> = {};
  const email = Array.isArray(event.user_data.em) ? event.user_data.em[0] : event.user_data.em;
  if (email) {
    const normalized = email.toLowerCase().replace(/\s/g, '');
    if (!/^[a-f0-9]{64}$/.test(normalized) && !/^[^@]+@[^@]+\.[^@]+$/.test(normalized))
      throw new HttpError(422, 'LinkedIn e-posta biçimi geçersiz.', 'USER_DATA_INVALID');
    user_data.em = /^[a-f0-9]{64}$/.test(normalized) ? normalized : await sha256(normalized);
  }
  if (event.user_data.li_fat_id) user_data.li_fat_id = event.user_data.li_fat_id;
  // LinkedIn accepts IPv4 only. IPv6 never becomes a fabricated or truncated IP.
  if (event.user_data.client_ip_address && !event.user_data.client_ip_address.includes(':'))
    user_data.client_ip_address = event.user_data.client_ip_address;
  if (!Object.keys(user_data).length)
    throw new HttpError(422, 'LinkedIn için e-posta, li_fat_id veya ziyaretçinin IPv4 adresi gerekli.', 'LINKEDIN_IDENTIFIER_REQUIRED');
  return { event_name: event.event_name, event_id: event.event_id, event_time: event.event_time,
    action_source: event.action_source, event_source_url: event.event_source_url, user_data, custom_data: event.custom_data };
}

export async function sendLinkedIn(conversionId: string, version: string, token: string, payload: MetaPayload): Promise<ProviderResult> {
  const event = payload.data[0];
  if (payload.test_event_code || payload.data.length !== 1 || !/^\d{1,30}$/.test(conversionId))
    return { success: false, retryable: false, httpStatus: null, code: 'LINKEDIN_PAYLOAD_INVALID', message: 'LinkedIn gönderim biçimi veya dönüşüm kimliği geçersiz.', traceId: null };
  const types: Record<string, string> = { em: 'SHA256_EMAIL', li_fat_id: 'LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID', client_ip_address: 'PLAINTEXT_IP_ADDRESS' };
  const userIds = Object.entries(event.user_data).filter(([key]) => types[key]).map(([key, value]) => ({ idType: types[key], idValue: Array.isArray(value) ? value[0] : value }));
  if (!userIds.length) return { success: false, retryable: false, httpStatus: null, code: 'LINKEDIN_IDENTIFIER_REQUIRED', message: 'LinkedIn eşleştirme bilgisi eksik.', traceId: null };
  const body = { conversion: 'urn:lla:llaPartnerConversion:' + conversionId, conversionHappenedAt: event.event_time * 1000,
    eventId: event.event_id, user: { userIds },
    ...(event.custom_data?.value !== undefined ? { conversionValue: { amount: String(event.custom_data.value), currencyCode: event.custom_data.currency } } : {}) };
  try {
    const response = await fetch('https://api.linkedin.com/rest/conversionEvents', { method: 'POST', headers: linkedInHeaders(token, version), body: JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    const trace = response.headers.get('x-li-uuid');
    const traceId = trace && /^[A-Za-z0-9_=-]{1,200}$/.test(trace) ? trace : null;
    // This endpoint confirms acceptance with 201 and can return an empty body.
    await response.body?.cancel();
    if (response.status === 201) return { success: true, retryable: false, httpStatus: 201, code: null, message: 'LinkedIn olayı kabul etti.', traceId };
    const retryable = response.status === 429 || response.status >= 500;
    const retryHeader = response.headers.get('retry-after');
    const seconds = retryHeader && /^\d+$/.test(retryHeader) ? Number(retryHeader) : retryHeader ? (Date.parse(retryHeader) - Date.now()) / 1000 : 0;
    return { success: false, retryable, httpStatus: response.status, code: 'LINKEDIN_HTTP_' + response.status,
      message: response.status === 401 ? 'LinkedIn erişim anahtarı geçersiz veya süresi dolmuş.' : response.status === 403 ? 'LinkedIn reklam hesabı veya Conversions API izni eksik.' : retryable ? 'LinkedIn geçici hata döndürdü; tekrar denenecek.' : 'LinkedIn olayı kabul etmedi. Dönüşüm kuralını ve olay alanlarını kontrol edin.',
      traceId, retryAfter: Number.isFinite(seconds) ? Math.min(3600, Math.max(0, Math.ceil(seconds))) : undefined };
  } catch {
    return { success: false, retryable: true, httpStatus: null, code: 'LINKEDIN_NETWORK_ERROR', message: 'LinkedIn yanıtı alınamadı; tekrar denenecek.', traceId: null };
  }
}

export type RemoteLinkedInConversion = { id: string; name: string; conversion_type: string; enabled: number };
export async function fetchLinkedInConversions(token: string, accountId: string, version: string): Promise<RemoteLinkedInConversion[]> {
  const conversions: RemoteLinkedInConversion[] = [];
  for (let start = 0; start < 1000; start += 100) {
    const url = new URL('https://api.linkedin.com/rest/conversions');
    url.search = new URLSearchParams({ q: 'account', account: 'urn:li:sponsoredAccount:' + accountId, start: String(start), count: '100' }).toString();
    let response: Response;
    try { response = await fetch(url, { headers: linkedInHeaders(token, version), redirect: 'manual', signal: AbortSignal.timeout(15_000) }); }
    catch { throw new HttpError(502, 'LinkedIn yanıtı alınamadı; tekrar deneyin.', 'LINKEDIN_UNAVAILABLE'); }
    if (!response.ok) {
      await response.body?.cancel();
      throw new HttpError(422, response.status === 401 ? 'LinkedIn erişim anahtarı geçersiz veya süresi dolmuş.' : response.status === 403 ? 'LinkedIn hesabını okuma / Conversions API izni eksik.' : 'LinkedIn kuralları alınamadı. Hesap kimliğini ve API sürümünü kontrol edin.', 'LINKEDIN_HTTP_' + response.status);
    }
    let body: { elements?: unknown[]; paging?: { total?: number } };
    try { body = await readJson(response, 512_000) as typeof body; }
    catch { throw new HttpError(502, 'LinkedIn yanıt biçimi geçersiz.', 'LINKEDIN_RESPONSE_INVALID'); }
    if (!body || !Array.isArray(body.elements)) throw new HttpError(502, 'LinkedIn dönüşüm listesi eksik.', 'LINKEDIN_RESPONSE_INVALID');
    for (const item of body.elements) {
      if (!item || typeof item !== 'object') continue;
      const rule = item as Record<string, unknown>;
      if (rule.conversionMethod !== 'CONVERSIONS_API' || rule.account !== 'urn:li:sponsoredAccount:' + accountId) continue;
      const id = typeof rule.id === 'string' ? rule.id : typeof rule.id === 'number' && Number.isSafeInteger(rule.id) ? String(rule.id) : '';
      if (!/^\d{1,30}$/.test(id) || typeof rule.name !== 'string' || typeof rule.type !== 'string')
        throw new HttpError(502, 'LinkedIn dönüşüm bilgisi geçersiz.', 'LINKEDIN_RESPONSE_INVALID');
      conversions.push({ id, name: rule.name.slice(0, 200), conversion_type: rule.type.slice(0, 100), enabled: Number(rule.enabled === true) });
    }
    if (body.elements.length < 100 && !(typeof body.paging?.total === 'number' && body.paging.total > start + body.elements.length)) return conversions;
  }
  throw new HttpError(422, 'Bu hesapta 1000’den fazla kural var; hesap kapsamını daraltın.', 'LINKEDIN_RULE_LIMIT');
}
