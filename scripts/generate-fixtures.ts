/**
 * Deterministic synthetic retail fixtures (SPEC.md §7.3). Every file is synthetic.
 *
 * Business definitions (also in fixtures/README.md):
 * - Period: 12 calendar months, 2025-11 through 2026-10, monthly grain (first day of month).
 * - Regions: East, West, Central. Channels: Online, Retail, Partner.
 * - Revenue: sum of net order value in USD for the month, region, and channel.
 * - Orders: count of completed orders.
 * - Active customers: distinct customers with at least one order in the month (not additive
 *   across months; it is reported per month only).
 * - Accounts: 48 synthetic business accounts with annual account size (USD) and average
 *   order value (USD).
 * Every derived fixture is aggregated from the same base cube, so totals reconcile.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const SEED = 20261031;
const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "fixtures/datasets");

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const MONTHS = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(Date.UTC(2025, 10 + i, 1));
  return d.toISOString().slice(0, 10);
});
export const REGIONS = ["East", "West", "Central"] as const;
export const CHANNELS = ["Online", "Retail", "Partner"] as const;

export interface CubeRow {
  month: string;
  region: string;
  channel: string;
  revenue: number;
  orders: number;
}

export function buildCube(seed = SEED) {
  const rand = mulberry32(seed);
  const regionBase = { East: 1.15, West: 0.95, Central: 1 } as Record<string, number>;
  const channelBase = { Online: 1.3, Retail: 1, Partner: 0.55 } as Record<string, number>;
  const rows: CubeRow[] = [];
  MONTHS.forEach((month, i) => {
    const season = 1 + 0.12 * Math.sin(((i + 1) / 12) * 2 * Math.PI) + i * 0.012;
    for (const region of REGIONS) {
      for (const channel of CHANNELS) {
        const orders = Math.round(
          380 * regionBase[region]! * channelBase[channel]! * season * (0.9 + rand() * 0.2),
        );
        const aov =
          (channel === "Partner" ? 142 : channel === "Online" ? 86 : 104) * (0.95 + rand() * 0.1);
        rows.push({ month, region, channel, orders, revenue: Math.round(orders * aov) });
      }
    }
  });
  const activeCustomers = MONTHS.map((month, i) => ({
    month,
    active_customers: Math.round(2100 + i * 38 + rand() * 120),
  }));
  const accounts = Array.from({ length: 48 }, (_, i) => {
    const size = Math.round(20000 + rand() ** 1.6 * 480000);
    const aov = Math.round(60 + (size / 500000) * 260 * (0.7 + rand() * 0.6));
    return { account: `ACC-${String(1001 + i)}`, account_size: size, avg_order_value: aov };
  });
  return { rows, activeCustomers, accounts };
}

const source = (label: string, ref: string) => ({
  provider: "fixture",
  resourceLabel: label,
  resourceRef: ref,
  retrievedAt: "2026-10-31T12:00:00Z",
});
const MONTH = {
  id: "month",
  label: "Month",
  type: "date",
  role: "dimension",
  nullable: false,
  timeGrain: "month",
};
const REGION = {
  id: "region",
  label: "Region",
  type: "string",
  role: "dimension",
  nullable: false,
};
const CHANNEL = {
  id: "channel",
  label: "Channel",
  type: "string",
  role: "dimension",
  nullable: false,
};
const REVENUE = {
  id: "revenue",
  label: "Revenue",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "currency",
  currency: "USD",
  aggregation: "sum",
};
const ORDERS = {
  id: "orders",
  label: "Orders",
  type: "number",
  role: "measure",
  nullable: false,
  unit: "count",
  aggregation: "sum",
};

function dataset(
  id: string,
  label: string,
  fields: object[],
  rows: object[],
  primaryKey: string[],
  grain = "aggregated",
) {
  return {
    schemaVersion: "1",
    id,
    fields,
    rows,
    grain,
    primaryKey,
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: source(label, id),
    warnings: [],
  };
}

function sumBy<K extends string>(rows: CubeRow[], keys: K[], measure: "revenue" | "orders") {
  const map = new Map<string, Record<string, string | number>>();
  for (const r of rows) {
    const k = keys.map((key) => r[key as keyof CubeRow]).join("|");
    const cur = map.get(k) ?? Object.fromEntries(keys.map((key) => [key, r[key as keyof CubeRow]]));
    cur[measure] = ((cur[measure] as number) ?? 0) + r[measure];
    map.set(k, cur);
  }
  return [...map.values()];
}

export function buildFixtures(seed = SEED) {
  const { rows, activeCustomers, accounts } = buildCube(seed);
  const totalOrders = rows.reduce((n, r) => n + r.orders, 0);
  return {
    "retail-detail": dataset(
      "retail-detail",
      "Sample retail detail by month, region, and channel",
      [MONTH, REGION, CHANNEL, REVENUE, ORDERS],
      rows,
      ["month", "region", "channel"],
    ),
    "retail-monthly-revenue": dataset(
      "retail-monthly-revenue",
      "Sample monthly revenue",
      [MONTH, REVENUE],
      sumBy(rows, ["month"], "revenue"),
      ["month"],
    ),
    "retail-monthly-revenue-by-region": dataset(
      "retail-monthly-revenue-by-region",
      "Sample monthly revenue by region",
      [MONTH, REGION, REVENUE],
      sumBy(rows, ["month", "region"], "revenue"),
      ["month", "region"],
    ),
    "retail-monthly-orders": dataset(
      "retail-monthly-orders",
      "Sample monthly order volume",
      [MONTH, ORDERS],
      sumBy(rows, ["month"], "orders"),
      ["month"],
    ),
    "retail-revenue-by-region": dataset(
      "retail-revenue-by-region",
      "Sample revenue by region, last 12 months",
      [REGION, REVENUE],
      sumBy(rows, ["region"], "revenue"),
      ["region"],
    ),
    "retail-revenue-by-region-channel": dataset(
      "retail-revenue-by-region-channel",
      "Sample revenue by region and channel",
      [REGION, CHANNEL, REVENUE],
      sumBy(rows, ["region", "channel"], "revenue"),
      ["region", "channel"],
    ),
    "retail-orders-by-month-channel": dataset(
      "retail-orders-by-month-channel",
      "Sample orders by month and channel",
      [MONTH, CHANNEL, ORDERS],
      sumBy(rows, ["month", "channel"], "orders"),
      ["month", "channel"],
    ),
    "retail-orders-by-channel": dataset(
      "retail-orders-by-channel",
      "Sample orders by channel, last 12 months",
      [CHANNEL, ORDERS],
      sumBy(rows, ["channel"], "orders"),
      ["channel"],
    ),
    "retail-total-orders": dataset(
      "retail-total-orders",
      "Sample total orders, Nov 2025 – Oct 2026",
      [{ ...ORDERS, label: "Total orders (Nov 2025 – Oct 2026)" }],
      [{ orders: totalOrders }],
      [],
    ),
    "retail-active-customers": dataset(
      "retail-active-customers",
      "Sample monthly active customers",
      [
        MONTH,
        {
          id: "active_customers",
          label: "Active customers",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "count",
          aggregation: "count",
        },
      ],
      activeCustomers,
      ["month"],
    ),
    "retail-accounts": dataset(
      "retail-accounts",
      "Sample accounts: size versus average order value",
      [
        { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
        {
          id: "account_size",
          label: "Account size",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "none",
        },
        {
          id: "avg_order_value",
          label: "Average order value",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "avg",
        },
      ],
      accounts,
      ["account"],
      "raw",
    ),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  mkdirSync(outDir, { recursive: true });
  for (const [name, ds] of Object.entries(buildFixtures())) {
    for (const r of ds.rows as Record<string, unknown>[]) {
      // Primary keys first, then measures, in field order, for readable diffs.
      const ordered = Object.fromEntries(
        ds.fields.map((f) => [(f as { id: string }).id, r[(f as { id: string }).id]]),
      );
      Object.assign(r, ordered);
    }
    writeFileSync(path.join(outDir, `${name}.json`), `${JSON.stringify(ds, null, 2)}\n`);
  }
  console.log(`Wrote ${Object.keys(buildFixtures()).length} retail fixtures (seed ${SEED}).`);
}
