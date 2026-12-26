import { type ChartDataset, type ChartSpec, validateChart } from "@chartpatch/core";
import { EXAMPLES, RETAIL } from "@/lib/examples";

export interface Suspect {
  name: string;
  charge: string;
  /** The first issue `validateChart` reported. Never written by hand. */
  code: string;
  message: string;
}

const base = (dataset: ChartDataset, title: string) => ({
  schemaVersion: "1" as const,
  id: "suspect",
  datasetId: dataset.id,
  title,
});

/** Bad specs over sample data, one per suspect in the home page line-up. */
function evidence(): { name: string; charge: string; dataset: ChartDataset; spec: unknown }[] {
  const byRegion = RETAIL.revenueByRegion;
  const byMonth = EXAMPLES["line-time-series"].dataset;
  const accounts = EXAMPLES["scatter-correlation"].dataset;
  const channels = RETAIL.ordersByChannel;
  const partial: ChartDataset = {
    ...channels,
    completeness: { status: "partial", returnedRows: channels.rows.length, reason: "limit" },
  };
  const bar = {
    type: "bar",
    category: "region",
    measures: ["revenue"],
    orientation: "vertical",
    stacking: "none",
  };
  return [
    {
      name: "Three rows in a trench coat",
      charge: "Posed as a single KPI.",
      dataset: byRegion,
      spec: { ...base(byRegion, "Total revenue"), type: "kpi", value: "revenue" },
    },
    {
      name: "The donut of averages",
      charge: "Added up numbers that don’t add up.",
      dataset: accounts,
      spec: {
        ...base(accounts, "Average order value"),
        type: "donut",
        category: "account",
        value: "avg_order_value",
      },
    },
    {
      name: "The East twins",
      charge: "Same name, twelve times, no explanation.",
      dataset: byMonth,
      spec: { ...base(byMonth, "Revenue by region"), ...bar },
    },
    {
      name: "Mister Profit",
      charge: "Never existed.",
      dataset: byRegion,
      spec: { ...base(byRegion, "Profit by region"), ...bar, measures: ["profit"] },
    },
    {
      name: "Half-baked",
      charge: "Claimed to be the whole.",
      dataset: partial,
      spec: {
        ...base(partial, "Orders by channel"),
        type: "donut",
        category: "channel",
        value: "orders",
      },
    },
    {
      name: "Brought its own rows",
      charge: "Caught with one row from Atlantis.",
      dataset: byRegion,
      spec: {
        ...base(byRegion, "Revenue by region"),
        ...bar,
        rows: [{ region: "Atlantis", revenue: 1 }],
      },
    },
  ];
}

/** Run every suspect through the real validator. A spec that passes is a bug in the line-up. */
export function lineUp(): Suspect[] {
  return evidence().map(({ name, charge, dataset, spec }) => {
    const result = validateChart(dataset, spec as ChartSpec);
    const issue = result.ok ? undefined : result.issues[0];
    if (!issue) throw new Error(`Line-up: "${name}" passed validation.`);
    return { name, charge, code: issue.code, message: issue.message };
  });
}
