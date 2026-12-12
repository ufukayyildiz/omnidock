import { z } from 'zod';
import { decrypt, encrypt } from './crypto';
import { audit, HttpError, json, now, parseBody } from './http';
import { fetchLinkedInConversions, LINKEDIN_API_VERSION, type RemoteLinkedInConversion } from './providers/linkedin';
import type { AppEnv, ConnectionRecord, SessionUser } from './types';
import type { LinkedInKey } from '../shared/contracts';

type KeyRecord = LinkedInKey & { token_cipher: string; cipher_context: string };
const keySchema = z.object({ name: z.string().trim().min(1).max(100), account_id: z.string().regex(/^\d{1,30}$/),
  api_version: z.string().regex(/^20\d{2}(0[1-9]|1[0-2])$/).default(LINKEDIN_API_VERSION),
  access_token: z.string().trim().min(20).max(4096).optional(), active: z.boolean().default(true) }).strict();
const connectionSchema = z.object({ source_id: z.string().uuid(), linkedin_key_id: z.string().uuid(), active: z.boolean(),
  mappings: z.array(z.object({ event_name: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,99}$/), conversion_id: z.string().regex(/^\d{1,30}$/) }).strict()).min(1).max(50)
}).strict().refine(value => new Set(value.mappings.map(mapping => mapping.event_name)).size === value.mappings.length, 'Her olay adı yalnızca bir dönüşüm kuralına bağlanabilir.');

function conversionStatements(env: AppEnv, id: string, rules: RemoteLinkedInConversion[]) {
  const time = now();
  return [env.DB.prepare('UPDATE linkedin_conversions SET enabled = 0 WHERE key_id = ?').bind(id),
    ...rules.map(rule => env.DB.prepare(`INSERT INTO linkedin_conversions(key_id, id, name, conversion_type, enabled, synced_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(key_id, id) DO UPDATE SET name = excluded.name, conversion_type = excluded.conversion_type, enabled = excluded.enabled, synced_at = excluded.synced_at`)
      .bind(id, rule.id, rule.name, rule.conversion_type, rule.enabled, time)),
    env.DB.prepare('UPDATE linkedin_keys SET synced_at = ? WHERE id = ?').bind(time, id)];
}

export async function linkedinAssetsRoute(request: Request, env: AppEnv, path: string, user: SessionUser) {
  const parts = path.split('/'), kind = parts[1], id = parts[2];
  if (kind === 'connections' && parts.length <= 3 && request.method === (id ? 'PATCH' : 'POST'))
    return saveLinkedInConnection(request, env, user, id);
  if (path === 'linkedin/keys' && request.method === 'GET')
    return json((await env.DB.prepare(`SELECT k.id, k.name, k.account_id, k.api_version, k.active, k.synced_at, k.created_at, k.updated_at,
      (SELECT count(*) FROM connections c WHERE c.linkedin_key_id = k.id) AS connections FROM linkedin_keys k ORDER BY k.created_at DESC`).all()).results);
  if (path === 'linkedin/conversions' && request.method === 'GET')
    return json((await env.DB.prepare(`SELECT r.*, k.name AS key_name, k.account_id FROM linkedin_conversions r JOIN linkedin_keys k ON k.id = r.key_id ORDER BY k.name, r.name`).all()).results);
  if (kind !== 'keys' || parts.length > 4) throw new HttpError(404, 'LinkedIn ayarı bulunamadı.');
  const old = id ? await env.DB.prepare('SELECT * FROM linkedin_keys WHERE id = ?').bind(id).first<KeyRecord>() : null;
  if (id && !old) throw new HttpError(404, 'LinkedIn anahtarı bulunamadı.');
  if (parts[3] === 'sync' && id && old && request.method === 'POST') {
    const token = await decrypt(old.token_cipher, env.ENCRYPTION_KEY, old.cipher_context);
    const rules = await fetchLinkedInConversions(token, old.account_id, old.api_version);
    await env.DB.batch(conversionStatements(env, id, rules));
    await audit(env, user.id, 'linkedin_key.synced', id);
    return json({ imported: rules.length, enabled: rules.filter(rule => rule.enabled).length });
  }
  if (parts.length > 3 || request.method !== (id ? 'PATCH' : 'POST')) throw new HttpError(405, 'Yöntem desteklenmiyor.');
  const body = await parseBody(request, keySchema);
  if (!old && !body.access_token) throw new HttpError(422, 'LinkedIn erişim anahtarı gerekli.');
  if (old && old.account_id !== body.account_id) throw new HttpError(409, 'Reklam hesabı değiştirilemez. Yeni anahtar kaydedin.');
  const keyId = id || crypto.randomUUID();
  const context = 'linkedin-key:' + keyId;
  const resync = !old || !!body.access_token || old.api_version !== body.api_version;
  let rules: RemoteLinkedInConversion[] | null = null;
  if (resync) {
    const token = body.access_token || await decrypt(old!.token_cipher, env.ENCRYPTION_KEY, old!.cipher_context);
    rules = await fetchLinkedInConversions(token, body.account_id, body.api_version);
  }
  const cipher = body.access_token ? await encrypt(body.access_token, env.ENCRYPTION_KEY, context) : old!.token_cipher;
  const statements = [old
    ? env.DB.prepare('UPDATE linkedin_keys SET name = ?, api_version = ?, token_cipher = ?, cipher_context = ?, active = ?, updated_at = ? WHERE id = ?')
      .bind(body.name, body.api_version, cipher, context, Number(body.active), now(), keyId)
    : env.DB.prepare('INSERT INTO linkedin_keys(id, name, account_id, api_version, token_cipher, cipher_context, active) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(keyId, body.name, body.account_id, body.api_version, cipher, context, Number(body.active))];
  if (rules) statements.push(...conversionStatements(env, keyId, rules));
  statements.push(env.DB.prepare('UPDATE connections SET api_version = ?, updated_at = ? WHERE linkedin_key_id = ?').bind(body.api_version, now(), keyId));
  await env.DB.batch(statements);
  await audit(env, user.id, old ? 'linkedin_key.updated' : 'linkedin_key.created', keyId);
  return json({ id: keyId, ...(rules ? { imported: rules.length } : {}) }, old ? 200 : 201);
}

async function saveLinkedInConnection(request: Request, env: AppEnv, user: SessionUser, id?: string) {
  const body = await parseBody(request, connectionSchema);
  const old = id ? await env.DB.prepare('SELECT * FROM connections WHERE id = ?').bind(id).first<ConnectionRecord>() : null;
  if (id && (!old || old.provider !== 'linkedin')) throw new HttpError(404, 'LinkedIn bağlantısı bulunamadı.');
  const key = await env.DB.prepare('SELECT * FROM linkedin_keys WHERE id = ?').bind(body.linkedin_key_id).first<KeyRecord>();
  if (!key || (body.active && !key.active)) throw new HttpError(422, 'Etkin bir LinkedIn anahtarı seçin.');
  if (old && (old.source_id !== body.source_id || old.dataset_id !== key.account_id))
    throw new HttpError(409, 'Kaynak ve reklam hesabı değiştirilemez. Yeni bağlantı oluşturun.');
  if (!(await env.DB.prepare('SELECT id FROM sources WHERE id = ?').bind(body.source_id).first())) throw new HttpError(404, 'Veri kaynağı bulunamadı.');
  if (!old && await env.DB.prepare("SELECT id FROM connections WHERE source_id = ? AND provider = 'linkedin'").bind(body.source_id).first())
    throw new HttpError(409, 'Bu sitenin LinkedIn bağlantısı zaten var. Mevcut bağlantıyı düzenleyin.');
  const rules = await env.DB.prepare('SELECT id, enabled FROM linkedin_conversions WHERE key_id = ?').bind(key.id).all<{ id: string; enabled: number }>();
  for (const mapping of body.mappings) {
    if (!rules.results.some(rule => rule.id === mapping.conversion_id && (!body.active || rule.enabled)))
      throw new HttpError(422, 'Bu anahtara ait etkin bir Direct API dönüşümü seçin. Gerekirse kuralları yenileyin.');
  }
  const connectionId = id || crypto.randomUUID();
  await env.DB.batch([
    old ? env.DB.prepare('UPDATE connections SET linkedin_key_id = ?, api_version = ?, active = ?, updated_at = ? WHERE id = ?')
      .bind(key.id, key.api_version, Number(body.active), now(), connectionId)
      : env.DB.prepare(`INSERT INTO connections(id, source_id, provider, dataset_id, api_version, token_cipher, linkedin_key_id, test_mode, active) VALUES (?, ?, 'linkedin', ?, ?, '', ?, 0, ?)`)
        .bind(connectionId, body.source_id, key.account_id, key.api_version, key.id, Number(body.active)),
    env.DB.prepare('DELETE FROM linkedin_mappings WHERE connection_id = ?').bind(connectionId),
    ...body.mappings.map(mapping => env.DB.prepare('INSERT INTO linkedin_mappings(connection_id, event_name, conversion_id) VALUES (?, ?, ?)').bind(connectionId, mapping.event_name, mapping.conversion_id)),
  ]);
  await audit(env, user.id, old ? 'linkedin_connection.updated' : 'linkedin_connection.created', connectionId);
  return json({ id: connectionId }, old ? 200 : 201);
}
