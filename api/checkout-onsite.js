/**
 * On-site checkout — Vercel Function
 * ----------------------------------------------------------------------------
 * POST { items, code } → { clientSecret, publishableKey, test }
 *        Starts a Stripe Checkout Session that index.html shows inside the cart
 *        (Apple Pay / Google Pay button, plus a card form). Same prices, stock
 *        check, metadata and webhook as the Stripe-hosted page.
 * GET  ?session_id=cs_...  → { status }   used by success.html, because some
 *        banks send the customer back here even when the payment failed.
 *
 * ON/OFF: this only runs when STRIPE_PUBLISHABLE_KEY is set (see
 * _lib/stripe-keys.js). Without it, or if anything fails to load, the shop
 * quietly uses the Stripe-hosted page instead.
 */
import { prepareCheckout } from './create-checkout-session.js';
import { secretKey, publishableKey, siteUrlFor, isPreview } from './_lib/stripe-keys.js';

// Same release train as js.stripe.com/endive in index.html. Move them together.
const ONSITE_API_VERSION = '2026-12-16.endive';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });

/** Turn the hosted-page payload into one for the on-site form. */
export function toOnsite({ success_url, cancel_url, ...payload }) {
  return { ...payload, ui_mode: 'elements', return_url: `${success_url}&onsite=1` };
}

async function client() {
  const { default: Stripe } = await import('stripe');
  return new Stripe(secretKey(), { apiVersion: ONSITE_API_VERSION, maxNetworkRetries: 2, timeout: 15000 });
}

// Apple Pay only appears on web addresses registered with Stripe. Preview links
// get a new address each time, so register them (test mode only) as we go.
const registered = new Set();
async function registerPreviewDomain(stripe, siteUrl) {
  const host = new URL(siteUrl).hostname;
  if (!isPreview() || !host.endsWith('.vercel.app') || registered.has(host)) return;
  try {
    await stripe.paymentMethodDomains.create({ domain_name: host });
    registered.add(host);
  } catch (err) { console.error('Apple Pay domain registration failed:', err.message); }
}

export async function POST(request) {
  const pk = publishableKey();
  const siteUrl = siteUrlFor(request);
  // `fallback` tells the shop to use the Stripe-hosted page instead.
  if (!pk || !siteUrl) {
    return isPreview()
      ? json({ error: 'This preview needs its Stripe test keys. Add STRIPE_TEST_SECRET_KEY and STRIPE_TEST_PUBLISHABLE_KEY in Vercel for Preview, then redeploy.' }, 500)
      : json({ fallback: true });
  }

  let body;
  try { body = await request.json(); } catch { return json({ error: 'That cart looks invalid. Please refresh and try again.' }, 400); }

  const { payload, error, status } = await prepareCheckout(body || {}, siteUrl);
  if (error) return json({ error }, status);

  try {
    const stripe = await client();
    await registerPreviewDomain(stripe, siteUrl);
    const session = await stripe.checkout.sessions.create(toOnsite(payload));
    return json({ clientSecret: session.client_secret, publishableKey: pk, test: pk.startsWith('pk_test_') });
  } catch (err) {
    console.error('On-site checkout error:', err && err.message);
    return isPreview()
      ? json({ error: 'Stripe wouldn’t start the test checkout. The Vercel log has the reason.' }, 502)
      : json({ fallback: true });
  }
}

export async function GET(request) {
  const id = new URL(request.url).searchParams.get('session_id') || '';
  if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(id) || !secretKey()) return json({ error: 'Not found' }, 404);
  try {
    const session = await (await client()).checkout.sessions.retrieve(id);
    return json({ status: session.status });
  } catch { return json({ error: 'Not found' }, 404); }
}
