import { z } from 'zod';
import { visitSchema } from '../shared/visit';
import { visitStatement } from './visits';
import { audienceCss, audienceScript } from './audience-browser';
import { sha256 } from './crypto';
import { ingest } from './events';
import { HttpError, json, readJson, rateLimit } from './http';
import type { AppEnv } from './types';

const excluded = /^(?:\/(?:en|fr|de|it|nl|es|pt|ru|ar|az|el|bg|ro|fa))?\/(?:api|admin|yonetim|members|private-admin|client-management|client-portal|admin-login|email|cevap-bildirimi|bildirim-tercihi|notification-preferences|user|u|dashboard|profile|settings|verify-email|reset-password|_private|_ai)(?:\/|$)/;
const schema = z.object({
  event_name: z.literal('PageView'), event_id: z.string().uuid(), event_time: z.number().int(),
  consent: z.literal(true), path: z.string().max(500).regex(/^\/(?:[\p{L}\p{N}_/-]|%[a-f0-9]{2})*$/iu),
  visitor: z.string().uuid(), fbp: z.string().regex(/^fb\.\d+\.\d{13}\.\d+$/),
  fbc: z.string().regex(/^fb\.\d+\.\d{13}\.[a-zA-Z0-9_-]{1,500}$/).optional(),
  kind: z.literal('visit').optional(),
  visit: visitSchema.omit({ country: true }).optional(),
}).strict();

// Only the named Service Binding entrypoint calls this. The public OmniDock
// fetch handler does not expose it; site Workers fix the upstream host themselves.
export async function audienceRequest(request: Request, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  const rows = await env.DB.prepare(`SELECT s.id,c.dataset_id FROM sources s JOIN connections c ON c.source_id=s.id
    WHERE s.website_url=? AND s.active=1 AND c.active=1 AND c.provider='meta'`).bind(url.origin).all<{id:string;dataset_id:string}>();
  if (rows.results.length !== 1) return json({ error: 'Site connection unavailable' }, 403);
  if (url.pathname === '/api/meta/policy' && request.method === 'GET') return new Response('The site operator must publish their own privacy and advertising measurement policy.', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  if (request.method === 'GET' && ['/api/meta/sdk.js', '/api/meta/style.css'].includes(url.pathname)) {
    const script = url.pathname.endsWith('.js');
    return new Response(script ? audienceScript(url.origin, rows.results[0].dataset_id) : audienceCss, {headers:{
      'Content-Type':script ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8',
      'Cache-Control':'public, max-age=300', 'X-Content-Type-Options':'nosniff',
    }});
  }
  if (url.pathname !== '/api/meta/events') return json({error:'Not found'}, 404);
  if (request.method !== 'POST') return json({error:'Method not allowed'}, 405);
  if (request.headers.get('origin') !== url.origin ||
      (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin'))
    return json({error:'Invalid origin'}, 403);
  if (request.headers.get('dnt') === '1' || request.headers.get('sec-gpc') === '1') return new Response(null,{status:204});
  if (!/(?:^|;\s*)dz_meta_consent=yes(?:;|$)/.test(request.headers.get('cookie') || '')) return json({error:'Consent required'},403);
  try {
    const ip = request.headers.get('cf-connecting-ip'), ua = request.headers.get('user-agent');
    if (!ip || !ua) throw new HttpError(422,'Visitor context required');
    if (/bot\b|crawler|spider|headless|lighthouse|preview|facebookexternalhit/i.test(ua)) return new Response(null,{status:204});
    await rateLimit(env, 'audience:' + await sha256(url.hostname + ':' + ip), 60, 60);
    const body = schema.parse(await readJson(request, 4096));
    let path: string;
    try { path = decodeURIComponent(body.path); } catch { throw new HttpError(422,'Invalid path'); }
    if (excluded.test(path) || path.includes('?') || path.includes('#') || path.includes('\\') || path.includes('//') || path.split('/').some(segment => segment === '.' || segment === '..') || /\.[a-z0-9]+$/i.test(path))
      throw new HttpError(422,'Public pages only');
    if (body.event_time > Date.now()/1000 + 60 || body.event_time < Date.now()/1000 - 3600) throw new HttpError(422,'Invalid event time');
    const origin = url.origin;
    const country = String(request.cf?.country || request.headers.get('cf-ipcountry') || '');
    const visit = body.visit ? { ...body.visit, ...(/^[A-Z]{2}$/.test(country) && country !== 'XX' ? { country } : {}) } : undefined;
    if (body.kind === 'visit') {
      if (!visit || visit.page_id !== body.event_id) throw new HttpError(422, 'Visit context required');
      await visitStatement(env, rows.results[0].id, origin + body.path, visit).run();
      return json({ ok: true });
    }
    return await ingest(new Request('https://omnidock.internal/api/v1/events',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      consent:true, provider:'meta', data:[{event_name:body.event_name, event_id:body.event_id, event_time:body.event_time,
        action_source:'website',event_source_url:origin + body.path,
        visit,
        user_data:{client_ip_address:ip,client_user_agent:ua,fbp:body.fbp,fbc:body.fbc,
          external_id:await sha256(new URL(origin).hostname + ':' + body.visitor)},
      }],
    })}),env,rows.results[0].id);
  } catch (error) {
    return json({error:error instanceof HttpError ? error.message : 'Event rejected'}, error instanceof HttpError ? error.status : error instanceof z.ZodError ? 422 : 503);
  }
}
