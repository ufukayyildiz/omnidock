import { z } from 'zod';
import { connectionSchema } from '../shared/contracts';
import { encrypt } from './crypto';
import { audit, HttpError, json, now, parseBody } from './http';
import type { AppEnv, ConnectionRecord, SessionUser } from './types';

const name = z.string().trim().min(1).max(100);
const token = z.string().trim().min(20).max(4096);
const keySchema = z.object({ name, access_token: token.optional(), active: z.boolean().default(true) }).strict();
const pixelSchema = z.object({ id: z.string().regex(/^\d{5,30}$/), name }).strict();

export async function metaAssetsRoute(request: Request, env: AppEnv, path: string, user: SessionUser) {
  const parts = path.split('/');
  const kind = parts[1], id = parts[2];
  if (!['keys', 'pixels'].includes(kind) || parts.length > 3) throw new HttpError(404, 'Meta ayarı bulunamadı.');
  if (request.method === 'GET' && !id) {
    const sql = kind === 'keys'
      ? `SELECT k.id, k.name, k.active, k.created_at, k.updated_at, (SELECT count(*) FROM connections c WHERE c.meta_key_id = k.id) AS connections FROM meta_keys k ORDER BY k.created_at DESC, k.id`
      : `SELECT p.*, (SELECT count(*) FROM connections c WHERE c.dataset_id = p.id AND c.provider = 'meta') AS connections FROM meta_pixels p ORDER BY p.created_at DESC, p.id`;
    return json((await env.DB.prepare(sql).all()).results);
  }
  if (request.method !== (id ? 'PATCH' : 'POST')) throw new HttpError(405, 'Yöntem desteklenmiyor.');
  if (kind === 'keys') {
    const body = await parseBody(request, keySchema);
    if (!id && !body.access_token) throw new HttpError(422, 'Meta erişim token’ı gereklidir.');
    const keyId = id || crypto.randomUUID();
    if (id) {
      const current = await env.DB.prepare('SELECT id FROM meta_keys WHERE id = ?').bind(id).first();
      if (!current) throw new HttpError(404, 'Anahtar bulunamadı.');
      const statements = [env.DB.prepare('UPDATE meta_keys SET name = ?, active = ?, updated_at = ? WHERE id = ?')
        .bind(body.name, Number(body.active), now(), id)];
      if (body.access_token) statements.push(env.DB.prepare('UPDATE meta_keys SET token_cipher = ?, cipher_context = ? WHERE id = ?')
        .bind(await encrypt(body.access_token, env.ENCRYPTION_KEY, 'meta-key:' + id), 'meta-key:' + id, id));
      await env.DB.batch(statements);
    } else {
      await env.DB.prepare('INSERT INTO meta_keys(id, name, token_cipher, cipher_context, active) VALUES (?, ?, ?, ?, ?)')
        .bind(keyId, body.name, await encrypt(body.access_token!, env.ENCRYPTION_KEY, 'meta-key:' + keyId), 'meta-key:' + keyId, Number(body.active)).run();
    }
    await audit(env, user.id, id ? 'meta_key.updated' : 'meta_key.created', keyId);
    return json({ id: keyId }, id ? 200 : 201);
  }
  const body = await parseBody(request, pixelSchema);
  if (id && id !== body.id) throw new HttpError(409, 'Pixel ID değiştirilemez. Yeni bir Pixel kaydedin.');
  const result = id
    ? await env.DB.prepare('UPDATE meta_pixels SET name = ?, updated_at = ? WHERE id = ?').bind(body.name, now(), id).run()
    : await env.DB.prepare('INSERT OR IGNORE INTO meta_pixels(id, name) VALUES (?, ?)').bind(body.id, body.name).run();
  if (!result.meta.changes) throw new HttpError(id ? 404 : 409, id ? 'Pixel bulunamadı.' : 'Bu Pixel zaten kayıtlı.');
  await audit(env, user.id, id ? 'meta_pixel.updated' : 'meta_pixel.created', body.id);
  return json({ id: body.id }, id ? 200 : 201);
}

export async function saveMetaConnection(request: Request, env: AppEnv, user: SessionUser, id?: string) {
  const body = await parseBody(request, connectionSchema);
  const old = id ? await env.DB.prepare('SELECT * FROM connections WHERE id = ?').bind(id).first<ConnectionRecord>() : null;
  if (id && !old) throw new HttpError(404, 'Bağlantı bulunamadı.');
  if (old && old.provider !== 'meta') throw new HttpError(409, 'Bu bağlantı Meta platformuna ait değil.');
  if (old && (old.source_id !== body.source_id || old.dataset_id !== body.dataset_id))
    throw new HttpError(409, 'Kaynak ve Pixel değiştirilemez. Yeni bir bağlantı oluşturun.');
  let sourceId = body.source_id;
  const statements: D1PreparedStatement[] = [];
  if (body.source) {
    const origin = new URL(body.source.website_url).origin;
    const matches = await env.DB.prepare('SELECT id FROM sources WHERE website_url = ?').bind(origin).all<{ id: string }>();
    if (matches.results.length > 1) throw new HttpError(409, 'Bu site için birden fazla kaynak var; listeden seçin.');
    sourceId = matches.results[0]?.id;
    if (!sourceId) {
      sourceId = crypto.randomUUID();
      statements.push(env.DB.prepare('INSERT INTO sources(id, name, website_url, active) VALUES (?, ?, ?, ?)')
        .bind(sourceId, body.source.name, origin, Number(body.source.active)));
    }
  } else if (!(await env.DB.prepare('SELECT id FROM sources WHERE id = ?').bind(sourceId!).first())) {
    throw new HttpError(404, 'Veri kaynağı bulunamadı.');
  }
  if (!id && await env.DB.prepare("SELECT id FROM connections WHERE source_id = ? AND provider = 'meta'").bind(sourceId!).first())
    throw new HttpError(409, 'Bu site için Meta bağlantısı zaten var. Mevcut bağlantıyı düzenleyin.');
  let keyId = body.meta_key_id || old?.meta_key_id;
  if (body.access_token) {
    keyId = crypto.randomUUID();
    statements.push(env.DB.prepare('INSERT INTO meta_keys(id, name, token_cipher, cipher_context) VALUES (?, ?, ?, ?)')
      .bind(keyId, body.key_name || 'Meta anahtarı', await encrypt(body.access_token, env.ENCRYPTION_KEY, 'meta-key:' + keyId), 'meta-key:' + keyId));
  } else if (!keyId || !(await env.DB.prepare('SELECT id FROM meta_keys WHERE id = ? AND active = 1').bind(keyId).first())) {
    throw new HttpError(422, 'Etkin bir Meta anahtarı seçin veya yeni token girin.');
  }
  // Inline manual entry is saved to the same library, in the connection transaction.
  statements.push(env.DB.prepare('INSERT OR IGNORE INTO meta_pixels(id, name) VALUES (?, ?)')
    .bind(body.dataset_id, body.pixel_name || 'Pixel ' + body.dataset_id));
  const connectionId = id || crypto.randomUUID();
  statements.push(old
    ? env.DB.prepare('UPDATE connections SET api_version = ?, meta_key_id = ?, token_cipher = ?, test_mode = ?, test_event_code = ?, active = ?, updated_at = ? WHERE id = ?')
      .bind(body.api_version, keyId!, '', Number(body.test_mode), body.test_event_code || null, Number(body.active), now(), connectionId)
    : env.DB.prepare('INSERT INTO connections(id, source_id, provider, dataset_id, api_version, token_cipher, meta_key_id, test_mode, test_event_code, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(connectionId, sourceId!, body.provider, body.dataset_id, body.api_version, '', keyId!, Number(body.test_mode), body.test_event_code || null, Number(body.active)));
  await env.DB.batch(statements);
  await audit(env, user.id, old ? 'connection.updated' : 'connection.created', connectionId);
  return json({ id: connectionId }, old ? 200 : 201);
}
