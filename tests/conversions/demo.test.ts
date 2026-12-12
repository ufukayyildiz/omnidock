import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions, Response as MFResponse, Log, LogLevel } from 'miniflare';
let mf: Miniflare;
const origin = 'https://public.example';
async function get(path: string) { return mf.dispatchFetch(origin + path); }
before(async () => {
  const compiled = await build({entryPoints:['src/worker/index.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,external:['cloudflare:*','node:*']});
  // No D1, R2, email, queue, AI or secret bindings: every demo read must still work.
  mf = new Miniflare(convertV4MiniflareOptions({modules:true,script:compiled.outputFiles[0].text,compatibilityDate:'2026-06-05',compatibilityFlags:['nodejs_compat'],
    bindings:{PUBLIC_SITE_HOST:'public.example',MANAGEMENT_HOST:'private.example'},
    serviceBindings:{ASSETS:async(request)=>new MFResponse('<html><body>App asset '+new URL(request.url).pathname+'</body></html>',{headers:{'Content-Type':'text/html'}})},log:new Log(LogLevel.ERROR)}));
});
after(async()=>{await mf?.dispose();});
test('demo opens without a session and without redirecting to the private management host', async()=>{
  for(const path of ['/demo','/demo/']) { const r=await mf.dispatchFetch(origin+path,{redirect:'manual'});assert.equal(r.status,200);assert.match(await r.text(),/App asset \/app/);assert.equal(r.headers.has('set-cookie'),false);assert.match(r.headers.get('x-robots-tag')!,/noindex/); }
  const setup=await (await get('/demo/api/setup/status')).json() as any;assert.equal(setup.configurationReady,true);assert.equal(setup.setupRequired,false);
  const session=await get('/demo/api/conversions/auth/session');assert.equal(session.headers.has('set-cookie'),false);assert.equal((await session.json() as any).user.name,'Demo visitor');
});
test('all demo modules read fictional fixtures with no production resources attached', async()=>{
  const paths=['bootstrap','threads','threads/demo-thread-0','audit-logs','sync/external','bucket-index','buckets/demo-files/objects','buckets/demo-files/objects?prefix=projects/','buckets/demo-files/object?key=projects%2Flaunch-brief.txt','buckets/demo-files/object-text?key=welcome.txt','buckets/search?q=launch&text=1',
    'conversions/admin/overview','conversions/admin/sources','conversions/admin/connections','conversions/admin/events','conversions/admin/events/demo-event-0','conversions/admin/event-domains','conversions/admin/preferences/events','conversions/admin/meta/keys','conversions/admin/meta/pixels','conversions/admin/linkedin/keys','conversions/admin/linkedin/conversions','conversions/admin/google/keys','conversions/admin/google/conversions','conversions/admin/keys','conversions/admin/users','conversions/admin/audit','conversions/admin/system'];
  for(const path of paths){const r=await get('/demo/api/'+path);assert.equal(r.status,200,path);assert.equal(r.headers.get('x-omnidock-demo'),'fictional-read-only',path);assert.equal(r.headers.has('set-cookie'),false);}
  const bootstrap=await (await get('/demo/api/bootstrap')).json() as any;assert.ok(bootstrap.threads.length>0);assert.ok(bootstrap.contacts.length>0);assert.ok(bootstrap.domains.every((d:any)=>d.domain.endsWith('.example')));
});
test('demo search, folders, provider and status filters return matching synthetic records',async()=>{
  const mail=await (await get('/demo/api/threads?q=artwork')).json() as any;assert.equal(mail.total,1);assert.match(mail.threads[0].subject,/artwork/);
  const sent=await (await get('/demo/api/threads?folder=sent')).json() as any;assert.equal(sent.total,1);assert.equal(sent.threads[0].direction,'outbound');
  const events=await (await get('/demo/api/conversions/admin/events?status=failed&provider=meta')).json() as any;assert.ok(events.items.length);assert.ok(events.items.every((e:any)=>e.status==='failed'&&e.provider==='meta'));
  assert.equal((await get('/demo/api/threads/private-thread-id')).status,404);assert.equal((await get('/demo/api/buckets/demo-files/object?key=private-file')).status,404);
});
test('demo writes, uploads, credentials and queue/AI operations fail closed and cannot affect another visitor',async()=>{
  const initial=await (await get('/demo/api/contacts-do-not-exist')).text();
  const paths=['send','auth/login','auth/logout','setup','sync/cloudflare','bucket-index/run','buckets/demo-files/object?key=welcome.txt','contacts','conversions/admin/sources','conversions/admin/google/keys','conversions/admin/test/demo-source-0','v1/events'];
  for(const method of ['POST','PUT','PATCH','DELETE'])for(const path of paths){const r=await mf.dispatchFetch(origin+'/demo/api/'+path,{method,headers:{Cookie:'omnidock_session=forged','x-workspace-admin-id':'forged','Content-Type':'application/json'},body:JSON.stringify({password:'fictional',access_token:'fictional',text:'overwritten'})});assert.equal(r.status,405,method+' '+path);const b=await r.json() as any;assert.equal(b.code,'demo_read_only');assert.equal(r.headers.has('set-cookie'),false);}
  assert.equal(await (await get('/demo/api/contacts-do-not-exist')).text(),initial);
  const file=await get('/demo/api/buckets/demo-files/object?key=welcome.txt');assert.doesNotMatch(await file.text(),/overwritten/);
  assert.equal((await get('/demo/api/cloudflare/secrets')).status,404);assert.equal((await get('/demo/unknown')).status,404);
});
