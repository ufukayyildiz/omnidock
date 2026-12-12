import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventSchema } from '../../src/conversions/shared/contracts';
import { normalizeEvent } from '../../src/conversions/worker/providers/meta';
import { fetchLinkedInConversions, normalizeLinkedInEvent, sendLinkedIn } from '../../src/conversions/worker/providers/linkedin';
import { sha256 } from '../../src/conversions/worker/crypto';

const event = () => eventSchema.parse({ event_name: 'Purchase', event_id: 'order-li-1', event_time: Math.floor(Date.now() / 1000),
  action_source: 'website', event_source_url: 'https://shop.example/thanks', custom_data: { value: 0, currency: 'TRY' },
  user_data: { em: ' B UYER@Example.COM ', client_user_agent: 'Visitor', client_ip_address: '203.0.113.10',
    li_fat_id: '46f60742-fd85-40af-9489-11b6ef83f6a3', fbp: 'fb.1.1727000000000.1234', ph: '+905321234567' } });

test('LinkedIn hashes email once, preserves click ID and IPv4; Meta fields never cross over', async () => {
  const normalized = await normalizeLinkedInEvent(event(), 'https://shop.example');
  assert.deepEqual(normalized.user_data, { em: await sha256('buyer@example.com'), li_fat_id: event().user_data.li_fat_id, client_ip_address: '203.0.113.10' });
  assert.equal((await normalizeLinkedInEvent({ ...event(), user_data: normalized.user_data }, 'https://shop.example')).user_data.em, normalized.user_data.em);
  assert.equal('li_fat_id' in (await normalizeEvent({ ...event(), user_data: { ...event().user_data, em: 'buyer@example.com' } }, 'https://shop.example')).user_data, false);
  await assert.rejects(normalizeEvent({ ...event(), user_data: { li_fat_id: event().user_data.li_fat_id } }, 'https://shop.example'));
});

test('LinkedIn rejects unsuitable identity, wrong origin, stale events and opt-out; drops IPv6 with another valid identity', async () => {
  await assert.rejects(normalizeLinkedInEvent({ ...event(), user_data: { client_ip_address: '2001:db8::1' } }, 'https://shop.example'), /IPv4/);
  await assert.rejects(normalizeLinkedInEvent({ ...event(), user_data: { fbp: event().user_data.fbp } }, 'https://shop.example'), /IPv4/);
  const normalized = await normalizeLinkedInEvent({ ...event(), user_data: { em: 'test@example.com', client_ip_address: '2001:db8::1' } }, 'https://shop.example');
  assert.deepEqual(Object.keys(normalized.user_data), ['em']);
  await assert.rejects(normalizeLinkedInEvent(event(), 'https://other.example'), /eşleşmeli/);
  await assert.rejects(normalizeLinkedInEvent({ ...event(), event_time: 1 }, 'https://shop.example'));
  await assert.rejects(normalizeLinkedInEvent({ ...event(), opt_out: true }, 'https://shop.example'), /consent/);
  await assert.rejects(normalizeLinkedInEvent({ ...event(), data_processing_options: ['LDU'] }, 'https://shop.example'), /consent/);
});

test('LinkedIn sends documented headers, millisecond timestamp, stable ID and zero value; only 201 confirms acceptance', async t => {
  const normalized = await normalizeLinkedInEvent(event(), 'https://shop.example');
  let status = 201;
  let headers: Record<string, string> = { 'x-li-uuid': 'SAFE_TRACE' };
  const calls: { url: string; init: RequestInit }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL | string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(status === 201 ? null : 'private@example.com PRIVATE_TOKEN', { status, headers });
  });
  const deliver = () => sendLinkedIn('123', '202609', 'PRIVATE_TOKEN', { data: [normalized] });
  assert.equal((await deliver()).success, true);
  assert.equal(calls[0].url, 'https://api.linkedin.com/rest/conversionEvents');
  const request = calls[0].init;
  assert.equal(request.redirect, 'manual');
  assert.deepEqual(request.headers, { Authorization: 'Bearer PRIVATE_TOKEN', 'Content-Type': 'application/json', 'LinkedIn-Version': '202609', 'X-Restli-Protocol-Version': '2.0.0' });
  const body = JSON.parse(String(request.body));
  assert.equal(body.conversion, 'urn:lla:llaPartnerConversion:123');
  assert.equal(body.eventId, normalized.event_id);
  assert.equal(body.conversionHappenedAt, normalized.event_time * 1000);
  assert.deepEqual(body.conversionValue, { amount: '0', currencyCode: 'TRY' });
  assert.deepEqual(body.user.userIds.map((id: any) => id.idType), ['SHA256_EMAIL', 'LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID', 'PLAINTEXT_IP_ADDRESS']);
  for (const code of [200, 302, 400, 401, 403, 429, 503]) {
    status = code; headers = { 'retry-after': '120', 'x-li-uuid': 'private@example.com' };
    const result = await deliver();
    assert.equal(result.success, false);
    assert.equal(result.retryable, [429, 503].includes(code));
    assert.equal(result.traceId, null);
    assert.equal(JSON.stringify(result).includes('PRIVATE_TOKEN'), false);
    assert.equal(JSON.stringify(result).includes('private@example.com'), false);
    if (code === 429) assert.equal(result.retryAfter, 120);
  }
  const count = calls.length;
  assert.equal((await sendLinkedIn('123', '202609', 'PRIVATE_TOKEN', { data: [normalized], test_event_code: 'TEST' })).success, false);
  assert.equal(calls.length, count);
});

test('LinkedIn rule lookup paginates, excludes Insight Tag/foreign accounts and rejects credentials safely', async t => {
  let status = 200;
  const starts: string[] = [];
  const rule = { id: 123, name: 'Registration', type: 'SIGN_UP', enabled: true, account: 'urn:li:sponsoredAccount:100000001', conversionMethod: 'CONVERSIONS_API' };
  t.mock.method(globalThis, 'fetch', async (input: URL | string) => {
    const url = new URL(input); starts.push(url.searchParams.get('start')!);
    assert.equal(url.origin, 'https://api.linkedin.com');
    assert.equal(url.searchParams.get('account'), rule.account);
    const elements = url.searchParams.get('start') === '0'
      ? Array.from({ length: 100 }, () => ({ ...rule, conversionMethod: 'INSIGHT_TAG' }))
      : [rule, { ...rule, id: 124, enabled: false }, { ...rule, id: 125, account: 'urn:li:sponsoredAccount:OTHER' }];
    return new Response(JSON.stringify(status === 200 ? { elements, paging: { total: 103 } } : { message: 'SECRET' }), { status, headers: { 'Content-Type': 'application/json' } });
  });
  assert.deepEqual(await fetchLinkedInConversions('SECRET', '100000001', '202609'), [
    { id: '123', name: 'Registration', conversion_type: 'SIGN_UP', enabled: 1 },
    { id: '124', name: 'Registration', conversion_type: 'SIGN_UP', enabled: 0 },
  ]);
  assert.deepEqual(starts, ['0', '100']);
  status = 401;
  await assert.rejects(fetchLinkedInConversions('SECRET', '100000001', '202609'), error => error instanceof Error && !error.message.includes('SECRET') && /süresi/.test(error.message));
});
