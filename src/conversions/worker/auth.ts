import { z } from 'zod';
import { loginSchema, passwordSchema } from '../shared/contracts';
import type { AppEnv, SessionUser } from './types';
import { passwordHash, randomToken, safeEqual, sha256, verifyPassword } from './crypto';
import { audit, checkOrigin, HttpError, json, now, parseBody, rateLimit } from './http';

const sessionCookie = (request: Request, token: string, age: number) => {
  const secure = new URL(request.url).protocol === 'https:';
  return `${secure ? '__Host-' : ''}omnidock_team_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`;
};
const cookieToken = (request: Request) => {
  const name = new URL(request.url).protocol === 'https:' ? '__Host-omnidock_team_session' : 'omnidock_team_session';
  return (
    request.headers
      .get('cookie')
      ?.split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith(name + '='))
      ?.slice(name.length + 1) || ''
  );
};
export async function getSession(request: Request, env: Pick<AppEnv, 'DB' | 'workspaceUser'>) {
  // This context is created only by the verified workspace session, never from public headers.
  if (env.workspaceUser) return env.workspaceUser;
  const token = cookieToken(request);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  return env.DB.prepare(
    `SELECT a.id, a.email, a.name, a.role, s.csrf, s.token_hash FROM sessions s
    JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.expires_at > ? AND a.active = 1`,
  )
    .bind(await sha256(token), now())
    .first<SessionUser>();
}
export async function requireAdmin(request: Request, env: AppEnv, write = false, owner = false) {
  const user = await getSession(request, env);
  if (!user) throw new HttpError(401, 'Lütfen yönetici hesabınızla giriş yapın.');
  if (write) {
    checkOrigin(request);
    if (!safeEqual(user.csrf, request.headers.get('x-csrf-token') || ''))
      throw new HttpError(403, 'Oturum doğrulaması başarısız. Sayfayı yenileyin.');
    if (user.role === 'viewer') throw new HttpError(403, 'Bu işlem için yönetici yetkisi gerekir.');
  }
  if (owner && user.role !== 'owner')
    throw new HttpError(403, 'Bu işlem yalnızca hesap sahibi tarafından yapılabilir.');
  return user;
}
async function signIn(request: Request, env: AppEnv, adminId: string) {
  const token = randomToken();
  await env.DB.prepare('INSERT INTO sessions(token_hash, admin_id, csrf, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), adminId, randomToken(), now() + 8 * 3600)
    .run();
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(request, token, 8 * 3600) });
}
export async function authRoute(request: Request, env: AppEnv, path: string) {
  if (request.method === 'GET' && path === '/api/auth/session') {
    const user = await getSession(request, env);
    const setup =
      String(env.INITIAL_SETUP_ENABLED) === 'true' &&
      !(await env.DB.prepare('SELECT id FROM admins LIMIT 1').first());
    return json({
      user: user ? { id: user.id, email: user.email, name: user.name, role: user.role } : null,
      csrf: user?.csrf || null,
      setup,
    });
  }
  if (path === '/api/auth/setup' && String(env.INITIAL_SETUP_ENABLED) !== 'true')
    throw new HttpError(404, 'Account registration is currently unavailable.');
  if (request.method !== 'POST') throw new HttpError(405, 'Desteklenmeyen istek yöntemi.');
  checkOrigin(request);
  if (path === '/api/auth/setup' || path === '/api/auth/login') {
    await rateLimit(
      env,
      'auth:' + (await sha256(request.headers.get('cf-connecting-ip') || 'local')),
      20,
      900,
    );
  }
  if (path === '/api/auth/setup') {
    if (await env.DB.prepare('SELECT id FROM admins LIMIT 1').first())
      throw new HttpError(409, 'İlk kurulum zaten tamamlanmış.');
    const body = await parseBody(
      request,
      z
        .object({
          email: z.string().email().max(254),
          name: z.string().trim().min(2).max(100),
          password: passwordSchema,
          bootstrap_token: z.string().min(1).max(256),
        })
        .strict(),
    );
    if (
      !env.BOOTSTRAP_TOKEN ||
      env.BOOTSTRAP_TOKEN.length < 32 ||
      !safeEqual(body.bootstrap_token, env.BOOTSTRAP_TOKEN)
    )
      throw new HttpError(403, 'Kurulum anahtarı geçersiz.');
    if (!/^[a-f0-9]{64}$/i.test(env.ENCRYPTION_KEY || ''))
      throw new HttpError(503, 'Sunucu şifreleme anahtarı yapılandırılmalı.');
    const id = crypto.randomUUID();
    const result = await env.DB.prepare(
      "INSERT OR IGNORE INTO admins(id, email, name, password_hash, role) VALUES (?, ?, ?, ?, 'owner')",
    )
      .bind(id, body.email.toLowerCase(), body.name, await passwordHash(body.password))
      .run();
    if (!result.meta.changes) throw new HttpError(409, 'İlk kurulum zaten tamamlanmış.');
    await audit(env, id, 'account.setup', id);
    return signIn(request, env, id);
  }
  if (path === '/api/auth/login') {
    const body = await parseBody(request, loginSchema);
    await rateLimit(env, 'login:' + (await sha256(body.email.toLowerCase())), 10, 900);
    const admin = await env.DB.prepare('SELECT id, password_hash FROM admins WHERE email = ? AND active = 1')
      .bind(body.email.toLowerCase())
      .first<{ id: string; password_hash: string }>();
    const hash =
      admin?.password_hash ||
      'pbkdf2:100000:0000000000000000000000000000000000000000000000000000000000000000:0000000000000000000000000000000000000000000000000000000000000000';
    if (!(await verifyPassword(body.password, hash)) || !admin)
      throw new HttpError(401, 'Email or password is incorrect.');
    await audit(env, admin.id, 'auth.login');
    return signIn(request, env, admin.id);
  }
  if (path === '/api/auth/logout') {
    const user = await getSession(request, env);
    if (user) {
      if (!safeEqual(user.csrf, request.headers.get('x-csrf-token') || ''))
        throw new HttpError(403, 'Oturum doğrulaması başarısız.');
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(user.token_hash).run();
    }
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(request, '', 0) });
  }
  if (path === '/api/auth/password') {
    const user = await requireAdmin(request, env);
    if (!safeEqual(user.csrf, request.headers.get('x-csrf-token') || ''))
      throw new HttpError(403, 'Oturum doğrulaması başarısız.');
    await rateLimit(env, 'password:' + user.id, 6, 900);
    const body = await parseBody(
      request,
      z.object({ current_password: z.string().max(128), password: passwordSchema }).strict(),
    );
    const admin = await env.DB.prepare('SELECT password_hash FROM admins WHERE id = ?')
      .bind(user.id)
      .first<{ password_hash: string }>();
    if (!admin || !(await verifyPassword(body.current_password, admin.password_hash)))
      throw new HttpError(400, 'Mevcut parola hatalı.');
    await env.DB.batch([
      env.DB.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').bind(
        await passwordHash(body.password),
        user.id,
      ),
      env.DB.prepare('DELETE FROM sessions WHERE admin_id = ?').bind(user.id),
    ]);
    await audit(env, user.id, 'auth.password_changed');
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(request, '', 0) });
  }
  throw new HttpError(404, 'Bu adres bulunamadı.');
}
