import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventSchema } from '../../src/conversions/shared/contracts';
import {
  googleBody,
  normalizeGoogleEvent,
  sendGoogle,
  fetchGoogleAssets,
  validateGoogleTime,
} from '../../src/conversions/worker/providers/google';
import { sha256 } from '../../src/conversions/worker/crypto';

const time = Math.floor(Date.now() / 1000);
const account = {
  account_id: '1234567890',
  login_account_id: '9876543210',
  conversion_customer_id: '1234567890',
  api_version: 'v25',
};
const credential = {
  client_id: 'test-client-id',
  client_secret: 'test-client-secret',
  refresh_token: 'test-refresh-token-private',
};
const input = (override = {}) =>
  eventSchema.parse({
    event_name: 'CompleteRegistration',
    event_id: 'registration-id',
    event_time: time,
    action_source: 'website',
    event_source_url: 'https://example.com/register',
    user_data: {
      em: [' Jane.Doe+Sale@Gmail.com ', 'Other.Name+Tag@example.com'],
      ph: '+90 (532) 123-45-67',
      client_user_agent: 'Visitor UA',
      gclid: 'actual-click-id',
    },
    google: { ad_user_data: 'GRANTED', ad_personalization: 'DENIED', order_id: 'tag-order-id' },
    ...override,
  });

test('Google normalizes Gmail aliases and E.164 phones independently of Meta; hash once explicitly', async () => {
  const event = await normalizeGoogleEvent(input(), 'https://example.com', 'enhancement');
  assert.deepEqual(event.user_data.em, [
    await sha256('janedoe@gmail.com'),
    await sha256('other.name+tag@example.com'),
  ]);
  assert.deepEqual(event.user_data.ph, [await sha256('+905321234567')]);
  const named = await normalizeGoogleEvent(
    input({
      google: {
        ...input().google,
        address: { given_name: 'Anne Marie', family_name: 'O’Neill', country: 'tr', postal_code: '34000' },
      },
    }),
    'https://example.com',
    'leads',
  );
  assert.equal(named.google!.address!.given_name, await sha256('anne marie'));
  assert.equal(named.google!.address!.family_name, await sha256('o’neill'));
  assert.equal(named.google!.address!.country, 'TR');
  const hashed = input({
    user_data: { em: event.user_data.em, client_user_agent: 'UA' },
    google: { ...input().google, hashes_normalized: true },
  });
  assert.deepEqual(
    (await normalizeGoogleEvent(hashed, 'https://example.com', 'enhancement')).user_data.em,
    event.user_data.em,
  );
  await assert.rejects(
    () =>
      normalizeGoogleEvent(
        input({ user_data: { em: 'a'.repeat(64), client_user_agent: 'UA' } }),
        'https://example.com',
        'enhancement',
      ),
    /hash/,
  );
  await assert.rejects(
    () =>
      normalizeGoogleEvent(
        input({ user_data: { ph: '905321234567', client_user_agent: 'UA' } }),
        'https://example.com',
        'enhancement',
      ),
    /E.164/,
  );
});
test('Google enforces consent, actual site, time window, order ID, operation and identifier limits', async () => {
  for (const override of [
    { google: { ...input().google, ad_user_data: 'DENIED' } },
    { opt_out: true },
    { event_source_url: 'https://other.example/register' },
    { event_time: time - 86401 },
    { google: { ...input().google, order_id: undefined } },
    { google: { ...input().google, operation: 'leads' } },
    { user_data: { em: Array(6).fill('test@example.com'), client_user_agent: 'UA' } },
  ])
    await assert.rejects(() => normalizeGoogleEvent(input(override), 'https://example.com', 'enhancement'));
  const clickOnly = input({ user_data: { gclid: 'real-gclid', client_user_agent: 'UA' } });
  assert.equal(
    (await normalizeGoogleEvent(clickOnly, 'https://example.com', 'leads')).google!.order_id,
    'tag-order-id',
  );
  assert.throws(() => validateGoogleTime(time - 64 * 86400, 'leads'));
});
test('Google web enhancement attaches existing tag order and only hash fields; value is not restated', async () => {
  const normalized = await normalizeGoogleEvent(
    input({ custom_data: { value: 20, currency: 'TRY' } }),
    'https://example.com',
    'enhancement',
  );
  const body: any = googleBody(normalized, '111', account);
  assert.equal(body.partialFailure, true);
  assert.equal(body.validateOnly, false);
  const adjustment = body.conversionAdjustments[0];
  assert.equal(adjustment.orderId, 'tag-order-id');
  assert.equal(adjustment.adjustmentType, 'ENHANCEMENT');
  assert.equal(adjustment.conversionAction, 'customers/1234567890/conversionActions/111');
  assert.equal(adjustment.userAgent, 'Visitor UA');
  assert.equal(adjustment.userIdentifiers.length, 3);
  assert.equal('restatementValue' in adjustment, false);
  assert.equal(JSON.stringify(body).includes('Jane.Doe'), false);
});
test('Google leads send Data Manager consent, click IDs, customer properties, cart and custom variables', async () => {
  const normalized = await normalizeGoogleEvent(
    input({
      google: {
        ...input().google,
        operation: 'leads',
        customer_type: 'NEW',
        customer_value_bucket: 'HIGH',
        cart_data: {
          merchant_id: '123',
          feed_label: 'TR',
          feed_language: 'tr',
          discount: 2,
          items: [{ id: 'SKU1', quantity: 2, unit_price: 5 }],
        },
        custom_variables: [{ name: 'plan', value: 'plan_pro' }],
      },
      custom_data: { value: 8, currency: 'TRY' },
    }),
    'https://example.com',
    'leads',
  );
  const body: any = googleBody(normalized, '222', account, true);
  assert.equal(body.encoding, 'HEX');
  assert.equal(body.validateOnly, true);
  assert.equal(body.destinations[0].operatingAccount.accountId, '1234567890');
  assert.equal(body.destinations[0].loginAccount.accountId, '9876543210');
  assert.equal(body.events[0].consent.adPersonalization, 'CONSENT_DENIED');
  assert.equal(body.events[0].adIdentifiers.gclid, 'actual-click-id');
  assert.equal(body.events[0].cartData.items[0].merchantProductId, 'SKU1');
  assert.deepEqual(body.events[0].customVariables, [{ variable: 'plan', value: 'plan_pro' }]);
  assert.equal(body.events[0].conversionValue, 8);
});
test('Google adjustments retain original identity and use total value, with later adjustment timestamp', async () => {
  for (const mode of ['restatement', 'retraction'] as const) {
    const normalized = await normalizeGoogleEvent(
      input({
        event_time: time - 2 * 86400,
        user_data: { client_user_agent: 'UA' },
        custom_data: { value: 10, currency: 'TRY' },
        google: { ...input().google, operation: mode, adjustment_time: time },
      }),
      'https://example.com',
      'enhancement',
    );
    const body: any = googleBody(normalized, '111', account);
    assert.equal(body.conversionAdjustments[0].adjustmentType, mode.toUpperCase());
    assert.equal(body.conversionAdjustments[0].orderId, 'tag-order-id');
    assert.ok(body.conversionAdjustments[0].adjustmentDateTime.endsWith('+00:00'));
    if (mode === 'restatement')
      assert.deepEqual(body.conversionAdjustments[0].restatementValue, {
        adjustedValue: 10,
        currencyCode: 'TRY',
      });
    else assert.equal('restatementValue' in body.conversionAdjustments[0], false);
  }
});
test('Google HTTP 200 partial failures are rejected, temporary errors retried and credential-bearing messages scrubbed', async () => {
  const original = globalThis.fetch;
  const normalized = await normalizeGoogleEvent(input(), 'https://example.com', 'enhancement');
  let code = 'INVALID_USER_IDENTIFIER';
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('oauth2.'))
      return Response.json({ access_token: 'secret-access', token_type: 'Bearer' });
    assert.equal(options!.redirect, 'manual');
    return Response.json({
      partialFailureError: {
        code: 3,
        message: credential.refresh_token,
        details: [
          {
            errors: [
              { errorCode: { conversionAdjustmentUploadError: code }, message: 'private@example.com' },
            ],
          },
        ],
      },
    });
  };
  try {
    const result = await sendGoogle('111', account, credential, { data: [normalized] });
    assert.equal(result.success, false);
    assert.equal(result.retryable, false);
    assert.equal(result.code, code);
    assert.equal(JSON.stringify(result).includes(credential.refresh_token), false);
    assert.equal(JSON.stringify(result).includes('private@example.com'), false);
    code = 'TOO_RECENT_CONVERSION';
    assert.equal((await sendGoogle('111', account, credential, { data: [normalized] })).retryable, true);
  } finally {
    globalThis.fetch = original;
  }
});
test('Google request ingestion is not final acceptance; poll only until Google processes matching destination', async () => {
  const original = globalThis.fetch;
  const normalized = await normalizeGoogleEvent(input(), 'https://example.com', 'leads');
  let status = 'PROCESSING',
    writes = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('oauth2.'))
      return Response.json({ access_token: 'secret-access', token_type: 'Bearer' });
    if (String(url).includes('events:ingest')) {
      writes++;
      return Response.json({ requestId: 'req-123' });
    }
    return Response.json({
      requestStatusPerDestination: [
        {
          requestStatus: status,
          destination: { productDestinationId: '222', operatingAccount: { accountId: '1234567890' } },
        },
      ],
    });
  };
  try {
    const submit = await sendGoogle('222', account, credential, { data: [normalized] });
    assert.equal(submit.success, false);
    assert.equal(submit.requestId, 'req-123');
    assert.equal(
      (await sendGoogle('222', account, credential, { data: [normalized] }, { requestId: submit.requestId }))
        .awaitingProcessing,
      true,
    );
    status = 'SUCCESS';
    assert.equal(
      (await sendGoogle('222', account, credential, { data: [normalized] }, { requestId: submit.requestId }))
        .success,
      true,
    );
    status = 'PARTIAL_SUCCESS';
    assert.equal(
      (await sendGoogle('222', account, credential, { data: [normalized] }, { requestId: submit.requestId }))
        .success,
      false,
    );
    assert.equal(writes, 1);
  } finally {
    globalThis.fetch = original;
  }
});
test('Google cross-account tracking uses the conversion owner and paginates without losing action IDs', async () => {
  const original = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('oauth2.'))
      return Response.json({ access_token: 'secret-access', token_type: 'Bearer' });
    seen.push(String(url));
    const body = JSON.parse(String(options!.body));
    if (body.query.includes('FROM customer')) {
      const id = String(url).includes('/1234567890/') ? '1234567890' : '9876543210';
      return Response.json({
        results: [
          {
            customer: {
              id,
              conversionTrackingSetting: {
                googleAdsConversionCustomer: 'customers/9876543210',
                acceptedCustomerDataTerms: true,
                enhancedConversionsForLeadsEnabled: true,
              },
            },
          },
        ],
      });
    }
    assert.ok(String(url).includes('/9876543210/'));
    const id = body.pageToken ? '222' : '111';
    return Response.json({
      results: [
        {
          conversionAction: {
            id,
            resourceName: 'customers/9876543210/conversionActions/' + id,
            name: id,
            type: 'UPLOAD_CLICKS',
            status: 'ENABLED',
            category: 'SIGNUP',
          },
        },
      ],
      ...(body.pageToken ? {} : { nextPageToken: 'next' }),
    });
  };
  try {
    const assets = await fetchGoogleAssets(credential, account);
    assert.equal(assets.conversion_customer_id, '9876543210');
    assert.deepEqual(
      assets.rules.map((rule) => rule.id),
      ['111', '222'],
    );
    assert.equal(seen.length, 4);
  } finally {
    globalThis.fetch = original;
  }
});
test('Google adjustments require a result matching the original transaction', async () => {
  const original = globalThis.fetch;
  const normalized = await normalizeGoogleEvent(input(), 'https://example.com', 'enhancement');
  let orderId = 'unrelated-transaction';
  globalThis.fetch = async (url) =>
    String(url).includes('oauth2.')
      ? Response.json({ access_token: 'secret-access', token_type: 'Bearer' })
      : Response.json({
          results: [
            {
              conversionAction: 'customers/1234567890/conversionActions/111',
              adjustmentType: 'ENHANCEMENT',
              orderId,
            },
          ],
        });
  try {
    assert.equal((await sendGoogle('111', account, credential, { data: [normalized] })).success, false);
    orderId = 'tag-order-id';
    assert.equal((await sendGoogle('111', account, credential, { data: [normalized] })).success, true);
  } finally {
    globalThis.fetch = original;
  }
});
