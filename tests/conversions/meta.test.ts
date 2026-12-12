import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventSchema, batchSchema, connectionSchema } from '../../src/conversions/shared/contracts';
import { normalizeEvent, validateEventTime } from '../../src/conversions/worker/providers/meta';
import { decrypt, encrypt, passwordHash, sha256, verifyPassword } from '../../src/conversions/worker/crypto';

const event = () => ({
  event_name: 'Purchase',
  event_id: 'order-001',
  event_time: Math.floor(Date.now() / 1000),
  action_source: 'website' as const,
  event_source_url: 'https://shop.example/thanks',
  user_data: { em: ' BUYER@Example.COM ', ph: '+90 (532) 123-45-67', client_user_agent: 'Visitor Browser' },
  custom_data: { value: 0, currency: 'TRY' },
});
test('Meta identifiers normalize and hash once; browser identifiers stay intact', async () => {
  const hashed = await sha256('buyer@example.com');
  const normalized = await normalizeEvent(
    eventSchema.parse({
      ...event(),
      user_data: {
        ...event().user_data,
        external_id: hashed,
        fbc: 'fb.1.1727000000000.clickid',
        fbp: 'fb.1.1727000000000.1234',
        client_ip_address: '203.0.113.10',
      },
    }),
    'https://shop.example',
  );
  assert.deepEqual(normalized.user_data.em, [hashed]);
  assert.deepEqual(normalized.user_data.ph, [await sha256('905321234567')]);
  assert.deepEqual(normalized.user_data.external_id, [hashed]);
  assert.equal(normalized.user_data.fbc, 'fb.1.1727000000000.clickid');
  assert.equal(normalized.user_data.client_ip_address, '203.0.113.10');
  assert.equal(normalized.custom_data?.value, 0);
});
test('source URL, future timestamps and stale events are rejected', async () => {
  await assert.rejects(normalizeEvent(eventSchema.parse(event()), 'https://other.example'), /eşleşmeli/);
  assert.throws(() => validateEventTime(1000, 999));
  assert.throws(() => validateEventTime(1000, 1000 + 604801));
  assert.doesNotThrow(() => validateEventTime(1000, 1000 + 604800));
});
test('all Meta event types accept available matching fields, hash once and preserve Facebook Login ID', async () => {
  for (const event_name of ['PageView', 'ViewContent', 'Contact', 'AppTransition', 'RegistrationStarted', 'CompleteRegistration', 'StartTrial', 'Lead', 'Purchase']) {
    const normalized = await normalizeEvent(eventSchema.parse({ ...event(), event_name,
      user_data: { ...event().user_data, external_id: 'public-visitor-123', fb_login_id: '123456789012345', fbp: 'fb.1.1790700000000.123456', fbc: 'fb.1.1790700000000.real_click' },
    }), 'https://shop.example');
    assert.deepEqual(normalized.user_data.em, [await sha256('buyer@example.com')]);
    assert.deepEqual(normalized.user_data.ph, [await sha256('905321234567')]);
    assert.deepEqual(normalized.user_data.external_id, [await sha256('public-visitor-123')]);
    assert.equal(normalized.user_data.fb_login_id, '123456789012345');
    assert.equal(normalized.event_name, event_name);
    assert.equal(normalized.event_id, event().event_id);
    assert.deepEqual((await normalizeEvent(eventSchema.parse(normalized), 'https://shop.example')).user_data, normalized.user_data);
  }
});
test('Facebook Login ID is optional, unhashed and must be a real numeric ID', async () => {
  const base = { ...event(), event_name: 'PageView', user_data: { client_user_agent: 'Visitor', fb_login_id: '123456789012345' } };
  assert.equal((await normalizeEvent(eventSchema.parse(base), 'https://shop.example')).user_data.fb_login_id, base.user_data.fb_login_id);
  for (const fb_login_id of ['', 'a'.repeat(64), 'fb.1.1790700000000.click', 123456789, '1'.repeat(31)]) {
    assert.equal(eventSchema.safeParse({ ...base, user_data: { ...base.user_data, fb_login_id } }).success, false);
  }
  const anonymous = await normalizeEvent(eventSchema.parse({ ...base, user_data: { client_user_agent: 'Visitor', fbp: 'fb.1.1790700000000.123456' } }), 'https://shop.example');
  for (const field of ['em', 'ph', 'fb_login_id', 'fbc']) assert.equal(anonymous.user_data[field], undefined);
});
test('missing website context, purchase amount, identifiers and unknown fields fail', () => {
  assert.equal(eventSchema.safeParse({ ...event(), custom_data: {} }).success, false);
  assert.equal(eventSchema.safeParse({ ...event(), event_source_url: undefined }).success, false);
  assert.equal(eventSchema.safeParse({ ...event(), user_data: { em: 'test@example.com' } }).success, false);
  assert.equal(
    eventSchema.safeParse({ ...event(), user_data: { client_user_agent: 'Mozilla' } }).success,
    false,
  );
  assert.equal(eventSchema.safeParse({ ...event(), access_token: 'unexpected' }).success, false);
  assert.equal(eventSchema.safeParse({ ...event(), action_source: 'app' }).success, false);
  assert.equal(batchSchema.safeParse({ data: [event()] }).success, false);
  assert.equal(batchSchema.safeParse({ consent: true, data: Array(101).fill(event()) }).success, false);
});
test('test connections require test code; LinkedIn cannot silently use Meta adapter', () => {
  const config = {
    source_id: crypto.randomUUID(),
    provider: 'meta',
    dataset_id: '123456789',
    access_token: 'a'.repeat(30),
  };
  assert.equal(connectionSchema.safeParse(config).success, false);
  assert.equal(connectionSchema.safeParse({ ...config, test_event_code: 'TEST1' }).success, true);
  assert.equal(
    connectionSchema.safeParse({ ...config, provider: 'linkedin', test_event_code: 'TEST1' }).success,
    false,
  );
});
test('encryption binds ciphertext to its record and detects tampering', async () => {
  const key = 'ab'.repeat(32),
    encrypted = await encrypt('private-token', key, 'connection:1');
  assert.equal(await decrypt(encrypted, key, 'connection:1'), 'private-token');
  await assert.rejects(decrypt(encrypted, key, 'connection:2'));
  await assert.rejects(decrypt(encrypted, 'cd'.repeat(32), 'connection:1'));
  assert.notEqual(encrypted, await encrypt('private-token', key, 'connection:1'));
});
test('password verification uses a fresh salt and rejects incorrect credentials', async () => {
  const hash = await passwordHash('a-long-test-password');
  assert.equal(await verifyPassword('a-long-test-password', hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
  assert.notEqual(await passwordHash('a-long-test-password'), hash);
});
