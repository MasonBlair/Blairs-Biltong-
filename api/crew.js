/**
 * Lara's HQ — Vercel Function
 * ----------------------------------------------------------------------------
 * GET  /api/crew              everything Lara's app shows
 * GET  /api/crew?summary=1    small summary for the card on Mason's Today screen (Boss only)
 * POST /api/crew { action, … } see CREW_ACTIONS in api/_lib/crew.js
 *
 * Header x-crew-key: LARA_PASSWORD (Lara) or DISPATCH_PASSWORD (Mason, Boss mode).
 */
import { json } from './_lib/admin.js';
import { tx, hasDb } from './_lib/db.js';
import { crewRole, crewView, crewSummary, CREW_ACTIONS, BOSS_ONLY } from './_lib/crew.js';

class UserError extends Error {}
const fail = m => { throw new UserError(m); };

export async function GET(request) {
  const role = crewRole(request);
  if (!role) return json({ error: 'Wrong password' }, 401);
  if (!hasDb()) return json({ error: 'no_db' }, 503);
  try {
    if (new URL(request.url).searchParams.get('summary')) {
      if (role !== 'boss') return json({ error: 'Boss only' }, 403);
      return json(await crewSummary());
    }
    return json(await crewView(role));
  } catch (err) {
    console.error('crew GET failed:', err);
    return json({ error: 'Couldn’t load. ' + (err.message || '') }, 500);
  }
}

export async function POST(request) {
  const role = crewRole(request);
  if (!role) return json({ error: 'Wrong password' }, 401);
  if (!hasDb()) return json({ error: 'no_db' }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const fn = CREW_ACTIONS[body.action];
  if (!fn) return json({ error: 'Unknown action' }, 400);
  if (BOSS_ONLY.has(body.action) && role !== 'boss') return json({ error: 'Only Mason can do that' }, 403);
  try {
    const out = await tx(c => fn(c, body, fail, role));
    return json({ ok: true, ...out });
  } catch (err) {
    if (err instanceof UserError || err?.constructor?.name === 'UserError') return json({ error: err.message }, 400);
    if (/^(Already received|Nothing on this order)/.test(err.message)) return json({ error: err.message }, 400);
    console.error('crew POST failed:', err);
    return json({ error: 'Something went wrong. ' + (err.message || '') }, 500);
  }
}
