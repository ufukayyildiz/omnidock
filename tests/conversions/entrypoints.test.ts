import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions, Response as MFResponse, Log, LogLevel } from 'miniflare';

test('private admin and audience service entrypoints share the Worker without a public identity bypass', async () => {
  const compiled=await build({entryPoints:['src/worker/index.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,external:['cloudflare:*','node:*']});
  const mf=new Miniflare(convertV4MiniflareOptions({workers:[
    {name:'app',modules:true,script:compiled.outputFiles[0].text,compatibilityDate:'2026-06-05',compatibilityFlags:['nodejs_compat'],bindings:{ENABLE_SERVICE_INTEGRATIONS:'true',WORKSPACE_ACTOR_HEADER:'x-fixture-user',WORKSPACE_BRIDGE_PREFIX:'/embedded',ENCRYPTION_KEY:'ab'.repeat(32)},d1Databases:{DB:'entrypoint-db'},queueProducers:{DELIVERY_QUEUE:'entrypoint-queue'},serviceBindings:{ASSETS:async()=>new MFResponse('<html><head><script src="/assets/app.js"></script></head><body>Workspace</body></html>',{headers:{'Content-Type':'text/html'}})}},
    {name:'isolated',modules:true,script:compiled.outputFiles[0].text,compatibilityDate:'2026-06-05',compatibilityFlags:['nodejs_compat']},
    {name:'caller',modules:true,script:`export default { fetch(request, env) { const isolated = request.headers.has('x-isolated'); const audience = request.headers.has('x-audience'); return (isolated ? (audience ? env.ISOLATED_AUDIENCE : env.ISOLATED_ADMIN) : (audience ? env.AUDIENCE : env.ADMIN)).fetch(request); } };`,compatibilityDate:'2026-06-05',serviceBindings:{ISOLATED_ADMIN:{name:'isolated',entrypoint:'WorkspaceAdmin'},ISOLATED_AUDIENCE:{name:'isolated',entrypoint:'MetaAudience'},ADMIN:{name:'app',entrypoint:'WorkspaceAdmin'},AUDIENCE:{name:'app',entrypoint:'MetaAudience'}}}
  ],log:new Log(LogLevel.ERROR)}));
  try {
    const db=await mf.getD1Database('DB','app');
    for(const file of (await readdir('migrations')).filter(f=>f.endsWith('.sql')).sort())for(const statement of (await readFile('migrations/'+file,'utf8')).split(';').filter(s=>s.trim()))await db.prepare(statement).run();
    const publicApp=await mf.getWorker('app'), caller=await mf.getWorker('caller');
    assert.notEqual((await publicApp.fetch('https://workspace.example/api/conversions/admin/sources',{headers:{'x-fixture-user':'actor'}})).status,200);
    assert.equal((await caller.fetch('https://workspace.example/api/auth/session',{headers:{'x-isolated':'yes','x-workspace-admin-id':'fixture'}})).status,404);
    assert.equal((await caller.fetch('https://site.example/api/meta/sdk.js',{headers:{'x-isolated':'yes','x-audience':'yes'}})).status,404);
    assert.equal((await caller.fetch('https://workspace.example/api/auth/session')).status,403);
    const session=await (await caller.fetch('https://workspace.example/api/auth/session',{headers:{'x-fixture-user':'actor'}})).json() as any;
    assert.equal(session.user.role,'admin');assert.ok(session.csrf);
    const html=await caller.fetch('https://workspace.example/',{headers:{'x-fixture-user':'actor'}});assert.equal(html.headers.get('x-frame-options'),'SAMEORIGIN');const markup=await html.text();assert.match(markup,/name="omnidock-bridge" content="\/embedded"/);assert.match(markup,/src="\/embedded\/assets\/app.js"/);
    const create=(csrf:string)=>caller.fetch('https://workspace.example/api/admin/sources',{method:'POST',headers:{'x-fixture-user':'actor','x-csrf-token':csrf,'Content-Type':'application/json'},body:JSON.stringify({name:'Fixture site',website_url:'https://site.example',active:true})});
    assert.equal((await create('wrong')).status,403);const source=await create(session.csrf);assert.equal(source.status,201);const {id}=await source.json() as any;
    await db.prepare('UPDATE admins SET active = 0 WHERE id = ?').bind(session.user.id).run();
    assert.equal((await create(session.csrf)).status,403);
    await db.prepare("INSERT INTO connections(id,source_id,provider,dataset_id,api_version,token_cipher,test_mode) VALUES ('fixture-connection',?,'meta','123450987654321','v26.0','fixture',1)").bind(id).run();
    const sdk=await caller.fetch('https://site.example/api/meta/sdk.js',{headers:{'x-audience':'1'}});assert.equal(sdk.status,200);const code=await sdk.text();assert.match(code,/123450987654321/);assert.match(code,/https:\/\/site.example/);assert.doesNotMatch(code,/write\(consentKey, blocked\(\) \? 'no' : 'yes'\)/);
    assert.equal((await caller.fetch('https://unknown.example/api/meta/sdk.js',{headers:{'x-audience':'1'}})).status,403);
    assert.notEqual((await publicApp.fetch('https://site.example/api/meta/sdk.js')).status,200);
  } finally { await mf.dispose(); }
});
