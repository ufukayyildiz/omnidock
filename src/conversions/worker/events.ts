import { batchSchema, type Source } from '../shared/contracts';
import { eventPageUrl } from '../shared/event-page';
import { pageDomain } from '../shared/visit';
import { visitStatement } from './visits';
import type { AppEnv, ConnectionRecord, DeliveryMessage, StoredEvent } from './types';
import { decrypt, encrypt, sha256 } from './crypto';
import { HttpError, json, now, parseBody, rateLimit } from './http';
import { normalizeEvent, validateEventTime, type MetaPayload, type ProviderResult } from './providers/meta';
import { getProvider } from './providers';
import { normalizeLinkedInEvent } from './providers/linkedin';
import {
  googleCredentialSchema,
  normalizeGoogleEvent,
  sendGoogle,
  validateGoogleTime,
} from './providers/google';
import type { GoogleKey, GoogleMapping, GoogleMode } from '../shared/contracts';

function googleTransaction(event: MetaPayload['data'][number]) {
  const google = event.google!;
  return (
    google.order_id! +
    (['restatement', 'retraction'].includes(google.operation!) ? ':' + google.adjustment_time : '')
  );
}

export async function enqueue(env: AppEnv, ids: string[]) {
  if (!ids.length) return;
  try {
    await env.DELIVERY_QUEUE.sendBatch(
      ids.map((eventId) => ({ body: { eventId }, contentType: 'json' as const })),
    );
  } catch {
    // D1 is the durable outbox. Cron recovers records even if queue publication fails.
    console.warn(JSON.stringify({ code: 'QUEUE_PUBLISH_DEFERRED', count: ids.length }));
  }
}

export async function ingest(request: Request, env: AppEnv, sourceId?: string, forceTest = false) {
  if (!sourceId) {
    // This is a server-to-server API; keys must never be embedded into browser code.
    // Node's fetch also adds Sec-Fetch-Mode: cors. Sec-Fetch-Site/Origin are
    // browser-context indicators; rejecting mode would break genuine Node clients.
    if (request.headers.has('origin') || request.headers.has('sec-fetch-site'))
      throw new HttpError(403, 'Bu endpoint yalnızca sunucu entegrasyonları içindir.');
    const token = request.headers.get('authorization')?.match(/^Bearer (cdk_[a-f0-9]{64})$/)?.[1];
    if (!token) throw new HttpError(401, 'Geçerli API anahtarı gereklidir.');
    const key = await env.DB.prepare(
      'SELECT id, source_id FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL AND expires_at > ?',
    )
      .bind(await sha256(token), now())
      .first<{ id: string; source_id: string }>();
    if (!key) throw new HttpError(401, 'API anahtarı geçersiz, iptal edilmiş veya süresi dolmuş.');
    sourceId = key.source_id;
    await rateLimit(env, 'ingest:' + sourceId, 300, 60);
    await env.DB.prepare(
      'UPDATE api_keys SET last_used_at = ? WHERE id = ? AND (last_used_at IS NULL OR last_used_at < ?)',
    )
      .bind(now(), key.id, now() - 60)
      .run();
  }
  const source = await env.DB.prepare('SELECT * FROM sources WHERE id = ? AND active = 1')
    .bind(sourceId)
    .first<Source>();
  if (!source) throw new HttpError(409, 'Veri kaynağı bulunamadı veya duraklatılmış.');
  const batch = await parseBody(request, batchSchema);
  if (!batch.consent)
    return json({ accepted: 0, duplicates: 0, skipped: batch.data.length, reason: 'CONSENT_NOT_GRANTED' });
  const providerName = batch.provider || 'meta';
  if (batch.validate_only !== undefined && providerName !== 'google')
    throw new HttpError(422, 'validate_only yalnızca Google içindir.');
  if (forceTest && providerName !== 'meta')
    throw new HttpError(
      422,
      'Bu test aracı yalnızca Meta Test Events içindir. LinkedIn gerçek dönüşüm gönderir.',
    );
  const connection = await env.DB.prepare(
    'SELECT * FROM connections WHERE source_id = ? AND provider = ? AND active = 1',
  )
    .bind(sourceId, providerName)
    .first<ConnectionRecord>();
  if (!connection)
    throw new HttpError(
      409,
      `Etkin bir ${providerName === 'meta' ? 'Meta' : providerName === 'linkedin' ? 'LinkedIn' : 'Google Ads'} bağlantısı gerekli.`,
    );
  const keyId =
    providerName === 'meta'
      ? connection.meta_key_id
      : providerName === 'linkedin'
        ? connection.linkedin_key_id
        : connection.google_key_id;
  const keyTable =
    providerName === 'meta' ? 'meta_keys' : providerName === 'linkedin' ? 'linkedin_keys' : 'google_keys';
  if (
    !keyId ||
    !(await env.DB.prepare(`SELECT id FROM ${keyTable} WHERE id = ? AND active = 1`).bind(keyId).first())
  )
    throw new HttpError(409, 'Bağlantının anahtarı duraklatılmış veya eksik.');
  const testMode = forceTest || !!connection.test_mode;
  if (providerName === 'linkedin' && testMode)
    throw new HttpError(409, 'LinkedIn bağlantısı Meta test modunda kullanılamaz.');
  if (testMode && !connection.test_event_code)
    throw new HttpError(409, 'Meta bağlantısına Test Events kodu ekleyin.');

  // Validate the entire batch before writing anything. Partial validation is not acceptance.
  const normalize = providerName === 'meta' ? normalizeEvent : normalizeLinkedInEvent;
  const googleMappings =
    providerName === 'google'
      ? (
          await env.DB.prepare(
            `SELECT m.event_name, m.conversion_id, m.mode FROM google_mappings m JOIN google_conversions r ON r.key_id=? AND r.id=m.conversion_id AND r.enabled=1 WHERE m.connection_id=?`,
          )
            .bind(keyId, connection.id)
            .all<GoogleMapping>()
        ).results
      : [];
  const googleKey =
    providerName === 'google'
      ? await env.DB.prepare('SELECT * FROM google_keys WHERE id=?')
          .bind(keyId)
          .first<GoogleKey & { token_cipher: string; cipher_context: string }>()
      : null;
  const normalized = await Promise.all(
    batch.data.map(({ visit: _visit, ...event }) => {
      if (providerName !== 'google') return normalize(event, source.website_url);
      const mapping = googleMappings.find((mapping) => mapping.event_name === event.event_name);
      if (!mapping)
        throw new HttpError(
          422,
          `${event.event_name} için etkin Google dönüşüm eşleştirmesi yok.`,
          'GOOGLE_MAPPING_REQUIRED',
        );
      if (!googleKey?.customer_data_terms)
        throw new HttpError(
          422,
          'Google müşteri verisi şartları kabul edilmeli.',
          'GOOGLE_CUSTOMER_DATA_TERMS_REQUIRED',
        );
      if (
        mapping.mode === 'leads' &&
        (event.user_data.em || event.user_data.ph || event.google?.address) &&
        !googleKey.enhanced_leads_enabled
      )
        throw new HttpError(
          422,
          'Google enhanced conversions for leads açılmalı.',
          'GOOGLE_ENHANCED_LEADS_REQUIRED',
        );
      return normalizeGoogleEvent(event, source.website_url, mapping.mode);
    }),
  );
  const mappings =
    providerName === 'linkedin'
      ? (
          await env.DB.prepare(
            `SELECT m.event_name, m.conversion_id FROM linkedin_mappings m
    JOIN linkedin_conversions r ON r.key_id = ? AND r.id = m.conversion_id AND r.enabled = 1 WHERE m.connection_id = ?`,
          )
            .bind(keyId, connection.id)
            .all<{ event_name: string; conversion_id: string }>()
        ).results
      : [];
  const destinations = normalized.map((event) => {
    if (providerName === 'meta') return connection.dataset_id;
    if (providerName === 'google')
      return googleMappings.find((mapping) => mapping.event_name === event.event_name)!.conversion_id;
    const mapping = mappings.find((item) => item.event_name === event.event_name);
    if (!mapping)
      throw new HttpError(
        422,
        `${event.event_name} için etkin LinkedIn dönüşüm eşleştirmesi yok.`,
        'LINKEDIN_MAPPING_REQUIRED',
      );
    return mapping.conversion_id;
  });
  if (batch.validate_only) {
    const credential = googleCredentialSchema.parse(
      JSON.parse(await decrypt(googleKey!.token_cipher, env.ENCRYPTION_KEY, googleKey!.cipher_context)),
    );
    const results = [];
    for (const [index, event] of normalized.entries())
      results.push(
        await sendGoogle(
          destinations[index],
          googleKey!,
          credential,
          { data: [event] },
          { validateOnly: true },
        ),
      );
    return json({
      validate_only: true,
      valid: results.every((result) => result.success),
      accepted: 0,
      results,
    });
  }
  const ids = normalized.map(() => crypto.randomUUID());
  const statements = await Promise.all(
    normalized.map(async (event, index) => {
      const payload: MetaPayload = {
        data: [event],
        ...(testMode ? { test_event_code: connection.test_event_code! } : {}),
      };
      return env.DB.prepare(
        `INSERT OR IGNORE INTO events
      (id, source_id, connection_id, provider, dataset_id, event_name, event_id, event_time, test_mode, payload_cipher, status, match_fields, value, currency, event_source_url, delivery_mode, google_customer_id, google_transaction_id, page_domain, visit_page_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        ids[index],
        source.id,
        connection.id,
        connection.provider,
        destinations[index],
        event.event_name,
        event.event_id,
        event.event_time,
        Number(testMode),
        await encrypt(JSON.stringify(payload), env.ENCRYPTION_KEY, 'event:' + ids[index]),
        JSON.stringify(Object.keys(event.user_data)),
        event.custom_data?.value ?? null,
        event.custom_data?.currency ?? null,
        eventPageUrl(event.event_source_url),
        event.google?.operation ?? null,
        providerName === 'google' ? connection.dataset_id : null,
        providerName === 'google' ? googleTransaction(event) : null,
        pageDomain(event.event_source_url),
        batch.data[index].visit?.page_id ?? null,
      );
    }),
  );
  const visitStatements = batch.data.flatMap(event => event.visit && event.event_source_url
    ? [visitStatement(env, source.id, event.event_source_url, event.visit)] : []);
  const results = await env.DB.batch([...statements, ...visitStatements]);
  const insertedIds = ids.filter((_, i) => results[i].meta.changes > 0);
  await enqueue(env, insertedIds);
  // Resolve all IDs, including duplicates, so clients can poll stable status IDs.
  const events = await Promise.all(
    normalized.map(async (event, index) => {
      const existing = await env.DB.prepare(
        `SELECT id, event_id, event_name, status FROM events
    WHERE source_id = ? AND provider = ? AND dataset_id = ? AND test_mode = ? AND event_name = ? AND event_id = ?`,
      )
        .bind(
          source.id,
          connection.provider,
          destinations[index],
          Number(testMode),
          event.event_name,
          event.event_id,
        )
        .first();
      if (existing || providerName !== 'google') return existing;
      // A producer may retry a transaction with a new event ID. Return its stable
      // receipt within the same source, without exposing another source's record.
      const transaction = await env.DB.prepare(
        `SELECT id, event_id, event_name, status FROM events
        WHERE source_id=? AND provider='google' AND dataset_id=? AND test_mode=? AND google_customer_id=? AND delivery_mode=? AND google_transaction_id=?`,
      )
        .bind(
          source.id,
          destinations[index],
          Number(testMode),
          connection.dataset_id,
          event.google!.operation!,
          googleTransaction(event),
        )
        .first();
      return (
        transaction || {
          event_id: event.event_id,
          event_name: event.event_name,
          status: 'duplicate',
          reason: 'TRANSACTION_ALREADY_RECORDED',
        }
      );
    }),
  );
  return json(
    {
      accepted: insertedIds.length,
      duplicates: normalized.length - insertedIds.length,
      test_mode: testMode,
      events,
    },
    202,
  );
}

export async function eventStatus(request: Request, env: AppEnv, eventId: string) {
  const token = request.headers.get('authorization')?.match(/^Bearer (cdk_[a-f0-9]{64})$/)?.[1];
  if (!token) throw new HttpError(401, 'API anahtarı gereklidir.');
  const key = await env.DB.prepare(
    'SELECT source_id FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL AND expires_at > ?',
  )
    .bind(await sha256(token), now())
    .first<{ source_id: string }>();
  if (!key) throw new HttpError(401, 'API anahtarı geçersiz.');
  await rateLimit(env, 'status:' + key.source_id, 600, 60);
  const event = await env.DB.prepare(
    'SELECT id, provider, event_id, event_name, status, attempts, error_code, error_message, trace_id, delivered_at, test_mode, delivery_mode, google_request_id FROM events WHERE id = ? AND source_id = ?',
  )
    .bind(eventId, key.source_id)
    .first();
  if (!event) throw new HttpError(404, 'Olay bulunamadı.');
  return json(event);
}

export async function deliver(env: AppEnv, eventId: string) {
  const time = now();
  const lease = crypto.randomUUID();
  const row = await env.DB.prepare(
    `UPDATE events SET status = 'processing', lease_token = ?, lease_until = ?, attempts = attempts + 1
    WHERE id = ? AND payload_cipher IS NOT NULL AND attempts < 8 AND
    ((status IN ('pending', 'retry') AND next_attempt_at <= ?) OR (status = 'processing' AND lease_until <= ?)) RETURNING *`,
  )
    .bind(lease, time + 300, eventId, time, time)
    .first<StoredEvent>();
  if (!row) return;
  const started = Date.now();
  let result: ProviderResult;
  const connection = await env.DB.prepare(
    `SELECT c.*, s.active AS source_active, coalesce(k.token_cipher, lk.token_cipher, gk.token_cipher) AS key_cipher,
    coalesce(k.cipher_context, lk.cipher_context, gk.cipher_context) AS cipher_context, coalesce(k.active, lk.active, gk.active) AS key_active,
    gk.account_id, gk.login_account_id, gk.conversion_customer_id, gk.customer_data_terms, gk.enhanced_leads_enabled
    FROM connections c JOIN sources s ON s.id = c.source_id LEFT JOIN meta_keys k ON k.id = c.meta_key_id
    LEFT JOIN linkedin_keys lk ON lk.id = c.linkedin_key_id LEFT JOIN google_keys gk ON gk.id=c.google_key_id WHERE c.id = ?`,
  )
    .bind(row.connection_id)
    .first<
      ConnectionRecord &
        GoogleKey & { source_active: number; key_active: number; key_cipher: string; cipher_context: string }
    >();
  const maxAge =
    row.provider === 'google'
      ? row.delivery_mode === 'enhancement'
        ? 86400
        : row.delivery_mode === 'leads'
          ? 63 * 86400
          : 55 * 86400
      : 7 * 86400;
  if (
    (!row.google_request_id && row.event_time < time - maxAge) ||
    (row.google_request_id && (row.google_submitted_at ?? row.created_at) < time - 3 * 86400)
  ) {
    result = {
      success: false,
      retryable: false,
      httpStatus: null,
      code: 'EVENT_EXPIRED',
      message: 'Olayın platform gönderim / işleme süresi doldu.',
      traceId: null,
    };
  } else if (!connection || !connection.active || !connection.source_active || !connection.key_active) {
    // Pausing must retain the event without consuming the retry budget.
    await env.DB.prepare(
      "UPDATE events SET status = 'retry', attempts = attempts - 1, next_attempt_at = ?, lease_token = NULL, lease_until = NULL, error_code = 'PAUSED', error_message = 'Kaynak, bağlantı veya platform anahtarı duraklatılmış.' WHERE id = ? AND lease_token = ?",
    )
      .bind(time + 300, eventId, lease)
      .run();
    return;
  } else {
    const rule =
      row.provider === 'linkedin'
        ? await env.DB.prepare('SELECT enabled FROM linkedin_conversions WHERE key_id = ? AND id = ?')
            .bind(connection.linkedin_key_id, row.dataset_id)
            .first<{ enabled: number }>()
        : null;
    if (row.provider === 'linkedin' && !rule?.enabled) {
      await env.DB.prepare(
        "UPDATE events SET status = 'retry', attempts = attempts - 1, next_attempt_at = ?, lease_token = NULL, lease_until = NULL, error_code = 'RULE_PAUSED', error_message = 'LinkedIn dönüşüm kuralı duraklatılmış veya kaldırılmış.' WHERE id = ? AND lease_token = ?",
      )
        .bind(time + 300, eventId, lease)
        .run();
      return;
    }
    if (row.provider === 'google' && !row.google_request_id) {
      const googleRule = await env.DB.prepare(
        'SELECT enabled FROM google_conversions WHERE key_id=? AND id=?',
      )
        .bind(connection.google_key_id, row.dataset_id)
        .first<{ enabled: number }>();
      if (!googleRule?.enabled || !connection.customer_data_terms) {
        await env.DB.prepare(
          "UPDATE events SET status='retry', attempts=attempts-1, next_attempt_at=?, lease_token=NULL, lease_until=NULL, error_code='RULE_PAUSED', error_message='Google dönüşümü veya müşteri verisi ayarı etkin değil.' WHERE id=? AND lease_token=?",
        )
          .bind(time + 300, row.id, lease)
          .run();
        return;
      }
    }
    const provider = getProvider(row.provider);
    if (!provider && row.provider !== 'google')
      result = {
        success: false,
        retryable: false,
        httpStatus: null,
        code: 'PROVIDER_UNSUPPORTED',
        message: 'Platform henüz desteklenmiyor.',
        traceId: null,
      };
    else {
      try {
        const payload = JSON.parse(
          await decrypt(row.payload_cipher!, env.ENCRYPTION_KEY, 'event:' + row.id),
        ) as MetaPayload;
        const token = await decrypt(connection.key_cipher, env.ENCRYPTION_KEY, connection.cipher_context);
        result =
          row.provider === 'google'
            ? await sendGoogle(
                row.dataset_id,
                connection,
                googleCredentialSchema.parse(JSON.parse(token)),
                payload,
                { requestId: row.google_request_id },
              )
            : await provider!.send(row.dataset_id, connection.api_version, token, payload);
      } catch {
        result = {
          success: false,
          retryable: false,
          httpStatus: null,
          code: 'DECRYPT_FAILED',
          message: 'Şifreleme anahtarı ile bağlantı veya olay çözülemedi.',
          traceId: null,
        };
      }
    }
  }
  const polling = row.provider === 'google' && !!(row.google_request_id || result.requestId);
  const status = result.success
    ? 'delivered'
    : result.retryable && (row.attempts < 8 || polling)
      ? 'retry'
      : 'failed';
  const delay =
    Math.max(result.retryAfter || 0, Math.min(3600, 30 * 2 ** (row.attempts - 1))) +
    // Spread retries across workers. This offset has no security purpose.
    Math.floor(Math.random() * 15);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO delivery_attempts(id, event_row_id, attempt, status, http_status, error_code, message, trace_id, duration_ms)
      SELECT ?, id, ?, ?, ?, ?, ?, ?, ? FROM events WHERE id = ? AND lease_token = ?`,
    ).bind(
      crypto.randomUUID(),
      row.attempts,
      status,
      result.httpStatus,
      result.code,
      result.message,
      result.traceId,
      Date.now() - started,
      row.id,
      lease,
    ),
    env.DB.prepare(
      `UPDATE events SET status = ?, next_attempt_at = ?, lease_token = NULL, lease_until = NULL,
      error_code = ?, error_message = ?, trace_id = ?, delivered_at = ?, payload_cipher = CASE WHEN ? = 'delivered' THEN NULL ELSE payload_cipher END,
      google_request_id=coalesce(?, google_request_id), google_submitted_at=coalesce(google_submitted_at, CASE WHEN ? IS NOT NULL THEN ? END), attempts=attempts-?
      WHERE id = ? AND lease_token = ?`,
    ).bind(
      status,
      now() + delay,
      result.code,
      result.success ? null : result.message,
      result.traceId,
      result.success ? now() : null,
      status,
      result.requestId ?? null,
      result.requestId ?? null,
      time,
      Number(polling && !result.success && result.retryable),
      row.id,
      lease,
    ),
  ]);
  console.log(JSON.stringify({ code: 'DELIVERY_RESULT', eventId: row.id, status, attempt: row.attempts }));
}

export async function consume(batch: MessageBatch<DeliveryMessage>, env: AppEnv) {
  // Limit concurrent external calls and DB pressure.
  for (const message of batch.messages) {
    try {
      if (typeof message.body?.eventId === 'string') await deliver(env, message.body.eventId);
      message.ack();
    } catch {
      console.error(JSON.stringify({ code: 'DELIVERY_STORAGE_ERROR' }));
      message.retry({ delaySeconds: 60 });
    }
  }
}

export async function maintenance(env: AppEnv) {
  const time = now();
  await env.DB.prepare(
    `UPDATE events SET status = 'failed', error_code = 'ATTEMPTS_EXHAUSTED', error_message = 'Gönderim denemeleri tükendi.', lease_token = NULL, lease_until = NULL
    WHERE status = 'processing' AND lease_until <= ? AND attempts >= 8`,
  )
    .bind(time)
    .run();
  const due = await env.DB.prepare(
    `SELECT id FROM events WHERE
    (status IN ('pending', 'retry') AND next_attempt_at <= ?) OR (status = 'processing' AND lease_until <= ?) ORDER BY created_at LIMIT 100`,
  )
    .bind(time, time)
    .all<{ id: string }>();
  await enqueue(
    env,
    due.results.map((row) => row.id),
  );
  const days = Math.min(90, Math.max(8, Number(env.RETENTION_DAYS) || 30));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(time),
    env.DB.prepare('DELETE FROM rate_limits WHERE expires_at <= ?').bind(time),
    env.DB.prepare(
      `UPDATE events SET payload_cipher = NULL WHERE payload_cipher IS NOT NULL AND status = 'failed' AND
      CASE WHEN provider='google' AND google_request_id IS NOT NULL THEN coalesce(google_submitted_at, created_at) + 3*86400
        WHEN provider='google' AND delivery_mode='enhancement' THEN event_time + 86400
        WHEN provider='google' AND delivery_mode='leads' THEN event_time + 63*86400
        WHEN provider='google' THEN event_time + 55*86400 ELSE event_time + 7*86400 END < ?`,
    ).bind(time),
    env.DB.prepare('DELETE FROM events WHERE created_at < ? AND status IN (?, ?)').bind(
      time - days * 86400,
      'delivered',
      'failed',
    ),
    env.DB.prepare('DELETE FROM conversion_audit_log WHERE created_at < ?').bind(time - 90 * 86400),
    env.DB.prepare('DELETE FROM visit_pages WHERE created_at < ? AND NOT EXISTS (SELECT 1 FROM events e WHERE e.source_id=visit_pages.source_id AND e.visit_page_id=visit_pages.page_id)').bind(time - days * 86400),
  ]);
}

export async function replay(env: AppEnv, id: string) {
  const event = await env.DB.prepare(
    'SELECT event_time, payload_cipher, provider, delivery_mode, google_request_id FROM events WHERE id = ?',
  )
    .bind(id)
    .first<{
      event_time: number;
      payload_cipher: string | null;
      provider: string;
      delivery_mode: GoogleMode;
      google_request_id: string | null;
    }>();
  if (!event || !event.payload_cipher)
    throw new HttpError(409, 'Olay yükü artık saklanmıyor; tekrar gönderilemez.');
  if (event.provider === 'google') {
    if (!event.google_request_id) validateGoogleTime(event.event_time, event.delivery_mode);
  } else validateEventTime(event.event_time);
  const updated = await env.DB.prepare(
    "UPDATE events SET status = 'pending', attempts = 0, next_attempt_at = ?, error_code = NULL, error_message = NULL WHERE id = ? AND status IN ('failed', 'retry')",
  )
    .bind(now(), id)
    .run();
  if (!updated.meta.changes)
    throw new HttpError(409, 'Yalnızca başarısız veya bekleyen tekrarlar gönderilebilir.');
  await enqueue(env, [id]);
}
