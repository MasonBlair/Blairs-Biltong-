/**
 * Which Stripe keys a deployment is allowed to use.
 *
 * Production uses the live keys. Preview links may ONLY use test keys, stored
 * under their own names, so trying out a preview can never charge a real card
 * and setting one up never means touching the live keys.
 *
 *   Production:  STRIPE_SECRET_KEY        STRIPE_PUBLISHABLE_KEY
 *   Preview:     STRIPE_TEST_SECRET_KEY   STRIPE_TEST_PUBLISHABLE_KEY
 */
const isTestSecret = k => /^(sk|rk)_test_/.test(k);
const clean = v => (v || '').trim();

export const isPreview = (env = process.env) => env.VERCEL_ENV === 'preview';

/** Secret key for this deployment, or '' if there isn't one it may use. */
export function secretKey(env = process.env) {
  if (!isPreview(env)) return clean(env.STRIPE_SECRET_KEY);
  const key = clean(env.STRIPE_TEST_SECRET_KEY);
  return isTestSecret(key) ? key : '';
}

/** Browser-safe key matching secretKey(), or '' if missing or from the other mode. */
export function publishableKey(env = process.env) {
  const secret = secretKey(env);
  const key = clean(isPreview(env) ? env.STRIPE_TEST_PUBLISHABLE_KEY : env.STRIPE_PUBLISHABLE_KEY);
  if (!secret || !key) return '';
  return key.startsWith(isTestSecret(secret) ? 'pk_test_' : 'pk_live_') ? key : '';
}

/** Where to send people back to. A preview returns to itself, never to the live site. */
export function siteUrlFor(request, env = process.env) {
  const url = isPreview(env) ? new URL(request.url).origin : clean(env.SITE_URL);
  return url.replace(/\/+$/, '');
}
