/**
 * Order tracker — both directions.
 *
 *  Direct orders: customers who don't buy through the website (texts, mates,
 *  gyms, markets). New → Ready (bags come out of stock, tagged to the batch)
 *  → Done. Paid is tracked separately, so you always know who owes you.
 *  Pre-orders wait for the next batch and don't hold current stock.
 *
 *  Suppliers: what you buy, exactly (item specs), a shopping list built from
 *  low supplies and the next batch, purchase orders, and receiving straight
 *  into supplies at the real cost per unit (freight and GST included).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { q } from './db.js';
import { takeStock, getSettings, setSettings, moveSupply, skuLabel, priceOf, todayNZ } from './stock.js';
import { CATALOGUE, SIZES } from './catalogue.js';

const int = v => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : null; };
const num = v => { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? null : n; };
const clean = (v, n = 300) => (v == null ? null : String(v).trim().slice(0, n) || null);
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const itemsText = items => items.map(i => `${i.qty} × ${skuLabel(i.sku)}`).join(', ');

/* ================================================================ direct orders */

/** Bags promised on open (not pre-order) orders: they're not for sale online. */
export async function reservedBySku(c) {
  const { rows } = await (c || { query: q }).query(
    `SELECT i->>'sku' AS sku, SUM((i->>'qty')::int)::int AS qty
       FROM direct_orders o, jsonb_array_elements(o.items) i
      WHERE o.status = 'new' AND NOT o.preorder GROUP BY 1`);
  return Object.fromEntries(rows.map(r => [r.sku, r.qty]));
}

export async function tradeSummary() {
  const today = todayNZ();
  const { rows: open } = await q(`SELECT o.*, c.name FROM direct_orders o LEFT JOIN customers c ON c.id = o.customer_id
                                   WHERE o.status IN ('new','ready') OR (o.status = 'done' AND NOT o.paid) ORDER BY o.due_on NULLS LAST, o.created_at`);
  const reserved = await reservedBySku();
  const preorders = {};
  for (const o of open.filter(x => x.preorder && x.status === 'new')) for (const i of o.items) preorders[i.sku] = (preorders[i.sku] || 0) + i.qty;
  const { rows: po } = await q(`SELECT COUNT(*) FILTER (WHERE status = 'ordered')::int AS ordered, COUNT(*) FILTER (WHERE status = 'draft')::int AS draft FROM purchase_orders`);
  const solo = open.filter(o => o.channel !== 'rfk');
  const partner = await partnerSummary();
  return {
    open: solo.filter(o => o.status !== 'done').length,
    owed: solo.filter(o => !o.paid).reduce((a, o) => a + o.total_cents, 0),
    owedOrders: solo.filter(o => !o.paid && o.status === 'done').length,
    partner,
    dueToday: open.filter(o => o.status !== 'done' && o.due_on && o.due_on <= today).map(o => ({ id: o.id, name: o.name || 'Order', items: itemsText(o.items), paid: o.paid, due: o.due_on })),
    reserved, preorders, poOrdered: po[0].ordered, poDraft: po[0].draft
  };
}

/** Everything for the Direct section. */
export async function directView() {
  const { rows: orders } = await q(`SELECT o.*, c.name, c.phone, c.kind FROM direct_orders o LEFT JOIN customers c ON c.id = o.customer_id
                                     WHERE o.channel <> 'rfk' AND (o.status <> 'done' OR o.done_at > now() - interval '60 days' OR NOT o.paid)
                                     ORDER BY (o.status = 'done'), o.due_on NULLS LAST, o.created_at DESC LIMIT 200`);
  const { rows: customers } = await q(`SELECT c.*, COUNT(o.id)::int AS orders, COALESCE(SUM(o.total_cents) FILTER (WHERE o.status <> 'cancelled'),0)::int AS spent,
                                         MAX(o.created_at) AS last_order
                                        FROM customers c LEFT JOIN direct_orders o ON o.customer_id = c.id WHERE c.kind <> 'partner' GROUP BY c.id ORDER BY MAX(o.created_at) DESC NULLS LAST, c.name`);
  // Website regulars: anyone with two or more paid orders.
  const { rows: regulars } = await q(`SELECT customer, COUNT(*)::int AS orders, SUM(paid_cents - refunded_cents)::int AS spent, MAX(at) AS last_order
                                        FROM order_finance WHERE customer IS NOT NULL GROUP BY customer HAVING COUNT(*) >= 2 ORDER BY COUNT(*) DESC, MAX(at) DESC LIMIT 20`);
  return { orders: orders.map(o => ({ ...o, label: itemsText(o.items) })), customers, regulars };
}

export async function saveCustomer(c, b, fail) {
  const name = clean(b.name, 80); if (!name) fail('Give the customer a name');
  const vals = [name, clean(b.phone, 40), clean(b.email, 120), b.kind === 'wholesale' ? 'wholesale' : 'retail', clean(b.notes, 500)];
  if (b.id) { await c.query(`UPDATE customers SET name=$2, phone=$3, email=$4, kind=$5, notes=$6 WHERE id=$1`, [int(b.id), ...vals]); return { msg: 'Saved', id: int(b.id) }; }
  const { rows: [r] } = await c.query(`INSERT INTO customers (name, phone, email, kind, notes) VALUES ($1,$2,$3,$4,$5) RETURNING id`, vals);
  return { msg: 'Customer added', id: r.id };
}

function cleanItems(items, fail) {
  const out = [];
  for (const i of Array.isArray(items) ? items : []) {
    const qty = int(i.qty); if (!qty) continue;
    if (!CATALOGUE[i.sku]) fail('Unknown product');
    if (qty < 0 || qty > 2000) fail('Check the quantities');
    const unit = i.unit_cents == null || i.unit_cents === '' ? priceOf(i.sku) : int(i.unit_cents);
    if (unit == null || unit < 0) fail('Check the prices');
    out.push({ sku: i.sku, qty, unit_cents: unit });
  }
  if (!out.length) fail('Add at least one bag');
  return out;
}

export async function saveOrder(c, b, fail) {
  let customerId = int(b.customerId) || null;
  if (!customerId && clean(b.newCustomer?.name)) customerId = (await saveCustomer(c, b.newCustomer, fail)).id;
  const items = cleanItems(b.items, fail);
  const total = items.reduce((a, i) => a + i.qty * i.unit_cents, 0);
  const channel = ['text', 'in person', 'wholesale', 'rfk', 'market', 'other'].includes(b.channel) ? b.channel : 'other';
  const vals = [customerId, channel, JSON.stringify(items), total, Boolean(b.preorder), isDate(b.dueOn) ? b.dueOn : null,
    Boolean(b.paid), clean(b.payMethod, 30), clean(b.notes, 600)];
  if (b.id) {
    const { rows: [o] } = await c.query('SELECT status FROM direct_orders WHERE id = $1', [int(b.id)]);
    if (!o) fail('Order not found');
    if (o.status !== 'new') fail('This order is already packed. Move it back to New to change the bags.');
    await c.query(`UPDATE direct_orders SET customer_id=$2, channel=$3, items=$4, total_cents=$5, preorder=$6, due_on=$7,
                     paid=$8, paid_at = CASE WHEN $8 AND NOT paid THEN now() WHEN NOT $8 THEN NULL ELSE paid_at END, pay_method=$9, notes=$10 WHERE id=$1`, [int(b.id), ...vals]);
    return { msg: 'Order updated', id: int(b.id) };
  }
  const { rows: [r] } = await c.query(
    `INSERT INTO direct_orders (customer_id, channel, items, total_cents, preorder, due_on, paid, paid_at, pay_method, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $7 THEN now() END, $8,$9) RETURNING id`, vals);
  return { msg: b.preorder ? 'Pre-order saved' : 'Order saved', id: r.id };
}

/** Move an order along. Ready = bags come out of stock (oldest batch first). */
export async function orderStatus(c, b, fail) {
  const id = int(b.id);
  const { rows: [o] } = await c.query(`SELECT o.*, c.name FROM direct_orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`, [id]);
  if (!o) fail('Order not found');
  const to = String(b.status);
  if (o.invoice_id && to !== 'done') fail('This order is on an invoice. Void the invoice first to change it.');
  const ref = 'do-' + id;
  const stockOut = async () => {
    const { rows } = await c.query('SELECT 1 FROM movements WHERE ref = $1 LIMIT 1', [ref]);
    if (rows.length) return;
    for (const i of o.items) {
      await takeStock(c, { sku: i.sku, qty: i.qty, reason: o.channel === 'rfk' ? 'rfk' : o.channel === 'wholesale' ? 'wholesale' : 'pickup', unitCents: i.unit_cents,
        ref, customer: o.name || null, note: `Direct order #${id}` });
    }
  };
  const stockBack = () => c.query('DELETE FROM movements WHERE ref = $1', [ref]);
  if (to === 'ready') { await stockOut(); await c.query(`UPDATE direct_orders SET status='ready', preorder=false, ready_at=now() WHERE id=$1`, [id]); return { msg: 'Packed. Bags taken out of stock.' }; }
  if (to === 'done') { await stockOut(); await c.query(`UPDATE direct_orders SET status='done', preorder=false, done_at=now(), ready_at=COALESCE(ready_at, now()) WHERE id=$1`, [id]); return { msg: o.paid ? 'Done' : 'Done. Still to be paid.' }; }
  if (to === 'new') { await stockBack(); await c.query(`UPDATE direct_orders SET status='new', ready_at=NULL, done_at=NULL WHERE id=$1`, [id]); return { msg: 'Back to new. Bags returned to stock.' }; }
  if (to === 'cancelled') { await stockBack(); await c.query(`UPDATE direct_orders SET status='cancelled', done_at=now() WHERE id=$1`, [id]); return { msg: 'Order cancelled' }; }
  fail('Unknown step');
}

export async function orderPaid(c, b, fail) {
  const { rows: [o] } = await c.query('SELECT invoice_id FROM direct_orders WHERE id = $1', [int(b.id)]);
  if (o?.invoice_id) fail('This order is paid through its invoice. Mark the invoice paid instead.');
  const paid = Boolean(b.paid);
  await c.query(`UPDATE direct_orders SET paid=$2, paid_at = CASE WHEN $2 THEN now() END, pay_method = COALESCE($3, pay_method) WHERE id=$1`,
    [int(b.id), paid, clean(b.payMethod, 30)]);
  return { msg: paid ? 'Marked paid' : 'Marked not paid' };
}

/* ================================================================ suppliers */

export async function supplierView() {
  const s = await getSettings();
  const { rows: suppliers } = await q(`SELECT * FROM suppliers WHERE NOT archived ORDER BY name`);
  const { rows: items } = await q(`SELECT si.*, s.name AS supply_name, s.unit AS supply_unit FROM supplier_items si LEFT JOIN supplies s ON s.id = si.supply_id
                                    WHERE NOT si.archived ORDER BY si.name`);
  const { rows: pos } = await q(`SELECT p.*, s.name AS supplier, s.add_gst FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id
                                  WHERE p.status IN ('draft','ordered') OR p.received_at > now() - interval '90 days'
                                  ORDER BY CASE p.status WHEN 'draft' THEN 0 WHEN 'ordered' THEN 1 ELSE 2 END, p.created_at DESC`);
  const { rows: lines } = pos.length ? await q(`SELECT * FROM po_lines WHERE po_id = ANY($1) ORDER BY id`, [pos.map(p => p.id)]) : { rows: [] };
  for (const p of pos) {
    p.lines = lines.filter(l => l.po_id === p.id);
    p.subtotal = p.lines.reduce((a, l) => a + Math.round((l.pack_price_cents || 0) * l.packs), 0);
    p.total = Math.round((p.subtotal + p.freight_cents) * (p.add_gst ? 1.15 : 1));
  }
  return { suppliers, items, pos, shopping: await shoppingList(s, items, pos) };
}

/**
 * What to buy: supplies at or under their reorder level, plus anything the
 * next batch would run short of. Skips what's already on an order.
 */
async function shoppingList(settings, items, pos) {
  const { rows: sup } = await q(`SELECT * FROM supplies WHERE NOT archived ORDER BY sort, name`);
  const { rows: last } = await q(`SELECT raw_kg FROM batches ORDER BY started_on DESC, id DESC LIMIT 1`);
  const batchKg = Number(settings.nextBatchKg) || Number(last[0]?.raw_kg) || 10;
  const onOrder = new Set(pos.filter(p => ['draft', 'ordered'].includes(p.status)).flatMap(p => p.lines.map(l => l.supply_id)).filter(Boolean));
  const out = [];
  for (const s of sup) {
    if (onOrder.has(s.id) || settings.onOrder?.[s.id]) continue;
    const low = s.reorder_at != null && s.on_hand <= s.reorder_at;
    const need = s.auto_use === 'raw-kg' ? batchKg * s.use_per : 0;
    const short = need > 0 && s.on_hand < need;
    if (!low && !short) continue;
    const suggest = Math.max(Number(s.reorder_qty) || 0, need - s.on_hand, 0);
    out.push({ supplyId: s.id, name: s.name, unit: s.unit, onHand: s.on_hand, reorderAt: s.reorder_at,
      why: short ? `Next batch (${batchKg} kg) needs ${Math.round(need)} ${s.unit}` : `At or under reorder level (${s.reorder_at})`,
      suggest: Math.ceil(suggest), items: items.filter(i => i.supply_id === s.id).map(i => i.id) });
  }
  return { batchKg, list: out };
}

export async function saveSupplier(c, b, fail) {
  const name = clean(b.name, 80); if (!name) fail('Give the supplier a name');
  const vals = [name, clean(b.contact, 80), clean(b.phone, 40), clean(b.email, 120), clean(b.website, 120), clean(b.notes, 800), Boolean(b.addGst)];
  if (b.id) { await c.query(`UPDATE suppliers SET name=$2, contact=$3, phone=$4, email=$5, website=$6, notes=$7, add_gst=$8 WHERE id=$1`, [int(b.id), ...vals]); return { msg: 'Saved', id: int(b.id) }; }
  const { rows: [r] } = await c.query(`INSERT INTO suppliers (name, contact, phone, email, website, notes, add_gst) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, vals);
  return { msg: 'Supplier added', id: r.id };
}

export async function saveSupplierItem(c, b, fail) {
  const name = clean(b.name, 100); if (!name) fail('Give the item a name');
  const units = num(b.packUnits); if (!(units > 0)) fail('How many units come in one pack?');
  const price = num(b.packPrice) == null ? null : Math.round(num(b.packPrice) * 100);
  const vals = [int(b.supplierId), int(b.supplyId) || null, name, clean(b.spec, 400), units, price];
  if (!vals[0]) fail('Pick a supplier');
  if (b.id) { await c.query(`UPDATE supplier_items SET supplier_id=$2, supply_id=$3, name=$4, spec=$5, pack_units=$6, pack_price_cents=$7 WHERE id=$1`, [int(b.id), ...vals]); return { msg: 'Saved' }; }
  await c.query(`INSERT INTO supplier_items (supplier_id, supply_id, name, spec, pack_units, pack_price_cents) VALUES ($1,$2,$3,$4,$5,$6)`, vals);
  return { msg: 'Item added' };
}

/** Add to the supplier's draft order (making one if needed). */
export async function addToOrder(c, b, fail) {
  const packs = num(b.packs) || 1;
  let line;
  if (b.itemId) {
    const { rows: [it] } = await c.query(`SELECT * FROM supplier_items WHERE id = $1`, [int(b.itemId)]);
    if (!it) fail('Item not found');
    line = { supplier: it.supplier_id, item: it.id, supply: it.supply_id, name: it.name, units: it.pack_units, price: it.pack_price_cents };
  } else {
    const sup = int(b.supplierId); if (!sup) fail('Pick a supplier');
    const name = clean(b.name, 100); if (!name) fail('What are you ordering?');
    line = { supplier: sup, item: null, supply: int(b.supplyId) || null, name, units: num(b.packUnits) || 1, price: num(b.packPrice) == null ? null : Math.round(num(b.packPrice) * 100) };
  }
  let { rows: [po] } = await c.query(`SELECT id FROM purchase_orders WHERE supplier_id = $1 AND status = 'draft' ORDER BY id DESC LIMIT 1`, [line.supplier]);
  if (!po) ({ rows: [po] } = await c.query(`INSERT INTO purchase_orders (supplier_id) VALUES ($1) RETURNING id`, [line.supplier]));
  await c.query(`INSERT INTO po_lines (po_id, supplier_item_id, supply_id, name, packs, pack_units, pack_price_cents) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [po.id, line.item, line.supply, line.name, packs, line.units, line.price]);
  return { msg: 'Added to the order list', poId: po.id };
}

export async function updateLine(c, b, fail) {
  const id = int(b.id);
  if (b.remove) { await c.query(`DELETE FROM po_lines WHERE id = $1`, [id]); return { msg: 'Removed' }; }
  const packs = num(b.packs); if (!(packs > 0)) fail('Enter how many');
  await c.query(`UPDATE po_lines SET packs = $2, pack_price_cents = COALESCE($3, pack_price_cents) WHERE id = $1`,
    [id, packs, num(b.packPrice) == null ? null : Math.round(num(b.packPrice) * 100)]);
  return { msg: 'Updated' };
}

/** Mark a purchase order as sent to the supplier. Its supplies show "On order". */
export async function orderPlaced(c, b, fail) {
  const id = int(b.id);
  const { rows: lines } = await c.query(`SELECT supply_id FROM po_lines WHERE po_id = $1`, [id]);
  if (!lines.length) fail('Nothing on this order yet');
  await c.query(`UPDATE purchase_orders SET status='ordered', ordered_at=now(), expected_on=$2, invoice_ref=COALESCE($3, invoice_ref) WHERE id=$1`,
    [id, isDate(b.expectedOn) ? b.expectedOn : null, clean(b.invoiceRef, 60)]);
  const s = await getSettings(c), onOrder = { ...(s.onOrder || {}) };
  for (const l of lines) if (l.supply_id) onOrder[l.supply_id] = new Date().toISOString();
  await setSettings(c, { onOrder });
  return { msg: 'Marked as ordered' };
}

/**
 * It's arrived: every linked line goes into supplies, at the real cost per unit
 * (its share of freight, plus GST if the supplier's prices are before GST).
 */
export async function receiveOrder(c, b, fail) {
  const id = int(b.id);
  const { rows: [po] } = await c.query(`SELECT p.*, s.add_gst FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = $1`, [id]);
  if (!po || po.status === 'received') fail('Already received');
  const freight = num(b.freight) == null ? po.freight_cents : Math.round(num(b.freight) * 100);
  const upd = Object.fromEntries((b.lines || []).map(l => [int(l.id), l]));
  const { rows: lines } = await c.query(`SELECT * FROM po_lines WHERE po_id = $1`, [id]);
  for (const l of lines) {
    const u = upd[l.id];
    if (u) {
      const packs = num(u.packs), price = num(u.packPrice);
      await c.query(`UPDATE po_lines SET packs = COALESCE($2, packs), pack_price_cents = COALESCE($3, pack_price_cents) WHERE id = $1`,
        [l.id, packs, price == null ? null : Math.round(price * 100)]);
      if (packs != null) l.packs = packs; if (price != null) l.pack_price_cents = Math.round(price * 100);
    }
  }
  const sub = lines.reduce((a, l) => a + (l.pack_price_cents || 0) * l.packs, 0);
  const gst = po.add_gst ? 1.15 : 1;
  const s = await getSettings(c), onOrder = { ...(s.onOrder || {}) };
  let added = 0;
  for (const l of lines) {
    if (!l.supply_id) continue;
    const units = l.packs * l.pack_units;
    const lineCost = (l.pack_price_cents || 0) * l.packs;
    const share = sub > 0 ? freight * lineCost / sub : 0;
    const perUnit = l.pack_price_cents == null ? null : (lineCost + share) * gst / units;
    await moveSupply(c, { id: l.supply_id, qty: units, reason: 'received', costCents: perUnit, note: `PO #${id}` });
    delete onOrder[l.supply_id]; added++;
  }
  await setSettings(c, { onOrder });
  await c.query(`UPDATE purchase_orders SET status='received', received_at=now(), freight_cents=$2, invoice_ref=COALESCE($3, invoice_ref) WHERE id=$1`,
    [id, freight, clean(b.invoiceRef, 60)]);
  return { msg: added ? `Received. ${added} suppl${added === 1 ? 'y' : 'ies'} updated with cost per unit.` : 'Received' };
}

export async function poUpdate(c, b, fail) {
  const id = int(b.id);
  if (b.cancel) {
    const { rows: lines } = await c.query(`SELECT supply_id FROM po_lines WHERE po_id = $1`, [id]);
    await c.query(`UPDATE purchase_orders SET status='cancelled' WHERE id=$1`, [id]);
    const s = await getSettings(c), onOrder = { ...(s.onOrder || {}) };
    for (const l of lines) if (l.supply_id) delete onOrder[l.supply_id];
    await setSettings(c, { onOrder });
    return { msg: 'Order cancelled' };
  }
  await c.query(`UPDATE purchase_orders SET freight_cents=COALESCE($2, freight_cents), expected_on=$3, invoice_ref=$4, notes=$5 WHERE id=$1`,
    [id, num(b.freight) == null ? null : Math.round(num(b.freight) * 100), isDate(b.expectedOn) ? b.expectedOn : null, clean(b.invoiceRef, 60), clean(b.notes, 600)]);
  return { msg: 'Saved' };
}

/* ================================================================ partner (RFK) */
/*
 * Real Food Kitchen as a partner account. RFK orders are direct orders with
 * channel 'rfk' (stock goes out under its own reason, so Numbers shows RFK on
 * its own line). Delivered RFK orders build up until you make an invoice for
 * them; paying the invoice marks every order on it paid.
 */
export const PARTNER_DEFAULTS = {
  customerId: null, name: 'Real Food Kitchen', contact: 'Chris', email: '', address: '793 Malaghans Road, Queenstown',
  prices: {},            // grams → cents a bag, what you charge RFK (same for every flavour)
  gst: false, gstNo: '', // GST registered? Then prices are before GST and 15% is added on the invoice.
  terms: 7,              // days to pay
  payDetails: '',        // shown at the bottom of the invoice
  prefix: 'INV-', nextNo: 1,
  plan: null             // the calculator's last settings
};
export const partnerOf = s => ({ ...PARTNER_DEFAULTS, ...(s?.partner || {}), prices: { ...(s?.partner?.prices || {}) } });
export const partnerPrice = (p, sku) => p.prices[String(sku).split('-')[1]] ?? null;

const NZ_DAY = `(o.done_at AT TIME ZONE 'Pacific/Auckland')::date`;
const addDays = (d, n) => new Date(new Date(d + 'T12:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);
const mondayOf = d => addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7));
const bagsOf = items => items.reduce((a, i) => a + i.qty, 0);
const gramsOfItems = items => items.reduce((a, i) => a + i.qty * Number(i.sku.split('-')[1]), 0);

async function partnerSummary() {
  const s = await getSettings(), p = partnerOf(s);
  if (!p.customerId) return { setUp: false };
  const { rows: [u] } = await q(`SELECT COUNT(*)::int AS n, COALESCE(SUM(total_cents),0)::int AS cents, MIN(${NZ_DAY}) AS since
                                    FROM direct_orders o WHERE channel = 'rfk' AND status = 'done' AND invoice_id IS NULL`);
  const { rows: [inv] } = await q(`SELECT COUNT(*)::int AS n, COALESCE(SUM(total_cents),0)::int AS cents, MIN(due_on) AS due
                                      FROM invoices WHERE customer_id = $1 AND status = 'sent'`, [p.customerId]);
  const { rows: [op] } = await q(`SELECT COUNT(*)::int AS n FROM direct_orders WHERE channel = 'rfk' AND status IN ('new','ready')`);
  return { setUp: true, name: p.name, toInvoice: u.cents, toInvoiceOrders: u.n, toInvoiceSince: u.since, owed: inv.cents, owedInvoices: inv.n, owedDue: inv.due, open: op.n };
}

/** Everything for the RFK tab. */
export async function partnerView() {
  const s = await getSettings(), p = partnerOf(s), today = todayNZ();
  if (!p.customerId) return { partner: p, setUp: false };
  const { rows: orders } = await q(`SELECT o.*, ${NZ_DAY} AS done_day, i.number AS invoice_no, i.status AS invoice_status
                                      FROM direct_orders o LEFT JOIN invoices i ON i.id = o.invoice_id
                                     WHERE o.channel = 'rfk' AND (o.status IN ('new','ready') OR (o.status = 'done' AND (o.done_at > now() - interval '120 days' OR NOT o.paid)))
                                     ORDER BY (o.status = 'done'), o.due_on NULLS LAST, o.created_at DESC`);
  const { rows: invoices } = await q(`SELECT * FROM invoices WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 40`, [p.customerId]);

  // Last 10 weeks (Mon–Sun): bags and dollars delivered, and how far through invoicing they are.
  const mon = mondayOf(today);
  const weeks = Array.from({ length: 10 }, (_, k) => {
    const start = addDays(mon, -7 * (9 - k)), end = addDays(start, 6);
    const rows = orders.filter(o => o.status === 'done' && o.done_day >= start && o.done_day <= end);
    const part = st => rows.filter(st).reduce((a, o) => a + o.total_cents, 0);
    return { start, end, bags: rows.reduce((a, o) => a + bagsOf(o.items), 0), cents: part(() => true),
      paid: part(o => o.paid), invoiced: part(o => o.invoice_id && !o.paid), open: part(o => !o.invoice_id) };
  });
  const uninvoiced = orders.filter(o => o.status === 'done' && !o.invoice_id);
  const bySku = {};
  for (const o of orders.filter(x => x.status === 'done' && x.done_day >= addDays(today, -28))) for (const i of o.items) bySku[i.sku] = (bySku[i.sku] || 0) + i.qty;
  return {
    setUp: true, partner: p, today,
    orders: orders.map(o => ({ ...o, label: itemsText(o.items), bags: bagsOf(o.items) })),
    invoices, weeks,
    toInvoice: { orders: uninvoiced.length, cents: uninvoiced.reduce((a, o) => a + o.total_cents, 0), bags: uninvoiced.reduce((a, o) => a + bagsOf(o.items), 0),
      from: uninvoiced.map(o => o.done_day).sort()[0] || null, to: uninvoiced.map(o => o.done_day).sort().pop() || null },
    last4: { bySku, bags: Object.values(bySku).reduce((a, n) => a + n, 0), perWeek: Math.round(Object.values(bySku).reduce((a, n) => a + n, 0) / 4 * 10) / 10 }
  };
}

/** Set up or change the partner account. Makes the customer the first time. */
export async function savePartner(c, b, fail) {
  const s = await getSettings(c), p = partnerOf(s);
  const name = clean(b.name, 80) || p.name;
  const prices = { ...p.prices };
  for (const g of Object.keys(SIZES)) {
    const v = b.prices?.[g];
    if (v === undefined) continue;
    if (v === '' || v == null) { delete prices[g]; continue; }
    const cents = Math.round(Number(String(v).replace(/[$,\s]/g, '')) * 100);
    if (!Number.isFinite(cents) || cents < 0 || cents > 100000) fail('Check the prices');
    prices[g] = cents;
  }
  const next = {
    ...p, name, prices,
    contact: b.contact !== undefined ? clean(b.contact, 80) || '' : p.contact,
    email: b.email !== undefined ? clean(b.email, 120) || '' : p.email,
    address: b.address !== undefined ? clean(b.address, 200) || '' : p.address,
    gst: b.gst !== undefined ? Boolean(b.gst) : p.gst,
    gstNo: b.gstNo !== undefined ? clean(b.gstNo, 30) || '' : p.gstNo,
    terms: b.terms !== undefined ? Math.max(0, Math.min(90, int(b.terms) ?? 7)) : p.terms,
    payDetails: b.payDetails !== undefined ? clean(b.payDetails, 400) || '' : p.payDetails,
    plan: b.plan !== undefined ? b.plan : p.plan
  };
  if (next.gst && !next.gstNo) fail('Add your GST number, or untick GST registered');
  if (!next.customerId) {
    const { rows: [r] } = await c.query(`INSERT INTO customers (name, email, kind, notes) VALUES ($1,$2,'partner','Partner account: orders and invoices live on the RFK tab') RETURNING id`, [name, next.email || null]);
    next.customerId = r.id;
  } else await c.query(`UPDATE customers SET name = $2, email = $3 WHERE id = $1`, [next.customerId, name, next.email || null]);
  await setSettings(c, { partner: next });
  return { msg: p.customerId ? 'Saved' : `${name} is set up` };
}

/** One invoice for every delivered, not-yet-invoiced RFK order up to a date. */
export async function makeInvoice(c, b, fail) {
  const s = await getSettings(c), p = partnerOf(s);
  if (!p.customerId) fail('Set up the partner first');
  const to = isDate(b.to) ? b.to : todayNZ();
  const { rows: orders } = await c.query(`SELECT o.*, ${NZ_DAY} AS done_day FROM direct_orders o
                                           WHERE channel = 'rfk' AND status = 'done' AND invoice_id IS NULL AND ${NZ_DAY} <= $1 ORDER BY done_at`, [to]);
  if (!orders.length) fail('Nothing delivered to invoice yet');
  const lines = {};
  for (const o of orders) for (const i of o.items) {
    const k = `${i.sku}@${i.unit_cents}`;
    (lines[k] ||= { sku: i.sku, label: skuLabel(i.sku), qty: 0, unit_cents: i.unit_cents }).qty += i.qty;
  }
  const list = Object.values(lines).sort((a, b) => a.sku.localeCompare(b.sku) || b.unit_cents - a.unit_cents).map(l => ({ ...l, cents: l.qty * l.unit_cents }));
  const subtotal = list.reduce((a, l) => a + l.cents, 0);
  const gst = p.gst ? Math.round(subtotal * 0.15) : 0;
  const number = `${p.prefix}${String(p.nextNo).padStart(4, '0')}`;
  const { rows: [inv] } = await c.query(
    `INSERT INTO invoices (number, customer_id, period_from, period_to, lines, subtotal_cents, gst_cents, total_cents, status, due_on, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'draft',$9,$10) RETURNING id`,
    [number, p.customerId, orders[0].done_day, orders[orders.length - 1].done_day, JSON.stringify(list), subtotal, gst, subtotal + gst,
     addDays(todayNZ(), p.terms), clean(b.notes, 400)]);
  await c.query(`UPDATE direct_orders SET invoice_id = $1 WHERE id = ANY($2)`, [inv.id, orders.map(o => o.id)]);
  await setSettings(c, { partner: { ...p, nextNo: p.nextNo + 1 } });
  return { msg: `Invoice ${number} made: ${orders.length} order${orders.length > 1 ? 's' : ''}, ${list.reduce((a, l) => a + l.qty, 0)} bags`, id: inv.id };
}

export async function invoiceStatus(c, b, fail) {
  const id = int(b.id), to = String(b.status);
  const { rows: [inv] } = await c.query(`SELECT * FROM invoices WHERE id = $1`, [id]);
  if (!inv) fail('Invoice not found');
  if (to === 'sent') { await c.query(`UPDATE invoices SET status = 'sent', sent_at = COALESCE(sent_at, now()) WHERE id = $1`, [id]); return { msg: 'Marked as sent' }; }
  if (to === 'paid') {
    await c.query(`UPDATE invoices SET status = 'paid', paid_at = now(), sent_at = COALESCE(sent_at, now()) WHERE id = $1`, [id]);
    await c.query(`UPDATE direct_orders SET paid = true, paid_at = now(), pay_method = $2 WHERE invoice_id = $1`, [id, `Invoice ${inv.number}`]);
    return { msg: `${inv.number} paid. Its orders are marked paid.` };
  }
  if (to === 'unpaid') {
    await c.query(`UPDATE invoices SET status = 'sent', paid_at = NULL WHERE id = $1`, [id]);
    await c.query(`UPDATE direct_orders SET paid = false, paid_at = NULL, pay_method = NULL WHERE invoice_id = $1`, [id]);
    return { msg: 'Back to not paid' };
  }
  if (to === 'void') {
    if (inv.status === 'paid') fail('This invoice is paid. Mark it not paid first.');
    await c.query(`UPDATE direct_orders SET invoice_id = NULL WHERE invoice_id = $1`, [id]);
    await c.query(`UPDATE invoices SET status = 'void' WHERE id = $1`, [id]);
    return { msg: `${inv.number} voided. Its orders are back to “to invoice”.` };
  }
  fail('Unknown step');
}

/* Invoice page: opened in Safari from a short-lived signed link, like the verifier printout. */
const sig = s => createHmac('sha256', (process.env.DISPATCH_PASSWORD || 'x') + ':invoice').update(s).digest('hex').slice(0, 32);
export function invoiceToken(id) { const payload = `${int(id)}.${Date.now() + 30 * 60000}`; return `${payload}.${sig(payload)}`; }
export function readInvoiceToken(t) {
  const [id, exp, mac] = String(t || '').split('.');
  if (!id || !exp || !mac) return null;
  const want = sig(`${id}.${exp}`);
  if (mac.length !== want.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(want)) || Date.now() > Number(exp)) return null;
  return int(id);
}

const h = v => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const $$ = c => (c < 0 ? '−$' : '$') + (Math.abs(c) / 100).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const longDay = d => d ? new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';

export async function invoiceHtml(id) {
  const s = await getSettings(), p = partnerOf(s);
  const { rows: [inv] } = await q(`SELECT i.*, (i.created_at AT TIME ZONE 'Pacific/Auckland')::date AS issued FROM invoices i WHERE id = $1`, [id]);
  if (!inv) return null;
  const { rows: orders } = await q(`SELECT o.id, o.items, o.total_cents, ${NZ_DAY} AS done_day FROM direct_orders o WHERE invoice_id = $1 ORDER BY done_at`, [id]);
  const voided = inv.status === 'void';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${h(inv.number)} · Blair's Biltong</title>
<style>
body{font:14px/1.5 Helvetica,Arial,sans-serif;color:#1a1410;margin:0;padding:28px;max-width:780px;margin:auto}
.bar{display:flex;gap:8px;margin-bottom:22px}.bar button{font:bold 14px Helvetica;padding:11px 18px;border:0;border-radius:6px;background:#b9873c;color:#150e07}
.top{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:16px 20px;border-bottom:3px solid #b9873c;padding-bottom:16px}
.brand{display:flex;gap:14px;align-items:center}.brand img{width:64px}.brand b{font-size:20px;letter-spacing:.02em}.dim{color:#6b5b49}
h1{font-size:28px;letter-spacing:.12em;margin:0;text-align:right}.meta{text-align:right;margin-top:6px}
.cols{display:flex;justify-content:space-between;gap:20px;margin:22px 0}
.lab{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#8a7a66;margin-bottom:3px}
table{width:100%;border-collapse:collapse}th{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#8a7a66;text-align:left;border-bottom:2px solid #241b13;padding:6px 4px}
td{padding:8px 4px;border-bottom:1px solid #e3dacb}td.n,th.n{text-align:right}
.tot td{border:0;padding:4px}.tot .big td{font-size:18px;font-weight:bold;border-top:2px solid #241b13;padding-top:8px}
.pay{margin-top:26px;padding:14px 16px;background:#f7f1e4;border-radius:6px;white-space:pre-line}
.small{font-size:12px}.void{position:fixed;top:40%;left:0;right:0;text-align:center;font-size:90px;color:rgba(154,51,36,.18);transform:rotate(-18deg);font-weight:bold;pointer-events:none}
@media (max-width:560px){body{padding:18px;font-size:13px}h1{font-size:22px;text-align:left}.meta{text-align:left}.cols{flex-direction:column;gap:14px}.cols>div{text-align:left!important}}
@media print{.bar{display:none}body{padding:0}@page{margin:16mm}}
</style></head><body>
<div class="bar"><button onclick="window.print()">Print or save as PDF</button></div>
${voided ? '<div class="void">VOID</div>' : ''}
<div class="top"><div class="brand"><img src="/assets/blairs-logo.png" alt=""><div><b>Blair's Biltong</b><div class="dim small">Mason Blair · Queenstown, New Zealand<br>orders@blairsbiltong.co.nz</div></div></div>
<div><h1>${p.gst ? 'TAX INVOICE' : 'INVOICE'}</h1><div class="meta"><b>${h(inv.number)}</b><br>Issued ${h(longDay(inv.issued))}${inv.due_on ? `<br>Due ${h(longDay(inv.due_on))}` : ''}${p.gst ? `<br>GST no. ${h(p.gstNo)}` : ''}</div></div></div>
<div class="cols"><div><div class="lab">Bill to</div><b>${h(p.name)}</b>${p.contact ? `<br>Attn: ${h(p.contact)}` : ''}${p.address ? `<br>${h(p.address)}` : ''}${p.email ? `<br>${h(p.email)}` : ''}</div>
<div style="text-align:right"><div class="lab">For</div>Biltong supplied<br>${h(longDay(inv.period_from))}${inv.period_to !== inv.period_from ? ` to ${h(longDay(inv.period_to))}` : ''}<br><span class="dim small">${orders.length} deliver${orders.length === 1 ? 'y' : 'ies'}</span></div></div>
<table><tr><th>Item</th><th class="n">Bags</th><th class="n">Each${p.gst ? ' (excl. GST)' : ''}</th><th class="n">Amount</th></tr>
${inv.lines.map(l => `<tr><td>Blair's Biltong ${h(l.label)}</td><td class="n">${l.qty}</td><td class="n">${$$(l.unit_cents)}</td><td class="n">${$$(l.cents)}</td></tr>`).join('')}
</table>
<table class="tot" style="width:280px;margin:12px 0 0 auto">
${p.gst || inv.gst_cents ? `<tr><td>Subtotal</td><td class="n">${$$(inv.subtotal_cents)}</td></tr><tr><td>GST 15%</td><td class="n">${$$(inv.gst_cents)}</td></tr>` : ''}
<tr class="big"><td>Total${p.gst || inv.gst_cents ? ' incl. GST' : ''}</td><td class="n">${$$(inv.total_cents)}</td></tr></table>
<div class="small dim" style="margin-top:18px">Deliveries: ${orders.map(o => `${h(longDay(o.done_day))} (${bagsOf(o.items)} bags)`).join(' · ')}</div>
${inv.notes ? `<p>${h(inv.notes)}</p>` : ''}
<div class="pay"><b>${inv.status === 'paid' ? 'Paid, thank you.' : 'How to pay'}</b>${inv.status === 'paid' ? '' : `
${h(p.payDetails || 'Bank transfer. Please use ' + inv.number + ' as the reference.')}`}</div>
${p.gst ? '' : '<p class="small dim">Blair’s Biltong is not registered for GST, so no GST is charged.</p>'}
</body></html>`;
}
