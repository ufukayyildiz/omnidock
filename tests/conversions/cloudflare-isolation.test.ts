import assert from 'node:assert/strict';
import test from 'node:test';
import { syncCloudflareInventory } from '../../src/worker/cloudflare';
import type { RuntimeEnv } from '../../src/worker/http';

test('Cloudflare inventory requires an explicit mail zone before making requests', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Unscoped request');
  });
  await assert.rejects(
    syncCloudflareInventory({ CLOUDFLARE_API_TOKEN: 'fixture' } as RuntimeEnv),
    { code: 'cloudflare_mail_zones_missing' },
  );
  assert.equal(fetch.mock.callCount(), 0);
});

test('Cloudflare inventory queries only its verified zone and ignores unrelated sending domains', async (t) => {
  const id = '1'.repeat(32);
  const otherId = '2'.repeat(32);
  const paths: string[] = [];
  const inserts: string[] = [];
  const domains = new Map<string, object>();
  const rows = {
    [`/client/v4/zones/${id}`]: { id, name: 'mail.example' },
    [`/client/v4/zones/${otherId}`]: { id: otherId, name: 'unrelated.example' },
    [`/client/v4/zones/${id}/email/routing`]: { enabled: true },
    [`/client/v4/zones/${id}/email/routing/rules`]: [],
    [`/client/v4/zones/${id}/email/sending/subdomains`]: [
      { domain: 'other.mail.example', enabled: true },
    ],
  };
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.cloudflare.com');
    assert.equal(init?.redirect, 'manual');
    assert.ok(Object.hasOwn(rows, url.pathname), 'Unexpected Cloudflare API endpoint');
    paths.push(url.pathname);
    return Response.json({ success: true, result: rows[url.pathname as keyof typeof rows] });
  });
  const DB = {
    prepare(sql: string) {
      return {
        bind(...values: unknown[]) {
          return {
            async first() { return domains.get(String(values[0])) ?? null; },
            async run() {
              if (!sql.includes('INSERT INTO domains')) return;
              const domain = String(values[1]);
              inserts.push(domain);
              domains.set(domain, { domain, sending_enabled: values[4] });
            },
          };
        },
      };
    },
  };
  const env = {
    DB,
    CLOUDFLARE_API_TOKEN: 'fixture',
    CLOUDFLARE_MAIL_ZONES: `mail.example=${id},expected.example=${otherId}`,
  } as unknown as RuntimeEnv;
  const result = await syncCloudflareInventory(env);
  assert.equal(result.domains, 1);
  assert.equal(result.warnings.length, 1);
  assert.deepEqual(inserts, ['mail.example']);
  assert.deepEqual(domains.get('mail.example'), { domain: 'mail.example', sending_enabled: 0 });
  assert.deepEqual(paths.sort(), Object.keys(rows).sort());
});
