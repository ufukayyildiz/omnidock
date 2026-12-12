import { z } from 'zod';
import type { GoogleKey } from '../shared/contracts';
import { decrypt, encrypt } from './crypto';
import { audit, HttpError, json, now, parseBody } from './http';
import { fetchGoogleAssets, GOOGLE_API_VERSION, googleCredentialSchema } from './providers/google';
import type { AppEnv, ConnectionRecord, SessionUser } from './types';

type KeyRecord = GoogleKey & { token_cipher: string; cipher_context: string };
const customerId = z
  .string()
  .trim()
  .transform((value) => value.replace(/-/g, ''))
  .pipe(z.string().regex(/^\d{10}$/));
const keySchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    account_id: customerId,
    login_account_id: customerId.nullable().default(null),
    api_version: z
      .string()
      .regex(/^v\d{2}$/)
      .default(GOOGLE_API_VERSION),
    credentials: googleCredentialSchema.optional(),
    active: z.boolean().default(true),
  })
  .strict();
const mappingSchema = z
  .object({
    event_name: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,99}$/),
    conversion_id: z.string().regex(/^\d{1,30}$/),
    mode: z.enum(['leads', 'enhancement']),
  })
  .strict();
const connectionSchema = z
  .object({
    source_id: z.string().uuid(),
    google_key_id: z.string().uuid(),
    active: z.boolean(),
    mappings: z.array(mappingSchema).min(1).max(50),
  })
  .strict()
  .refine(
    (value) => new Set(value.mappings.map((mapping) => mapping.event_name)).size === value.mappings.length,
    'Her olay bir dönüşüme bağlanabilir.',
  );

function assetStatements(env: AppEnv, id: string, assets: Awaited<ReturnType<typeof fetchGoogleAssets>>) {
  return [
    env.DB.prepare('UPDATE google_conversions SET enabled = 0 WHERE key_id = ?').bind(id),
    ...assets.rules.map((rule) =>
      env.DB.prepare(
        `INSERT INTO google_conversions(key_id, id, resource_name, name, conversion_type, category, enabled, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(key_id, id) DO UPDATE SET name=excluded.name, conversion_type=excluded.conversion_type, category=excluded.category, enabled=excluded.enabled, synced_at=excluded.synced_at`,
      ).bind(
        id,
        rule.id,
        rule.resource_name,
        rule.name,
        rule.conversion_type,
        rule.category,
        rule.enabled,
        now(),
      ),
    ),
    env.DB.prepare(
      'UPDATE google_keys SET conversion_customer_id=?, customer_data_terms=?, enhanced_leads_enabled=?, synced_at=? WHERE id=?',
    ).bind(
      assets.conversion_customer_id,
      assets.customer_data_terms,
      assets.enhanced_leads_enabled,
      now(),
      id,
    ),
  ];
}
export async function googleAssetsRoute(request: Request, env: AppEnv, path: string, user: SessionUser) {
  if (path === 'google/keys' && request.method === 'GET')
    return json(
      (
        await env.DB.prepare(
          `SELECT k.id, k.name, k.account_id, k.login_account_id, k.conversion_customer_id, k.api_version, k.active,
    k.customer_data_terms, k.enhanced_leads_enabled, k.synced_at, k.created_at, k.updated_at, (SELECT count(*) FROM connections c WHERE c.google_key_id=k.id) AS connections FROM google_keys k ORDER BY k.created_at DESC`,
        ).all()
      ).results,
    );
  if (path === 'google/conversions' && request.method === 'GET')
    return json(
      (
        await env.DB.prepare(
          'SELECT r.*, k.name AS key_name, k.conversion_customer_id AS account_id FROM google_conversions r JOIN google_keys k ON k.id=r.key_id ORDER BY k.name, r.name',
        ).all()
      ).results,
    );
  const parts = path.split('/'),
    kind = parts[1],
    id = parts[2];
  if (kind === 'connections' && parts.length <= 3 && request.method === (id ? 'PATCH' : 'POST'))
    return saveConnection(request, env, user, id);
  if (kind !== 'keys' || parts.length > 4) throw new HttpError(404, 'Google ayarı bulunamadı.');
  const old = id
    ? await env.DB.prepare('SELECT * FROM google_keys WHERE id=?').bind(id).first<KeyRecord>()
    : null;
  if (id && !old) throw new HttpError(404, 'Google anahtarı bulunamadı.');
  if (parts[3] === 'sync' && old && request.method === 'POST') {
    const credential = googleCredentialSchema.parse(
      JSON.parse(await decrypt(old.token_cipher, env.ENCRYPTION_KEY, old.cipher_context)),
    );
    const assets = await fetchGoogleAssets(credential, old);
    if (assets.conversion_customer_id !== old.conversion_customer_id)
      throw new HttpError(409, 'Dönüşüm sahibi değişmiş. Yeni hesap anahtarı ve bağlantı oluşturun.');
    await env.DB.batch(assetStatements(env, old.id, assets));
    await audit(env, user.id, 'google_key.synced', old.id);
    return json({
      imported: assets.rules.length,
      enabled: assets.rules.filter((rule) => rule.enabled).length,
    });
  }
  if (parts.length > 3 || request.method !== (id ? 'PATCH' : 'POST'))
    throw new HttpError(405, 'Yöntem desteklenmiyor.');
  const body = await parseBody(request, keySchema);
  if (!old && !body.credentials) throw new HttpError(422, 'Google OAuth bilgileri gerekli.');
  if (old && old.account_id !== body.account_id)
    throw new HttpError(409, 'Hesap değiştirilemez. Yeni anahtar oluşturun.');
  const keyId = id || crypto.randomUUID(),
    context = 'google-key:' + keyId;
  const resync =
    !old ||
    !!body.credentials ||
    old.api_version !== body.api_version ||
    old.login_account_id !== body.login_account_id;
  const credential =
    body.credentials ||
    (resync
      ? googleCredentialSchema.parse(
          JSON.parse(await decrypt(old!.token_cipher, env.ENCRYPTION_KEY, old!.cipher_context)),
        )
      : null);
  const assets = resync
    ? await fetchGoogleAssets(credential!, {
        ...body,
        conversion_customer_id: old?.conversion_customer_id || body.account_id,
      })
    : null;
  if (old && assets && assets.conversion_customer_id !== old.conversion_customer_id)
    throw new HttpError(409, 'Dönüşüm hesabı değiştirilemez. Yeni anahtar oluşturun.');
  const cipher = body.credentials
    ? await encrypt(JSON.stringify(body.credentials), env.ENCRYPTION_KEY, context)
    : old!.token_cipher;
  const statements = [
    old
      ? env.DB.prepare(
          'UPDATE google_keys SET name=?, login_account_id=?, api_version=?, token_cipher=?, active=?, updated_at=? WHERE id=?',
        ).bind(body.name, body.login_account_id, body.api_version, cipher, Number(body.active), now(), keyId)
      : env.DB.prepare(
          'INSERT INTO google_keys(id, name, account_id, login_account_id, conversion_customer_id, api_version, token_cipher, cipher_context, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ).bind(
          keyId,
          body.name,
          body.account_id,
          body.login_account_id,
          assets!.conversion_customer_id,
          body.api_version,
          cipher,
          context,
          Number(body.active),
        ),
  ];
  if (assets) statements.push(...assetStatements(env, keyId, assets));
  statements.push(
    env.DB.prepare('UPDATE connections SET api_version=?, updated_at=? WHERE google_key_id=?').bind(
      body.api_version,
      now(),
      keyId,
    ),
  );
  await env.DB.batch(statements);
  await audit(env, user.id, old ? 'google_key.updated' : 'google_key.created', keyId);
  return json({ id: keyId, ...(assets ? { imported: assets.rules.length } : {}) }, old ? 200 : 201);
}
async function saveConnection(request: Request, env: AppEnv, user: SessionUser, id?: string) {
  const body = await parseBody(request, connectionSchema);
  const old = id
    ? await env.DB.prepare('SELECT * FROM connections WHERE id=?').bind(id).first<ConnectionRecord>()
    : null;
  if (id && (!old || old.provider !== 'google')) throw new HttpError(404, 'Google bağlantısı bulunamadı.');
  const key = await env.DB.prepare('SELECT * FROM google_keys WHERE id=?')
    .bind(body.google_key_id)
    .first<KeyRecord>();
  if (!key || (body.active && !key.active)) throw new HttpError(422, 'Etkin bir Google anahtarı seçin.');
  if (old && (old.source_id !== body.source_id || old.dataset_id !== key.conversion_customer_id))
    throw new HttpError(409, 'Kaynak ve dönüşüm hesabı değiştirilemez.');
  if (!(await env.DB.prepare('SELECT id FROM sources WHERE id=?').bind(body.source_id).first()))
    throw new HttpError(404, 'Kaynak bulunamadı.');
  if (
    !old &&
    (await env.DB.prepare("SELECT id FROM connections WHERE source_id=? AND provider='google'")
      .bind(body.source_id)
      .first())
  )
    throw new HttpError(409, 'Bu sitenin Google bağlantısı zaten var.');
  const rules = (
    await env.DB.prepare('SELECT id, conversion_type, enabled FROM google_conversions WHERE key_id=?')
      .bind(key.id)
      .all<{ id: string; conversion_type: string; enabled: number }>()
  ).results;
  for (const mapping of body.mappings) {
    const rule = rules.find((rule) => rule.id === mapping.conversion_id);
    if (
      !rule ||
      (body.active && !rule.enabled) ||
      rule.conversion_type !== (mapping.mode === 'leads' ? 'UPLOAD_CLICKS' : 'WEBPAGE')
    )
      throw new HttpError(422, 'Dönüşüm türü yöntemle eşleşmeli: Lead → UPLOAD_CLICKS, Web → WEBPAGE.');
    if (body.active && !key.customer_data_terms)
      throw new HttpError(422, 'Google müşteri verisi şartları kabul edilmeli.');
  }
  const connectionId = id || crypto.randomUUID();
  await env.DB.batch([
    old
      ? env.DB.prepare(
          'UPDATE connections SET google_key_id=?, api_version=?, active=?, updated_at=? WHERE id=?',
        ).bind(key.id, key.api_version, Number(body.active), now(), connectionId)
      : env.DB.prepare(
          "INSERT INTO connections(id, source_id, provider, dataset_id, api_version, token_cipher, google_key_id, test_mode, active) VALUES (?, ?, 'google', ?, ?, '', ?, 0, ?)",
        ).bind(
          connectionId,
          body.source_id,
          key.conversion_customer_id,
          key.api_version,
          key.id,
          Number(body.active),
        ),
    env.DB.prepare('DELETE FROM google_mappings WHERE connection_id=?').bind(connectionId),
    ...body.mappings.map((mapping) =>
      env.DB.prepare(
        'INSERT INTO google_mappings(connection_id, event_name, conversion_id, mode) VALUES (?, ?, ?, ?)',
      ).bind(connectionId, mapping.event_name, mapping.conversion_id, mapping.mode),
    ),
  ]);
  await audit(env, user.id, old ? 'google_connection.updated' : 'google_connection.created', connectionId);
  return json({ id: connectionId }, old ? 200 : 201);
}
