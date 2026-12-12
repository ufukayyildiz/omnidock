import { ZodError } from 'zod';
import { requireAdmin } from '../../worker/auth';
import { ApiError, type RuntimeEnv } from '../../worker/http';
import { adminRoute } from './admin';
import { authRoute, getSession } from './auth';
import { sha256 } from './crypto';
import { eventStatus, ingest } from './events';
import { HttpError, json, secureResponse } from './http';
import type { AppEnv, SessionUser } from './types';

export function conversionEnv(env: RuntimeEnv): AppEnv {
  return { ...env, APP_NAME: 'OmniDock', META_API_VERSION: env.META_API_VERSION || 'v26.0',
    RETENTION_DAYS: env.RETENTION_DAYS || '30', INITIAL_SETUP_ENABLED: 'false', ENCRYPTION_KEY: env.ENCRYPTION_KEY || '' };
}

async function workspaceSession(request: Request, env: AppEnv): Promise<SessionUser> {
  const member = await getSession(request, env);
  if (member) return member;
  try { await requireAdmin(request, env); }
  catch (error) {
    if (error instanceof ApiError && error.status === 409) throw new HttpError(401, 'Sign in to OmniDock first.');
    throw error;
  }
  // Derived from a verified HttpOnly session, never from caller-supplied identity headers.
  const cookie = request.headers.get('cookie') || '';
  const credential = request.headers.get('authorization') || request.headers.get('x-admin-password') || '';
  const csrf = await sha256('omnidock:conversions:' + cookie + ':' + credential);
  const owner = await env.DB.prepare('SELECT admin_name, admin_email FROM admin_auth WHERE id = ?')
    .bind('primary').first<{ admin_name: string | null; admin_email: string | null }>();
  await env.DB.prepare(`INSERT INTO admins(id,email,name,password_hash,role) VALUES (?,?,?,'workspace-session','owner')
    ON CONFLICT(id) DO UPDATE SET email=excluded.email,name=excluded.name`)
    .bind('workspace-owner', owner?.admin_email || 'owner@omnidock.invalid', owner?.admin_name || 'Workspace owner').run();
  return { id: 'workspace-owner', email: owner?.admin_email || 'owner@omnidock.invalid',
    name: owner?.admin_name || 'Workspace owner', role: 'owner', csrf, token_hash: '' };
}

export async function conversionRequest(request: Request, runtime: RuntimeEnv): Promise<Response> {
  const env = conversionEnv(runtime), url = new URL(request.url), requestId = crypto.randomUUID();
  try {
    let response: Response;
    if (url.pathname === '/api/v1/events' && request.method === 'POST') {
      if (!env.DELIVERY_QUEUE || !/^[a-f0-9]{64}$/i.test(env.ENCRYPTION_KEY))
        throw new HttpError(503, 'Configure DELIVERY_QUEUE and ENCRYPTION_KEY before sending events.');
      response = await ingest(request, env);
    } else if (/^\/api\/v1\/events\/[^/]+$/.test(url.pathname) && request.method === 'GET') {
      response = await eventStatus(request, env, url.pathname.split('/')[4]);
    } else if (url.pathname.startsWith('/api/conversions/')) {
      const path = url.pathname.replace('/api/conversions/', '/api/');
      if (path === '/api/auth/login' || path === '/api/auth/logout' || path === '/api/auth/password') {
        response = await authRoute(request, env, path);
      } else {
        const user = await workspaceSession(request, env);
        if (path === '/api/auth/session' && request.method === 'GET') {
          response = json({ user: { id: user.id, email: user.email, name: user.name, role: user.role }, csrf: user.csrf, setup: false });
        } else if (path.startsWith('/api/admin/')) {
          const target = new URL(url); target.pathname = path;
          response = await adminRoute(request, { ...env, workspaceUser: user }, target);
        } else throw new HttpError(404, 'API address not found.');
      }
    } else throw new HttpError(404, 'API address not found.');
    const result = secureResponse(response, request); result.headers.set('X-Request-ID', requestId); return result;
  } catch (error) {
    const status = error instanceof HttpError || error instanceof ApiError ? error.status : error instanceof ZodError ? 422 : 500;
    if (status === 500) console.error(JSON.stringify({ event: 'conversions.request_failed', requestId, type: error instanceof Error ? error.name : 'Unknown' }));
    const result = secureResponse(json({ code: error instanceof HttpError || error instanceof ApiError ? error.code : 'REQUEST_FAILED', error: error instanceof HttpError || error instanceof ApiError ? error.message : error instanceof ZodError ? error.issues.map(i => i.message).join(' · ') : 'Conversions unavailable. Apply the OmniDock D1 migrations and check Worker configuration.', request_id: requestId }, status), request);
    if (status === 429) result.headers.set('Retry-After', '60'); return result;
  }
}
