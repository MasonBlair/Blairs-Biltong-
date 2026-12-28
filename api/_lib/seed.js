/**
 * Starting data for a brand-new database. Runs on every cold start but only
 * ever adds what's missing, so edits made in the dashboard are never undone.
 */
import { CATALOGUE } from './catalogue.js';

export const DEFAULT_SETTINGS = {
  live: false,              // shop uses these stock numbers (turn on after your first stocktake)
  showLeftUnder: 5,         // shop says "Only 3 left" at or below this
  shelfLifeMonths: 3,
  bestBeforeWarnDays: 21,
  emailAlerts: true,
  batchLeadDays: 6,         // slice Monday → packed by the weekend
  dryTargetHours: 96,       // usual time on the dryer before checking it's done
  dailyEmail: true,         // morning email with the day's batch jobs and checks
  nextBatchNo: 1
};

// Recipe usage per kg raw meat (locked Sep 2026), and the packaging each bag uses.
const SUPPLIES = [
  ['Pouches 50 g',             'packaging',  'pouches', 'bag-50',  1,    10],
  ['Pouches 100 g',            'packaging',  'pouches', 'bag-100', 1,    11],
  ['Pouches 200 g',            'packaging',  'pouches', 'bag-200', 1,    12],
  ['Labels 50 × 80 mm',        'packaging',  'labels',  'bag-50',  1,    20],
  ['Labels 70 × 100 mm',       'packaging',  'labels',  'bag-100+',1,    21],
  ['Salt (iodised)',           'ingredient', 'g',       'raw-kg',  40,   30],
  ['Malt vinegar',             'ingredient', 'g',       'raw-kg',  100,  31],
  ['Lea & Perrins',            'ingredient', 'mL',      'raw-kg',  60,   32],
  ['Coriander seed',           'ingredient', 'g',       'raw-kg',  40,   33],
  ['Black pepper',             'ingredient', 'g',       'raw-kg',  26.7, 34]
];

export async function seed(c) {
  for (const sku of Object.keys(CATALOGUE)) {
    const [flavour, grams] = sku.split('-');
    const low = { 50: 6, 100: 4, 200: 2, 500: 0 }[grams] ?? 4;
    await c.query(
      `INSERT INTO products (sku, flavour, grams, low_at) VALUES ($1,$2,$3,$4) ON CONFLICT (sku) DO NOTHING`,
      [sku, flavour, Number(grams), low]);
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await c.query(`INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`,
      [key, JSON.stringify(value)]);
  }
  // Suppliers you already use (from your Pack Fresh invoice #25793, Oct 2026).
  const { rows: ts } = await c.query(`SELECT value FROM settings WHERE key = 'tradeSeeded'`).catch(() => ({ rows: [{}] }));
  if (!ts.length) {
    const { rows: [pf] } = await c.query(
      `INSERT INTO suppliers (name, contact, phone, email, website, notes, add_gst) VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING id`,
      ['Pack Fresh (PouchShop)', 'Nikki', '0800 005 868', 'orders@packfresh.co.nz', 'packfresh.co.nz',
       'Cash sale: pay before dispatch. Credit account form sent Oct 2026. Food safety declaration covers all pouches.']);
    await c.query(`INSERT INTO supplier_items (supplier_id, name, spec, pack_units, pack_price_cents) VALUES ($1,$2,$3,250,7025)`,
      [pf.id, 'SU1C/BNP clear-front pouch', 'Clear front / brown paper back stand-up pouch with zip, 70 g (110 × 170 mm). Sold in 250s.']);
    await c.query(`INSERT INTO suppliers (name, notes) VALUES ('Kaan''s Catering Supplies', 'Beef (topside, silverside). Ordering through RFK''s account.')`);
    await c.query(`INSERT INTO settings (key, value) VALUES ('tradeSeeded', 'true')`);
  }
  // Lara's know-how library: starter cards (Mason can edit or add more from Boss mode).
  const { rows: cs } = await c.query(`SELECT value FROM settings WHERE key = 'crewSeeded'`).catch(() => ({ rows: [{}] }));
  if (!cs.length) {
    const { CREW_INFO } = await import('./crew-info.js');
    for (const [i, [topic, emoji, title, body]] of CREW_INFO.entries()) {
      await c.query(`INSERT INTO crew_info (topic, emoji, title, body, sort) VALUES ($1,$2,$3,$4,$5)`, [topic, emoji, title, body, (i + 1) * 10]);
    }
    await c.query(`INSERT INTO settings (key, value) VALUES ('crewSeeded', 'true')`);
  }
  const { rows } = await c.query(`SELECT value FROM settings WHERE key = 'suppliesSeeded'`);
  if (!rows.length) {
    for (const [name, category, unit, autoUse, per, sort] of SUPPLIES) {
      await c.query(
        `INSERT INTO supplies (name, category, unit, auto_use, use_per, sort) VALUES ($1,$2,$3,$4,$5,$6)`,
        [name, category, unit, autoUse, per, sort]);
    }
    await c.query(`INSERT INTO settings (key, value) VALUES ('suppliesSeeded', 'true')`);
  }
}
