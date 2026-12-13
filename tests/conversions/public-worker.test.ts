import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions, Response as MFResponse, Log, LogLevel } from 'miniflare';

test('public deployment exposes fictional demo and docs with only static assets', async () => {
  const compiled = await build({
    entryPoints: ['src/worker/public.ts'], bundle: true, format: 'esm',
    platform: 'browser', target: 'es2022', write: false, external: ['cloudflare:*', 'node:*'],
  });
  let outbound = 0;
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: compiled.outputFiles[0].text, compatibilityDate: '2026-06-05',
    compatibilityFlags: ['nodejs_compat'],
    serviceBindings: { ASSETS: async () => new MFResponse('<html>Demo</html>', { headers: { 'Content-Type': 'text/html' } }) },
    outboundService: async () => { outbound++; throw new Error('Unexpected external request'); },
    log: new Log(LogLevel.ERROR),
  }));
  try {
    const base = 'https://public.example';
    for (const path of ['/', '/docs/', '/demo']) {
      const response = await mf.dispatchFetch(base + path);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get('cache-control')!, /no-transform/);
    }
    const data = await (await mf.dispatchFetch(base + '/demo/api/bootstrap')).json() as { domains: { domain: string }[] };
    assert.ok(data.domains.every(row => row.domain.endsWith('.example')));
    for (const path of ['/api/setup/status', '/api/bootstrap', '/api/conversions/admin/sources']) {
      assert.equal((await mf.dispatchFetch(base + path)).status, 404);
    }
    assert.equal((await mf.dispatchFetch(base + '/api/send', { method: 'POST' })).status, 405);
    assert.equal((await mf.dispatchFetch(base + '/demo/api/send', { method: 'POST' })).status, 405);
    const app = await mf.dispatchFetch(base + '/app', { redirect: 'manual' });
    assert.equal(app.status, 308);
    assert.equal(app.headers.get('location'), base + '/demo');
    const xml = await mf.dispatchFetch(base + '/sitemap.xml');
    assert.equal(xml.headers.get('content-type'), 'application/xml; charset=utf-8');
    assert.equal(xml.headers.has('content-security-policy'), false);
    assert.equal(outbound, 0);
    const config = JSON.parse(await readFile('wrangler.public.jsonc', 'utf8'));
    for (const key of ['d1_databases', 'r2_buckets', 'send_email', 'ai', 'queues', 'services', 'vars']) {
      assert.equal(Object.hasOwn(config, key), false, key);
    }
    assert.deepEqual(config.triggers.crons, []);
    assert.equal(config.keep_vars, false);
  } finally {
    await mf.dispose();
  }
});
