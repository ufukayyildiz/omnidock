import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions, Response as MFResponse, Log, LogLevel } from 'miniflare';
let mf: Miniflare, cookie = '', csrf = '';
const origin = 'https://workspace.example';
async function call(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST', headers: Record<string,string> = {}) {
  return mf.dispatchFetch(origin + path, { method, headers: { Cookie: cookie, 'X-CSRF-Token': csrf, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
before(async () => {
  const compiled = await build({entryPoints:['src/worker/index.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,external:['cloudflare:*','node:*']});
  mf = new Miniflare(convertV4MiniflareOptions({modules:true,script:compiled.outputFiles[0].text,compatibilityDate:'2026-06-05',compatibilityFlags:['nodejs_compat'],
    bindings:{ADMIN_PASSWORD:'local-owner-password-2026',PRIMARY_DOMAIN:'example.com',CLOUDFLARE_API_TOKEN:'fixture-only-token',ENCRYPTION_KEY:'ab'.repeat(32),PUBLIC_SITE_HOST:'www.example'},
    d1Databases:{DB:'workspace-db'},r2Buckets:{MAIL_BUCKET:'fixture-mail'},queueProducers:{DELIVERY_QUEUE:'fixture-queue'},
    serviceBindings:{EMAIL:async()=>new MFResponse('ok'),ASSETS:async(request)=>new MFResponse('<html><body>'+new URL(request.url).pathname+'</body></html>',{headers:{'Content-Type':'text/html'}})},log:new Log(LogLevel.ERROR)}));
  const db = await mf.getD1Database('DB');
  for (const file of (await readdir('migrations')).filter(f=>f.endsWith('.sql')).sort()) {
    const sql = await readFile('migrations/'+file,'utf8');
    for (const statement of sql.split(';').filter(s=>s.trim())) await db.prepare(statement).run();
  }
});
after(async()=>{await mf?.dispose();});
test('owner signs in once and manages mail and conversions; identity headers cannot forge a session',async()=>{
  assert.equal((await call('/api/conversions/admin/sources',undefined,'GET',{'x-workspace-admin-id':'forged'})).status,401);
  const login=await call('/api/auth/login',{password:'local-owner-password-2026'});assert.equal(login.status,200);
  cookie=login.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await call('/api/bootstrap')).status,200);
  const session=await (await call('/api/conversions/auth/session')).json() as any;csrf=session.csrf;assert.equal(session.user.role,'owner');
  assert.equal((await call('/api/conversions/admin/sources',{name:'Fixture',website_url:'https://shop.example',active:true})).status,201);
  assert.equal((await call('/api/conversions/admin/sources',{name:'Blocked',website_url:'https://bad.example'},'POST',{'X-CSRF-Token':'wrong'})).status,403);
  assert.equal((await call('/api/conversions/auth/setup',{})).status,404);
});
test('managed viewers use the same login, can read both modules and cannot mutate mail or owner credentials',async()=>{
  const created=await call('/api/conversions/admin/users',{email:'viewer@example.com',name:'Fixture Viewer',password:'fixture-viewer-password',role:'viewer'});assert.equal(created.status,201);
  const login=await call('/api/auth/login',{email:'viewer@example.com',password:'fixture-viewer-password'});assert.equal(login.status,200);
  cookie=login.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await call('/api/bootstrap')).status,200);
  assert.equal((await call('/api/conversions/admin/sources')).status,200);
  assert.equal((await call('/api/contacts',{email:'blocked@example.com'})).status,403);
  assert.equal((await call('/api/auth/password',{password:'hijack-owner-password'},'PUT')).status,403);
  assert.equal((await call('/api/auth/logout',{})).status,200);
  assert.equal((await call('/api/bootstrap')).status,401);
});
test('site, docs, XML and app share the Worker; XML headers and index targets match',async()=>{
  cookie='';
  const index=await mf.dispatchFetch('https://www.example/sitemap.xml');assert.equal(index.status,200);assert.equal(index.headers.get('content-type'),'application/xml; charset=utf-8');assert.equal(index.headers.has('content-security-policy'),false);
  const xml=await index.text();assert.match(xml,/<sitemapindex/);assert.match(xml,/sitemap-en.xml/);assert.match(xml,/sitemap-images-en.xml/);
  for(const path of ['/sitemap-en.xml','/sitemap-images-en.xml']){const r=await call(path);assert.equal(r.status,200);assert.match(await r.text(),/<urlset/);assert.equal(r.headers.has('content-security-policy'),false);}
  const page=await mf.dispatchFetch('https://www.example/');assert.equal(page.status,200);assert.match(await page.text(),/\/site\//);assert.ok(page.headers.has('content-security-policy'));
  const app=await mf.dispatchFetch('https://www.example/app');assert.equal(app.status,200);assert.match(await app.text(),/\/app/);
  assert.equal((await call('/docs/conversions/')).status,200);
  const old=await mf.dispatchFetch(origin+'/sitemap-index.xml',{redirect:'manual'});assert.equal(old.status,308);assert.match(old.headers.get('location')!,/\/sitemap.xml$/);
});

test('owner password recovery consumes the token once and revokes the previous sessions', async () => {
  const db = await mf.getD1Database('DB');
  const login = await call('/api/auth/login', { password: 'local-owner-password-2026' });
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await call('/api/bootstrap')).status, 200);

  const token = 'fictional-recovery-token-for-local-test';
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('base64');
  await db.prepare("UPDATE admin_auth SET reset_token_hash = ?, reset_expires_at = ? WHERE id = 'primary'")
    .bind(hash, new Date(Date.now() + 60_000).toISOString()).run();
  const passwords = ['first-fixture-recovery-password', 'second-fixture-recovery-password'];
  const responses = await Promise.all(passwords.map(password =>
    call('/api/auth/reset/confirm', { token, password })
  ));
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 400]);
  assert.equal((await call('/api/bootstrap')).status, 401);

  cookie = '';
  const password = passwords[responses.findIndex(response => response.ok)];
  assert.equal((await call('/api/auth/login', { password })).status, 200);
});

test('workspace mutations require a matching browser origin', async () => {
  const status = await call('/api/auth/password', { password: 'unused-fixture-password' }, 'PUT',
    { Origin: 'https://other.example' });
  assert.equal(status.status, 403);
  assert.equal((await status.json() as { error: { code: string } }).error.code, 'invalid_origin');
  const app = await mf.dispatchFetch('https://www.example/app');
  assert.equal(app.headers.get('X-Robots-Tag'), 'noindex, nofollow');
});
