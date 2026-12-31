import {
  createPrivacyVault,
  type NormalizedMeasureValue,
  summarizeAggregatedDataset,
  summarizeDataset,
} from "@chartpatch/agent";
import type { ChartDataset } from "@chartpatch/core";
import { EXAMPLES } from "@/lib/examples";

/** One region's revenue, month by month: a hill in the landscape. */
export interface Band {
  name: string;
  values: number[];
}

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** One month of made-up revenue per customer. Nobody real, no real figures. */
const CUSTOMERS = [
  { customer: "Kestrel Studio", revenue: 36_336 },
  { customer: "Northwind Bio", revenue: 52_208 },
  { customer: "Juniper Works", revenue: 53_643 },
];

function revenueBy(id: string, rows: { customer: string; revenue: number }[]): ChartDataset {
  return {
    schemaVersion: "1",
    id,
    fields: [
      { id: "customer", label: "Customer", type: "string", role: "dimension", nullable: false },
      {
        id: "revenue",
        label: "Revenue",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "currency",
        currency: "USD",
        aggregation: "sum",
      },
    ],
    rows,
    grain: "aggregated",
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: {
      provider: "fixture",
      resourceLabel: "Synthetic revenue",
      resourceRef: id,
      retrievedAt: "2026-10-31T12:00:00Z",
    },
    warnings: [],
  };
}

/** The same three rows on every setting, and what `@chartpatch/agent` lets the model have. */
function door() {
  const table = revenueBy("revenue-by-customer", CUSTOMERS);
  const [customer, revenue] = ["customer", "revenue"].map(
    (id) => summarizeDataset(table).fields.find((f) => f.id === id)!,
  );
  const tokenized = createPrivacyVault().tokenizeDataset(table).rows;
  const rolledUp = summarizeAggregatedDataset(
    revenueBy("revenue-total", [
      {
        customer: CUSTOMERS.map((c) => c.customer).join(", "),
        revenue: sum(CUSTOMERS.map((c) => c.revenue)),
      },
    ]),
  );
  return {
    /** The user's side. */
    yours: CUSTOMERS.map((c) => ({ name: c.customer, amount: usd.format(c.revenue) })),
    strict: {
      customer: customer!.type,
      revenue: [revenue!.currency, revenue!.aggregation].filter(Boolean).join(", "),
    },
    vault: tokenized.map((row) => ({
      token: String(row.customer),
      share: (row.revenue as unknown as NormalizedMeasureValue).sharePct!,
    })),
    aggregated: {
      total: usd.format(Number(rolledUp.rows[0]!.revenue)),
      dropped: rolledUp.strippedFields,
    },
  };
}
export type Door = ReturnType<typeof door>;

/** Every figure at the top of the page is computed from synthetic rows: these, or a fixture's. */
export function story() {
  const rows = EXAMPLES["line-time-series"].dataset.rows as unknown as {
    month: string;
    region: string;
    revenue: number;
  }[];
  const latest =
    rows
      .map((r) => r.month)
      .sort()
      .at(-1) ?? "";
  return {
    bands: ["East", "Central", "West"].map(
      (name): Band => ({
        name,
        values: rows.filter((r) => r.region === name).map((r) => r.revenue),
      }),
    ),
    /** The two rows Patch holds in the hero. */
    held: ["East", "West"].map((region) => ({
      month: latest.slice(0, 7),
      region,
      revenue: usd.format(
        rows.find((r) => r.month === latest && r.region === region)?.revenue ?? 0,
      ),
    })),
    door: door(),
  };
}
