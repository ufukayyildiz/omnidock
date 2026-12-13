import { demoData } from './data';
import { eventColumnIds } from '../conversions/shared/event-columns';

const READ_ONLY = 'Public demo is read-only. No messages, events or changes are submitted.';
function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'public, max-age=30', 'X-Robots-Tag': 'noindex, nofollow', 'X-OmniDock-Demo': 'fictional-read-only', 'X-Content-Type-Options': 'nosniff' } });
}

// Deliberately accepts only a Request. No production bindings or execution context can enter the demo API.
export function demoApi(request: Request): Response {
  const url = new URL(request.url), path = url.pathname.slice('/demo/api/'.length);
  if (!['GET', 'HEAD'].includes(request.method)) return json({ ok: false, code: 'demo_read_only', error: READ_ONLY }, 405);
  const d = demoData(), params = url.searchParams;
  const notFound = () => json({ ok: false, error: 'Demo example not found.' }, 404);
  let response: Response;
  if (path === 'setup/status') response = json({ ok: true, setupRequired: false, resetAvailable: false, configurationReady: true, requirements: [], primaryDomain: 'northstar.example', passwordFromSecret: false });
  else if (path === 'bootstrap') response = json(d.bootstrap);
  else if (path === 'health') response = json({ ok: true, demo: true, fictional: true });
  else if (path === 'threads') {
    const folder = params.get('folder') || 'inbox', q = (params.get('q') || '').toLowerCase(), mailbox = params.get('mailboxId');
    const box = d.bootstrap.mailboxes.find(b => b.id === mailbox);
    const matching = d.threads.filter(t => (!mailbox || box?.address === t.mailbox) && (!q || `${t.subject} ${t.text_body} ${t.from_address} ${t.from_name}`.toLowerCase().includes(q)) && (folder === 'trash' ? t.deleted_at : folder === 'junk' ? t.junk_at && !t.deleted_at : folder === 'archive' ? t.archived_at && !t.deleted_at : folder === 'sent' ? t.direction === 'outbound' && !t.deleted_at : t.direction === 'inbound' && !t.archived_at && !t.junk_at && !t.deleted_at));
    const offset = Math.max(0, Number(params.get('offset')) || 0), limit = Math.max(1, Math.min(80, Number(params.get('limit')) || 80));
    response = json({ ok: true, threads: matching.slice(offset, offset + limit), stats: d.bootstrap.stats, total: matching.length, offset, limit, hasMore: offset + limit < matching.length });
  } else if (path.startsWith('threads/')) {
    const thread = d.threads.find(t => t.thread_id === path.slice('threads/'.length));
    response = thread ? json({ ok: true, messages: [thread], attachments: [] }) : notFound();
  } else if (path === 'audit-logs') response = json({ ok: true, logs: ['demo.workspace_opened', 'demo.files_indexed', 'demo.delivery_simulated'].map((action, i) => ({ id: `demo-log-${i}`, action, actor: 'Demo visitor', target: 'fictional-workspace', metadata_json: JSON.stringify({ fictional: true }), created_at: d.stamp })) });
  else if (path === 'sync/external') response = json({ ok: true, jobs: [] });
  else if (path === 'bucket-index') response = json({ ok: true, buckets: d.bootstrap.buckets, aiConfigured: false, job: { id: 'demo-index', status: 'complete', bucket_index: 1, cursor: null, scanned: 3, indexed: 3, skipped: 0, failed: 0, ocr_indexed: 0, message: 'Fictional example index', last_error: null, lease_until: null, started_at: d.stamp, updated_at: d.stamp, completed_at: d.stamp } });
  else if (path === 'buckets/search') {
    const q = (params.get('q') || '').toLowerCase();
    const results = d.objects.filter(o => (o.key + ' ' + d.files.find(f => f.key === o.key)?.text).toLowerCase().includes(q)).map(o => ({ ...o, bucketId: 'demo-files', bucketName: 'Northstar files', bucketBinding: 'DEMO_FILES', match: 'content', snippet: 'Fictional public demonstration document.' }));
    response = json({ ok: true, query: q, scope: params.get('scope') === 'all' ? 'all' : 'bucket', bucket: d.bootstrap.buckets[0], results, scanned: 3, contentScanned: 3, contentErrors: 0, durationMs: 1, timedOut: false, truncated: false });
  } else if (path === 'buckets/demo-files/objects') {
    const prefix = params.get('prefix') || '', folders = new Set<string>();
    const objects = d.objects.filter(o => { if (!o.key.startsWith(prefix)) return false; const rest = o.key.slice(prefix.length); if (rest.includes('/')) { folders.add(prefix + rest.split('/')[0] + '/'); return false; } return true; });
    response = json({ ok: true, bucket: d.bootstrap.buckets[0], prefix, folders: [...folders].map(key => ({ key, name: key.slice(prefix.length).replace(/\/$/, '') })), objects, cursor: null, truncated: false });
  } else if (path === 'buckets/demo-files/object') {
    const file = d.files.find(f => f.key === params.get('key'));
    response = file ? new Response(file.text, { headers: { 'Content-Type': file.name.endsWith('.csv') ? 'text/csv; charset=utf-8' : 'text/plain; charset=utf-8', 'Content-Disposition': `inline; filename="${file.name}"`, 'X-OmniDock-Demo': 'fictional-read-only', 'X-Robots-Tag': 'noindex, nofollow' } }) : notFound();
  } else if (path === 'buckets/demo-files/object-text') response = json({ ok: true, index: null });
  else if (path.startsWith('conversions/')) response = conversionDemo(path.slice('conversions/'.length), params, d);
  else response = notFound();
  return request.method === 'HEAD' ? new Response(null, response) : response;
}

function conversionDemo(path: string, params: URLSearchParams, d: ReturnType<typeof demoData>): Response {
  const user = { id: 'workspace-owner', email: 'visitor@northstar.example', name: 'Demo visitor', role: 'owner' };
  const key = (provider: string) => ({ id: `demo-${provider}-key`, name: `Fictional ${provider} key`, active: 1, created_at: d.seconds - 86400 * 10, updated_at: d.seconds, connections: 1, account_id: provider === 'google' ? '1234567890' : '100000001', login_account_id: null, conversion_customer_id: '1234567890', api_version: provider === 'google' ? 'v25' : '202609', synced_at: d.seconds, customer_data_terms: 1, enhanced_leads_enabled: 1 });
  const rules = (provider: string) => [{ key_id: `demo-${provider}-key`, id: '100000001', name: 'Fictional purchase conversion', conversion_type: provider === 'google' ? 'UPLOAD_CLICKS' : 'PURCHASE', category: 'PURCHASE', enabled: 1, synced_at: d.seconds, key_name: `Fictional ${provider} key`, account_id: provider === 'google' ? '1234567890' : '100000001', resource_name: 'customers/1234567890/conversionActions/100000001' }];
  if (path === 'auth/session') return json({ user, csrf: 'demo-no-credentials', setup: false, demo: true });
  if (path === 'admin/overview') return json(d.overview);
  if (path === 'admin/sources') return json(d.sources);
  if (path === 'admin/connections') return json(d.connections);
  if (path === 'admin/event-domains') return json(d.sources.map(s => new URL(s.website_url).hostname));
  if (path === 'admin/preferences/events') return json({ columns: eventColumnIds });
  if (path === 'admin/events') {
    const items = d.events.filter(e => ['status', 'provider'].every(k => !params.get(k) || params.get(k) === 'all' || e[k as 'status' | 'provider'] === params.get(k)) && (!params.get('source') || params.get('source') === 'all' || e.source_id === params.get('source')) && (!params.get('domain') || params.get('domain') === 'all' || e.page_domain === params.get('domain')) && (!params.get('mode') || params.get('mode') === 'all' || params.get('mode') === 'test') && (!params.get('q') || `${e.event_name} ${e.event_id} ${e.event_source_url}`.toLowerCase().includes(params.get('q')!.toLowerCase())));
    const page = Math.max(1, Number(params.get('page')) || 1);
    return json({ items: items.slice((page - 1) * 25, page * 25), total: items.length, page });
  }
  if (path.startsWith('admin/events/')) {
    const event = d.events.find(e => e.id === path.slice('admin/events/'.length));
    return event ? json({ event, attempts: [{ id: 'demo-attempt-' + event.id, attempt: event.attempts, status: event.status, http_status: event.status === 'delivered' ? 200 : 503, error_code: event.error_code, message: 'Simulated delivery only. No provider request was made.', trace_id: event.trace_id, duration_ms: 120, created_at: event.created_at }] }) : json({ error: 'Demo example not found.' }, 404);
  }
  if (path === 'admin/meta/keys') return json([key('meta')]);
  if (path === 'admin/meta/pixels') return json([{ id: '100000000000001', name: 'Fictional store pixel', created_at: d.seconds, updated_at: d.seconds, connections: 1 }]);
  if (path === 'admin/linkedin/keys') return json([key('linkedin')]);
  if (path === 'admin/linkedin/conversions') return json(rules('linkedin'));
  if (path === 'admin/google/keys') return json([key('google')]);
  if (path === 'admin/google/conversions') return json(rules('google'));
  if (path === 'admin/keys') return json(d.sources.map((s, i) => ({ id: `demo-api-key-${i}`, source_id: s.id, source_name: s.name, name: 'Example server key (not usable)', prefix: 'DEMO_ONLY', created_at: d.seconds - 86400, expires_at: d.seconds + 86400 * 30, revoked_at: null, last_used_at: d.seconds })));
  if (path === 'admin/users') return json([user, { id: 'demo-teammate', email: 'mira@example.com', name: 'Mira Chen (fictional)', role: 'viewer' }].map(u => ({ ...u, active: 1, created_at: d.seconds - 86400 })));
  if (path === 'admin/audit') return json(['source.created', 'connection.created', 'event.test_requested'].map((action, i) => ({ id: `demo-audit-${i}`, actor: 'Demo visitor', actor_name: 'Demo visitor', action, target_id: 'fictional-workspace', created_at: d.seconds - i * 3600 })));
  if (path === 'admin/system') return json({ app: 'OmniDock public demo', version: '0.1.0', database: 'fictional', providers: ['meta', 'linkedin', 'google'], api_version: 'v26.0', retention_days: 30, encryption_configured: false, queue_configured: false, server_time: d.seconds });
  return json({ error: 'Demo example not found.' }, 404);
}
