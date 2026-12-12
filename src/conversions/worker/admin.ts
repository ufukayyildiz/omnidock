import { z } from 'zod';
import {
  passwordSchema,
  providers,
  sourceSchema,
  type EventRow,
  type Source,
} from '../shared/contracts';
import { requireAdmin } from './auth';
import { passwordHash, randomToken, safeEqual, sha256 } from './crypto';
import { columnPreferencesSchema, eventColumnIds } from '../shared/visit';
import { metaAssetsRoute, saveMetaConnection } from './meta-assets';
import { linkedinAssetsRoute } from './linkedin-assets';
import { googleAssetsRoute } from './google-assets';
import { ingest, replay } from './events';
import { audit, checkOrigin, HttpError, json, now, parseBody, rateLimit } from './http';
import type { AppEnv, ConnectionRecord } from './types';

const connectionColumns =
  `c.id, c.source_id, c.provider, c.dataset_id, c.api_version, c.test_mode, c.test_event_code, c.active, c.created_at, c.updated_at, s.name AS source_name,
  c.meta_key_id, c.linkedin_key_id, c.google_key_id, coalesce(k.name, lk.name, gk.name) AS key_name, coalesce(k.active, lk.active, gk.active) AS key_active, p.name AS pixel_name,
  (SELECT max(e.created_at) FROM events e WHERE e.connection_id = c.id AND e.test_mode = 0) AS last_live_event`;
const eventColumns =
  'e.id, e.source_id, e.connection_id, e.provider, e.dataset_id, e.event_name, e.event_id, e.event_time, e.test_mode, e.status, e.attempts, e.next_attempt_at, e.error_code, e.error_message, e.trace_id, e.match_fields, e.value, e.currency, e.created_at, e.delivered_at, e.event_source_url, e.delivery_mode, e.google_request_id, e.google_transaction_id, s.name AS source_name, e.page_domain, v.country, v.page_depth, v.referrer, v.duration_ms, v.is_returning AS "returning"';
const eventFrom = 'events e JOIN sources s ON s.id=e.source_id LEFT JOIN visit_pages v ON v.source_id=e.source_id AND v.page_id=e.visit_page_id AND v.page_url=e.event_source_url';

export async function adminRoute(request: Request, env: AppEnv, url: URL) {
  const path = url.pathname.slice('/api/admin/'.length);
  const method = request.method;
  const write = !['GET', 'HEAD'].includes(method);
  const ownPreferences = path === 'preferences/events';
  const user = await requireAdmin(request, env, write && !ownPreferences, path.startsWith('users') && write);
  if (write) await rateLimit(env, 'admin:' + user.id, 120, 60);
  if (ownPreferences) {
    if (method === 'GET') {
      const row = await env.DB.prepare('SELECT event_columns FROM admin_preferences WHERE admin_id=?').bind(user.id).first<{ event_columns: string }>();
      return json({ columns: row ? JSON.parse(row.event_columns) : eventColumnIds });
    }
    if (method === 'PUT') {
      checkOrigin(request);
      if (!safeEqual(user.csrf, request.headers.get('x-csrf-token') || '')) throw new HttpError(403, 'Oturum doğrulaması başarısız.');
      const body = await parseBody(request, columnPreferencesSchema);
      await env.DB.prepare('INSERT INTO admin_preferences(admin_id,event_columns) VALUES (?,?) ON CONFLICT(admin_id) DO UPDATE SET event_columns=excluded.event_columns').bind(user.id, JSON.stringify(body.columns)).run();
      return json(body);
    }
    throw new HttpError(405, 'Yöntem desteklenmiyor.');
  }
  if (path.startsWith('meta/')) return metaAssetsRoute(request, env, path, user);
  if (path.startsWith('linkedin/')) return linkedinAssetsRoute(request, env, path, user);
  if (path.startsWith('google/')) return googleAssetsRoute(request, env, path, user);

  if (method === 'GET' && path === 'overview') {
    // Seven UTC calendar days, matching the dashboard's daily buckets.
    const since = Math.floor(now() / 86400) * 86400 - 6 * 86400;
    const [counts, sourceCount, connectionCount, daily, recent, fields] = await Promise.all([
      env.DB.prepare(
        `SELECT count(*) AS total, coalesce(sum(status = 'delivered'), 0) AS delivered,
        coalesce(sum(status IN ('pending','processing','retry')), 0) AS pending, coalesce(sum(status = 'failed'), 0) AS failed,
        coalesce(sum(test_mode = 1), 0) AS test,
        coalesce(sum(test_mode = 1 AND status = 'delivered'), 0) AS test_delivered FROM events WHERE created_at >= ?`,
      )
        .bind(since)
        .first(),
      env.DB.prepare('SELECT count(*) AS n FROM sources WHERE active = 1').first<{ n: number }>(),
      env.DB.prepare("SELECT count(*) AS n, coalesce(sum(provider = 'meta'), 0) AS meta, coalesce(sum(provider = 'linkedin'), 0) AS linkedin, coalesce(sum(provider = 'google'), 0) AS google FROM connections WHERE active = 1").first<{ n: number; meta: number; linkedin: number; google: number }>(),
      env.DB.prepare(
        `SELECT date(created_at, 'unixepoch') AS day, count(*) AS total, sum(status = 'delivered') AS delivered FROM events WHERE created_at >= ? GROUP BY day ORDER BY day`,
      )
        .bind(since)
        .all(),
      env.DB.prepare(
        `SELECT ${eventColumns} FROM ${eventFrom} ORDER BY e.created_at DESC, e.id DESC LIMIT 6`,
      ).all(),
      env.DB.prepare(
        'SELECT j.value AS field, count(*) AS count FROM events e, json_each(e.match_fields) j WHERE e.created_at >= ? GROUP BY j.value',
      )
        .bind(since)
        .all(),
    ]);
    return json({
      ...counts,
      sources: sourceCount?.n || 0,
      connections: connectionCount?.n || 0,
      meta_connections: connectionCount?.meta || 0,
      linkedin_connections: connectionCount?.linkedin || 0,
      google_connections: connectionCount?.google || 0,
      daily: daily.results,
      recent: recent.results,
      match: fields.results,
    });
  }
  if (path === 'sources' && method === 'GET')
    return json((await env.DB.prepare('SELECT * FROM sources ORDER BY created_at DESC').all()).results);
  if (path === 'sources' && method === 'POST') {
    const body = await parseBody(request, sourceSchema),
      id = crypto.randomUUID();
    const website = new URL(body.website_url).origin;
    await env.DB.prepare('INSERT INTO sources(id, name, website_url, active) VALUES (?, ?, ?, ?)')
      .bind(id, body.name, website, Number(body.active))
      .run();
    await audit(env, user.id, 'source.created', id);
    return json({ id }, 201);
  }
  if (/^sources\/[^/]+$/.test(path) && method === 'PATCH') {
    const id = path.split('/')[1],
      body = await parseBody(request, sourceSchema);
    const result = await env.DB.prepare(
      'UPDATE sources SET name = ?, website_url = ?, active = ? WHERE id = ?',
    )
      .bind(body.name, new URL(body.website_url).origin, Number(body.active), id)
      .run();
    if (!result.meta.changes) throw new HttpError(404, 'Veri kaynağı bulunamadı.');
    await audit(env, user.id, 'source.updated', id);
    return json({ ok: true });
  }
  if (path === 'connections' && method === 'GET') {
    const [connections, mappings, googleMappings] = await Promise.all([
      env.DB.prepare(`SELECT ${connectionColumns} FROM connections c JOIN sources s ON s.id = c.source_id LEFT JOIN meta_keys k ON k.id = c.meta_key_id LEFT JOIN linkedin_keys lk ON lk.id = c.linkedin_key_id LEFT JOIN google_keys gk ON gk.id=c.google_key_id LEFT JOIN meta_pixels p ON p.id = c.dataset_id AND c.provider = 'meta' ORDER BY c.created_at DESC`).all<ConnectionRecord>(),
      env.DB.prepare('SELECT connection_id, event_name, conversion_id FROM linkedin_mappings').all<{ connection_id: string; event_name: string; conversion_id: string }>(),
      env.DB.prepare('SELECT connection_id, event_name, conversion_id, mode FROM google_mappings').all(),
    ]);
    return json(connections.results.map(connection => ({ ...connection, ...(connection.provider === 'linkedin' ? {
      mappings: mappings.results.filter(mapping => mapping.connection_id === connection.id).map(({ event_name, conversion_id }) => ({ event_name, conversion_id })),
    } : {}), ...(connection.provider === 'google' ? { google_mappings: googleMappings.results.filter(mapping => mapping.connection_id === connection.id).map(({ connection_id: _, ...mapping }) => mapping) } : {}) })));
  }
  if (path === 'connections' && method === 'POST') return saveMetaConnection(request, env, user);
  if (/^connections\/[^/]+$/.test(path) && method === 'PATCH')
    return saveMetaConnection(request, env, user, path.split('/')[1]);
  if (path === 'keys' && method === 'GET')
    return json(
      (
        await env.DB.prepare(
          `SELECT k.id, k.source_id, k.name, k.prefix, k.created_at, k.expires_at, k.revoked_at, k.last_used_at, s.name AS source_name FROM api_keys k JOIN sources s ON s.id = k.source_id ORDER BY k.created_at DESC`,
        ).all()
      ).results,
    );
  if (path === 'keys' && method === 'POST') {
    const body = await parseBody(
      request,
      z
        .object({
          source_id: z.string().uuid(),
          name: z.string().trim().min(2).max(100),
          expires_days: z.number().int().min(1).max(365).default(90),
        })
        .strict(),
    );
    if (
      !(await env.DB.prepare('SELECT id FROM sources WHERE id = ? AND active = 1')
        .bind(body.source_id)
        .first())
    )
      throw new HttpError(404, 'Etkin veri kaynağı bulunamadı.');
    const token = 'cdk_' + randomToken(),
      id = crypto.randomUUID();
    await env.DB.prepare(
      'INSERT INTO api_keys(id, source_id, name, key_hash, prefix, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
      .bind(
        id,
        body.source_id,
        body.name,
        await sha256(token),
        token.slice(0, 12),
        now() + body.expires_days * 86400,
      )
      .run();
    await audit(env, user.id, 'api_key.created', id);
    return json({ id, token }, 201);
  }
  if (/^keys\/[^/]+$/.test(path) && method === 'DELETE') {
    const id = path.split('/')[1];
    await env.DB.prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
      .bind(now(), id)
      .run();
    await audit(env, user.id, 'api_key.revoked', id);
    return json({ ok: true });
  }
  if (path === 'event-domains' && method === 'GET') {
    return json((await env.DB.prepare('SELECT DISTINCT page_domain FROM events WHERE page_domain IS NOT NULL ORDER BY page_domain').all<{ page_domain: string }>()).results.map(row => row.page_domain));
  }
  if (path === 'events' && method === 'GET') {
    const filters = ['1 = 1'],
      args: (string | number)[] = [];
    for (const [param, column] of [
      ['status', 'e.status'],
      ['source', 'e.source_id'],
      ['provider', 'e.provider'],
      ['domain', 'e.page_domain'],
      ['mode', 'e.test_mode'],
    ] as const) {
      const value = url.searchParams.get(param);
      if (value && value !== 'all') {
        filters.push(`${column} = ?`);
        args.push(param === 'mode' ? Number(value === 'test') : value);
      }
    }
    const search = url.searchParams.get('q')?.trim().slice(0, 100);
    if (search) {
      filters.push('(e.event_id LIKE ? OR e.event_name LIKE ? OR e.event_source_url LIKE ?)');
      args.push('%' + search + '%', '%' + search + '%', '%' + search + '%');
    }
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(10000)
      .parse(url.searchParams.get('page') || '1');
    const where = filters.join(' AND ');
    const [items, total] = await Promise.all([
      env.DB.prepare(
        `SELECT ${eventColumns} FROM ${eventFrom} WHERE ${where} ORDER BY e.created_at DESC, e.id DESC LIMIT 25 OFFSET ?`,
      )
        .bind(...args, (page - 1) * 25)
        .all<EventRow>(),
      env.DB.prepare(`SELECT count(*) AS total FROM events e WHERE ${where}`)
        .bind(...args)
        .first<{ total: number }>(),
    ]);
    return json({ items: items.results, total: total?.total || 0, page });
  }
  if (/^events\/[^/]+$/.test(path) && method === 'GET') {
    const id = path.split('/')[1];
    const event = await env.DB.prepare(
      `SELECT ${eventColumns} FROM ${eventFrom} WHERE e.id = ?`,
    )
      .bind(id)
      .first();
    if (!event) throw new HttpError(404, 'Olay bulunamadı.');
    const attempts = await env.DB.prepare(
      'SELECT * FROM delivery_attempts WHERE event_row_id = ? ORDER BY created_at DESC LIMIT 100',
    )
      .bind(id)
      .all();
    return json({ event, attempts: attempts.results });
  }
  if (/^events\/[^/]+\/retry$/.test(path) && method === 'POST') {
    const id = path.split('/')[1];
    await replay(env, id);
    await audit(env, user.id, 'event.replayed', id);
    return json({ ok: true }, 202);
  }
  if (/^test\/[^/]+$/.test(path) && method === 'POST') {
    const sourceId = path.split('/')[1];
    const result = await ingest(request, env, sourceId, true);
    await audit(env, user.id, 'event.test_requested', sourceId);
    return result;
  }
  if (path === 'audit' && method === 'GET')
    return json(
      (
        await env.DB.prepare(
          'SELECT l.*, coalesce(a.name, l.actor) AS actor FROM conversion_audit_log l LEFT JOIN admins a ON a.id = l.actor ORDER BY l.created_at DESC, l.id DESC LIMIT 100',
        ).all()
      ).results,
    );
  if (path === 'users' && method === 'GET') {
    if (user.role !== 'owner')
      throw new HttpError(403, 'Kullanıcı yönetimi yalnızca hesap sahibine açıktır.');
    return json(
      (
        await env.DB.prepare(
          'SELECT id, email, name, role, active, created_at FROM admins ORDER BY created_at',
        ).all()
      ).results,
    );
  }
  if (path === 'users' && method === 'POST') {
    const body = await parseBody(
      request,
      z
        .object({
          email: z.string().trim().email().max(254),
          name: z.string().trim().min(2).max(100),
          role: z.enum(['admin', 'viewer']),
          password: passwordSchema,
        })
        .strict(),
    );
    const id = crypto.randomUUID();
    const result = await env.DB.prepare(
      'INSERT OR IGNORE INTO admins(id, email, name, role, password_hash) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(id, body.email.toLowerCase(), body.name, body.role, await passwordHash(body.password))
      .run();
    if (!result.meta.changes) throw new HttpError(409, 'Bu e-posta zaten kayıtlı.');
    await audit(env, user.id, 'user.created', id);
    return json({ id }, 201);
  }
  if (/^users\/[^/]+$/.test(path) && method === 'PATCH') {
    const id = path.split('/')[1],
      body = await parseBody(
        request,
        z.object({ active: z.boolean(), role: z.enum(['admin', 'viewer']) }).strict(),
      );
    const result = await env.DB.batch([
      env.DB.prepare("UPDATE admins SET active = ?, role = ? WHERE id = ? AND role != 'owner'").bind(
        Number(body.active),
        body.role,
        id,
      ),
      env.DB.prepare(
        "DELETE FROM sessions WHERE admin_id IN (SELECT id FROM admins WHERE id = ? AND role != 'owner')",
      ).bind(id),
    ]);
    if (!result[0].meta.changes)
      throw new HttpError(409, 'Hesap sahibi değiştirilemez veya kullanıcı bulunamadı.');
    await audit(env, user.id, 'user.updated', id);
    return json({ ok: true });
  }
  if (path === 'system' && method === 'GET') {
    await env.DB.prepare('SELECT 1').first();
    return json({
      app: env.APP_NAME,
      version: '0.1.0',
      database: 'ok',
      providers,
      api_version: env.META_API_VERSION,
      retention_days: Number(env.RETENTION_DAYS),
      encryption_configured: /^[a-f0-9]{64}$/i.test(env.ENCRYPTION_KEY || ''),
      queue_configured: !!env.DELIVERY_QUEUE,
      server_time: now(),
    });
  }
  throw new HttpError(404, 'Bu işlem bulunamadı.');
}
