import {
  createPrivacyVault,
  type NormalizedMeasureValue,
  summarizeAggregatedDataset,
  summarizeDataset,
} from "@chartpatch/agent";
import { type ChartDataset, summarizeInsights } from "@chartpatch/core";
import { EXAMPLES } from "@/lib/examples";

/**
 * Everything the four concepts show. Nothing here is typed in by hand but the synthetic inputs:
 * each "the model sees" value is what the real `@chartpatch/agent` function returns for them.
 */

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
/** With a true minus sign, for headlines; the pixel font has only the short one. */
const signed = (n: number) => `${n < 0 ? "\u2212" : "+"}${Math.abs(n).toFixed(1)}%`;

/** Two months of made-up revenue per customer, as on the home page. Nobody real. */
const CUSTOMERS = [
  { name: "Kestrel Studio", november: 48_000, december: 36_336 },
  { name: "Northwind Bio", november: 52_000, december: 52_208 },
  { name: "Juniper Works", november: 61_000, december: 53_643 },
];

const FIELDS = {
  month: {
    id: "month",
    label: "Month",
    type: "date",
    role: "dimension",
    nullable: false,
    timeGrain: "month",
  },
  region: { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
  customer: {
    id: "customer",
    label: "Customer",
    type: "string",
    role: "dimension",
    nullable: false,
  },
  top_customer: {
    id: "top_customer",
    label: "Top customer",
    type: "string",
    role: "dimension",
    nullable: false,
  },
  revenue: {
    id: "revenue",
    label: "Revenue",
    type: "number",
    role: "measure",
    nullable: false,
    unit: "currency",
    currency: "USD",
    aggregation: "sum",
  },
} satisfies Record<string, ChartDataset["fields"][number]>;

function dataset(
  id: string,
  fields: (keyof typeof FIELDS)[],
  rows: ChartDataset["rows"],
): ChartDataset {
  return {
    schemaVersion: "1",
    id,
    fields: fields.map((f) => FIELDS[f]),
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

const measure = (cell: unknown) => cell as NormalizedMeasureValue;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** "revenue: number, currency, USD, sum" — what the model may know about a column. */
function describe(source: ChartDataset, id: string) {
  const field = summarizeDataset(source).fields.find((f) => f.id === id)!;
  return [field.type, field.unit, field.currency, field.aggregation].filter(Boolean).join(", ");
}

export interface Band {
  name: string;
  values: number[];
}
/** Part of a sentence: plain text, or a customer the model knows only by its token. */
export type Said = string | { token: string; name: string };

export function buildStory() {
  const { dataset: regional, spec } = EXAMPLES["line-time-series"];
  const rows = regional.rows as unknown as { month: string; region: string; revenue: number }[];
  const bands: Band[] = ["East", "Central", "West"].map((name) => ({
    name,
    values: rows.filter((r) => r.region === name).map((r) => r.revenue),
  }));
  const latest =
    rows
      .map((r) => r.month)
      .sort()
      .at(-1) ?? "";
  const summary = summarizeDataset(regional);

  /* Pseudonymized Vault: two months per customer, through a real vault. */
  const vault = createPrivacyVault();
  const monthly = dataset(
    "revenue-by-customer",
    ["month", "customer", "revenue"],
    CUSTOMERS.flatMap((c) => [
      { month: "2025-11-01", customer: c.name, revenue: c.november },
      { month: "2025-12-01", customer: c.name, revenue: c.december },
    ]),
  );
  const tokenized = vault.tokenizeDataset(monthly).rows;
  const customers = CUSTOMERS.map((c) => {
    const token = vault.tokenizeValue(c.name);
    const [before, after] = tokenized.filter((r) => r.customer === token);
    return {
      name: c.name,
      token,
      november: usd.format(c.november),
      december: usd.format(c.december),
      change: signed(measure(after!.revenue).deltaPct!),
      drop: measure(before!.revenue).index! - measure(after!.revenue).index!,
      after: measure(after!.revenue),
    };
  });
  const [worst, steady] = customers;
  // An answer written from tokens and percentages alone; the vault puts the names back.
  const answer =
    `${worst!.token} fell ${Math.abs(worst!.after.deltaPct!).toFixed(1)}% in December, ` +
    `${((worst!.drop / sum(customers.map((c) => c.drop))) * 100).toFixed(0)}% of the total decline. ` +
    `${steady!.token} rose ${steady!.after.deltaPct!.toFixed(1)}%.`;
  const said: Said[] = answer
    .split(/(\[\[E\d+\]\])/)
    .filter(Boolean)
    .map((part) =>
      vault.hasToken(part) ? { token: part, name: vault.rehydrateText(part) } : part,
    );

  /* Aggregated Only: the region fixture, rolled up, with a customer column that has to go. */
  const rolledUp = dataset(
    "revenue-by-region",
    ["region", "top_customer", "revenue"],
    bands.map((band, i) => ({
      region: band.name,
      top_customer: CUSTOMERS[i]!.name,
      revenue: sum(band.values),
    })),
  );
  const aggregated = summarizeAggregatedDataset(rolledUp);

  /* The door (option D): one month, three rows, the same table on every setting. */
  const december = dataset(
    "december-by-customer",
    ["customer", "revenue"],
    CUSTOMERS.map((c) => ({ customer: c.name, revenue: c.december })),
  );
  const shares = createPrivacyVault().tokenizeDataset(december).rows;
  const total = summarizeAggregatedDataset(
    dataset(
      "december-total",
      ["month", "revenue"],
      [{ month: "2025-12-01", revenue: sum(CUSTOMERS.map((c) => c.december)) }],
    ),
  ).rows[0]!;

  return {
    total: usd.format(sum(rows.map((r) => r.revenue))),
    bands,
    /** The two rows Patch holds in the hero. */
    held: ["East", "West"].map((region) => ({
      month: latest.slice(0, 7),
      region,
      revenue: usd.format(
        rows.find((r) => r.month === latest && r.region === region)?.revenue ?? 0,
      ),
    })),
    strict: {
      revenue: describe(regional, "revenue"),
      rowCount: summary.rowCount,
      completeness: summary.completeness.status,
      tags: [...summarizeInsights(regional, spec).modelDescriptors],
    },
    vault: {
      said,
      customers: customers.map(({ name, token, november, december: now, change }) => ({
        name,
        token,
        november,
        december: now,
        change,
      })),
      /** One tokenized row, field by field. */
      row: {
        customer: worst!.token,
        deltaPct: worst!.after.deltaPct!,
        sharePct: worst!.after.sharePct!,
        rank: worst!.after.rank!,
      },
    },
    aggregated: {
      rows: aggregated.rows.map((r) => ({
        region: String(r.region),
        revenue: usd.format(Number(r.revenue)),
        raw: Number(r.revenue),
      })),
      /** What the user still gets beside each total. */
      customers: rolledUp.rows.map((r) => String(r.top_customer)),
      stripped: aggregated.strippedFields,
    },
    door: {
      rowCount: summarizeDataset(december).rowCount,
      customer: describe(december, "customer"),
      revenue: describe(december, "revenue"),
      rows: CUSTOMERS.map((c, i) => ({
        name: c.name,
        amount: usd.format(c.december),
        token: String(shares[i]!.customer),
        share: `${measure(shares[i]!.revenue).sharePct!.toFixed(1)}%`,
      })),
      total: usd.format(Number(total.revenue)),
    },
  };
}
export type Story = ReturnType<typeof buildStory>;
