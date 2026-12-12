import type { ConversionEvent } from '../../shared/contracts';
import { sha256 } from '../crypto';
import { HttpError, now, readJson } from '../http';

const hashedFields = new Set(['em', 'ph', 'fn', 'ln', 'ct', 'st', 'zp', 'country', 'external_id']);
export type MetaEvent = Omit<ConversionEvent, 'user_data'> & { user_data: Record<string, string | string[]> };
export type MetaPayload = { data: MetaEvent[]; test_event_code?: string };
export type ProviderResult = {
  success: boolean;
  retryable: boolean;
  httpStatus: number | null;
  code: string | null;
  message: string;
  traceId: string | null;
  retryAfter?: number;
  requestId?: string;
  awaitingProcessing?: boolean;
};

export function validateEventTime(eventTime: number, time = now()) {
  if (eventTime < time - 7 * 86400 || eventTime > time)
    throw new HttpError(
      422,
      'event_time son 7 gün içinde ve gelecekte olmayan Unix saniyesi olmalı.',
      'EVENT_TIME_INVALID',
    );
}
async function normalizeIdentifier(field: string, value: string) {
  let normalized = value.trim().toLowerCase();
  if (/^[a-f0-9]{64}$/.test(normalized)) return normalized;
  if (field === 'em' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))
    throw new HttpError(422, 'E-posta biçimi geçersiz.', 'USER_DATA_INVALID');
  if (field === 'ph') {
    normalized = normalized.replace(/[\s()+.\-]/g, '').replace(/^00/, '');
    if (!/^[1-9]\d{7,14}$/.test(normalized))
      throw new HttpError(422, 'Telefonu ülke koduyla girin (örn. 905321234567).', 'USER_DATA_INVALID');
  }
  if (field === 'country' && !/^[a-z]{2}$/.test(normalized))
    throw new HttpError(422, 'Ülke iki harfli ISO kodu olmalı.', 'USER_DATA_INVALID');
  if (field === 'ct') normalized = normalized.replace(/[0-9\s().-]/g, '');
  if (field === 'st') normalized = normalized.replace(/[\s.]/g, '');
  if (field === 'zp') normalized = normalized.replace(/[\s-]/g, '');
  if (!normalized) throw new HttpError(422, 'Eşleştirme alanı boş olamaz.', 'USER_DATA_INVALID');
  return sha256(normalized);
}
export async function normalizeEvent(event: ConversionEvent, websiteUrl: string): Promise<MetaEvent> {
  validateEventTime(event.event_time);
  const data = event.user_data;
  if (!(data.em || data.ph || data.external_id || data.fb_login_id || data.fbc || data.fbp || (data.client_ip_address && data.client_user_agent)))
    throw new HttpError(422, 'Meta eşleştirme alanı gerekli; li_fat_id yalnızca LinkedIn içindir.', 'USER_DATA_INVALID');
  if (
    event.action_source === 'website' &&
    new URL(event.event_source_url!).origin !== new URL(websiteUrl).origin
  ) {
    throw new HttpError(422, 'Olay URL adresi veri kaynağının alan adıyla eşleşmeli.', 'SOURCE_URL_MISMATCH');
  }
  const user_data: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(event.user_data)) {
    if (value === undefined) continue;
    if (['li_fat_id', 'gclid', 'gbraid', 'wbraid'].includes(key)) continue;
    user_data[key] = hashedFields.has(key)
      ? await Promise.all((Array.isArray(value) ? value : [value]).map((v) => normalizeIdentifier(key, v)))
      : value;
  }
  // The server's IP/UA must never be substituted for a visitor's IP/UA.
  // fbc/fbp remain unhashed; we never fabricate a click identifier.
  const { google: _google, visit: _visit, ...meta } = event;
  return { ...meta, user_data };
}

const errorMessages: Record<string, string> = {
  '190': 'Meta erişim token’ı geçersiz veya süresi dolmuş. Bağlantıyı güncelleyin.',
  '100': 'Meta olay parametrelerini kabul etmedi. Test Events ve gönderilen alanları kontrol edin.',
  '200': 'Dataset için Meta erişim izni bulunmuyor.',
  '10': 'Meta uygulama veya dataset izni eksik.',
  RATE_LIMIT: 'Meta istek sınırına ulaşıldı; tekrar denenecek.',
};

export async function sendMeta(
  datasetId: string,
  apiVersion: string,
  token: string,
  payload: MetaPayload,
): Promise<ProviderResult> {
  try {
    const response = await fetch(`https://graph.facebook.com/${apiVersion}/${datasetId}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      // Workers supports manual/follow, not redirect:error. Never forward a token
      // to a redirect destination; non-2xx responses below are not accepted.
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
      redirect: 'manual',
    });
    // Bounded parsing also applies to upstream responses. Never persist raw provider errors:
    // they can echo customer data or access tokens.
    let body: Record<string, unknown> = {};
    try {
      const raw = await readJson(
        new Request('https://response.local', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: response.body,
        }),
        64_000,
      );
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) body = raw as Record<string, unknown>;
    } catch {
      /* treat an unparseable response as an unconfirmed delivery */
    }
    const error = body.error && typeof body.error === 'object' ? (body.error as Record<string, unknown>) : {};
    const trace = body.fbtrace_id ?? error.fbtrace_id;
    const traceId = typeof trace === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(trace) ? trace : null;
    if (response.ok && body.events_received === payload.data.length && !body.error) {
      return {
        success: true,
        retryable: false,
        httpStatus: response.status,
        code: null,
        message: 'Meta olayı kabul etti.',
        traceId,
      };
    }
    const code =
      typeof error.code === 'number'
        ? String(error.code)
        : response.status === 429
          ? 'RATE_LIMIT'
          : 'UNCONFIRMED';
    const retryable =
      response.status === 429 ||
      response.status >= 500 ||
      error.is_transient === true ||
      ['1', '2', '4', '17', '32', '341', '613', '80004'].includes(code) ||
      (response.ok && code === 'UNCONFIRMED');
    const retryHeader = Number(response.headers.get('retry-after'));
    return {
      success: false,
      retryable,
      httpStatus: response.status,
      code,
      message:
        errorMessages[code] ||
        (retryable
          ? 'Meta geçici hata döndürdü; tekrar denenecek.'
          : 'Meta olayı reddetti. Bağlantı izinlerini ve olay alanlarını kontrol edin.'),
      traceId,
      retryAfter: Number.isFinite(retryHeader) ? Math.min(3600, Math.max(0, retryHeader)) : undefined,
    };
  } catch {
    return {
      success: false,
      retryable: true,
      httpStatus: null,
      code: 'NETWORK_ERROR',
      message: 'Meta yanıtı alınamadı; tekrar denenecek.',
      traceId: null,
    };
  }
}
