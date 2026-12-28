/**
 * Batch costing and margins.
 * ----------------------------------------------------------------------------
 * A batch's cost is split into what you pay out (meat, ingredients, packaging,
 * power, extras) and your time (hours × your hourly rate). Bulk costs are spread
 * over the bagged weight; packaging goes to the bag size that used it. Sales
 * from the batch come from the stock ledger, with Stripe fees and postage
 * shared across each online order's lines.
 */
import { q } from './db.js';
import { meta } from './stock.js';

const SIZES = meta.SIZES;
const BAG_SIZES = Object.keys(SIZES).map(Number);
const SALE = ['online', 'honesty', 'pickup', 'wholesale', 'rfk'];
const GIVEN = ['sample', 'staff', 'waste'];
export const CHANNEL_LABELS = { online: 'Website', pickup: 'In person', wholesale: 'Wholesale', rfk: 'Real Food Kitchen', honesty: 'Honesty box' };

// Stripe NZ domestic card rate, used only until Stripe reports the real fee.
const feeGuess = cents => Math.round(cents * 0.027 + 30);

export const COSTING_DEFAULTS = {
  labourCents: null,     // what you'd pay yourself an hour
  defaultHours: null,    // usual hands-on hours per batch (slicing, marinade, hanging, packing, cleaning)
  powerCents: null,      // cents per kWh (blank while you don't pay power)
  dryerWatts: null,
  overheads: []          // [{ name, cents, every: 'week' | 'month' | 'year' }]
};
export const costingOf = s => ({ ...COSTING_DEFAULTS, ...(s?.costing || {}) });
const perMonth = o => o.every === 'year' ? o.cents / 12 : o.every === 'week' ? o.cents * 52 / 12 : o.cents;

export function cleanCosting(b, fail) {
  const money = (v, max) => {
    if (v === '' || v == null) return null;
    const n = Number(String(v).replace(/[$,\s]/g, ''));
    if (!Number.isFinite(n) || n < 0 || n > max) fail('Check the numbers');
    return Math.round(n * 100);
  };
  const plain = (v, max) => {
    if (v === '' || v == null) return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > max) fail('Check the numbers');
    return n;
  };
  const out = {
    labourCents: money(b.labourRate, 500),
    defaultHours: plain(b.defaultHours, 100),
    powerCents: plain(b.powerCents, 200),
    dryerWatts: plain(b.dryerWatts, 10000),
    overheads: []
  };
  for (const o of Array.isArray(b.overheads) ? b.overheads.slice(0, 30) : []) {
    const name = String(o.name || '').trim().slice(0, 60);
    const cents = money(o.amount, 100000);
    if (!name || cents == null) continue;
    out.overheads.push({ name, cents, every: ['week', 'month', 'year'].includes(o.every) ? o.every : 'month' });
  }
  return out;
}

/** Packaging a bag of each size uses, at today's supply prices. */
function standardPackaging(supplies) {
  const per = Object.fromEntries(BAG_SIZES.map(g => [g, { cents: 0, missing: [] }]));
  for (const s of supplies) {
    if (s.archived || !String(s.auto_use || '').startsWith('bag-')) continue;
    const rule = s.auto_use.slice(4);
    const sizes = rule === 'any' ? BAG_SIZES : rule.endsWith('+') ? BAG_SIZES.filter(g => g >= Number(rule.slice(0, -1))) : [Number(rule)];
    for (const g of sizes) {
      if (!per[g]) continue;
      if (s.cost_cents == null) per[g].missing.push(s.name);
      else per[g].cents += Number(s.cost_cents) * Number(s.use_per || 1);
    }
  }
  return per;
}

/**
 * Everything money for a set of batches (already loaded by the overview, with
 * packed/remaining maps). Returns { [batchId]: econ } plus shared figures.
 */
export async function economics({ batches, supplies, settings, avgYield }) {
  const cfg = costingOf(settings);
  const ids = batches.map(b => b.id);
  const stdPack = standardPackaging(supplies);
  if (!ids.length) return { byBatch: {}, cfg, stdPack };

  const [{ rows: used }, { rows: outs }] = await Promise.all([
    q(`SELECT sm.batch_id, s.id, s.name, s.category, s.auto_use,
              SUM(-sm.qty)::float AS qty, SUM(-sm.qty * COALESCE(sm.cost_cents, 0))::float AS cents,
              BOOL_OR(sm.cost_cents IS NULL) AS missing
         FROM supply_moves sm JOIN supplies s ON s.id = sm.supply_id
        WHERE sm.batch_id = ANY($1) GROUP BY 1,2,3,4,5`, [ids]),
    q(`SELECT batch_id, sku, reason, ref, SUM(-qty)::int AS units, SUM(-qty * COALESCE(unit_cents, 0))::int AS cents,
              (MAX(at) AT TIME ZONE 'Pacific/Auckland')::date AS d
         FROM movements WHERE batch_id = ANY($1) AND qty < 0 AND reason = ANY($2) GROUP BY 1,2,3,4`, [ids, [...SALE, ...GIVEN]])
  ]);

  // Online orders: share each order's real takings, fee and postage across its lines.
  const refs = [...new Set(outs.filter(o => o.reason === 'online' && o.ref).map(o => o.ref))];
  const orders = {};
  if (refs.length) {
    const [{ rows: fin }, { rows: goods }] = await Promise.all([
      q(`SELECT session_id, paid_cents, shipping_cents, refunded_cents, fee_cents, postage_cents, pickup FROM order_finance WHERE session_id = ANY($1)`, [refs]),
      q(`SELECT ref, SUM(-qty * COALESCE(unit_cents, 0))::int AS cents FROM movements WHERE ref = ANY($1) AND reason = 'online' AND qty < 0 GROUP BY ref`, [refs])
    ]);
    for (const f of fin) orders[f.session_id] = { ...f, goods: goods.find(g => g.ref === f.session_id)?.cents || 0 };
  }

  const byBatch = {};
  for (const b of batches) {
    const mine = used.filter(u => u.batch_id === b.id);
    const sum = rows => rows.reduce((a, r) => a + r.cents, 0);
    const missingSupplies = [...new Set(mine.filter(u => u.missing).map(u => u.name))];

    // Bags: real if packed, otherwise a forecast from your average yield.
    let bags = Object.fromEntries(BAG_SIZES.map(g => [g, Math.max(0, Number(b.packed?.[g] || 0))]));
    let grams = BAG_SIZES.reduce((a, g) => a + g * bags[g], 0);
    const estimate = !grams;
    if (estimate) {
      const expect = avgYield ? Number(b.raw_kg) * avgYield : Number(b.raw_kg) * 1000 * 0.45;
      bags = { ...Object.fromEntries(BAG_SIZES.map(g => [g, 0])), 100: Math.floor(expect / 100) };
      grams = bags[100] * 100;
    }
    const nBags = BAG_SIZES.reduce((a, g) => a + bags[g], 0);

    // Packaging to the size that used it.
    const pack = Object.fromEntries(BAG_SIZES.map(g => [g, 0]));
    let packLoose = 0;
    const packRows = mine.filter(u => u.category === 'packaging');
    for (const u of packRows) {
      const rule = String(u.auto_use || '');
      const sizes = rule === 'bag-any' ? BAG_SIZES : rule.startsWith('bag-') && rule.endsWith('+')
        ? BAG_SIZES.filter(g => g >= Number(rule.slice(4, -1))) : rule.startsWith('bag-') ? [Number(rule.slice(4))] : null;
      const n = sizes ? sizes.reduce((a, g) => a + (bags[g] || 0), 0) : 0;
      if (sizes && n) for (const g of sizes) pack[g] += u.cents * (bags[g] || 0) / n;
      else packLoose += u.cents;
    }
    if (!packRows.length) for (const g of BAG_SIZES) pack[g] = stdPack[g].cents * bags[g];

    const hours = b.labour_h != null ? Number(b.labour_h) : cfg.defaultHours;
    const dryH = Number(b.drying_target_h || settings.dryTargetHours || 96);
    const parts = {
      meat: b.meat_cost_cents ?? 0,
      ingredients: sum(mine.filter(u => u.category === 'ingredient')),
      packaging: BAG_SIZES.reduce((a, g) => a + pack[g], 0) + packLoose,
      power: cfg.powerCents && cfg.dryerWatts ? cfg.dryerWatts / 1000 * dryH * cfg.powerCents : 0,
      other: sum(mine.filter(u => !['ingredient', 'packaging'].includes(u.category))) + (b.extra_cents || 0),
      labour: cfg.labourCents && hours ? hours * cfg.labourCents : 0
    };
    for (const k in parts) parts[k] = Math.round(parts[k]);
    const cash = parts.meat + parts.ingredients + parts.packaging + parts.power + parts.other;
    const bulkCash = cash - parts.packaging + packLoose;

    const perBag = Object.fromEntries(BAG_SIZES.map(g => {
      if (!bags[g] && !estimate) return [g, null];
      const share = grams ? g / grams : 0;
      const packEach = bags[g] ? pack[g] / bags[g] : stdPack[g].cents;
      const c = Math.round(bulkCash * share + packEach);
      const l = Math.round(parts.labour * share);
      return [g, { cash: c, labour: l, full: c + l, packaging: Math.round(packEach), price: SIZES[g] }];
    }));

    // Where the bags went.
    const channels = {};
    const given = { units: 0, cost: 0 };
    const flags = new Set();
    let revenue = 0, fees = 0, postage = 0, soldCash = 0, soldFull = 0, soldUnits = 0;
    for (const o of outs.filter(x => x.batch_id === b.id)) {
      const g = Number(o.sku.split('-')[1]);
      const bc = perBag[g] || { cash: 0, full: 0 };
      if (GIVEN.includes(o.reason)) { given.units += o.units; given.cost += bc.cash * o.units; continue; }
      let rev = o.cents, fee = 0, post = 0;
      if (o.reason === 'online') {
        const ord = orders[o.ref];
        if (ord && ord.goods) {
          const share = o.cents / ord.goods;
          rev = (ord.paid_cents - ord.shipping_cents - ord.refunded_cents) * share;
          fee = (ord.fee_cents ?? feeGuess(ord.paid_cents)) * share;
          if (ord.fee_cents == null) flags.add('fees');
          if (!ord.pickup) {
            if (ord.postage_cents == null) flags.add('postage');
            post = ((ord.postage_cents ?? ord.shipping_cents) - ord.shipping_cents) * share;
          }
        } else { fee = feeGuess(o.cents); flags.add('fees'); }
      }
      const ch = channels[o.reason] ||= { units: 0, revenue: 0, fees: 0, postage: 0, cash: 0, full: 0 };
      ch.units += o.units; ch.revenue += rev; ch.fees += fee; ch.postage += post; ch.cash += bc.cash * o.units; ch.full += bc.full * o.units;
      revenue += rev; fees += fee; postage += post; soldCash += bc.cash * o.units; soldFull += bc.full * o.units; soldUnits += o.units;
    }
    for (const ch of Object.values(channels)) {
      for (const k of ['revenue', 'fees', 'postage', 'cash', 'full']) ch[k] = Math.round(ch[k]);
      ch.profit = ch.revenue - ch.fees - ch.postage - ch.cash;
      ch.profitFull = ch.revenue - ch.fees - ch.postage - ch.full;
      ch.perBag = ch.units ? Math.round(ch.profit / ch.units) : 0;
    }
    revenue = Math.round(revenue); fees = Math.round(fees); postage = Math.round(postage);
    const takings = revenue - fees - postage;

    // What the bags still on the shelf are worth at shop price.
    const left = Object.fromEntries(BAG_SIZES.map(g => [g, estimate ? bags[g] : Math.max(0, Number(b.remaining?.[g] || 0))]));
    const leftValue = Math.round(BAG_SIZES.reduce((a, g) => a + left[g] * SIZES[g] * 0.97, 0));   // shop price, less a typical fee
    const leftBags = BAG_SIZES.reduce((a, g) => a + left[g], 0);

    const missing = [];
    if (b.meat_cost_cents == null) missing.push('meat');
    if (missingSupplies.length) missing.push('supplies');
    if (!cfg.labourCents) missing.push('rate');
    else if (hours == null) missing.push('hours');

    byBatch[b.id] = {
      estimate, bags, nBags, grams, parts, cash, full: cash + parts.labour, hours, dryH,
      per100g: grams ? Math.round(cash / grams * 100) : null,
      per100gFull: grams ? Math.round((cash + parts.labour) / grams * 100) : null,
      perBag, channels, given, soldUnits, revenue, fees, postage, takings,
      profit: takings - soldCash, profitFull: takings - soldFull,
      paidBack: cash ? Math.round(takings / cash * 100) : null,
      left, leftBags, leftValue,
      projected: takings + leftValue - cash, projectedFull: takings + leftValue - cash - parts.labour,
      missing, missingSupplies, flags: [...flags],
      complete: b.meat_cost_cents != null
    };
  }
  return { byBatch, cfg, stdPack };
}

/**
 * Margins per bag size and channel, using your recent costed batches, plus
 * overheads and break-even. Channel figures come from the last 90 days of sales.
 */
export function marginPicture({ batches, econ, money = [] }) {
  const cfg = econ.cfg;
  const costed = batches.filter(b => econ.byBatch[b.id]?.complete && !econ.byBatch[b.id].estimate).slice(0, 3);
  const avg = (fn) => costed.length ? Math.round(costed.reduce((a, b) => a + fn(econ.byBatch[b.id]), 0) / costed.length) : null;
  const per100 = avg(e => e.per100g), per100Full = avg(e => e.per100gFull);

  // Real fee rate and postage from Stripe orders, else sensible guesses.
  const withFee = money.filter(m => m.fee_cents != null && m.paid_cents > 0);
  const feePct = withFee.length ? withFee.reduce((a, m) => a + m.fee_cents, 0) / withFee.reduce((a, m) => a + m.paid_cents, 0) : 0.027 + 30 / 2000;
  const posted = money.filter(m => !m.pickup && m.postage_cents != null);
  const netPostOrder = posted.length ? posted.reduce((a, m) => a + m.postage_cents - m.shipping_cents, 0) / posted.length : 0;
  const goodsPerOrder = money.length ? money.reduce((a, m) => a + Math.max(0, m.paid_cents - m.shipping_cents), 0) / money.length : 2000;

  const sizes = per100 == null ? null : BAG_SIZES.map(g => {
    const seen = costed.map(b => econ.byBatch[b.id].perBag[g]).filter(Boolean);
    const mean = k => Math.round(seen.reduce((a, p) => a + p[k], 0) / seen.length);
    const cash = seen.length ? mean('cash') : Math.round(per100 * g / 100 + econ.stdPack[g].cents);
    const labour = seen.length ? mean('labour') : Math.round((per100Full - per100) * g / 100);
    const price = SIZES[g];
    const fee = Math.round(price * feePct);
    const post = Math.round(netPostOrder * price / goodsPerOrder);
    return {
      grams: g, price, cash, labour, fee, post,
      online: price - fee - post - cash, direct: price - cash,
      onlinePct: Math.round((price - fee - post - cash) / price * 100),
      directPct: Math.round((price - cash) / price * 100)
    };
  });

  const overheadMonth = Math.round(cfg.overheads.reduce((a, o) => a + perMonth(o), 0));

  const recentBatches = batches.filter(b => econ.byBatch[b.id]?.soldUnits);
  const channels = {};
  // Channel totals use each batch's lifetime sales (batches are short-lived, so this tracks recent trade).
  for (const b of recentBatches) {
    const e = econ.byBatch[b.id];
    if (!e.complete) continue;
    for (const [k, c] of Object.entries(e.channels)) {
      const t = channels[k] ||= { units: 0, revenue: 0, fees: 0, postage: 0, cash: 0, profit: 0 };
      for (const f of ['units', 'revenue', 'fees', 'postage', 'cash', 'profit']) t[f] += c[f];
    }
  }
  for (const [k, t] of Object.entries(channels)) {
    t.label = CHANNEL_LABELS[k] || k;
    t.perBag = t.units ? Math.round(t.profit / t.units) : 0;
    t.pct = t.revenue ? Math.round(t.profit / t.revenue * 100) : 0;
  }
  const totalUnits = Object.values(channels).reduce((a, c) => a + c.units, 0);
  const avgProfitBag = totalUnits ? Object.values(channels).reduce((a, c) => a + c.profit, 0) / totalUnits
    : sizes ? sizes.find(s => s.grams === 100).online : null;

  return {
    per100, per100Full, sizes, channels, feePct: Math.round(feePct * 1000) / 10,
    netPostOrder: Math.round(netPostOrder), goodsPerOrder: Math.round(goodsPerOrder),
    overheads: cfg.overheads, overheadMonth,
    breakEvenBags: overheadMonth && avgProfitBag > 0 ? Math.ceil(overheadMonth / avgProfitBag) : null,
    avgProfitBag: avgProfitBag != null ? Math.round(avgProfitBag) : null,
    costedBatches: costed.map(b => b.code)
  };
}

/** Everything still missing for the numbers to be right, for the "Fill in costs" checklist. */
export function costGaps({ batches, supplies, econ }) {
  const cfg = econ.cfg;
  return {
    rate: !cfg.labourCents, hours: cfg.defaultHours == null,
    supplies: supplies.filter(s => !s.archived && s.cost_cents == null)
      .map(s => ({ id: s.id, name: s.name, unit: s.unit, category: s.category })),
    meat: batches.filter(b => b.meat_cost_cents == null && b.status !== 'closed').map(b => ({ id: b.id, code: b.code, rawKg: Number(b.raw_kg) }))
  };
}
