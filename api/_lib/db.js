/**
 * Database connection for the boss dashboard (stock, batches, supplies).
 * ----------------------------------------------------------------------------
 * Uses Postgres. On Vercel, add a Neon database from the Storage tab; it sets
 * DATABASE_URL for you. Until that exists, everything stock-related switches
 * itself off and the shop behaves exactly as it did before.
 *
 * Tables are created automatically the first time anything asks for them, so
 * there's no separate setup step. Changes to the schema go at the end of
 * MIGRATIONS as a new entry; never edit an old one.
 */

const URL = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
export const hasDb = () => Boolean(URL);


let pool = null;
// Loaded only when there's a database, so the shop and its tests run without it.
async function getPool() {
  if (!pool) {
    const { default: pg } = await import('pg');
    // Return plain values: dates as 'YYYY-MM-DD', numbers as numbers.
    pg.types.setTypeParser(1082, v => v);                 // date
    pg.types.setTypeParser(1700, v => parseFloat(v));     // numeric
    pg.types.setTypeParser(20,   v => parseInt(v, 10));   // bigint (sums, counts)
    pool = new pg.Pool({
      connectionString: URL,
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 8_000,
      // Neon needs TLS; a local test database doesn't.
      ssl: /localhost|127\.0\.0\.1|host=\/tmp/.test(URL) ? false : { rejectUnauthorized: false }
    });
    pool.on('error', err => console.error('DB pool error:', err.message));
  }
  return pool;
}

const MIGRATIONS = [
  // 1 — first version of the boss dashboard
  `
  CREATE TABLE IF NOT EXISTS settings (
    key   text PRIMARY KEY,
    value jsonb NOT NULL
  );

  CREATE TABLE IF NOT EXISTS products (
    sku        text PRIMARY KEY,           -- e.g. original-100 (matches the shop)
    flavour    text NOT NULL,
    grams      int  NOT NULL,
    low_at     int  NOT NULL DEFAULT 5,     -- warn at or below this many bags
    hidden     boolean NOT NULL DEFAULT false   -- force "sold out" on the shop
  );

  CREATE TABLE IF NOT EXISTS batches (
    id           serial PRIMARY KEY,
    code         text UNIQUE NOT NULL,      -- B001, B002…
    flavour      text NOT NULL,
    cut          text,
    raw_kg       numeric(8,3) NOT NULL,
    meat_cost_cents int,                     -- total paid for the meat in this batch
    started_on   date NOT NULL,
    drying_on    date,
    ready_on     date,
    packed_on    date,
    dried_kg     numeric(8,3),
    best_before  date,
    status       text NOT NULL DEFAULT 'marinating',  -- marinating | drying | ready | packed | closed
    notes        text,
    created_at   timestamptz NOT NULL DEFAULT now()
  );

  -- Every change to bagged stock is a row here. On-hand = sum(qty).
  CREATE TABLE IF NOT EXISTS movements (
    id         bigserial PRIMARY KEY,
    at         timestamptz NOT NULL DEFAULT now(),
    sku        text NOT NULL,
    batch_id   int REFERENCES batches(id),
    qty        int NOT NULL,               -- + into stock, − out of stock
    reason     text NOT NULL,              -- packed | online | pickup | honesty | wholesale | sample | waste | staff | return | correction | stocktake
    unit_cents int,                        -- what each bag sold for, if it was a sale
    ref        text,                       -- Stripe checkout id, stocktake id…
    customer   text,                       -- name / email for online orders (for recalls)
    note       text
  );
  CREATE INDEX IF NOT EXISTS movements_sku_idx   ON movements (sku, batch_id);
  CREATE INDEX IF NOT EXISTS movements_at_idx    ON movements (at);
  CREATE INDEX IF NOT EXISTS movements_ref_idx   ON movements (ref);
  CREATE INDEX IF NOT EXISTS movements_batch_idx ON movements (batch_id);

  -- Stripe can deliver the same webhook twice; this makes sure a sale only counts once.
  CREATE TABLE IF NOT EXISTS processed_orders (
    session_id text PRIMARY KEY,
    at         timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS supplies (
    id           serial PRIMARY KEY,
    name         text NOT NULL,
    category     text NOT NULL DEFAULT 'packaging',   -- packaging | ingredient | other
    unit         text NOT NULL DEFAULT 'each',
    on_hand      numeric(12,2) NOT NULL DEFAULT 0,
    reorder_at   numeric(12,2),
    reorder_qty  numeric(12,2),
    cost_cents   numeric(12,4),           -- cost per unit
    supplier     text,
    auto_use     text,                    -- bag-50 | bag-100 | bag-200 | bag-500 | bag-100+ | bag-any | raw-kg | null
    use_per      numeric(12,4) NOT NULL DEFAULT 1,
    sort         int NOT NULL DEFAULT 100,
    archived     boolean NOT NULL DEFAULT false
  );

  CREATE TABLE IF NOT EXISTS supply_moves (
    id         bigserial PRIMARY KEY,
    at         timestamptz NOT NULL DEFAULT now(),
    supply_id  int NOT NULL REFERENCES supplies(id),
    qty        numeric(12,2) NOT NULL,
    reason     text NOT NULL,            -- received | used | batch | packed | correction
    batch_id   int REFERENCES batches(id),
    cost_cents numeric(12,4),
    note       text
  );

  -- "Tell me when it's back" signups from sold-out cards on the shop.
  CREATE TABLE IF NOT EXISTS waitlist (
    id          serial PRIMARY KEY,
    email       text NOT NULL,
    flavour     text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    notified_at timestamptz,
    UNIQUE (email, flavour)
  );
  `,
  // 2 — food safety records (batch record, chiller, cleaning, calibration, corrective actions)
  `
  CREATE TABLE IF NOT EXISTS fs_records (
    id         bigserial PRIMARY KEY,
    kind       text NOT NULL,            -- batch | chiller | cleaning | calibration | corrective | skip
    section    text,                     -- for batch records: receiving, slicing, marinate_start…
    batch_id   int REFERENCES batches(id),
    at         timestamptz NOT NULL,     -- when it was done
    data       jsonb NOT NULL DEFAULT '{}',
    pass       boolean,                  -- true ok · false limit failed · null unfinished / n.a.
    result     jsonb NOT NULL DEFAULT '{}',   -- fails, notes, missing, worked-out values
    initials   text,
    created_at timestamptz NOT NULL DEFAULT now(),
    replaces   bigint REFERENCES fs_records(id),   -- the version this one corrects
    superseded boolean NOT NULL DEFAULT false,      -- a newer version exists
    void       boolean NOT NULL DEFAULT false,
    reason     text                                 -- why it was corrected or voided
  );
  CREATE INDEX IF NOT EXISTS fs_kind_at_idx ON fs_records (kind, at);
  CREATE INDEX IF NOT EXISTS fs_batch_idx   ON fs_records (batch_id, section);
  `,
  // 3 — real money per online order (from Stripe) and postage you paid
  `
  CREATE TABLE IF NOT EXISTS order_finance (
    session_id     text PRIMARY KEY,       -- Stripe checkout id
    at             timestamptz NOT NULL,
    paid_cents     int NOT NULL,           -- what the customer paid, all in
    subtotal_cents int NOT NULL DEFAULT 0, -- products before discount and shipping
    discount_cents int NOT NULL DEFAULT 0,
    shipping_cents int NOT NULL DEFAULT 0, -- shipping the customer paid
    fee_cents      int,                    -- Stripe's fee (null until Stripe settles it)
    refunded_cents int NOT NULL DEFAULT 0,
    postage_cents  int,                    -- what you paid NZ Post (entered on dispatch)
    pickup         boolean NOT NULL DEFAULT false,
    customer       text
  );
  CREATE INDEX IF NOT EXISTS order_finance_at_idx ON order_finance (at);
  `,
  // 4 — exact times a batch went into the marinade and onto the dryer
  `
  ALTER TABLE batches ADD COLUMN IF NOT EXISTS marinate_at timestamptz;
  ALTER TABLE batches ADD COLUMN IF NOT EXISTS drying_at timestamptz;
  UPDATE batches SET marinate_at = created_at WHERE marinate_at IS NULL AND status = 'marinating';
  `,
  // 5 — drying target, direct customer orders, suppliers and purchase orders
  `
  ALTER TABLE batches ADD COLUMN IF NOT EXISTS drying_target_h numeric(6,1);

  CREATE TABLE IF NOT EXISTS customers (
    id         serial PRIMARY KEY,
    name       text NOT NULL,
    phone      text,
    email      text,
    kind       text NOT NULL DEFAULT 'retail',     -- retail | wholesale
    notes      text,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  -- Orders that don't come through the website: texts, mates, gyms, markets.
  CREATE TABLE IF NOT EXISTS direct_orders (
    id          serial PRIMARY KEY,
    customer_id int REFERENCES customers(id),
    created_at  timestamptz NOT NULL DEFAULT now(),
    channel     text NOT NULL DEFAULT 'text',      -- text | in person | wholesale | market | other
    items       jsonb NOT NULL,                    -- [{ sku, qty, unit_cents }]
    total_cents int NOT NULL DEFAULT 0,
    status      text NOT NULL DEFAULT 'new',       -- new | ready | done | cancelled
    preorder    boolean NOT NULL DEFAULT false,    -- waiting on the next batch
    due_on      date,
    paid        boolean NOT NULL DEFAULT false,
    paid_at     timestamptz,
    pay_method  text,
    notes       text,
    ready_at    timestamptz,
    done_at     timestamptz
  );
  CREATE INDEX IF NOT EXISTS direct_orders_status_idx ON direct_orders (status);

  CREATE TABLE IF NOT EXISTS suppliers (
    id        serial PRIMARY KEY,
    name      text NOT NULL,
    contact   text,
    phone     text,
    email     text,
    website   text,
    notes     text,
    add_gst   boolean NOT NULL DEFAULT false,      -- their prices are before GST
    archived  boolean NOT NULL DEFAULT false
  );

  -- Exactly what you buy from each supplier, so reorders are the right thing.
  CREATE TABLE IF NOT EXISTS supplier_items (
    id               serial PRIMARY KEY,
    supplier_id      int NOT NULL REFERENCES suppliers(id),
    supply_id        int REFERENCES supplies(id),
    name             text NOT NULL,
    spec             text,
    pack_units       numeric(12,2) NOT NULL DEFAULT 1,   -- supply units per pack you order
    pack_price_cents int,
    archived         boolean NOT NULL DEFAULT false
  );

  CREATE TABLE IF NOT EXISTS purchase_orders (
    id            serial PRIMARY KEY,
    supplier_id   int NOT NULL REFERENCES suppliers(id),
    created_at    timestamptz NOT NULL DEFAULT now(),
    status        text NOT NULL DEFAULT 'draft',   -- draft | ordered | received | cancelled
    ordered_at    timestamptz,
    expected_on   date,
    received_at   timestamptz,
    freight_cents int NOT NULL DEFAULT 0,
    invoice_ref   text,
    notes         text
  );
  CREATE TABLE IF NOT EXISTS po_lines (
    id               serial PRIMARY KEY,
    po_id            int NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    supplier_item_id int REFERENCES supplier_items(id),
    supply_id        int REFERENCES supplies(id),
    name             text NOT NULL,
    packs            numeric(12,2) NOT NULL DEFAULT 1,
    pack_units       numeric(12,2) NOT NULL DEFAULT 1,
    pack_price_cents int
  );
  `,
  // 6 — batch costing: your hours and one-off extras per batch
  `
  ALTER TABLE batches ADD COLUMN IF NOT EXISTS labour_h numeric(6,2);
  ALTER TABLE batches ADD COLUMN IF NOT EXISTS extra_cents int;
  ALTER TABLE batches ADD COLUMN IF NOT EXISTS extra_note text;
  `,
  // 7 — Lara's HQ: her jobs, money she's spent for the business, and the know-how library
  `
  CREATE TABLE IF NOT EXISTS crew_jobs (
    id         serial PRIMARY KEY,
    kind       text NOT NULL DEFAULT 'custom',   -- restock | costs | arrived | custom
    title      text NOT NULL,
    note       text,
    data       jsonb NOT NULL DEFAULT '{}',
    auto_key   text,                             -- jobs the app makes itself (so they're never doubled up)
    points     int  NOT NULL DEFAULT 10,
    due_on     date,
    status     text NOT NULL DEFAULT 'open',     -- open | done | dropped
    created_at timestamptz NOT NULL DEFAULT now(),
    done_at    timestamptz,
    done_note  text
  );
  CREATE UNIQUE INDEX IF NOT EXISTS crew_jobs_auto_idx ON crew_jobs (auto_key) WHERE status = 'open';

  CREATE TABLE IF NOT EXISTS crew_spends (
    id           serial PRIMARY KEY,
    at           timestamptz NOT NULL DEFAULT now(),
    what         text NOT NULL,
    supplier     text,
    amount_cents int  NOT NULL,                  -- total paid, GST included
    paid_by      text NOT NULL DEFAULT 'lara',   -- lara (pay her back) | mason (cost record only)
    po_id        int REFERENCES purchase_orders(id),
    job_id       int REFERENCES crew_jobs(id),
    note         text,
    settled_at   timestamptz                     -- when Mason paid her back
  );

  CREATE TABLE IF NOT EXISTS crew_info (
    id         serial PRIMARY KEY,
    topic      text NOT NULL DEFAULT 'basics',
    emoji      text,
    title      text NOT NULL,
    body       text,
    asked      boolean NOT NULL DEFAULT false,   -- Lara's question, waiting on Mason's answer
    sort       int NOT NULL DEFAULT 100,
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  `,
  // 8 — partner accounts (Real Food Kitchen): weekly invoices for the bags they take
  `
  CREATE TABLE IF NOT EXISTS invoices (
    id             serial PRIMARY KEY,
    number         text NOT NULL,
    customer_id    int REFERENCES customers(id),
    period_from    date,
    period_to      date,
    lines          jsonb NOT NULL DEFAULT '[]',   -- [{ sku, label, qty, unit_cents, cents }]
    subtotal_cents int NOT NULL DEFAULT 0,
    gst_cents      int NOT NULL DEFAULT 0,
    total_cents    int NOT NULL DEFAULT 0,
    status         text NOT NULL DEFAULT 'draft', -- draft | sent | paid | void
    due_on         date,
    notes          text,
    created_at     timestamptz NOT NULL DEFAULT now(),
    sent_at        timestamptz,
    paid_at        timestamptz
  );
  ALTER TABLE direct_orders ADD COLUMN IF NOT EXISTS invoice_id int REFERENCES invoices(id);
  CREATE INDEX IF NOT EXISTS direct_orders_invoice_idx ON direct_orders (invoice_id);
  `
];

let ready = null;
async function migrate(client) {
  await client.query('SELECT pg_advisory_lock(424242)');
  try {
    await client.query('CREATE TABLE IF NOT EXISTS schema_version (v int NOT NULL)');
    const { rows } = await client.query('SELECT v FROM schema_version');
    let v = rows[0]?.v ?? 0;
    if (!rows.length) await client.query('INSERT INTO schema_version VALUES (0)');
    for (; v < MIGRATIONS.length; v++) {
      await client.query('BEGIN');
      await client.query(MIGRATIONS[v]);
      await client.query('UPDATE schema_version SET v = $1', [v + 1]);
      await client.query('COMMIT');
    }
    const { seed } = await import('./seed.js');
    await seed(client);
  } finally {
    await client.query('SELECT pg_advisory_unlock(424242)');
  }
}

async function ensureReady() {
  if (!ready) {
    ready = (async () => {
      const c = await (await getPool()).connect();
      try { await migrate(c); } finally { c.release(); }
    })().catch(err => { ready = null; throw err; });
  }
  return ready;
}

/** Run one query. */
export async function q(text, params) {
  await ensureReady();
  return (await getPool()).query(text, params);
}

/**
 * Run several queries as one all-or-nothing step. Stock writes also take a
 * lock so two sales at the same moment can't both grab the last bag.
 */
export async function tx(fn) {
  await ensureReady();
  const c = await (await getPool()).connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(777)');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

/** For tests only. */
export async function _closeDb() { if (pool) { await pool.end(); pool = null; ready = null; } }
