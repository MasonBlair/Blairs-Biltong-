/**
 * Stripe Checkout Session — Vercel Function
 * ----------------------------------------------------------------------------
 * Takes the cart from the browser, prices it SERVER-SIDE (never trust prices
 * sent by the client), and returns a Stripe-hosted checkout URL.
 *
 * Full setup walkthrough: see STRIPE-SETUP.md in the project root.
 *
 * Quick version:
 *   1. Vercel → Project → Settings → Environment Variables:
 *        STRIPE_SECRET_KEY = sk_test_...  (swap to sk_live_... when ready)
 *        SITE_URL          = https://blairsbiltong.co.nz
 *   2. In index.html set CONFIG.checkoutMode = 'checkout-session'
 *   3. Push, then test with card 4242 4242 4242 4242
 */

import { checkCode } from './local-codes.js';
import { isLive, checkCart } from './_lib/stock.js';
import { secretKey, siteUrlFor, isPreview } from './_lib/stripe-keys.js';

// Pinned so a future Stripe API release can't silently change behaviour.
const STRIPE_API_VERSION = '2025-10-29.clover';

/* ---------------------------------------------------------------------------
   CATALOGUE — flavours, bag sizes and prices live in api/_lib/catalogue.js
   (shared with the stock dashboard). Must mirror PRODUCTS in index.html.
   --------------------------------------------------------------------------- */
import { CATALOGUE } from './_lib/catalogue.js';
export { CATALOGUE };

const FREE_SHIPPING_OVER_CENTS = 8000;   // $80.00
const FLAT_SHIPPING_CENTS      = 750;    // $7.50
const MAX_QTY_PER_LINE         = 20;
const MAX_LINES                = 10;

/* ---------------------------------------------------------------------------
   Payload builder — exported so it can be unit tested without hitting Stripe
   --------------------------------------------------------------------------- */
// opts.liveStock: true when the dashboard's stock numbers decide what's
// available (checked separately in the handler), so the hand-set soldOut
// flags above are ignored.
export function buildSessionPayload(items, siteUrl, rawCode, opts = {}) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('EMPTY_CART');
  if (items.length > MAX_LINES) throw new Error('TOO_MANY_LINES');

  // Collapse duplicate ids so someone can't sneak the same product through twice.
  const merged = new Map();
  for (const raw of items) {
    const id = String(raw && raw.id);
    if (!Object.prototype.hasOwnProperty.call(CATALOGUE, id)) {
      throw new Error(`UNKNOWN_PRODUCT:${id}`);
    }
    if (CATALOGUE[id].offline) throw new Error(`SOLD_OUT:${id}`);   // never sold online, live stock or not
    if (CATALOGUE[id].soldOut && !opts.liveStock) throw new Error(`SOLD_OUT:${id}`);
    const qty = Math.floor(Number(raw.qty));
    if (!Number.isFinite(qty) || qty < 1) throw new Error(`BAD_QUANTITY:${id}`);
    merged.set(id, Math.min(MAX_QTY_PER_LINE, (merged.get(id) || 0) + qty));
  }

  let subtotal = 0;
  const line_items = [];
  const summary = [];

  for (const [id, quantity] of merged) {
    const product = CATALOGUE[id];
    subtotal += product.cents * quantity;
    summary.push(`${quantity}x ${id}`);
    line_items.push({
      quantity,
      price_data: {
        currency: 'nzd',
        unit_amount: product.cents,
        product_data: { name: product.name, metadata: { sku: id } }
      }
    });
  }

  // Local pickup code: no freight, because you're handing it over in person.
  const localCode = checkCode(rawCode);
  const shippingCents = localCode ? 0
    : (subtotal >= FREE_SHIPPING_OVER_CENTS ? 0 : FLAT_SHIPPING_CENTS);

  const shippingName = localCode ? 'Local pickup — no delivery'
    : (shippingCents === 0 ? 'Free shipping' : 'NZ Post tracked');

  const shippingRate = {
    type: 'fixed_amount',
    display_name: shippingName,
    fixed_amount: { amount: shippingCents, currency: 'nzd' }
  };
  // A pickup order isn't being posted, so a delivery estimate would be a lie.
  if (!localCode) {
    shippingRate.delivery_estimate = {
      minimum: { unit: 'business_day', value: 2 },
      maximum: { unit: 'business_day', value: 5 }
    };
  }

  return {
    mode: 'payment',
    line_items,
    allow_promotion_codes: true,
    customer_creation: 'always',
    // Pickup orders aren't posted anywhere, so don't make the customer type a
    // delivery address they'd never use — and don't record one that would make
    // the order look postable. Delivery orders collect it as normal.
    ...(localCode ? {} : {
      shipping_address_collection: { allowed_countries: ['NZ'] },
      shipping_options: [{ shipping_rate_data: shippingRate }]
    }),
    phone_number_collection: { enabled: true },
    // Shows up on the Stripe dashboard order — handy when you're packing.
    // fulfilment makes it obvious at a glance whether to post it or not.
    metadata: {
      pack_list: summary.join(', '),
      subtotal_cents: String(subtotal),
      fulfilment: localCode ? `LOCAL PICKUP (${localCode}) — DO NOT POST` : 'Post',
      ...(localCode ? { local_code: localCode } : {})
    },
    // The pickup flag is cosmetic — it only swaps the wording on the success
    // page. Nothing is trusted from it, so it doesn't matter that it's visible.
    success_url: `${siteUrl}/success.html?session_id={CHECKOUT_SESSION_ID}${localCode ? '&pickup=1' : ''}`,
    cancel_url:  `${siteUrl}/#shop`
  };
}

/* ---------------------------------------------------------------------------
   Handler
   --------------------------------------------------------------------------- */
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });

/**
 * Price a cart and check it against live stock. Returns { payload } or
 * { error, status }. Shared with api/checkout-onsite.js, so both checkouts
 * charge the same and refuse the same things.
 */
export async function prepareCheckout({ items, code } = {}, siteUrl) {
  // Live stock from the dashboard, if it's switched on. If the database is
  // unreachable, fall back to the soldOut flags rather than blocking sales.
  let liveStock = false;
  try { liveStock = !isPreview() && await isLive(); } catch (err) { console.error('Stock check unavailable:', err.message); }

  let payload;
  try {
    payload = buildSessionPayload(items, siteUrl, code, { liveStock });
  } catch (err) {
    // Client's fault — say so, but don't leak internals.
    console.warn('Rejected cart:', err.message);
    if (String(err.message).startsWith('SOLD_OUT:')) {
      return { error: 'Sorry, something in your cart has just sold out. Please remove it and try again.', status: 400 };
    }
    return { error: 'That cart looks invalid. Please refresh and try again.', status: 400 };
  }

  if (liveStock) {
    try {
      await checkCart(payload.line_items.map(li => ({ sku: li.price_data.product_data.metadata.sku, qty: li.quantity })));
    } catch (err) {
      const m = String(err.message);
      if (m.startsWith('OUT_OF_STOCK:')) {
        const [, sku, left] = m.split(':');
        const name = (CATALOGUE[sku]?.name || 'One item').replace("Blair's Biltong — ", '');
        return { status: 400, error: Number(left) > 0
          ? `Only ${left} left of ${name}. Please lower the quantity and try again.`
          : `Sorry, ${name} has just sold out. Please remove it and try again.` };
      }
      // A database hiccup shouldn't cost you a sale — carry on without the check.
      console.error('Stock check failed, continuing without it:', m);
    }
  }
  return { payload };
}

export async function POST(request) {
  const key = secretKey();
  const siteUrl = siteUrlFor(request);
  if (!key || !siteUrl) {
    console.error('Missing Stripe secret key or SITE_URL');
    return json({ error: 'Checkout is not configured' }, 500);
  }

  let body;
  try { body = await request.json(); } catch { return json({ error: 'That cart looks invalid. Please refresh and try again.' }, 400); }

  const { payload, error, status } = await prepareCheckout(body || {}, siteUrl);
  if (error) return json({ error }, status);

  try {
    // Imported lazily so this file can be unit tested without installing Stripe,
    // and so the cold start doesn't pay for it on a rejected cart.
    const { default: Stripe } = await import('stripe');
    const stripe = new Stripe(key, {
      apiVersion: STRIPE_API_VERSION,
      maxNetworkRetries: 2,
      timeout: 15000
    });
    const session = await stripe.checkout.sessions.create(payload);
    return json({ url: session.url });
  } catch (err) {
    console.error('Stripe error:', err && err.message);
    return json({ error: 'Could not start checkout. Please try again shortly.' }, 502);
  }
}

export async function GET() {
  return json({ error: 'Method not allowed' }, 405);
}
