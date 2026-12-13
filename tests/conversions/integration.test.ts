import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions, Response as MFResponse, Log, LogLevel } from 'miniflare';
import { decrypt, encrypt, sha256 } from '../../src/conversions/worker/crypto';

let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare['getD1Database']>>;
let cookie = '',
  csrf = '',
  sourceId = '',
  connectionId = '',
  token = '';
let upstreamStatus = 200,
  upstreamBody: unknown = { events_received: 1, fbtrace_id: 'TEST_TRACE' };
const sent: { url: string; authorization: string | null; body: any }[] = [];
const linkedinSent: { url: string; authorization: string | null; body: any }[] = [];
let linkedinStatus = 201, linkedinRulesStatus = 200;
const linkedinToken = 'linkedin-private-test-token-2026';
const linkedinAccount = '100000001';
let linkedinKeyId = '', linkedinConnectionId = '';
let googleKeyId = '', googleConnectionId = '', googleOauthStatus = 200, googleUploadStatus = 200, googleProcessing = 'PROCESSING';
let googlePartialFailure = false, googleRuleEnabled = true;
const googleAccount = '1234567890';
const googleCredential = { client_id: 'google-client-id', client_secret: 'google-client-secret-private', refresh_token: 'google-refresh-token-private' };
const googleSent: { url: string; body: any; authorization: string | null }[] = [];
const linkedinRules = [
  { id: 111, name: 'Purchase', type: 'PURCHASE', enabled: true, account: 'urn:li:sponsoredAccount:100000001', conversionMethod: 'CONVERSIONS_API' },
  { id: 222, name: 'Disabled', type: 'LEAD', enabled: false, account: 'urn:li:sponsoredAccount:100000001', conversionMethod: 'CONVERSIONS_API' },
  { id: 333, name: 'Browser only', type: 'LEAD', enabled: true, account: 'urn:li:sponsoredAccount:100000001', conversionMethod: 'INSIGHT_TAG' },
  { id: 444, name: 'Other account', type: 'LEAD', enabled: true, account: 'urn:li:sponsoredAccount:999', conversionMethod: 'CONVERSIONS_API' },
  { id: 555, name: 'Registration', type: 'SIGN_UP', enabled: true, account: 'urn:li:sponsoredAccount:100000001', conversionMethod: 'CONVERSIONS_API' },
];
const encryptionKey = 'ab'.repeat(32),
  bootstrapToken = 'test-bootstrap-'.repeat(4),
  metaToken = 'meta-test-token-'.repeat(3);
const legacySource = crypto.randomUUID(), legacyConnection = crypto.randomUUID();
type Receipt = { accepted: number; duplicates: number; events: { id: string; status: string }[] };
async function request(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  headers: Record<string, string> = {},
) {
  const origin = path.startsWith('v1/') ? 'https://workspace.example' : 'https://workspace.example';
  const res = await mf.dispatchFetch(origin + '/api/' + path, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { res, body: (await res.json()) as any };
}
const event = (id = crypto.randomUUID()) => ({
  event_name: 'Purchase',
  event_id: id,
  event_time: Math.floor(Date.now() / 1000),
  action_source: 'website',
  event_source_url: 'https://shop.example/thanks',
  user_data: {
    em: ' Buyer@EXAMPLE.com ',
    client_user_agent: 'Test Visitor Browser',
    fbc: 'fb.1.1727000000000.adclick',
  },
  custom_data: { value: 199.9, currency: 'TRY' },
});
async function ingest(events: unknown[] = [event()], headers: Record<string, string> = {}) {
  return request('v1/events', { consent: true, data: events }, 'POST', {
    Authorization: 'Bearer ' + token,
    ...headers,
  });
}
async function deliver(id: string) {
  const response = await mf.dispatchFetch(`https://omnidock.test/__test/deliver?id=${id}`);
  assert.equal(response.status, 200);
}
before(async () => {
  const compiled = await build({
    entryPoints: ['tests/conversions/worker-harness.ts'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
    external: ['node:*', 'cloudflare:*'],
  });
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: compiled.outputFiles[0].text,
      compatibilityDate: '2026-09-29',
      compatibilityFlags: ['nodejs_compat'],
      bindings: {
        APP_NAME: 'OmniDock',
        ENABLE_SERVICE_INTEGRATIONS: 'true',
        INITIAL_SETUP_ENABLED: 'true',
        META_API_VERSION: 'v26.0',
        RETENTION_DAYS: '30',
        ENCRYPTION_KEY: encryptionKey,
        BOOTSTRAP_TOKEN: bootstrapToken,
      },
      d1Databases: { DB: 'test-db' },
      queueProducers: { DELIVERY_QUEUE: 'omnidock-deliveries' },
      serviceBindings: {
        ASSETS: async () =>
          new MFResponse('<html>Admin panel</html>', { headers: { 'Content-Type': 'text/html' } }),
      },
      log: new Log(LogLevel.ERROR),
      outboundService: async (req) => {
        const host = new URL(req.url).hostname;
        if (host === 'oauth2.googleapis.com') return new MFResponse(JSON.stringify(googleOauthStatus === 200 ? { access_token: 'google-access-private', token_type: 'Bearer', scope: 'https://www.googleapis.com/auth/adwords https://www.googleapis.com/auth/datamanager' } : { error: 'invalid_grant', error_description: googleCredential.refresh_token }), { status: googleOauthStatus, headers: { 'Content-Type': 'application/json' } });
        if (host === 'googleads.googleapis.com') {
          assert.ok(new URL(req.url).pathname.startsWith('/v25/customers/' + googleAccount));
          assert.equal(req.headers.get('authorization'), 'Bearer google-access-private');
          const body = await req.json() as any;
          if (new URL(req.url).pathname.endsWith('googleAds:search')) {
            const results = body.query.includes('FROM customer') ? [{ customer: { id: googleAccount, conversionTrackingSetting: { googleAdsConversionCustomer: 'customers/' + googleAccount, acceptedCustomerDataTerms: true, enhancedConversionsForLeadsEnabled: true } } }] :
              ['111', '222', '333'].map(id => ({ conversionAction: { id, resourceName: `customers/${googleAccount}/conversionActions/${id}`, name: 'Google ' + id, type: id === '111' ? 'UPLOAD_CLICKS' : 'WEBPAGE', category: 'SIGNUP', status: id === '333' || !googleRuleEnabled ? 'DISABLED' : 'ENABLED' } }));
            return new MFResponse(JSON.stringify({ results }), { headers: { 'Content-Type': 'application/json' } });
          }
          googleSent.push({ url: req.url, authorization: req.headers.get('authorization'), body });
          return new MFResponse(JSON.stringify(googlePartialFailure ? { partialFailureError: { code: 3, details: [{ errors: [{ errorCode: { conversionAdjustmentUploadError: 'INVALID_USER_IDENTIFIER' }, message: googleCredential.refresh_token }] }] } } : body.validateOnly ? {} : { results: [{ conversionAction: body.conversionAdjustments[0].conversionAction, adjustmentType: body.conversionAdjustments[0].adjustmentType, orderId: body.conversionAdjustments[0].orderId }] }), { status: googleUploadStatus, headers: { 'Content-Type': 'application/json' } });
        }
        if (host === 'datamanager.googleapis.com') {
          if (req.method === 'GET') return new MFResponse(JSON.stringify({ requestStatusPerDestination: [{ destination: { productDestinationId: '111', operatingAccount: { accountId: googleAccount } }, requestStatus: googleProcessing }] }), { headers: { 'Content-Type': 'application/json' } });
          const body = await req.json() as any;
          googleSent.push({ url: req.url, authorization: req.headers.get('authorization'), body });
          return new MFResponse(JSON.stringify(body.validateOnly ? {} : { requestId: 'google-request-' + googleSent.length }), { status: googleUploadStatus, headers: { 'Content-Type': 'application/json' } });
        }
        if (new URL(req.url).hostname === 'api.linkedin.com') {
          assert.equal(req.headers.get('LinkedIn-Version'), '202609');
          assert.equal(req.headers.get('X-Restli-Protocol-Version'), '2.0.0');
          if (req.method === 'GET') return new MFResponse(JSON.stringify(linkedinRulesStatus === 200 ? { elements: linkedinRules } : { message: linkedinToken }), { status: linkedinRulesStatus, headers: { 'Content-Type': 'application/json' } });
          assert.equal(new URL(req.url).pathname, '/rest/conversionEvents');
          linkedinSent.push({ url: req.url, authorization: req.headers.get('authorization'), body: await req.json() });
          return new MFResponse(linkedinStatus === 201 ? null : linkedinToken, { status: linkedinStatus, headers: { 'x-li-uuid': 'LI_TRACE', 'Retry-After': '120' } });
        }
        assert.equal(
          new URL(req.url).hostname,
          'graph.facebook.com',
          'Only the mocked Meta endpoint may be called',
        );
        sent.push({ url: req.url, authorization: req.headers.get('authorization'), body: await req.json() });
        return new MFResponse(JSON.stringify(upstreamBody), {
          status: upstreamStatus,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    }),
  );
  db = await mf.getD1Database('DB');
  for (const migration of (await readdir('migrations')).filter(name => name.endsWith('.sql')).sort()) {
    if (migration === '0016_conversions_meta_assets.sql') {
      await db.prepare('INSERT INTO sources(id, name, website_url, active) VALUES (?, ?, ?, 0)')
        .bind(legacySource, 'Legacy website', 'https://legacy.example').run();
      await db.prepare("INSERT INTO connections(id, source_id, provider, dataset_id, api_version, token_cipher, test_mode, active) VALUES (?, ?, 'meta', '987654321', 'v26.0', ?, 0, 0)")
        .bind(legacyConnection, legacySource, await encrypt(metaToken, encryptionKey, 'connection:' + legacyConnection)).run();
    }
    const sql = await readFile('migrations/' + migration, 'utf8');
    for (const statement of sql.split(';').filter((s) => s.trim())) await db.prepare(statement).run();
  }
});
after(async () => {
  await mf?.dispose();
});

test('migration imports existing Pixel/token without plaintext, mode changes or broken encryption', async () => {
  const row = await db.prepare('SELECT c.test_mode, c.meta_key_id, k.token_cipher, k.cipher_context, p.name AS pixel_name FROM connections c JOIN meta_keys k ON k.id=c.meta_key_id JOIN meta_pixels p ON p.id=c.dataset_id WHERE c.id=?').bind(legacyConnection).first<any>();
  assert.equal(row.test_mode, 0);
  assert.equal(row.meta_key_id, legacyConnection);
  assert.equal(row.pixel_name, 'Legacy website Pixel');
  assert.equal(await decrypt(row.token_cipher, encryptionKey, row.cipher_context), metaToken);
  assert.equal(row.token_cipher.includes(metaToken), false);
});

test('real workerd/D1: bootstrap, cookie auth and CSRF boundary', async () => {
  const unauthorized = await request('admin/sources');
  assert.equal(unauthorized.res.status, 401);
  const first = await request('auth/setup', {
    email: 'owner@example.com',
    name: 'Test Owner',
    password: 'test-owner-password-2026',
    bootstrap_token: bootstrapToken,
  });
  assert.equal(first.res.status, 200, JSON.stringify(first.body));
  assert.match(first.res.headers.get('set-cookie')!, /HttpOnly; SameSite=Strict/);
  assert.match(first.res.headers.get('set-cookie')!, /__Host-omnidock_team_session/);
  assert.match(first.res.headers.get('set-cookie')!, /Secure/);
  cookie = first.res.headers.get('set-cookie')!.split(';')[0];
  const session = await request('auth/session');
  csrf = session.body.csrf;
  assert.equal(session.body.user.role, 'owner');
  assert.equal((await request('auth/setup', {})).res.status, 409);
  assert.equal(
    (
      await request('admin/sources', { name: 'Shop', website_url: 'https://shop.example' }, 'POST', {
        'X-CSRF-Token': '',
      })
    ).res.status,
    403,
  );
  assert.equal(
    (
      await request('admin/sources', { name: 'Shop', website_url: 'https://shop.example' }, 'POST', {
        Origin: 'https://attacker.example',
      })
    ).res.status,
    403,
  );
  assert.equal(
    (
      await request('admin/sources', { name: 'Shop', website_url: 'https://shop.example' }, 'POST', {
        Origin: 'https://other.example',
        'Sec-Fetch-Site': 'same-site',
      })
    ).res.status,
    403,
  );
});
test('source, encrypted Meta connection and one-time hashed API key', async () => {
  const source = await request('admin/sources', { name: 'Shop', website_url: 'https://shop.example' });
  assert.equal(source.res.status, 201);
  sourceId = source.body.id;
  const conn = await request('admin/connections', {
    source_id: sourceId,
    provider: 'meta',
    dataset_id: '123456789',
    access_token: metaToken,
    test_event_code: 'TEST123',
  });
  assert.equal(conn.res.status, 201, JSON.stringify(conn.body));
  connectionId = conn.body.id;
  const key = await request('admin/keys', { source_id: sourceId, name: 'Integration' });
  assert.equal(key.res.status, 201);
  token = key.body.token;
  const saved = await db
    .prepare('SELECT k.token_cipher, k.cipher_context FROM connections c JOIN meta_keys k ON k.id = c.meta_key_id WHERE c.id = ?')
    .bind(connectionId)
    .first<{ token_cipher: string; cipher_context: string }>();
  assert.equal(await decrypt(saved!.token_cipher, encryptionKey, saved!.cipher_context), metaToken);
  assert.equal(JSON.stringify((await request('admin/connections')).body).includes(metaToken), false);
  assert.equal(JSON.stringify((await request('admin/keys')).body).includes(token), false);
  const stored = await db.prepare('SELECT key_hash FROM api_keys LIMIT 1').first<{ key_hash: string }>();
  assert.equal(stored?.key_hash, await sha256(token));
});
test('no consent, browser callers and invalid batches never persist events', async () => {
  const before = await db.prepare('SELECT count(*) AS n FROM events').first<{ n: number }>();
  const consent = await request('v1/events', { consent: false, data: [event()] }, 'POST', {
    Authorization: 'Bearer ' + token,
  });
  assert.equal(consent.body.skipped, 1);
  assert.equal((await ingest([event()], { Origin: 'https://shop.example' })).res.status, 403);
  assert.equal((await ingest([event(), { ...event(), custom_data: {} }])).res.status, 422);
  assert.equal((await ingest([{ ...event(), event_source_url: 'https://other.example' }])).res.status, 422);
  assert.equal(
    (await ingest([{ ...event(), event_time: Math.floor(Date.now() / 1000) + 3600 }])).res.status,
    422,
  );
  const after = await db.prepare('SELECT count(*) AS n FROM events').first<{ n: number }>();
  assert.equal(after?.n, before?.n);
});
test('concurrent duplicates create one outbox record and preserve the stable receipt', async () => {
  const item = event('same-order');
  const [a, b] = await Promise.all([ingest([item]), ingest([item])]);
  assert.equal(a.res.status, 202, JSON.stringify(a.body));
  assert.equal(b.res.status, 202);
  assert.equal(a.body.accepted + b.body.accepted, 1);
  assert.equal(a.body.duplicates + b.body.duplicates, 1);
  assert.equal(a.body.events[0].id, b.body.events[0].id);
  const row = await db.prepare('SELECT * FROM events WHERE id = ?').bind(a.body.events[0].id).first<any>();
  const payload = JSON.parse(await decrypt(row.payload_cipher, encryptionKey, 'event:' + row.id));
  assert.deepEqual(payload.data[0].user_data.em, [await sha256('buyer@example.com')]);
  assert.equal(payload.test_event_code, 'TEST123');
  assert.equal(JSON.stringify(row).includes('buyer@example.com'), false);
});
test('Meta acceptance clears PII payload; repeated delivery claims cannot resend', async () => {
  const original = { ...event(), event_source_url: 'https://shop.example/receipt-page?email=private%40example.com#secret' };
  const receipt: Receipt = (await ingest([original])).body,
    id = receipt.events[0].id;
  const before = sent.length;
  await Promise.all([deliver(id), deliver(id)]);
  assert.equal(sent.length - before, 1);
  assert.equal(sent.at(-1)?.authorization, 'Bearer ' + metaToken);
  assert.equal(new URL(sent.at(-1)!.url).searchParams.has('access_token'), false);
  const row = await db
    .prepare('SELECT status, payload_cipher, trace_id, event_source_url FROM events WHERE id = ?')
    .bind(id)
    .first<any>();
  assert.equal(row.status, 'delivered');
  assert.equal(row.payload_cipher, null);
  assert.equal(row.trace_id, 'TEST_TRACE');
  assert.equal(row.event_source_url, 'https://shop.example/receipt-page');
  assert.equal(sent.at(-1)!.body.data[0].event_source_url, original.event_source_url);
  const detail = await request('admin/events/' + id);
  assert.equal(detail.body.event.event_source_url, row.event_source_url);
  assert.equal(JSON.stringify(detail.body).includes('private%40example.com'), false);
  const list = await request('admin/events?q=receipt-page');
  assert.equal(list.body.total, 1);
  assert.equal(list.body.items[0].event_source_url, row.event_source_url);
  assert.equal(JSON.stringify(list.body).includes('#secret'), false);
  assert.equal((await request('admin/events/' + id + '/retry', {})).res.status, 409);
  const status = await request('v1/events/' + id, undefined, 'GET', { Authorization: 'Bearer ' + token });
  assert.equal(status.body.status, 'delivered');
});
test('500 schedules a retry, hides provider secrets and preserves original event identity', async () => {
  const original = event(),
    receipt = (await ingest([original])).body,
    id = receipt.events[0].id;
  upstreamStatus = 500;
  upstreamBody = { error: { code: 2, is_transient: true, message: 'raw-private@example.com ' + metaToken } };
  await deliver(id);
  const failed = await db
    .prepare('SELECT status, error_message, next_attempt_at FROM events WHERE id = ?')
    .bind(id)
    .first<any>();
  assert.equal(failed.status, 'retry');
  assert.equal(failed.error_message.includes(metaToken), false);
  assert.ok(failed.next_attempt_at > Date.now() / 1000);
  upstreamStatus = 200;
  upstreamBody = { events_received: 1, fbtrace_id: 'RETRY_TRACE' };
  await db.prepare('UPDATE events SET next_attempt_at = 0 WHERE id = ?').bind(id).run();
  await deliver(id);
  assert.equal(sent.at(-1)!.body.data[0].event_id, original.event_id);
  assert.equal(sent.at(-1)!.body.data[0].event_time, original.event_time);
  const detail = await request('admin/events/' + id);
  assert.equal(detail.body.event.status, 'delivered');
  assert.equal(detail.body.attempts.length, 2);
});
test('200 without events_received is not reported as successful; permanent errors stop', async () => {
  const id = (await ingest()).body.events[0].id;
  upstreamBody = {};
  await deliver(id);
  assert.equal((await request('admin/events/' + id)).body.event.status, 'retry');
  const permanent = (await ingest()).body.events[0].id;
  upstreamStatus = 400;
  upstreamBody = { error: { code: 190, message: 'raw token: ' + metaToken } };
  await deliver(permanent);
  assert.equal((await request('admin/events/' + permanent)).body.event.status, 'failed');
  upstreamStatus = 200;
  upstreamBody = { events_received: 1 };
});
test('queue outage still returns durable acceptance and cron can recover it', async () => {
  const r = await ingest([event()], { 'X-Test-Queue-Unavailable': '1' });
  assert.equal(r.res.status, 202);
  assert.equal(r.body.accepted, 1);
  const id = r.body.events[0].id;
  assert.equal((await request('admin/events/' + id)).body.event.status, 'pending');
  assert.equal((await mf.dispatchFetch('https://omnidock.test/__test/maintenance')).status, 200);
  await deliver(id);
  assert.equal((await request('admin/events/' + id)).body.event.status, 'delivered');
});
test('paused connections retain pending data without consuming attempts', async () => {
  const id = (await ingest()).body.events[0].id;
  await db.prepare('UPDATE connections SET active = 0 WHERE id = ?').bind(connectionId).run();
  const count = sent.length;
  await deliver(id);
  assert.equal(sent.length, count);
  const row = await db
    .prepare('SELECT status, attempts, payload_cipher FROM events WHERE id = ?')
    .bind(id)
    .first<any>();
  assert.equal(row.status, 'retry');
  assert.equal(row.attempts, 0);
  assert.ok(row.payload_cipher);
  assert.equal((await ingest()).res.status, 409);
  await db.prepare('UPDATE connections SET active = 1 WHERE id = ?').bind(connectionId).run();
});
test('test/live modes have separate deduplication and retain snapshotted test code', async () => {
  const item = event('mode-boundary');
  const a = (await ingest([item])).body;
  await db.prepare('UPDATE connections SET test_mode = 0 WHERE id = ?').bind(connectionId).run();
  const b = (await ingest([item])).body;
  assert.equal(a.accepted, 1);
  assert.equal(b.accepted, 1);
  await deliver(a.events[0].id);
  assert.equal(sent.at(-1)!.body.test_event_code, 'TEST123');
  await deliver(b.events[0].id);
  assert.equal('test_event_code' in sent.at(-1)!.body, false);
  await db.prepare('UPDATE connections SET test_mode = 1 WHERE id = ?').bind(connectionId).run();
});
test('expired leases are recovered, final exhausted lease becomes failed', async () => {
  const id = (await ingest()).body.events[0].id;
  await db
    .prepare(
      "UPDATE events SET status = 'processing', attempts = 1, lease_token = 'stale', lease_until = 0 WHERE id = ?",
    )
    .bind(id)
    .run();
  await deliver(id);
  assert.equal((await request('admin/events/' + id)).body.event.status, 'delivered');
  const exhausted = (await ingest()).body.events[0].id;
  await db
    .prepare("UPDATE events SET status = 'processing', attempts = 8, lease_until = 0 WHERE id = ?")
    .bind(exhausted)
    .run();
  await mf.dispatchFetch('https://omnidock.test/__test/maintenance');
  assert.equal((await request('admin/events/' + exhausted)).body.event.status, 'failed');
});
test('source scoping and revoked keys block receipt access and writes', async () => {
  const existing = (await ingest()).body.events[0].id;
  const source = (await request('admin/sources', { name: 'Other', website_url: 'https://other.example' }))
    .body.id;
  const key = (await request('admin/keys', { name: 'Other key', source_id: source })).body;
  assert.equal(
    (await request('v1/events/' + existing, undefined, 'GET', { Authorization: 'Bearer ' + key.token })).res
      .status,
    404,
  );
  await request('admin/keys/' + key.id, undefined, 'DELETE');
  assert.equal(
    (await request('v1/events/' + existing, undefined, 'GET', { Authorization: 'Bearer ' + key.token })).res
      .status,
    401,
  );
});
test('viewer can read but cannot mutate; logout invalidates the server session', async () => {
  assert.equal(
    (
      await request('admin/users', {
        email: 'viewer@example.com',
        name: 'Read Only',
        role: 'viewer',
        password: 'viewer-test-password',
      })
    ).res.status,
    201,
  );
  const ownerCookie = cookie,
    ownerCsrf = csrf;
  const signed = await request('auth/login', {
    email: 'viewer@example.com',
    password: 'viewer-test-password',
  });
  cookie = signed.res.headers.get('set-cookie')!.split(';')[0];
  csrf = (await request('auth/session')).body.csrf;
  assert.equal((await request('admin/sources')).res.status, 200);
  assert.equal(
    (await request('admin/sources', { name: 'Bad', website_url: 'https://bad.example' })).res.status,
    403,
  );
  assert.equal((await request('admin/keys', { name: 'Bad', source_id: sourceId })).res.status, 403);
  assert.equal((await request('admin/meta/keys')).res.status, 200);
  assert.equal((await request('admin/meta/keys', { name: 'Bad', access_token: metaToken })).res.status, 403);
  assert.equal((await request('admin/meta/pixels', { name: 'Bad', id: '34567890' })).res.status, 403);
  assert.equal((await request('admin/linkedin/keys')).res.status, 200);
  assert.equal((await request('admin/linkedin/keys', {})).res.status, 403);
  assert.equal((await request('admin/linkedin/keys/any/sync', {})).res.status, 403);
  assert.equal((await request('admin/linkedin/connections', {})).res.status, 403);
  assert.equal((await request('admin/users')).res.status, 403);
  const old = cookie;
  await request('auth/logout', {});
  assert.equal((await request('admin/sources', undefined, 'GET', { Cookie: old })).res.status, 401);
  cookie = ownerCookie;
  csrf = ownerCsrf;
});
test('read APIs expose no credentials and report actual aggregates', async () => {
  const overview = await request('admin/overview');
  assert.equal(overview.res.status, 200);
  assert.ok(overview.body.total > 0);
  assert.ok(overview.body.delivered > 0);
  const events = await request('admin/events');
  assert.equal(events.res.status, 200);
  assert.equal('payload_cipher' in events.body.items[0], false);
  assert.equal(JSON.stringify(events.body).includes('buyer@example.com'), false);
  const system = await request('admin/system');
  assert.equal(system.body.database, 'ok');
  assert.equal(system.body.encryption_configured, true);
  assert.match(system.res.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
  assert.equal(system.res.headers.get('cache-control'), 'no-store');
  assert.equal((await request('missing')).res.status, 404);
  assert.equal((await request('admin/events?page=1.5')).res.status, 422);
});

test('native queue handler acknowledges a durable result and cron trigger runs', async () => {
  const id = (await ingest()).body.events[0].id;
  const service = await mf.getWorker();
  const result = await service.queue('omnidock-deliveries', [
    { id: 'native-message', timestamp: new Date(), attempts: 1, body: { eventId: id } },
  ]);
  assert.equal(result.outcome, 'ok');
  assert.ok(result.ackAll || result.explicitAcks.includes('native-message'));
  assert.equal((await request('admin/events/' + id)).body.event.status, 'delivered');
  assert.equal((await service.scheduled({ cron: '* * * * *' })).outcome, 'ok');
});

test('Meta redirects never forward credentials or report success', async () => {
  const id = (await ingest()).body.events[0].id;
  upstreamStatus = 302;
  upstreamBody = { events_received: 1 };
  const before = sent.length;
  await deliver(id);
  assert.equal(sent.length, before + 1);
  assert.equal((await request('admin/events/' + id)).body.event.status, 'failed');
  upstreamStatus = 200;
});

test('expired event payload and old terminal metadata are removed on schedule', async () => {
  const id = (await ingest()).body.events[0].id;
  await db
    .prepare("UPDATE events SET status = 'failed', event_time = ? WHERE id = ?")
    .bind(Math.floor(Date.now() / 1000) - 8 * 86400, id)
    .run();
  const service = await mf.getWorker();
  await service.scheduled({ cron: '* * * * *' });
  assert.equal(
    (await db.prepare('SELECT payload_cipher FROM events WHERE id = ?').bind(id).first<any>()).payload_cipher,
    null,
  );
  assert.equal((await request('admin/events/' + id + '/retry', {})).res.status, 409);
  await db
    .prepare('UPDATE events SET created_at = ? WHERE id = ?')
    .bind(Math.floor(Date.now() / 1000) - 31 * 86400, id)
    .run();
  await service.scheduled({ cron: '* * * * *' });
  assert.equal(await db.prepare('SELECT id FROM events WHERE id = ?').bind(id).first(), null);
});

test('saved keys and pixels can be reused; rotation affects both sites, pause retains queued work', async () => {
  const keys = await request('admin/meta/keys');
  const key = keys.body.find((item: any) => item.id !== legacyConnection);
  assert.deepEqual(Object.keys(key).sort(), ['active', 'connections', 'created_at', 'id', 'name', 'updated_at'].sort());
  const created = await request('admin/connections', { source: { name: 'App', website_url: 'https://app.example' }, provider: 'meta', dataset_id: '123456789', meta_key_id: key.id, test_mode: false });
  assert.equal(created.res.status, 201, JSON.stringify(created.body));
  const app = (await request('admin/sources')).body.find((source: any) => source.website_url === 'https://app.example');
  assert.equal((await request('admin/meta/pixels')).body.filter((pixel: any) => pixel.id === '123456789').length, 1);
  assert.equal((await request('admin/meta/keys')).body.find((item: any) => item.id === key.id).connections, 2);
  const nextToken = 'rotated-private-meta-token-2026';
  assert.equal((await request('admin/meta/keys/' + key.id, { name: 'Shared Meta', access_token: nextToken, active: true }, 'PATCH')).res.status, 200);
  const siteEvent = (await ingest()).body.events[0].id;
  const appKey = (await request('admin/keys', { source_id: app.id, name: 'App server' })).body;
  const appEvent = (await request('v1/events', { consent: true, data: [{ ...event(), event_source_url: 'https://app.example/register' }] }, 'POST', { Authorization: 'Bearer ' + appKey.token })).body.events[0].id;
  await request('admin/meta/keys/' + key.id, { name: 'Shared Meta', active: false }, 'PATCH');
  const count = sent.length;
  await deliver(siteEvent);
  assert.equal(sent.length, count);
  assert.equal((await request('admin/events/' + siteEvent)).body.event.attempts, 0);
  assert.equal((await ingest()).res.status, 409);
  await request('admin/meta/keys/' + key.id, { name: 'Shared Meta', active: true }, 'PATCH');
  await db.prepare('UPDATE events SET next_attempt_at = 0 WHERE id = ?').bind(siteEvent).run();
  await deliver(siteEvent); await deliver(appEvent);
  assert.deepEqual(sent.slice(-2).map(item => item.authorization), ['Bearer ' + nextToken, 'Bearer ' + nextToken]);
  assert.equal(JSON.stringify((await request('admin/connections')).body).includes(nextToken), false);
  assert.equal(JSON.stringify((await request('admin/meta/keys')).body).includes(nextToken), false);
  // Restore the expected token for the remaining integration checks.
  await request('admin/meta/keys/' + key.id, { name: 'Shared Meta', access_token: metaToken, active: true }, 'PATCH');
});

test('invalid selections do not create orphan websites; pixel identity stays immutable', async () => {
  const invalid = await request('admin/connections', { source: { name: 'Invalid', website_url: 'https://invalid.example' }, provider: 'meta', dataset_id: '123456789', meta_key_id: crypto.randomUUID(), test_mode: false });
  assert.equal(invalid.res.status, 422);
  assert.equal(await db.prepare('SELECT id FROM sources WHERE website_url=?').bind('https://invalid.example').first(), null);
  assert.equal((await request('admin/meta/pixels', { id: '123456789', name: 'Duplicate' })).res.status, 409);
  assert.equal((await request('admin/meta/pixels/123456789', { id: '123456789', name: 'Shared Pixel' }, 'PATCH')).res.status, 200);
  assert.equal((await request('admin/meta/pixels/123456789', { id: '4567890', name: 'Other' }, 'PATCH')).res.status, 409);
  assert.equal((await request('admin/connections/' + connectionId, { source_id: sourceId, dataset_id: '4567890', provider: 'meta', test_mode: false }, 'PATCH')).res.status, 409);
});

test('Cloudflare ingress queues persist once, reject Pixel/origin mismatches and never expose a public bypass', async () => {
  const service = await mf.getWorker();
  const item = event('queue-source-event');
  const envelope = { version: 1, origin: 'https://shop.example', pixel_id: '123456789', consent: true, data: [item] };
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await service.queue('omnidock-ingress', [{ id: 'incoming-' + attempt, timestamp: new Date(), attempts: 1, body: envelope }]);
    assert.ok(result.ackAll || result.explicitAcks.includes('incoming-' + attempt));
  }
  assert.equal((await db.prepare('SELECT count(*) AS n FROM events WHERE event_id=?').bind(item.event_id).first<any>()).n, 1);
  for (const override of [{ pixel_id: '99999999' }, { origin: 'https://unregistered.example' }, { data: [{ ...item, event_source_url: 'https://other.example/private' }] }]) {
    const result = await service.queue('omnidock-ingress', [{ id: 'bad', timestamp: new Date(), attempts: 1, body: { ...envelope, ...override } }]);
    assert.ok(!result.ackAll && !result.explicitAcks.includes('bad'));
  }
  const denied = await service.queue('omnidock-ingress', [{ id: 'denied', timestamp: new Date(), attempts: 1, body: { ...envelope, consent: false } }]);
  assert.ok(denied.ackAll || denied.explicitAcks.includes('denied'));
  assert.equal((await request('v1/events', envelope)).res.status, 401);
});

async function ingestLinkedIn(events: unknown[] = [event()], consent = true) {
  return request('v1/events', { consent, provider: 'linkedin', data: events }, 'POST', { Authorization: 'Bearer ' + token });
}
const linkedinMappings = [{ event_name: 'Purchase', conversion_id: '111' }, { event_name: 'CompleteRegistration', conversion_id: '555' }];

test('LinkedIn keys verify before storage, import only own Direct API rules and never reveal credentials', async () => {
  const input = { name: 'LinkedIn account', account_id: linkedinAccount, access_token: linkedinToken, active: true };
  linkedinRulesStatus = 401;
  const rejected = await request('admin/linkedin/keys', input);
  assert.equal(rejected.res.status, 422);
  assert.equal(JSON.stringify(rejected.body).includes(linkedinToken), false);
  assert.equal((await request('admin/linkedin/keys')).body.length, 0);
  linkedinRulesStatus = 200;
  const created = await request('admin/linkedin/keys', input);
  assert.equal(created.res.status, 201, JSON.stringify(created.body));
  linkedinKeyId = created.body.id;
  assert.equal(created.body.imported, 3);
  const saved = await db.prepare('SELECT * FROM linkedin_keys WHERE id=?').bind(linkedinKeyId).first<any>();
  assert.equal(await decrypt(saved.token_cipher, encryptionKey, saved.cipher_context), linkedinToken);
  assert.equal(saved.token_cipher.includes(linkedinToken), false);
  const keys = await request('admin/linkedin/keys');
  assert.equal('token_cipher' in keys.body[0], false);
  assert.equal('cipher_context' in keys.body[0], false);
  assert.equal(JSON.stringify(keys.body).includes(linkedinToken), false);
  assert.deepEqual((await request('admin/linkedin/conversions')).body.map((r: any) => r.id).sort(), ['111', '222', '555']);
  assert.equal(linkedinSent.length, 0, 'Key verification must never send conversion events');
});

test('LinkedIn connection validates mappings and stays separate from the same source Meta connection', async () => {
  const input = { source_id: sourceId, linkedin_key_id: linkedinKeyId, active: true, mappings: linkedinMappings };
  for (const mappings of [[{ event_name: 'Purchase', conversion_id: '999' }], [{ event_name: 'Purchase', conversion_id: '222' }], [linkedinMappings[0], linkedinMappings[0]]])
    assert.equal((await request('admin/linkedin/connections', { ...input, mappings })).res.status, 422);
  const created = await request('admin/linkedin/connections', input);
  assert.equal(created.res.status, 201, JSON.stringify(created.body));
  linkedinConnectionId = created.body.id;
  assert.equal((await request('admin/linkedin/connections', input)).res.status, 409);
  const connections = (await request('admin/connections')).body;
  const saved = connections.find((c: any) => c.id === linkedinConnectionId);
  assert.equal(saved.provider, 'linkedin');
  assert.equal(saved.test_mode, 0);
  assert.deepEqual(saved.mappings.sort((a: any, b: any) => a.event_name.localeCompare(b.event_name)), [...linkedinMappings].reverse());
  assert.equal(connections.filter((c: any) => c.source_id === sourceId).length, 2);
  assert.equal(JSON.stringify(connections).includes(linkedinToken), false);
  assert.equal('token_cipher' in saved, false);
  assert.equal((await request('admin/connections/' + linkedinConnectionId, { source_id: sourceId, provider: 'meta', dataset_id: linkedinAccount, test_mode: false }, 'PATCH')).res.status, 409);
  assert.equal((await request('admin/linkedin/connections/' + connectionId, input, 'PATCH')).res.status, 404);
});

test('LinkedIn all-or-nothing validation, consent and provider-scoped deduplication', async () => {
  const before = (await request('admin/events?provider=linkedin')).body.total;
  assert.equal((await ingestLinkedIn([event()], false)).body.skipped, 1);
  const mixed = await ingestLinkedIn([event(), { ...event(), event_name: 'UnmappedEvent' }]);
  assert.equal(mixed.res.status, 422);
  assert.equal(mixed.body.code, 'LINKEDIN_MAPPING_REQUIRED');
  assert.equal((await request('admin/events?provider=linkedin')).body.total, before);
  const item = event('both-platforms');
  const meta = await ingest([item]);
  const receipt = await ingestLinkedIn([item]);
  assert.equal(receipt.res.status, 202, JSON.stringify(receipt.body));
  assert.notEqual(meta.body.events[0].id, receipt.body.events[0].id);
  const duplicate = await ingestLinkedIn([item]);
  assert.equal(duplicate.body.duplicates, 1);
  assert.equal(duplicate.body.events[0].id, receipt.body.events[0].id);
  const metaCount = sent.length;
  await Promise.all([deliver(receipt.body.events[0].id), deliver(receipt.body.events[0].id)]);
  assert.equal(sent.length, metaCount);
  assert.equal(linkedinSent.length, 1);
  assert.equal(linkedinSent[0].authorization, 'Bearer ' + linkedinToken);
  assert.equal(linkedinSent[0].body.conversion, 'urn:lla:llaPartnerConversion:111');
  assert.equal(linkedinSent[0].body.eventId, item.event_id);
  assert.equal(linkedinSent[0].body.conversionHappenedAt, item.event_time * 1000);
  assert.deepEqual(linkedinSent[0].body.user.userIds, [{ idType: 'SHA256_EMAIL', idValue: await sha256('buyer@example.com') }]);
  const detail = (await request('admin/events/' + receipt.body.events[0].id)).body;
  assert.equal(detail.event.status, 'delivered');
  assert.equal(detail.event.provider, 'linkedin');
  assert.equal(detail.attempts[0].http_status, 201);
  assert.equal(detail.event.event_source_url, 'https://shop.example/thanks');
  assert.equal((await db.prepare('SELECT payload_cipher FROM events WHERE id=?').bind(detail.event.id).first<any>()).payload_cipher, null);
  assert.equal((await request('admin/events?provider=linkedin')).body.items.every((e: any) => e.provider === 'linkedin'), true);
});

test('LinkedIn retry retains original rule and event identity after mapping changes; 401 is permanent', async () => {
  const item = event();
  const id = (await ingestLinkedIn([item])).body.events[0].id;
  linkedinStatus = 429;
  await deliver(id);
  const retry = (await request('admin/events/' + id)).body;
  assert.equal(retry.event.status, 'retry');
  assert.ok(retry.event.next_attempt_at >= Math.floor(Date.now() / 1000) + 115);
  assert.equal(JSON.stringify(retry).includes(linkedinToken), false);
  const update = { source_id: sourceId, linkedin_key_id: linkedinKeyId, active: true, mappings: [{ event_name: 'Purchase', conversion_id: '555' }] };
  assert.equal((await request('admin/linkedin/connections/' + linkedinConnectionId, update, 'PATCH')).res.status, 200);
  linkedinStatus = 201;
  await db.prepare('UPDATE events SET next_attempt_at=0 WHERE id=?').bind(id).run();
  await deliver(id);
  assert.equal(linkedinSent.at(-1)!.body.conversion, 'urn:lla:llaPartnerConversion:111');
  assert.equal(linkedinSent.at(-1)!.body.eventId, item.event_id);
  assert.equal((await request('admin/events/' + id)).body.attempts.length, 2);
  const permanent = (await ingestLinkedIn()).body.events[0].id;
  linkedinStatus = 401; await deliver(permanent);
  assert.equal((await request('admin/events/' + permanent)).body.event.status, 'failed');
  linkedinStatus = 201;
  await request('admin/linkedin/connections/' + linkedinConnectionId, { ...update, mappings: linkedinMappings }, 'PATCH');
});

test('LinkedIn shared key rotation, paused key and refreshed disabled rules preserve queued work', async () => {
  const app = (await request('admin/sources')).body.find((source: any) => source.website_url === 'https://app.example');
  assert.equal((await request('admin/linkedin/connections', { source_id: app.id, linkedin_key_id: linkedinKeyId, active: true, mappings: linkedinMappings })).res.status, 201);
  assert.equal((await request('admin/linkedin/keys')).body[0].connections, 2);
  const overview = (await request('admin/overview')).body;
  assert.equal(overview.linkedin_connections, 2);
  assert.equal(overview.meta_connections, 2);
  assert.equal(overview.connections, 4);
  const appToken = (await request('admin/keys', { source_id: app.id, name: 'LinkedIn server' })).body.token;
  const appId = (await request('v1/events', { consent: true, provider: 'linkedin', data: [{ ...event(), event_source_url: 'https://app.example/register' }] }, 'POST', { Authorization: 'Bearer ' + appToken })).body.events[0].id;
  const id = (await ingestLinkedIn()).body.events[0].id;
  const input = { name: 'Shared LinkedIn', account_id: linkedinAccount, active: false };
  assert.equal((await request('admin/linkedin/keys/' + linkedinKeyId, input, 'PATCH')).res.status, 200);
  const count = linkedinSent.length;
  await deliver(id);
  assert.equal(linkedinSent.length, count);
  assert.equal((await request('admin/events/' + id)).body.event.attempts, 0);
  assert.equal((await ingestLinkedIn()).res.status, 409);
  const rotated = 'rotated-linkedin-test-token-2026';
  await request('admin/linkedin/keys/' + linkedinKeyId, { ...input, active: true, access_token: rotated }, 'PATCH');
  linkedinRules[0].enabled = false;
  assert.equal((await request('admin/linkedin/keys/' + linkedinKeyId + '/sync', {})).res.status, 200);
  await db.prepare('UPDATE events SET next_attempt_at=0 WHERE id=?').bind(id).run();
  await deliver(id);
  assert.equal((await request('admin/events/' + id)).body.event.error_code, 'RULE_PAUSED');
  assert.equal((await request('admin/events/' + id)).body.event.attempts, 0);
  linkedinRules[0].enabled = true;
  await request('admin/linkedin/keys/' + linkedinKeyId + '/sync', {});
  await db.prepare('UPDATE events SET next_attempt_at=0 WHERE id=?').bind(id).run();
  await deliver(id); await deliver(appId);
  assert.deepEqual(linkedinSent.slice(-2).map(s => s.authorization), ['Bearer ' + rotated, 'Bearer ' + rotated]);
  assert.equal(JSON.stringify((await request('admin/connections')).body).includes(rotated), false);
});

test('LinkedIn queue v2 requires matching account and explicit provider; Meta v1 never fans out', async () => {
  const service = await mf.getWorker();
  const item = event('linkedin-ingress-v2');
  const envelope = { version: 2, provider: 'linkedin', origin: 'https://shop.example', account_id: linkedinAccount, consent: true, data: [item] };
  const result = await service.queue('omnidock-ingress', [{ id: 'linkedin-ingress', timestamp: new Date(), attempts: 1, body: envelope }]);
  assert.ok(result.ackAll || result.explicitAcks.includes('linkedin-ingress'));
  const rows = (await db.prepare('SELECT provider, dataset_id FROM events WHERE event_id=?').bind(item.event_id).all()).results;
  assert.deepEqual(rows, [{ provider: 'linkedin', dataset_id: '111' }]);
  for (const override of [{ account_id: '999' }, { provider: 'meta' }]) {
    const rejected = await service.queue('omnidock-ingress', [{ id: 'linkedin-bad', timestamp: new Date(), attempts: 1, body: { ...envelope, ...override } }]);
    assert.ok(!rejected.ackAll && !rejected.explicitAcks.includes('linkedin-bad'));
  }
  const v1 = { version: 1, origin: envelope.origin, pixel_id: '123456789', consent: true, data: [event('meta-after-linkedin')] };
  await service.queue('omnidock-ingress', [{ id: 'meta-only', timestamp: new Date(), attempts: 1, body: v1 }]);
  assert.deepEqual((await db.prepare('SELECT provider FROM events WHERE event_id=?').bind('meta-after-linkedin').all()).results, [{ provider: 'meta' }]);
});

const googleMappings = [{ event_name: 'Purchase', conversion_id: '111', mode: 'leads' }, { event_name: 'CompleteRegistration', conversion_id: '222', mode: 'enhancement' }];
const googleEvent = (id = crypto.randomUUID(), operation = 'leads') => ({ ...event(id), google: { operation, ad_user_data: 'GRANTED', ad_personalization: 'DENIED', order_id: id } });
async function ingestGoogle(data: unknown[] = [googleEvent()], extra = {}) {
  return request('v1/events', { consent: true, provider: 'google', data, ...extra }, 'POST', { Authorization: 'Bearer ' + token });
}
test('Google verifies OAuth and account before storing encrypted shared keys, with no conversion uploads', async () => {
  const input = { name: 'Google account', account_id: '123-456-7890', credentials: googleCredential, active: true };
  googleOauthStatus = 400;
  assert.equal((await request('admin/google/keys', input)).res.status, 422);
  assert.equal((await request('admin/google/keys')).body.length, 0);
  googleOauthStatus = 200;
  const created = await request('admin/google/keys', input);
  assert.equal(created.res.status, 201, JSON.stringify(created.body)); googleKeyId = created.body.id;
  assert.equal(created.body.imported, 3); assert.equal(googleSent.length, 0);
  const saved = await db.prepare('SELECT * FROM google_keys WHERE id=?').bind(googleKeyId).first<any>();
  assert.deepEqual(JSON.parse(await decrypt(saved.token_cipher, encryptionKey, saved.cipher_context)), googleCredential);
  const keys = (await request('admin/google/keys')).body;
  assert.equal(keys[0].account_id, googleAccount); assert.equal('token_cipher' in keys[0], false);
  assert.equal(JSON.stringify(keys).includes(googleCredential.client_secret), false);
});
test('Google connection enforces target type, paused rules and per-site provider isolation', async () => {
  const input = { source_id: sourceId, google_key_id: googleKeyId, active: true, mappings: googleMappings };
  for (const mappings of [[{ ...googleMappings[0], conversion_id: '222' }], [{ ...googleMappings[1], conversion_id: '333' }], [googleMappings[0], googleMappings[0]]])
    assert.equal((await request('admin/google/connections', { ...input, mappings })).res.status, 422);
  const created = await request('admin/google/connections', input);
  assert.equal(created.res.status, 201, JSON.stringify(created.body)); googleConnectionId = created.body.id;
  const connections = (await request('admin/connections')).body;
  assert.equal(connections.filter((c: any) => c.source_id === sourceId).length, 3);
  assert.equal(connections.find((c: any) => c.id === googleConnectionId).google_mappings.length, 2);
  assert.equal((await request('admin/overview')).body.google_connections, 1);
  assert.equal((await request('admin/google/connections', input)).res.status, 409);
});
test('Google batch validation and consent are atomic; validate_only does not persist or count conversions', async () => {
  const count = (await request('admin/events?provider=google')).body.total;
  assert.equal((await ingestGoogle([googleEvent(), { ...googleEvent(), event_name: 'Unmapped' }])).res.status, 422);
  assert.equal((await ingestGoogle([googleEvent()], { consent: false })).body.skipped, 1);
  assert.equal((await ingestGoogle([{ ...googleEvent(), google: { ...googleEvent().google, ad_user_data: 'DENIED' } }])).res.status, 422);
  const validated = await ingestGoogle([googleEvent()], { validate_only: true });
  assert.equal(validated.res.status, 200); assert.equal(validated.body.valid, true); assert.equal(validated.body.accepted, 0);
  assert.equal(googleSent.at(-1)!.body.validateOnly, true);
  assert.equal((await request('admin/events?provider=google')).body.total, count);
});
test('Google durable delivery submits once and polls processing status without consuming upload retry budget', async () => {
  const item = googleEvent(); const receipt = await ingestGoogle([item]);
  assert.equal(receipt.res.status, 202, JSON.stringify(receipt.body));
  const id = receipt.body.events[0].id;
  assert.equal((await ingestGoogle([item])).body.duplicates, 1);
  const newIdRetry = await ingestGoogle([{ ...item, event_id: crypto.randomUUID() }]);
  assert.equal(newIdRetry.body.duplicates, 1); assert.equal(newIdRetry.body.events[0].id, id);
  // Waiting at the producer/outbox must not use up Google's processing deadline.
  await db.prepare('UPDATE events SET created_at=created_at-4*86400 WHERE id=?').bind(id).run();
  const before = googleSent.length;
  await deliver(id);
  const submitted = (await request('admin/events/' + id)).body;
  assert.equal(submitted.event.status, 'retry'); assert.ok(submitted.event.google_request_id);
  assert.ok((await db.prepare('SELECT google_submitted_at FROM events WHERE id=?').bind(id).first<any>()).google_submitted_at > Date.now()/1000-60);
  assert.equal(submitted.event.attempts, 0); assert.equal(submitted.event.delivered_at, null);
  for (let i = 0; i < 9; i++) { await db.prepare('UPDATE events SET next_attempt_at=0 WHERE id=?').bind(id).run(); await deliver(id); }
  assert.equal(googleSent.length, before + 1);
  assert.equal((await request('admin/events/' + id)).body.event.attempts, 0);
  googleProcessing = 'SUCCESS';
  await db.prepare('UPDATE events SET next_attempt_at=0 WHERE id=?').bind(id).run(); await deliver(id);
  const complete = (await request('admin/events/' + id)).body;
  assert.equal(complete.event.status, 'delivered'); assert.equal(complete.event.delivery_mode, 'leads');
  assert.equal((await db.prepare('SELECT payload_cipher FROM events WHERE id=?').bind(id).first<any>()).payload_cipher, null);
  assert.equal(JSON.stringify(complete).includes('buyer@example.com'), false);
});
test('Google enhanced web, restatement and retraction target existing transaction; partial failures are not acceptance', async () => {
  const registration = { ...googleEvent(crypto.randomUUID(), 'enhancement'), event_name: 'CompleteRegistration' };
  const id = (await ingestGoogle([registration])).body.events[0].id;
  await deliver(id);
  assert.equal(googleSent.at(-1)!.body.conversionAdjustments[0].orderId, registration.event_id);
  assert.equal((await request('admin/events/' + id)).body.event.status, 'delivered');
  for (const operation of ['restatement', 'retraction']) {
    const adjusted = { ...registration, event_id: crypto.randomUUID(), event_time: registration.event_time - 86400 * 2, google: { ...registration.google, operation, adjustment_time: Math.floor(Date.now() / 1000) } };
    const receipt = await ingestGoogle([adjusted]); assert.equal(receipt.res.status, 202, JSON.stringify(receipt.body));
    await deliver(receipt.body.events[0].id);
    assert.equal(googleSent.at(-1)!.body.conversionAdjustments[0].adjustmentType, operation.toUpperCase());
  }
  googlePartialFailure = true;
  const failed = (await ingestGoogle([{ ...registration, event_id: crypto.randomUUID(), google: { ...registration.google, order_id: crypto.randomUUID() } }])).body.events[0].id;
  await deliver(failed);
  assert.equal((await request('admin/events/' + failed)).body.event.status, 'failed');
  assert.equal(JSON.stringify((await request('admin/events/' + failed)).body).includes(googleCredential.refresh_token), false);
  googlePartialFailure = false;
});
test('Google paused credentials retain pending events and rule sync suspends delivery without uploading', async () => {
  const id = (await ingestGoogle()).body.events[0].id;
  const input = { name: 'Google account', account_id: googleAccount, active: false };
  await request('admin/google/keys/' + googleKeyId, input, 'PATCH');
  const count = googleSent.length;
  await deliver(id); assert.equal(googleSent.length, count);
  assert.equal((await request('admin/events/' + id)).body.event.attempts, 0);
  await request('admin/google/keys/' + googleKeyId, { ...input, active: true }, 'PATCH');
  googleRuleEnabled = false;
  await request('admin/google/keys/' + googleKeyId + '/sync', {});
  await db.prepare('UPDATE events SET next_attempt_at=0 WHERE id=?').bind(id).run(); await deliver(id);
  assert.equal((await request('admin/events/' + id)).body.event.error_code, 'RULE_PAUSED');
  assert.equal(googleSent.length, count);
  googleRuleEnabled = true; await request('admin/google/keys/' + googleKeyId + '/sync', {});
});
test('Google deduplication across sites does not expose another source receipt', async () => {
  const item = googleEvent(); const original = (await ingestGoogle([item])).body.events[0].id;
  const source = await request('admin/sources', { name: 'Second Google site', website_url: 'https://second.example' });
  const created = await request('admin/google/connections', { source_id: source.body.id, google_key_id: googleKeyId, active: true, mappings: googleMappings });
  assert.equal(created.res.status, 201);
  const key = await request('admin/keys', { source_id: source.body.id, name: 'Second Google producer' });
  const duplicate = await request('v1/events', { consent: true, provider: 'google', data: [{ ...item, event_id: crypto.randomUUID(), event_source_url: 'https://second.example/register' }] }, 'POST', { Authorization: 'Bearer ' + key.body.token });
  assert.equal(duplicate.body.accepted, 0); assert.equal(duplicate.body.duplicates, 1);
  assert.equal(duplicate.body.events[0].status, 'duplicate'); assert.equal('id' in duplicate.body.events[0], false);
  assert.equal((await request('v1/events/' + original, undefined, 'GET', { Authorization: 'Bearer ' + key.body.token })).res.status, 404);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM events WHERE google_transaction_id=?').bind(item.google.order_id).first<any>()).n, 1);
});
test('Google failed-payload retention follows upload windows; delivered payloads stay cleared', async () => {
  const lead = (await ingestGoogle([{ ...googleEvent(), event_time: Math.floor(Date.now()/1000)-8*86400 }])).body.events[0].id;
  const web = (await ingestGoogle([{ ...googleEvent(crypto.randomUUID(), 'enhancement'), event_name: 'CompleteRegistration' }])).body.events[0].id;
  await db.prepare("UPDATE events SET status='failed' WHERE id IN (?, ?)").bind(lead, web).run();
  await db.prepare('UPDATE events SET event_time=event_time-2*86400 WHERE id=?').bind(web).run();
  await mf.dispatchFetch('https://omnidock.test/__test/maintenance');
  assert.ok((await db.prepare('SELECT payload_cipher FROM events WHERE id=?').bind(lead).first<any>()).payload_cipher);
  assert.equal((await db.prepare('SELECT payload_cipher FROM events WHERE id=?').bind(web).first<any>()).payload_cipher, null);
});
test('Google queue v3 requires explicit provider and conversion account; Meta remains independent', async () => {
  const service = await mf.getWorker(); const item = googleEvent('google-queue-v3');
  const body = { version: 3, provider: 'google', origin: 'https://shop.example', account_id: googleAccount, consent: true, data: [item] };
  const result = await service.queue('omnidock-ingress', [{ id: 'google-queue', timestamp: new Date(), attempts: 1, body }]);
  assert.ok(result.ackAll || result.explicitAcks.includes('google-queue'));
  assert.deepEqual((await db.prepare('SELECT provider, dataset_id FROM events WHERE event_id=?').bind(item.event_id).all()).results, [{ provider: 'google', dataset_id: '111' }]);
  const invalid = await service.queue('omnidock-ingress', [{ id: 'google-bad', timestamp: new Date(), attempts: 1, body: { ...body, account_id: '0000000000' } }]);
  assert.ok(!invalid.ackAll && !invalid.explicitAcks.includes('google-bad'));
});
test('configured public sites share a fixture dataset with isolated sources and paired event IDs', async () => {
  const key = await request('admin/meta/keys', {name:'Shared audience test',access_token:metaToken});
  assert.equal(key.res.status,201);
  for (const host of ['one.example','two.example','three.example']) {
    const connection = await request('admin/connections', {provider:'meta',source:{name:host,website_url:'https://'+host,active:true},
      dataset_id:'123450987654321',meta_key_id:key.body.id,api_version:'v26.0',test_mode:true,test_event_code:'TEST123',active:true});
    assert.equal(connection.res.status,201,JSON.stringify(connection.body));
    const eventId = crypto.randomUUID();
    const body={event_name:'PageView',event_id:eventId,event_time:Math.floor(Date.now()/1000),consent:true,
      path:'/bilgi',visitor:crypto.randomUUID(),fbp:'fb.1.1791025200000.123456',
      visit:{session_id:crypto.randomUUID(),page_id:eventId,page_depth:2,returning:true,referrer:'https://'+host+'/',duration_ms:0}};
    const headers={'Content-Type':'application/json',Origin:'https://'+host,'CF-Connecting-IP':'198.51.100.31',
      'User-Agent':'Mozilla/5.0 audience test',Cookie:'dz_meta_consent=yes'};
    const call=(payload:unknown=body,extra={})=>mf.dispatchFetch('https://'+host+'/api/meta/events',{
      method:'POST',headers:{...headers,...extra},body:JSON.stringify(payload)});
    assert.equal((await call(body,{Cookie:''})).status,403);
    assert.equal((await call(body,{Origin:'https://evil.example'})).status,403);
    assert.equal((await call(body,{'Sec-GPC':'1'})).status,204);
    assert.equal((await call({...body,path:'/admin/users'})).status,422);
    assert.equal((await call({...body,path:'/%61dmin/users'})).status,422);
    assert.equal((await call({...body,path:'/bilgi?email=private@example.com'})).status,422);
    assert.equal((await call({...body,email:'private@example.com'})).status,422);
    const response=await call();
    assert.equal(response.status,202,await response.clone().text());
    const receipt=await response.json() as Receipt;
    assert.equal(receipt.accepted,1);
    assert.equal(((await (await call()).json()) as Receipt).duplicates,1);
    const stored=await db.prepare('SELECT payload_cipher,source_id FROM events WHERE event_id=?').bind(body.event_id).first<any>();
    const payload=JSON.parse(await decrypt(stored.payload_cipher,encryptionKey,'event:'+receipt.events[0].id));
    assert.equal(payload.data[0].event_id,body.event_id);
    assert.equal(payload.data[0].event_source_url,'https://'+host+'/bilgi');
    assert.equal(payload.data[0].user_data.fbp,body.fbp);
    assert.deepEqual(payload.data[0].user_data.external_id,[await sha256(host+':'+body.visitor)]);
    assert.equal(payload.data[0].visit,undefined);
    assert.equal((await call({...body,kind:'visit',visit:{...body.visit,duration_ms:15000}})).status,200);
    const detail=(await request('admin/events/'+receipt.events[0].id)).body.event;
    assert.equal(detail.page_domain,host); assert.equal(detail.page_depth,2);
    assert.equal(detail.referrer,'https://'+host+'/'); assert.equal(detail.duration_ms,15000);
    assert.equal(detail.returning,1);
    assert.equal((await db.prepare('SELECT count(*) AS n FROM events WHERE source_id=?').bind(stored.source_id).first<any>()).n,1);
  }
});
test('domain filtering, visit metadata and monotonic heartbeats remain separate from provider delivery', async () => {
  const item = event();
  const visit = { session_id: crypto.randomUUID(), page_id: crypto.randomUUID(), page_depth: 3, returning: true,
    referrer: 'https://search.example/path?q=private#secret', duration_ms: 0, country: 'TR' };
  const result = await ingest([{ ...item, visit }]);
  assert.equal(result.res.status, 202);
  const id = result.body.events[0].id;
  const payloadRow = await db.prepare('SELECT payload_cipher FROM events WHERE id=?').bind(id).first<any>();
  assert.equal(JSON.parse(await decrypt(payloadRow.payload_cipher, encryptionKey, 'event:'+id)).data[0].visit, undefined);
  const detail = (await request('admin/events/'+id)).body.event;
  assert.equal(detail.country,'TR'); assert.equal(detail.page_depth,3); assert.equal(detail.returning,1);
  assert.equal(detail.referrer,'https://search.example/path'); assert.equal(detail.page_domain,'shop.example');
  assert.equal(detail.duration_ms,0);
  const service = await mf.getWorker();
  const before = (await db.prepare('SELECT count(*) AS n FROM events').first<any>()).n;
  const connection = await db.prepare('SELECT dataset_id FROM connections WHERE id=?').bind(connectionId).first<any>();
  for (const duration_ms of [31000, 15000, 31000]) {
    const queued = await service.queue('omnidock-ingress', [{ id:crypto.randomUUID(), timestamp:new Date(), attempts:1,
      body:{version:4,origin:'https://shop.example',pixel_id:connection.dataset_id,consent:true,page_url:item.event_source_url,visit:{...visit,duration_ms}} }]);
    assert.ok(queued.ackAll || queued.explicitAcks.length === 1);
  }
  assert.equal((await request('admin/events/'+id)).body.event.duration_ms,31000);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM events').first<any>()).n,before);
  const otherSession = await service.queue('omnidock-ingress', [{id:'wrong-session',timestamp:new Date(),attempts:1,
    body:{version:4,origin:'https://shop.example',pixel_id:connection.dataset_id,consent:true,page_url:item.event_source_url,visit:{...visit,session_id:crypto.randomUUID(),duration_ms:80000}}}]);
  assert.ok(otherSession.ackAll || otherSession.explicitAcks.length === 1);
  assert.equal((await request('admin/events/'+id)).body.event.duration_ms,31000);
  const filtered = (await request('admin/events?domain=shop.example')).body;
  assert.ok(filtered.items.length); assert.ok(filtered.items.every((row:any)=>row.page_domain==='shop.example'));
  assert.equal((await request('admin/events?domain=shop.example.evil')).body.total,0);
  assert.ok((await request('admin/event-domains')).body.includes('shop.example'));
  await deliver(id); assert.equal(sent.at(-1)!.body.data[0].visit,undefined);
  assert.equal((await request('admin/events/'+id)).body.event.duration_ms,31000);
});
test('saved columns persist per admin, support viewers, and reject CSRF and empty choices', async () => {
  const columns=['event','domain','country','duration'];
  assert.equal((await request('admin/preferences/events',{columns},'PUT')).res.status,200);
  assert.deepEqual((await request('admin/preferences/events')).body.columns,columns);
  assert.equal((await request('admin/preferences/events',{columns:[]},'PUT')).res.status,422);
  assert.equal((await request('admin/preferences/events',{columns},'PUT',{'X-CSRF-Token':''})).res.status,403);
  await db.prepare("UPDATE admins SET role='viewer' WHERE email='owner@example.com'").run();
  try {
    assert.equal((await request('admin/preferences/events',{columns:['event','page']},'PUT')).res.status,200);
    assert.equal((await request('admin/sources',{name:'Unauthorized',website_url:'https://invalid.example'},'POST')).res.status,403);
  } finally { await db.prepare("UPDATE admins SET role='owner' WHERE email='owner@example.com'").run(); }
  assert.deepEqual((await request('admin/preferences/events')).body.columns,['event','page']);
});
test('password change invalidates existing sessions in workerd', async () => {
  const changed = await request('auth/password', {
    current_password: 'test-owner-password-2026',
    password: 'updated-owner-password-2026',
  });
  assert.equal(changed.res.status, 200);
  assert.equal((await request('admin/sources')).res.status, 401);
  assert.equal(
    (await request('auth/login', { email: 'owner@example.com', password: 'test-owner-password-2026' })).res
      .status,
    401,
  );
  const signed = await request('auth/login', {
    email: 'owner@example.com',
    password: 'updated-owner-password-2026',
  });
  assert.equal(signed.res.status, 200);
});
