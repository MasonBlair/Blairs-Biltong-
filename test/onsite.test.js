/**
 * Tests for the on-site checkout: keys, payload and order emails.
 * No Stripe account or network needed. Run with:  npm run test:checkout
 */
import assert from 'node:assert';
import { buildSessionPayload, prepareCheckout } from '../api/create-checkout-session.js';
import { toOnsite, POST, GET } from '../api/checkout-onsite.js';
import { secretKey, publishableKey, siteUrlFor } from '../api/_lib/stripe-keys.js';
import { formatOrder } from '../api/stripe-webhook.js';

const SITE = 'https://blairsbiltong.co.nz';
let passed = 0;
async function test(name, fn) {
  try { await fn(); console.log(`  ok   ${name}`); passed++; }
  catch (err) { console.error(`  FAIL ${name}\n       ${err.message}`); process.exitCode = 1; }
}
const LIVE = { STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_PUBLISHABLE_KEY: 'pk_live_x', SITE_URL: SITE + '/' };
const TEST = { STRIPE_TEST_SECRET_KEY: 'sk_test_x', STRIPE_TEST_PUBLISHABLE_KEY: 'pk_test_x' };
const req = (url = 'https://x-git-branch.vercel.app/api/checkout-onsite', body = '{}') => new Request(url, { method: 'POST', body });

console.log('\nStripe keys');
await test('production uses the live keys', () => {
  const env = { ...LIVE, ...TEST, VERCEL_ENV: 'production' };
  assert.equal(secretKey(env), 'sk_live_x');
  assert.equal(publishableKey(env), 'pk_live_x');
  assert.equal(siteUrlFor(req(), env), SITE);
});
await test('a preview never uses a live key', () => {
  assert.equal(secretKey({ ...LIVE, VERCEL_ENV: 'preview' }), '');
  assert.equal(secretKey({ ...LIVE, STRIPE_TEST_SECRET_KEY: 'sk_live_oops', VERCEL_ENV: 'preview' }), '');
  assert.equal(secretKey({ ...LIVE, ...TEST, VERCEL_ENV: 'preview' }), 'sk_test_x');
});
await test('a preview returns to itself, not the live site', () => {
  assert.equal(siteUrlFor(req(), { ...LIVE, VERCEL_ENV: 'preview' }), 'https://x-git-branch.vercel.app');
});
await test('mismatched live and test keys are refused', () => {
  assert.equal(publishableKey({ ...LIVE, STRIPE_PUBLISHABLE_KEY: 'pk_test_x', VERCEL_ENV: 'production' }), '');
});

console.log('\nPayload');
await test('same prices, shipping and metadata as the hosted page', () => {
  for (const [cart, code] of [[[{ id: 'original-50', qty: 10 }]], [[{ id: 'original-50', qty: 11 }]], [[{ id: 'original-100', qty: 1 }], 'LOCAL']]) {
    const hosted = buildSessionPayload(cart, SITE, code), onsite = toOnsite(hosted);
    for (const k of ['line_items', 'shipping_options', 'shipping_address_collection', 'metadata', 'phone_number_collection', 'allow_promotion_codes']) {
      assert.deepStrictEqual(onsite[k], hosted[k], k);
    }
    assert.equal(onsite.ui_mode, 'elements');
    assert.equal(onsite.success_url, undefined);
    assert.equal(onsite.cancel_url, undefined);
    assert.ok(onsite.return_url.startsWith(`${SITE}/success.html?session_id={CHECKOUT_SESSION_ID}`));
    assert.equal(onsite.return_url.includes('pickup=1'), Boolean(code));
  }
});
await test('sold out and 500g are refused with a clear message', async () => {
  for (const id of ['dryheat-100', 'original-500']) {
    const r = await prepareCheckout({ items: [{ id, qty: 1 }] }, SITE);
    assert.equal(r.status, 400);
    assert.match(r.error, /sold out/);
  }
});

console.log('\nEndpoint');
const withEnv = async (env, fn) => {
  const before = { ...process.env };
  for (const k of [...Object.keys(LIVE), ...Object.keys(TEST), 'VERCEL_ENV']) delete process.env[k];
  Object.assign(process.env, env);
  try { return await fn(); } finally { process.env = before; }
};
await test('live site without a publishable key falls back to the hosted page', () =>
  withEnv({ STRIPE_SECRET_KEY: 'sk_live_x', SITE_URL: SITE, VERCEL_ENV: 'production' }, async () => {
    assert.deepStrictEqual(await (await POST(req())).json(), { fallback: true });
  }));
await test('a preview without test keys says so and never falls back', () =>
  withEnv({ ...LIVE, VERCEL_ENV: 'preview' }, async () => {
    const d = await (await POST(req())).json();
    assert.equal(d.fallback, undefined);
    assert.match(d.error, /STRIPE_TEST_SECRET_KEY/);
  }));
await test('a bad session id is refused', () =>
  withEnv({ ...LIVE, VERCEL_ENV: 'production' }, async () => {
    assert.equal((await GET(new Request(`${SITE}/api/checkout-onsite?session_id=../x`))).status, 404);
  }));

console.log('\nOrder email');
await test('address from an on-site order prints on the packing slip', () => {
  const text = formatOrder({
    id: 'cs_test_abcdefghijklmnop', amount_subtotal: 1500, amount_total: 2250, total_details: { amount_shipping: 750 },
    metadata: { fulfilment: 'Post' }, customer_details: { email: 'a@b.nz', phone: '+6421000000', name: null },
    collected_information: { shipping_details: { name: 'Tom Reid', address: { line1: '8 Buckingham St', city: 'Arrowtown', postal_code: '9302', country: 'NZ' } } }
  }, [{ quantity: 1, description: 'Original 100g', amount_total: 1500 }]);
  for (const bit of ['Tom Reid', '8 Buckingham St', 'Arrowtown 9302', '+6421000000', '$22.50']) assert.ok(text.includes(bit), bit);
});

console.log(`\n${passed} checks passed${process.exitCode ? ' (with failures above)' : ''}\n`);
