import { z } from 'zod';
import type { ConversionEvent, GoogleMode } from '../../shared/contracts';
import { sha256 } from '../crypto';
import { HttpError, now, readJson } from '../http';
import type { MetaEvent, MetaPayload, ProviderResult } from './meta';

export const GOOGLE_API_VERSION = 'v25';
export const googleCredentialSchema = z
  .object({
    client_id: z.string().trim().min(10).max(500),
    client_secret: z.string().trim().min(10).max(4096),
    refresh_token: z.string().trim().min(20).max(4096),
  })
  .strict();
export type GoogleCredential = z.infer<typeof googleCredentialSchema>;
export type GoogleAccount = {
  account_id: string;
  login_account_id: string | null;
  conversion_customer_id: string;
  api_version: string;
};
export type GoogleRule = {
  id: string;
  resource_name: string;
  name: string;
  conversion_type: string;
  category: string;
  enabled: number;
};
type ObjectValue = Record<string, any>;
const object = (value: unknown): ObjectValue =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as ObjectValue) : {};
const safeId = (value: unknown) =>
  typeof value === 'string' && /^[A-Za-z0-9._:-]{1,200}$/.test(value) ? value : null;

async function googleFetch(
  url: string,
  init: RequestInit,
): Promise<{ response: Response; body: ObjectValue }> {
  const response = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(15000) });
  let body: ObjectValue = {};
  try {
    body = object(await readJson(response, 512000));
  } catch {
    /* success must have the expected structured result */
  }
  return { response, body };
}

// Tokens stay inside the Worker. Refresh for each operation, so rotations and revocations
// take effect without a stale credential cache shared between accounts.
export async function googleAccessToken(credential: GoogleCredential) {
  const { response, body } = await googleFetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...credential, grant_type: 'refresh_token' }).toString(),
  });
  if (!response.ok || typeof body.access_token !== 'string' || body.token_type?.toLowerCase() !== 'bearer')
    throw new HttpError(
      response.status === 429 || response.status >= 500 ? 503 : 422,
      'Google OAuth yenilemesi başarısız. Client bilgilerini, refresh token ve hesap izinlerini kontrol edin.',
      'GOOGLE_OAUTH_FAILED',
    );
  const scopes = typeof body.scope === 'string' ? body.scope.split(' ') : [];
  if (
    scopes.length &&
    !['https://www.googleapis.com/auth/adwords', 'https://www.googleapis.com/auth/datamanager'].every(
      (scope) => scopes.includes(scope),
    )
  )
    throw new HttpError(
      422,
      'OAuth izninde adwords ve datamanager kapsamları gerekli.',
      'GOOGLE_SCOPE_REQUIRED',
    );
  return body.access_token as string;
}
function adsHeaders(token: string, account: GoogleAccount) {
  return {
    Authorization: 'Bearer ' + token,
    'content-type': 'application/json',
    ...(account.login_account_id ? { 'login-customer-id': account.login_account_id } : {}),
  };
}
async function search(token: string, account: GoogleAccount, customer: string, query: string) {
  const rows: ObjectValue[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 20; page++) {
    const { response, body } = await googleFetch(
      `https://googleads.googleapis.com/${account.api_version}/customers/${customer}/googleAds:search`,
      {
        method: 'POST',
        headers: adsHeaders(token, account),
        body: JSON.stringify({ query, ...(pageToken ? { pageToken } : {}) }),
      },
    );
    if (!response.ok || body.error || (!Array.isArray(body.results) && !body.fieldMask))
      throw new HttpError(
        response.status === 429 || response.status >= 500 ? 503 : 422,
        'Google Ads hesabı okunamadı. Cloud projesinde API erişimini ve hesabın kullanıcı izinlerini kontrol edin.',
        'GOOGLE_ACCOUNT_UNAVAILABLE',
      );
    rows.push(...(body.results || []).map(object));
    if (rows.length > 1000)
      throw new HttpError(422, '1000’den fazla dönüşüm var. Hesap kapsamını daraltın.', 'GOOGLE_RULE_LIMIT');
    if (!body.nextPageToken) return rows;
    if (
      typeof body.nextPageToken !== 'string' ||
      body.nextPageToken.length > 4000 ||
      body.nextPageToken === pageToken
    )
      throw new HttpError(502, 'Google sayfalama yanıtı geçersiz.', 'GOOGLE_RESPONSE_INVALID');
    pageToken = body.nextPageToken;
  }
  throw new HttpError(502, 'Google sayfalama sınırı aşıldı.', 'GOOGLE_RESPONSE_INVALID');
}
export async function fetchGoogleAssets(credential: GoogleCredential, account: GoogleAccount) {
  const token = await googleAccessToken(credential);
  const query =
    'SELECT customer.id, customer.conversion_tracking_setting.google_ads_conversion_customer, customer.conversion_tracking_setting.accepted_customer_data_terms, customer.conversion_tracking_setting.enhanced_conversions_for_leads_enabled FROM customer';
  const customers = await search(token, account, account.account_id, query);
  const customer = object(customers[0]?.customer);
  if (String(customer.id) !== account.account_id)
    throw new HttpError(502, 'Google hesap yanıtı eşleşmedi.', 'GOOGLE_RESPONSE_INVALID');
  let setting = object(customer.conversionTrackingSetting);
  const owner =
    typeof setting.googleAdsConversionCustomer === 'string'
      ? setting.googleAdsConversionCustomer.match(/^customers\/(\d{10})$/)?.[1]
      : account.account_id;
  if (!owner)
    throw new HttpError(422, 'Google dönüşüm hesabı belirlenemedi.', 'GOOGLE_CONVERSION_CUSTOMER_REQUIRED');
  if (owner !== account.account_id) {
    const owners = await search(token, account, owner, query);
    if (String(owners[0]?.customer?.id) !== owner)
      throw new HttpError(502, 'Google dönüşüm sahibi eşleşmedi.', 'GOOGLE_RESPONSE_INVALID');
    setting = object(owners[0]?.customer?.conversionTrackingSetting);
  }
  const rows = await search(
    token,
    account,
    owner,
    "SELECT conversion_action.id, conversion_action.resource_name, conversion_action.name, conversion_action.type, conversion_action.category, conversion_action.status FROM conversion_action WHERE conversion_action.type IN ('UPLOAD_CLICKS', 'WEBPAGE') AND conversion_action.status != 'REMOVED'",
  );
  const rules: GoogleRule[] = rows.map((row) => {
    const action = object(row.conversionAction),
      id = String(action.id || '');
    if (
      !/^\d{1,30}$/.test(id) ||
      action.resourceName !== `customers/${owner}/conversionActions/${id}` ||
      !['UPLOAD_CLICKS', 'WEBPAGE'].includes(action.type) ||
      typeof action.name !== 'string'
    )
      throw new HttpError(502, 'Google dönüşüm yanıtı geçersiz.', 'GOOGLE_RESPONSE_INVALID');
    return {
      id,
      resource_name: action.resourceName,
      name: action.name.slice(0, 200),
      conversion_type: action.type,
      category: String(action.category || 'UNKNOWN').slice(0, 100),
      enabled: Number(action.status === 'ENABLED'),
    };
  });
  return {
    rules,
    conversion_customer_id: owner,
    customer_data_terms: Number(setting.acceptedCustomerDataTerms === true),
    enhanced_leads_enabled: Number(setting.enhancedConversionsForLeadsEnabled === true),
  };
}
async function hash(value: string, field: 'email' | 'phone' | 'name', prehashed: boolean) {
  let clean = value.trim().toLowerCase();
  if (/^[a-f0-9]{64}$/.test(clean)) {
    if (!prehashed)
      throw new HttpError(
        422,
        'Önceden hash edilmiş veride google.hashes_normalized=true gerekli. Meta hash’lerini doğrudan kullanmayın.',
        'GOOGLE_HASH_NORMALIZATION_REQUIRED',
      );
    return clean;
  }
  if (field === 'email') {
    clean = clean.replace(/\s+/g, '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean))
      throw new HttpError(422, 'Google e-posta biçimi geçersiz.', 'GOOGLE_USER_DATA_INVALID');
    const [user, domain] = clean.split('@');
    if (['gmail.com', 'googlemail.com'].includes(domain))
      clean = user.split('+')[0].replace(/\./g, '') + '@' + domain;
  } else if (field === 'phone') {
    clean = clean.replace(/[\s().-]/g, '').replace(/^00/, '+');
    if (!/^\+[1-9]\d{6,14}$/.test(clean))
      throw new HttpError(
        422,
        'Google telefonu + ülke koduyla E.164 biçiminde girin.',
        'GOOGLE_USER_DATA_INVALID',
      );
  }
  return sha256(clean);
}
export function validateGoogleTime(time: number, mode: GoogleMode, current = now()) {
  const days = mode === 'enhancement' ? 1 : mode === 'leads' ? 63 : 55;
  if (time > current || time < current - days * 86400)
    throw new HttpError(
      422,
      `Google ${mode} için olay son ${days} gün içinde ve gelecekte olmayan Unix saniyesi olmalı.`,
      'GOOGLE_EVENT_EXPIRED',
    );
}
export async function normalizeGoogleEvent(
  event: ConversionEvent,
  website: string,
  defaultMode: 'leads' | 'enhancement',
): Promise<MetaEvent> {
  const google = event.google;
  if (!google || google.ad_user_data !== 'GRANTED')
    throw new HttpError(422, 'Google ad_user_data onayı GRANTED olmalı.', 'GOOGLE_CONSENT_REQUIRED');
  if (event.opt_out || event.data_processing_options?.length)
    throw new HttpError(
      422,
      'Bu olayın veri kullanım kısıtı Google gönderimine izin vermiyor.',
      'GOOGLE_CONSENT_REQUIRED',
    );
  const mode = google.operation || defaultMode;
  if (['leads', 'enhancement'].includes(mode) && mode !== defaultMode)
    throw new HttpError(
      422,
      'Gönderim yöntemi kayıtlı dönüşüm eşleştirmesiyle aynı olmalı.',
      'GOOGLE_MODE_MISMATCH',
    );
  validateGoogleTime(event.event_time, mode);
  if (
    event.action_source === 'website' &&
    new URL(event.event_source_url!).origin !== new URL(website).origin
  )
    throw new HttpError(422, 'Olay URL’si veri kaynağıyla eşleşmeli.', 'SOURCE_URL_MISMATCH');
  if (mode !== 'leads' && !(google.order_id || event.custom_data?.order_id))
    throw new HttpError(
      422,
      'Bu işlemde orijinal Google tag transaction_id ile aynı order_id gerekli.',
      'GOOGLE_ORDER_ID_REQUIRED',
    );
  if (['restatement', 'retraction'].includes(mode)) {
    if (
      !google.adjustment_time ||
      google.adjustment_time < event.event_time ||
      google.adjustment_time > now()
    )
      throw new HttpError(
        422,
        'Değer güncelleme / iptal için olaydan sonra ve gelecekte olmayan adjustment_time gerekli.',
        'GOOGLE_ADJUSTMENT_TIME_REQUIRED',
      );
    if (mode === 'restatement' && event.custom_data?.value === undefined)
      throw new HttpError(
        422,
        'Değer güncelleme için yeni toplam value ve currency gerekli.',
        'GOOGLE_VALUE_REQUIRED',
      );
  }
  if (
    mode !== 'leads' &&
    (google.cart_data ||
      google.custom_variables ||
      google.session_attributes ||
      google.customer_type ||
      google.customer_value_bucket)
  )
    throw new HttpError(
      422,
      'Sepet, özel değişken ve müşteri özellikleri lead gönderiminde kullanılabilir.',
      'GOOGLE_FIELDS_UNSUPPORTED',
    );
  const user_data: Record<string, string | string[]> = {};
  for (const field of ['em', 'ph'] as const) {
    const input = event.user_data[field];
    if (input)
      user_data[field] = await Promise.all(
        (Array.isArray(input) ? input : [input]).map((value) =>
          hash(value, field === 'em' ? 'email' : 'phone', !!google.hashes_normalized),
        ),
      );
  }
  for (const field of ['gclid', 'gbraid', 'wbraid', 'client_ip_address', 'client_user_agent'] as const)
    if (event.user_data[field]) user_data[field] = event.user_data[field]!;
  const identifiers = (user_data.em?.length || 0) + (user_data.ph?.length || 0) + Number(!!google.address);
  if (identifiers > (mode === 'leads' ? 10 : 5))
    throw new HttpError(422, 'Google eşleştirme alanı sınırı aşıldı.', 'GOOGLE_USER_DATA_LIMIT');
  if (mode === 'enhancement' && !identifiers)
    throw new HttpError(
      422,
      'Web güçlendirmesi için e-posta, telefon veya adres gerekli.',
      'GOOGLE_USER_DATA_REQUIRED',
    );
  if (
    mode === 'leads' &&
    !(
      identifiers ||
      user_data.gclid ||
      user_data.gbraid ||
      user_data.wbraid ||
      user_data.client_ip_address ||
      google.session_attributes
    )
  )
    throw new HttpError(422, 'Google eşleştirme alanı gerekli.', 'GOOGLE_USER_DATA_REQUIRED');
  const address = google.address
    ? {
        ...google.address,
        given_name: await hash(google.address.given_name, 'name', !!google.hashes_normalized),
        family_name: await hash(google.address.family_name, 'name', !!google.hashes_normalized),
        country: google.address.country.toUpperCase(),
      }
    : undefined;
  return {
    event_name: event.event_name,
    event_id: event.event_id,
    event_time: event.event_time,
    action_source: event.action_source,
    event_source_url: event.event_source_url,
    custom_data: event.custom_data,
    user_data,
    google: {
      ...google,
      ...(address ? { address } : {}),
      operation: mode,
      order_id: google.order_id || event.custom_data?.order_id || event.event_id,
      hashes_normalized: true,
    },
  };
}
export function googleBody(
  event: MetaEvent,
  conversionId: string,
  account: GoogleAccount,
  validateOnly = false,
) {
  const g = event.google!,
    data = event.user_data;
  const identifiers = [
    ...((data.em || []) as string[]).map((email) => ({ emailAddress: email })),
    ...((data.ph || []) as string[]).map((phone) => ({ phoneNumber: phone })),
    ...(g.address
      ? [
          {
            address: {
              givenName: g.address.given_name,
              familyName: g.address.family_name,
              regionCode: g.address.country,
              postalCode: g.address.postal_code,
            },
          },
        ]
      : []),
  ];
  if (g.operation === 'leads') {
    const adIdentifiers = Object.fromEntries(
      ['gclid', 'gbraid', 'wbraid'].filter((key) => data[key]).map((key) => [key, data[key]]),
    );
    if (g.session_attributes) adIdentifiers.sessionAttributes = g.session_attributes;
    const eventSource = {
      website: 'WEB',
      physical_store: 'IN_STORE',
      phone_call: 'PHONE',
      chat: 'MESSAGE',
      email: 'MESSAGE',
      system_generated: 'OTHER',
      other: 'OTHER',
    }[event.action_source];
    return {
      destinations: [
        {
          operatingAccount: { accountType: 'GOOGLE_ADS', accountId: account.conversion_customer_id },
          ...(account.login_account_id
            ? { loginAccount: { accountType: 'GOOGLE_ADS', accountId: account.login_account_id } }
            : {}),
          productDestinationId: conversionId,
        },
      ],
      encoding: 'HEX',
      validateOnly,
      events: [
        {
          transactionId: g.order_id,
          eventTimestamp: new Date(event.event_time * 1000).toISOString(),
          eventSource,
          consent: {
            adUserData: 'CONSENT_GRANTED',
            adPersonalization: g.ad_personalization === 'GRANTED' ? 'CONSENT_GRANTED' : 'CONSENT_DENIED',
          },
          ...(identifiers.length ? { userData: { userIdentifiers: identifiers } } : {}),
          ...(Object.keys(adIdentifiers).length ? { adIdentifiers } : {}),
          eventDeviceInfo: {
            ...(data.client_user_agent ? { userAgent: data.client_user_agent } : {}),
            ...(data.client_ip_address ? { ipAddress: data.client_ip_address } : {}),
          },
          ...(event.custom_data?.value !== undefined
            ? { conversionValue: event.custom_data.value, currency: event.custom_data.currency }
            : {}),
          ...(g.cart_data
            ? {
                cartData: {
                  merchantId: g.cart_data.merchant_id,
                  merchantFeedLabel: g.cart_data.feed_label,
                  merchantFeedLanguageCode: g.cart_data.feed_language,
                  transactionDiscount: g.cart_data.discount,
                  items: g.cart_data.items.map((item) => ({
                    merchantProductId: item.id,
                    quantity: item.quantity,
                    unitPrice: item.unit_price,
                  })),
                },
              }
            : {}),
          ...(g.custom_variables?.length
            ? { customVariables: g.custom_variables.map((v) => ({ variable: v.name, value: v.value })) }
            : {}),
          ...(g.customer_type || g.customer_value_bucket
            ? {
                userProperties: {
                  customerType: g.customer_type,
                  customerValueBucket: g.customer_value_bucket,
                },
              }
            : {}),
        },
      ],
    };
  }
  const adjustment: ObjectValue = {
    conversionAction: `customers/${account.conversion_customer_id}/conversionActions/${conversionId}`,
    orderId: g.order_id,
    adjustmentType: g.operation!.toUpperCase(),
  };
  const date = (time: number) =>
    new Date(time * 1000).toISOString().replace('T', ' ').replace('.000Z', '+00:00');
  if (g.operation === 'enhancement') {
    adjustment.userIdentifiers = identifiers.map((identifier) =>
      'emailAddress' in identifier
        ? { hashedEmail: identifier.emailAddress, userIdentifierSource: 'FIRST_PARTY' }
        : 'phoneNumber' in identifier
          ? { hashedPhoneNumber: identifier.phoneNumber, userIdentifierSource: 'FIRST_PARTY' }
          : {
              addressInfo: {
                hashedFirstName: identifier.address.givenName,
                hashedLastName: identifier.address.familyName,
                countryCode: identifier.address.regionCode,
                postalCode: identifier.address.postalCode,
              },
              userIdentifierSource: 'FIRST_PARTY',
            },
    );
    adjustment.gclidDateTimePair = { conversionDateTime: date(event.event_time) };
    adjustment.userAgent = data.client_user_agent;
  } else {
    adjustment.adjustmentDateTime = date(g.adjustment_time!);
    if (g.operation === 'restatement')
      adjustment.restatementValue = {
        adjustedValue: event.custom_data!.value,
        currencyCode: event.custom_data!.currency,
      };
  }
  return { conversionAdjustments: [adjustment], partialFailure: true, validateOnly };
}
function failure(response: Response, body: ObjectValue): ProviderResult {
  const apiError = object(body.partialFailureError || body.error);
  const details = Array.isArray(apiError.details) ? apiError.details : [];
  const error = details.flatMap((detail: any) => (Array.isArray(detail.errors) ? detail.errors : []))[0];
  const enumValue = error?.errorCode && Object.values(error.errorCode)[0];
  const code =
    typeof enumValue === 'string' && /^[A-Z_]{1,100}$/.test(enumValue)
      ? enumValue
      : response.status === 429
        ? 'GOOGLE_RATE_LIMIT'
        : response.ok
          ? 'GOOGLE_UNCONFIRMED'
          : 'GOOGLE_REJECTED';
  const retryable =
    response.status === 429 ||
    response.status >= 500 ||
    ['TOO_RECENT_CONVERSION', 'CONVERSION_NOT_FOUND', 'TOO_RECENT_CLICK', 'GOOGLE_UNCONFIRMED'].includes(
      code,
    );
  return {
    success: false,
    retryable,
    httpStatus: response.status,
    code,
    message: retryable
      ? 'Google henüz işlemedi veya geçici hata döndürdü; tekrar denenecek.'
      : 'Google işlemi reddetti. Hesap izinlerini, dönüşüm ayarlarını ve olay alanlarını kontrol edin.',
    traceId: safeId(response.headers.get('request-id')),
    retryAfter: Math.min(3600, Math.max(0, Number(response.headers.get('retry-after')) || 0)),
  };
}
export async function sendGoogle(
  conversionId: string,
  account: GoogleAccount,
  credential: GoogleCredential,
  payload: MetaPayload,
  options: { validateOnly?: boolean; requestId?: string | null } = {},
): Promise<ProviderResult> {
  try {
    const token = await googleAccessToken(credential);
    if (options.requestId) {
      const { response, body } = await googleFetch(
        'https://datamanager.googleapis.com/v1/requestStatus:retrieve?requestId=' +
          encodeURIComponent(options.requestId),
        { headers: { Authorization: 'Bearer ' + token } },
      );
      if (!response.ok || body.error) return { ...failure(response, body), requestId: options.requestId };
      const statuses = body.requestStatusPerDestination;
      const status = Array.isArray(statuses) && statuses.length === 1 ? statuses[0] : null;
      if (
        status?.destination?.productDestinationId !== conversionId ||
        status?.destination?.operatingAccount?.accountId !== account.conversion_customer_id
      )
        return { ...failure(response, {}), requestId: options.requestId };
      if (status.requestStatus === 'SUCCESS')
        return {
          success: true,
          retryable: false,
          httpStatus: response.status,
          code: null,
          message: 'Google dönüşüm verisini işledi. Reklam eşleşmesi ve raporlama ayrıca değerlendirilir.',
          traceId: options.requestId,
          requestId: options.requestId,
        };
      if (['FAILED', 'PARTIAL_SUCCESS'].includes(status.requestStatus))
        return {
          success: false,
          retryable: false,
          httpStatus: response.status,
          code: 'GOOGLE_PROCESSING_FAILED',
          message: 'Google dönüşüm verisini işleyemedi. Google Ads dönüşüm tanılamasını kontrol edin.',
          traceId: options.requestId,
          requestId: options.requestId,
        };
      return {
        success: false,
        retryable: true,
        httpStatus: response.status,
        code: 'GOOGLE_PROCESSING',
        message: 'Google isteği aldı; işleme sonucu bekleniyor.',
        traceId: options.requestId,
        requestId: options.requestId,
        awaitingProcessing: true,
        retryAfter: 300,
      };
    }
    const lead = payload.data[0].google?.operation === 'leads';
    const url = lead
      ? 'https://datamanager.googleapis.com/v1/events:ingest'
      : `https://googleads.googleapis.com/${account.api_version}/customers/${account.conversion_customer_id}:uploadConversionAdjustments`;
    const { response, body } = await googleFetch(url, {
      method: 'POST',
      headers: adsHeaders(token, account),
      body: JSON.stringify(googleBody(payload.data[0], conversionId, account, options.validateOnly)),
    });
    if (!response.ok || body.error || body.partialFailureError?.code) return failure(response, body);
    if (options.validateOnly)
      return {
        success: true,
        retryable: false,
        httpStatus: response.status,
        code: null,
        message: 'Google doğrulaması başarılı. Dönüşüm gönderilmedi.',
        traceId: safeId(body.requestId),
      };
    if (lead && safeId(body.requestId))
      return {
        success: false,
        retryable: true,
        httpStatus: response.status,
        code: 'GOOGLE_PROCESSING',
        message: 'Google isteği aldı; işleme sonucu bekleniyor.',
        traceId: body.requestId,
        requestId: body.requestId,
        awaitingProcessing: true,
        retryAfter: 300,
      };
    const result = Array.isArray(body.results) && body.results.length === 1 ? body.results[0] : null;
    if (
      !lead &&
      result?.conversionAction ===
        `customers/${account.conversion_customer_id}/conversionActions/${conversionId}` &&
      result?.adjustmentType === payload.data[0].google?.operation?.toUpperCase() &&
      result?.orderId === payload.data[0].google?.order_id
    )
      return {
        success: true,
        retryable: false,
        httpStatus: response.status,
        code: null,
        message: 'Google dönüşüm işlemini kabul etti.',
        traceId: safeId(response.headers.get('request-id')),
      };
    return failure(response, {});
  } catch (error) {
    return {
      success: false,
      retryable: !(error instanceof HttpError) || error.status === 503,
      httpStatus: null,
      code: error instanceof HttpError ? error.code : 'GOOGLE_NETWORK_ERROR',
      message: error instanceof HttpError ? error.message : 'Google yanıtı alınamadı; tekrar denenecek.',
      traceId: options.requestId || null,
      requestId: options.requestId || undefined,
    };
  }
}
