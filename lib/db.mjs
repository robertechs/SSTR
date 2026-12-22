import { heldGpTotal, includePersonalPurchases, personalGpTotal } from "./personal.mjs";
import { neon } from "@neondatabase/serverless";

let database;

export function getDb() {
  if (!database) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured.");
    database = neon(process.env.DATABASE_URL);
  }
  return database;
}

export async function initializeDatabase() {
  const sql = getDb();
  await sql`
    CREATE TABLE IF NOT EXISTS supplier_orders (
      id BIGSERIAL PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      coingate_reference TEXT,
      sol_lamports BIGINT NOT NULL CHECK (sol_lamports > 0),
      fiat_amount NUMERIC(24, 8) NOT NULL CHECK (fiat_amount >= 0),
      fiat_currency TEXT NOT NULL CHECK (char_length(fiat_currency) = 3),
      rs3_gp BIGINT NOT NULL CHECK (rs3_gp > 0),
      status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'delivered', 'cancelled')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      delivered_at TIMESTAMPTZ,
      notes TEXT
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS ledger_entries (
      id BIGSERIAL PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('gp_allocation', 'hat_acquisition', 'gp_holding')),
      rs3_gp BIGINT NOT NULL CHECK (rs3_gp > 0),
      hat_quantity INTEGER NOT NULL DEFAULT 0 CHECK (hat_quantity >= 0),
      supplier_order_id BIGINT REFERENCES supplier_orders(id),
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      notes TEXT,
      account_name TEXT,
      funding TEXT,
      CHECK (
        (kind = 'gp_allocation' AND hat_quantity = 0)
        OR (kind = 'hat_acquisition' AND hat_quantity > 0)
        OR (kind = 'gp_holding' AND hat_quantity = 0)
      )
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`
    INSERT INTO settings (key, value)
    VALUES ('account_display_name', '12gorak1503')
    ON CONFLICT (key) DO NOTHING
  `;
  await sql`ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS account_name TEXT`;
  await sql`ALTER TABLE ledger_entries ADD COLUMN IF NOT EXISTS funding TEXT`;
  const constraints = await sql`
    SELECT conname, pg_get_constraintdef(oid) AS def
    FROM pg_constraint
    WHERE conrelid = 'ledger_entries'::regclass
      AND conname IN ('ledger_entries_kind_check', 'ledger_entries_check')
  `;
  const defs = Object.fromEntries(constraints.map(({ conname, def }) => [conname, def]));
  if (!String(defs.ledger_entries_kind_check || "").includes("gp_holding")) {
    await sql`ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_kind_check`;
    await sql`ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_kind_check CHECK (kind IN ('gp_allocation', 'hat_acquisition', 'gp_holding'))`;
  }
  if (!String(defs.ledger_entries_check || "").includes("gp_holding")) {
    await sql`ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_check`;
    await sql`
      ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_check CHECK (
        (kind = 'gp_allocation' AND hat_quantity = 0)
        OR (kind = 'hat_acquisition' AND hat_quantity > 0)
        OR (kind = 'gp_holding' AND hat_quantity = 0)
      )
    `;
  }
}

export async function getLedger() {
  const sql = getDb();
  await initializeDatabase();
  const [orders, recordedEntries, settings] = await Promise.all([
    sql`SELECT * FROM supplier_orders ORDER BY created_at DESC LIMIT 250`,
    sql`SELECT * FROM ledger_entries ORDER BY occurred_at DESC, id DESC LIMIT 500`,
    sql`SELECT key, value FROM settings`,
  ]);
  const entries = includePersonalPurchases(recordedEntries);
  const personalGp = personalGpTotal(entries);
  const heldGp = heldGpTotal(entries);
  const config = Object.fromEntries(settings.map(({ key, value }) => [key, value]));
  const deliveredGp = orders
    .filter((order) => order.status === "delivered")
    .reduce((sum, order) => sum + Number(order.rs3_gp), 0);
  const allocatedGp = entries
    .filter((entry) => entry.kind === "gp_allocation")
    .reduce((sum, entry) => sum + Number(entry.rs3_gp), 0);
  const spentGp = entries
    .filter((entry) => entry.kind === "hat_acquisition")
    .reduce((sum, entry) => sum + Number(entry.rs3_gp), 0);
  const hats = entries
    .filter((entry) => entry.kind === "hat_acquisition")
    .reduce((sum, entry) => sum + Number(entry.hat_quantity), 0);
  const purchasedGp = orders
    .filter((order) => order.status !== "cancelled")
    .reduce((sum, order) => sum + Number(order.rs3_gp), 0);

  return {
    account: {
      displayName: !config.account_display_name || ["Wiededwarf952", "0xmas#0701", "0xmass"].includes(config.account_display_name) ? "12gorak1503" : config.account_display_name,
      game: "RuneScape",
    },
    summary: {
      hats,
      gp: deliveredGp - allocatedGp - (spentGp - personalGp) + heldGp,
      personalGp,
      deliveredGp,
      purchasedGp,
      allocatedGp,
      spentGp,
      pendingGp: purchasedGp - deliveredGp,
      costPerHat: hats ? Math.round(spentGp / hats) : 0,
    },
    orders,
    entries,
  };
}

export async function getSetting(key) {
  const sql = getDb();
  await initializeDatabase();
  const rows = await sql`SELECT value FROM settings WHERE key = ${key}`;
  return rows[0]?.value;
}

export async function setSetting(key, value) {
  const sql = getDb();
  await sql`
    INSERT INTO settings (key, value, updated_at)
    VALUES (${key}, ${String(value)}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `;
}
