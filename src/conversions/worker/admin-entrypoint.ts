import { WorkerEntrypoint } from 'cloudflare:workers';
import { adminRoute } from './admin';
import { sha256 } from './crypto';
import { HttpError, json, secureResponse } from './http';
import { conversionEnv } from './workspace';
import type { RuntimeEnv } from '../../worker/http';
import type { SessionUser } from './types';

/** Trusted service bindings only. Public HTTP headers never create this identity. */
export class WorkspaceAdmin extends WorkerEntrypoint<RuntimeEnv> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url), env = conversionEnv(this.env);
    const actor = request.headers.get(env.WORKSPACE_ACTOR_HEADER || 'x-workspace-admin-id') || '';
    if (!actor || actor.length > 128) return json({ error: 'Verified workspace identity required.' }, 403);
    const prefix = env.WORKSPACE_BRIDGE_PREFIX || '/workspace-bridge';
    try {
      let response: Response;
      if (url.pathname === '/' || url.pathname === '/favicon.svg' || url.pathname.startsWith('/assets/')) {
        if (!['GET','HEAD'].includes(request.method)) throw new HttpError(405, 'Method not allowed.');
        const target = new URL(url); target.pathname = url.pathname === '/' ? '/index.html' : url.pathname === '/favicon.svg' ? '/omnidock-mark.svg' : url.pathname;
        response = await env.ASSETS.fetch(new Request(target, { method: request.method }));
        if (url.pathname === '/' && request.method === 'GET' && response.ok) {
          const base = prefix;
          response = new HTMLRewriter().on('head', { element(element) { element.append(`<meta name="omnidock-bridge" content="${base.replace(/["&<>]/g,'')}">`, { html: true }); } }).on('script[src]', { element(element) { const src=element.getAttribute('src'); if(src?.startsWith('/assets/'))element.setAttribute('src',base+src); } }).on('link[href]', { element(element) { const href=element.getAttribute('href');if(href?.startsWith('/assets/')||href==='/omnidock-mark.svg')element.setAttribute('href',base+(href==='/omnidock-mark.svg'?'/favicon.svg':href)); } }).transform(response);
        }
      } else {
        const identity = await sha256('omnidock:workspace:' + actor);
        const id = `${identity.slice(0,8)}-${identity.slice(8,12)}-4${identity.slice(13,16)}-8${identity.slice(17,20)}-${identity.slice(20,32)}`;
        const email = identity.slice(0,32) + '@workspace.invalid';
        await env.DB.prepare("INSERT OR IGNORE INTO admins(id,email,name,password_hash,role) VALUES (?,?,?,'service-binding','admin')").bind(id,email,'Workspace administrator').run();
        const account = await env.DB.prepare(
          'SELECT id, email, name, role FROM admins WHERE id = ? AND active = 1'
        ).bind(id).first<Pick<SessionUser, 'id' | 'email' | 'name' | 'role'>>();
        if (!account) throw new HttpError(403, 'Workspace administrator is disabled.');
        const user: SessionUser = { ...account, csrf:await sha256('omnidock:csrf:'+actor), token_hash:'' };
        if (url.pathname === '/api/auth/session' && request.method === 'GET') response = json({user,csrf:user.csrf,setup:false});
        else if (url.pathname.startsWith('/api/admin/')) response = await adminRoute(request,{...env,workspaceUser:user},url);
        else throw new HttpError(404, 'Not found.');
      }
      const result=secureResponse(response,request);result.headers.delete('set-cookie');result.headers.set('cache-control','private, no-store');result.headers.set('x-frame-options','SAMEORIGIN');result.headers.set('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");return result;
    } catch (error) { return json({error:error instanceof HttpError?error.message:'Workspace unavailable.'},error instanceof HttpError?error.status:500); }
  }
}
// Compatibility name for existing service bindings. No separate Worker is deployed.
export class CondockAdmin extends WorkspaceAdmin {}
