/**
 * Lara's HQ — the logic behind /api/crew.
 * ----------------------------------------------------------------------------
 * Lara logs in with LARA_PASSWORD and sees only her jobs, the know-how library
 * and her money. Mason's DISPATCH_PASSWORD opens the same page in Boss mode
 * (send jobs, answer questions, edit cards, mark pay-backs paid).
 *
 * Some jobs make themselves so Mason doesn't have to remember to ask:
 *   restock  — a packaging supply hit its reorder point and nothing's on order
 *   costs    — supplies with no cost per unit yet
 *   arrived  — something Lara ordered hasn't been marked as arrived
 * They tidy themselves away again if the reason goes (e.g. Mason restocked).
 */
import { timingSafeEqual } from 'node:crypto';
import { q } from './db.js';
import { getSettings, setSettings, moveSupply } from './stock.js';
import { CATALOGUE, FLAVOURS, SIZE_LABELS } from './catalogue.js';
import { receiveOrder } from './trade.js';
import { mailReady, sendMail, wrapEmail, esc } from './mail.js';
import { CREW_TOPICS } from './crew-info.js';

const same = (a, b) => {
  if (!a || !b) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
/** 'boss' | 'lara' | null */
export function crewRole(request) {
  // Trimmed so a stray space pasted into Vercel (or typed on the phone) doesn't lock anyone out.
  const given = (request.headers.get('x-crew-key') || request.headers.get('x-dispatch-key') || '').trim();
  if (same(given, (process.env.DISPATCH_PASSWORD || '').trim())) return 'boss';
  if (same(given, (process.env.LARA_PASSWORD || '').trim())) return 'lara';
  return null;
}

const int = v => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : null; };
const num = v => { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? null : n; };
const clean = (v, n = 300) => (v == null ? null : String(v).trim().slice(0, n) || null);
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const money = c => '$' + (c / 100).toFixed(2);

/* ---------------------------------------------------------------- levels */
// Her progress is a strip of biltong curing.
export const LEVELS = [
  { at: 0,   name: 'Fresh cut',     blurb: 'Just sliced. Welcome to the crew!' },
  { at: 30,  name: 'Marinating',    blurb: 'Soaking it all in.' },
  { at: 80,  name: 'Spiced up',     blurb: 'Coriander, pepper and know-how.' },
  { at: 150, name: 'On the dryer',  blurb: 'Hanging in there and getting good.' },
  { at: 260, name: 'Fully cured',   blurb: 'Seasoned pro.' },
  { at: 400, name: 'Biltong boss',  blurb: 'Basically runs the place.' }
];
export function levelFor(xp) {
  let i = 0; while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1].at) i++;
  const cur = LEVELS[i], nxt = LEVELS[i + 1] || null;
  return { index: i, ...cur, next: nxt ? { name: nxt.name, at: nxt.at } : null,
    progress: nxt ? (xp - cur.at) / (nxt.at - cur.at) : 1 };
}

const POINTS = { restock: 20, arrived: 10, costs: 15, custom: 10 };

/* --------------------------------------------------------- auto jobs */
async function syncAutoJobs() {
  const s = await getSettings();
  const onOrder = s.onOrder || {};
  const want = new Map();   // auto_key → { kind, title, note, data }

  const { rows: low } = await q(`SELECT id, name, unit, on_hand, reorder_at, reorder_qty FROM supplies
    WHERE NOT archived AND category = 'packaging' AND reorder_at IS NOT NULL AND on_hand <= reorder_at`);
  for (const x of low) {
    if (onOrder[x.id]) continue;
    want.set('restock:' + x.id, { kind: 'restock', title: `Restock ${x.name.toLowerCase()}`,
      note: `Down to ${fmtQty(x.on_hand)} ${x.unit}. Time to order more.`, data: { supplyId: x.id } });
  }
  const { rows: [gaps] } = await q(`SELECT COUNT(*)::int AS n FROM supplies WHERE NOT archived AND cost_cents IS NULL`);
  if (gaps.n) want.set('costs', { kind: 'costs', title: 'Fill in missing prices',
    note: `${gaps.n} thing${gaps.n === 1 ? ' has' : 's have'} no price yet. Each one makes Mason’s profit numbers sharper.`, data: {} });

  const { rows: pos } = await q(`SELECT p.id, s.name AS supplier, p.ordered_at FROM purchase_orders p
    JOIN suppliers s ON s.id = p.supplier_id JOIN crew_spends cs ON cs.po_id = p.id
    WHERE p.status = 'ordered' GROUP BY p.id, s.name`);
  for (const p of pos) want.set('arrived:' + p.id, { kind: 'arrived', title: `Has the ${p.supplier.replace(/\s*\(.*\)/, '')} order arrived?`,
    note: 'When the box turns up, tap this so the stock goes up.', data: { poId: p.id } });

  const { rows: open } = await q(`SELECT id, auto_key FROM crew_jobs WHERE status = 'open' AND auto_key IS NOT NULL`);
  for (const j of open) if (!want.has(j.auto_key)) await q(`UPDATE crew_jobs SET status = 'dropped', done_at = now() WHERE id = $1`, [j.id]);
  for (const [key, j] of want) {
    if (open.some(o => o.auto_key === key)) {
      await q(`UPDATE crew_jobs SET note = $2 WHERE auto_key = $1 AND status = 'open'`, [key, j.note]);
      continue;
    }
    await q(`INSERT INTO crew_jobs (kind, title, note, data, auto_key, points) VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (auto_key) WHERE status = 'open' DO NOTHING`,
      [j.kind, j.title, j.note, JSON.stringify(j.data), key, POINTS[j.kind]]);
  }
}
const fmtQty = n => (Number.isInteger(+n) ? String(+n) : (+n).toFixed(1));

/* --------------------------------------------------------------- view */
export async function crewView(role) {
  await syncAutoJobs();
  const s = await getSettings();
  const [{ rows: jobs }, { rows: done }, { rows: [xpRow] }, { rows: spends }, { rows: info },
         { rows: supplies }, { rows: suppliers }, { rows: items }] = await Promise.all([
    q(`SELECT * FROM crew_jobs WHERE status = 'open' ORDER BY (due_on IS NULL), due_on, created_at`),
    q(`SELECT id, kind, title, points, done_at, done_note FROM crew_jobs WHERE status = 'done' ORDER BY done_at DESC LIMIT 12`),
    q(`SELECT COALESCE(SUM(points),0)::int AS xp, COUNT(*)::int AS n FROM crew_jobs WHERE status = 'done'`),
    q(`SELECT * FROM crew_spends ORDER BY at DESC LIMIT 60`),
    q(`SELECT * FROM crew_info ORDER BY asked DESC, topic, sort, id`),
    q(`SELECT id, name, category, unit, on_hand, reorder_at, reorder_qty, cost_cents FROM supplies WHERE NOT archived ORDER BY sort, name`),
    q(`SELECT id, name, contact, phone, email, website, notes, add_gst FROM suppliers WHERE NOT archived ORDER BY name`),
    q(`SELECT id, supplier_id, supply_id, name, spec, pack_units, pack_price_cents FROM supplier_items WHERE NOT archived ORDER BY name`)
  ]);
  const onOrder = s.onOrder || {};
  const xp = xpRow.xp;
  const owed = spends.filter(x => x.paid_by === 'lara' && !x.settled_at);

  return {
    role,
    today: new Date().toLocaleDateString('en-NZ', { timeZone: 'Pacific/Auckland', weekday: 'long', day: 'numeric', month: 'long' }),
    xp, jobsDone: xpRow.n, level: levelFor(xp), levels: LEVELS,
    jobs: jobs.map(j => ({ ...j, data: j.data || {} })),
    done,
    money: {
      owedCents: owed.reduce((a, x) => a + x.amount_cents, 0),
      spends: spends.map(x => ({ id: x.id, at: x.at, what: x.what, supplier: x.supplier, cents: x.amount_cents,
        paidBy: x.paid_by, settledAt: x.settled_at, note: x.note }))
    },
    info,
    topics: CREW_TOPICS,
    facts: {
      prices: Object.entries(CATALOGUE).filter(([k]) => k.startsWith('original-')).map(([k, v]) => {
        const g = Number(k.split('-')[1]); return { grams: g, name: SIZE_LABELS[g], cents: v.cents };
      }),
      flavours: Object.entries(FLAVOURS).map(([k, f]) => ({ key: k, label: f.label, soldOut: f.soldOut })),
      timing: { batchLeadDays: s.batchLeadDays ?? 6, dryTargetHours: s.dryTargetHours ?? 96, shelfLifeMonths: s.shelfLifeMonths ?? 3 },
      supplies: supplies.map(x => ({ ...x, onOrder: Boolean(onOrder[x.id]),
        low: x.reorder_at != null && x.on_hand <= x.reorder_at })),
      suppliers: suppliers.map(sp => ({ ...sp, items: items.filter(i => i.supplier_id === sp.id) }))
    }
  };
}

/** Small summary for the card on Mason's Today screen. */
export async function crewSummary() {
  await syncAutoJobs();
  const [{ rows: owed }, { rows: [jobs] }, { rows: [qs] }, { rows: recent }] = await Promise.all([
    q(`SELECT id, at, what, supplier, amount_cents FROM crew_spends WHERE paid_by = 'lara' AND settled_at IS NULL ORDER BY at`),
    q(`SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS open,
              COUNT(*) FILTER (WHERE status = 'done' AND done_at > now() - interval '7 days')::int AS week FROM crew_jobs`),
    q(`SELECT COUNT(*)::int AS n FROM crew_info WHERE asked`),
    q(`SELECT title, done_at FROM crew_jobs WHERE status = 'done' ORDER BY done_at DESC LIMIT 3`)
  ]);
  return { owedCents: owed.reduce((a, x) => a + x.amount_cents, 0),
    owed: owed.map(x => ({ id: x.id, at: x.at, what: x.what, supplier: x.supplier, cents: x.amount_cents })),
    openJobs: jobs.open, doneThisWeek: jobs.week, questions: qs.n, recent };
}

/* ------------------------------------------------------------- actions */
async function closeJob(c, id, note = null) {
  if (!id) return 0;
  const { rows: [j] } = await c.query(`UPDATE crew_jobs SET status = 'done', done_at = now(), done_note = $2
    WHERE id = $1 AND status = 'open' RETURNING points`, [id, note]);
  return j?.points || 0;
}

async function tellMason(subject, title, lines) {
  if (!mailReady()) return;
  const html = wrapEmail(title, lines.map(l => `<p style="margin:0 0 10px">${l}</p>`).concat(
    `<p style="margin:14px 0 0;color:#6b5b49;font-size:13px">Open Dispatch to mark it paid, or Lara’s HQ in Boss mode.</p>`));
  await sendMail({ subject, html, text: lines.map(l => l.replace(/<[^>]+>/g, '')).join('\n') }).catch(() => {});
}

export const CREW_ACTIONS = {
  /* Lara ordered a restock. Makes a purchase order (status: ordered) so the
     dashboard knows it's coming, logs what she paid, and closes the job. */
  async 'restock-ordered'(c, b, fail, role) {
    const itemId = int(b.itemId);
    const { rows: [it] } = itemId ? await c.query(`SELECT si.*, s.add_gst, s.name AS supplier FROM supplier_items si
      JOIN suppliers s ON s.id = si.supplier_id WHERE si.id = $1`, [itemId]) : { rows: [] };
    if (!it) fail('Pick what you ordered');
    const packs = num(b.packs); if (!(packs > 0 && packs <= 100)) fail('How many packs did you order?');
    const total = num(b.amount); if (!(total > 0 && total < 100000)) fail('Enter what it cost in total');
    const cents = Math.round(total * 100);
    const paidBy = b.paidBy === 'mason' ? 'mason' : 'lara';
    // Supplier prices are stored ex GST when the supplier adds GST, so back it out.
    const packPrice = Math.round(cents / packs / (it.add_gst ? 1.15 : 1));
    const supplyId = it.supply_id || int(b.supplyId) || null;
    const { rows: [po] } = await c.query(`INSERT INTO purchase_orders (supplier_id, status, ordered_at, expected_on, notes)
      VALUES ($1, 'ordered', now(), $2, $3) RETURNING id`,
      [it.supplier_id, isDate(b.expectedOn) ? b.expectedOn : null, `Ordered by Lara${b.note ? ': ' + clean(b.note, 200) : ''}`]);
    await c.query(`INSERT INTO po_lines (po_id, supplier_item_id, supply_id, name, packs, pack_units, pack_price_cents)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`, [po.id, it.id, supplyId, it.name, packs, it.pack_units, packPrice]);
    await c.query(`UPDATE supplier_items SET pack_price_cents = $2 WHERE id = $1`, [it.id, packPrice]);
    if (supplyId) {
      const s = await getSettings(c);
      await setSettings(c, { onOrder: { ...(s.onOrder || {}), [supplyId]: new Date().toISOString() } });
    }
    const what = `${fmtQty(packs)} × ${it.name}`;
    await c.query(`INSERT INTO crew_spends (what, supplier, amount_cents, paid_by, po_id, job_id, note) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [what, it.supplier, cents, paidBy, po.id, int(b.jobId), clean(b.note, 200)]);
    const pts = await closeJob(c, int(b.jobId));
    if (paidBy === 'lara' && role === 'lara') await tellMason(`Pay Lara back ${money(cents)}: ${what}`, `Lara ordered ${esc(what)}`,
      [`From <b>${esc(it.supplier)}</b>. She paid <b>${money(cents)}</b>, so you owe her that.`]);
    return { msg: 'Ordered! Nice one.', points: pts };
  },

  /* The box turned up: receive the purchase order (stock + cost per unit update). */
  async arrived(c, b, fail) {
    const poId = int(b.poId); if (!poId) fail('Missing order');
    await receiveOrder(c, { id: poId }, fail);
    const pts = await closeJob(c, int(b.jobId));
    return { msg: 'Stock updated. The shelf is full again!', points: pts };
  },

  /* One price at a time for the "missing prices" job. */
  async 'cost-set'(c, b, fail) {
    const id = int(b.supplyId); if (!id) fail('Pick an item');
    const price = num(b.packPrice); if (!(price >= 0 && price < 100000)) fail('Enter the price');
    const units = num(b.packUnits); if (!(units > 0)) fail('How many came in that pack?');
    const perUnit = price * 100 / units;
    const { rowCount } = await c.query(`UPDATE supplies SET cost_cents = $2 WHERE id = $1`, [id, perUnit]);
    if (!rowCount) fail('Item not found');
    const { rows: [left] } = await c.query(`SELECT COUNT(*)::int AS n FROM supplies WHERE NOT archived AND cost_cents IS NULL`);
    let pts = 0;
    if (!left.n) {
      const { rows: [j] } = await c.query(`SELECT id FROM crew_jobs WHERE auto_key = 'costs' AND status = 'open'`);
      if (j) pts = await closeJob(c, j.id);
    }
    return { msg: 'Price saved', left: left.n, points: pts, perUnitCents: perUnit };
  },

  /* "I bought something": anything Lara (or Mason) paid for. Optionally tops up a supply. */
  async 'spend-add'(c, b, fail, role) {
    const what = clean(b.what, 120); if (!what) fail('What did you buy?');
    const total = num(b.amount); if (!(total > 0 && total < 100000)) fail('Enter the total, with GST');
    const cents = Math.round(total * 100);
    const paidBy = b.paidBy === 'mason' ? 'mason' : 'lara';
    const supplier = clean(b.supplier, 80);
    const supplyId = int(b.supplyId), qty = num(b.qty);
    if (supplyId) {
      if (!(qty > 0)) fail('How many did you get?');
      await moveSupply(c, { id: supplyId, qty, reason: 'received', costCents: cents / qty, note: `Bought by ${paidBy === 'lara' ? 'Lara' : 'Mason'}${supplier ? ' · ' + supplier : ''}` });
    }
    await c.query(`INSERT INTO crew_spends (what, supplier, amount_cents, paid_by, note) VALUES ($1,$2,$3,$4,$5)`,
      [what, supplier, cents, paidBy, clean(b.note, 200)]);
    if (paidBy === 'lara' && role === 'lara') await tellMason(`Pay Lara back ${money(cents)}: ${what}`, `Lara bought ${esc(what)}`,
      [`${supplier ? `From <b>${esc(supplier)}</b>. ` : ''}She paid <b>${money(cents)}</b>, so you owe her that.`, b.note ? esc(b.note) : ''].filter(Boolean));
    return { msg: paidBy === 'lara' ? 'Logged. Mason’s been told he owes you.' : 'Cost logged' };
  },

  async 'job-done'(c, b, fail) {
    const pts = await closeJob(c, int(b.id), clean(b.note, 300));
    if (!pts) fail('That job’s already done');
    return { msg: 'Done!', points: pts };
  },

  async ask(c, b, fail) {
    const qn = clean(b.question, 300); if (!qn) fail('Type your question');
    await c.query(`INSERT INTO crew_info (topic, emoji, title, asked, sort) VALUES ('basics', '❓', $1, true, 0)`, [qn]);
    await tellMason('Lara asked a question', 'Lara has a question', [esc(qn), 'Answer it in Lara’s HQ (Boss mode) and it becomes a card she can look up anytime.']);
    return { msg: 'Sent to Mason. The answer will show up here.' };
  },

  /* ---------- Boss only ---------- */
  async 'job-add'(c, b, fail) {
    const title = clean(b.title, 90); if (!title) fail('Give the job a name');
    const supplyId = int(b.supplyId);
    const kind = supplyId ? 'restock' : 'custom';
    const pts = Math.min(50, Math.max(5, int(b.points) || POINTS[kind]));
    await c.query(`INSERT INTO crew_jobs (kind, title, note, data, points, due_on) VALUES ($1,$2,$3,$4,$5,$6)`,
      [kind, title, clean(b.note, 600), JSON.stringify(supplyId ? { supplyId } : {}), pts, isDate(b.dueOn) ? b.dueOn : null]);
    return { msg: 'Sent to Lara' };
  },
  async 'job-edit'(c, b, fail) {
    const id = int(b.id);
    const title = clean(b.title, 90); if (!title) fail('Give the job a name');
    const { rows: [j] } = await c.query(`SELECT auto_key FROM crew_jobs WHERE id = $1 AND status = 'open'`, [id]);
    if (!j) fail('That job isn’t on her rack any more');
    if (j.auto_key) fail('Automatic jobs update themselves, so they can’t be edited');
    const pts = Math.min(50, Math.max(5, int(b.points) || 10));
    await c.query(`UPDATE crew_jobs SET title = $2, note = $3, due_on = $4, points = $5 WHERE id = $1`,
      [id, title, clean(b.note, 600), isDate(b.dueOn) ? b.dueOn : null, pts]);
    return { msg: 'Job updated' };
  },
  async 'job-drop'(c, b) {
    await c.query(`UPDATE crew_jobs SET status = 'dropped', done_at = now() WHERE id = $1 AND status = 'open'`, [int(b.id)]);
    return { msg: 'Job removed' };
  },
  async 'info-save'(c, b, fail) {
    const title = clean(b.title, 140); if (!title) fail('Give it a title');
    const body = clean(b.body, 4000); if (!body) fail('Write the answer');
    const topic = CREW_TOPICS[b.topic] ? b.topic : 'basics';
    const emoji = clean(b.emoji, 8) || '💡';
    if (int(b.id)) await c.query(`UPDATE crew_info SET title=$2, body=$3, topic=$4, emoji=$5, asked=false, updated_at=now() WHERE id=$1`,
      [int(b.id), title, body, topic, emoji === '❓' ? '💡' : emoji]);
    else await c.query(`INSERT INTO crew_info (topic, emoji, title, body) VALUES ($1,$2,$3,$4)`, [topic, emoji, title, body]);
    return { msg: 'Card saved' };
  },
  async 'info-delete'(c, b) {
    await c.query(`DELETE FROM crew_info WHERE id = $1`, [int(b.id)]);
    return { msg: 'Card deleted' };
  },
  async 'spend-settle'(c, b, fail) {
    const ids = (Array.isArray(b.ids) ? b.ids : [b.id]).map(int).filter(Boolean);
    if (!ids.length) fail('Nothing to mark');
    const { rows } = await c.query(`UPDATE crew_spends SET settled_at = now() WHERE id = ANY($1) AND settled_at IS NULL RETURNING amount_cents`, [ids]);
    return { msg: `Marked ${money(rows.reduce((a, r) => a + r.amount_cents, 0))} as paid back` };
  },
  async 'spend-delete'(c, b, fail, role) {
    // Lara can take back her own mistake until it's been paid; Mason can remove anything.
    const { rowCount } = await c.query(`DELETE FROM crew_spends WHERE id = $1 ${role === 'boss' ? '' : 'AND settled_at IS NULL AND po_id IS NULL'}`, [int(b.id)]);
    if (!rowCount) fail('That one can’t be removed. Ask Mason.');
    return { msg: 'Removed' };
  }
};
export const BOSS_ONLY = new Set(['job-add', 'job-edit', 'job-drop', 'info-save', 'info-delete', 'spend-settle']);
