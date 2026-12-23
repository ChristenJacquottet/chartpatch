import type { ChartDataset } from "@chartpatch/core";
import type {
  OverviewPanel,
  OverviewQuery,
} from "@/components/chartpatch/analytics-overview/analytics-overview";
import detail from "@/fixtures/datasets/retail-detail.json";
import { OVERVIEW_PANELS } from "@/lib/overview-panels";

/**
 * An in-browser stand-in for a query backend, used by the /blocks preview. It shows the block's
 * `query` prop at work: each panel's resource is aggregated from the synthetic retail cube, and
 * the region filter narrows the rows first. The dashboard example sends the same panel specs
 * through the server gateway instead (apps/web/server/resources.ts).
 */
type Dimension = "month" | "region";
type Measure = "revenue" | "orders";
type Row = Record<Dimension | Measure, string | number>;

const cube = detail as unknown as ChartDataset & { rows: Row[] };

const RESOURCES: Record<string, { label: string; by: Dimension[]; measures: Measure[] }> = {
  "overview-revenue": { label: "Sample total revenue", by: [], measures: ["revenue"] },
  "overview-orders": { label: "Sample total orders", by: [], measures: ["orders"] },
  "overview-monthly-revenue": {
    label: "Sample monthly revenue",
    by: ["month"],
    measures: ["revenue"],
  },
  "overview-revenue-by-region": {
    label: "Sample revenue by region",
    by: ["region"],
    measures: ["revenue"],
  },
};

const LAYOUT: Record<string, string> = {
  revenue: "md:col-span-3",
  orders: "md:col-span-3",
  trend: "md:col-span-4",
  regions: "md:col-span-2",
};

/** The dashboard example's panels that this preview can answer, in a four-card layout. */
export const PREVIEW_PANELS: OverviewPanel[] = OVERVIEW_PANELS.filter(
  (panel) => panel.resource in RESOURCES,
).map((panel) => ({ ...panel, className: LAYOUT[panel.id] ?? panel.className ?? "" }));

export const PREVIEW_REGIONS = ["East", "West", "Central"];

export function previewDataset(resource: string, region?: string): ChartDataset {
  const definition = RESOURCES[resource];
  if (!definition) throw new Error(`The preview has no data for "${resource}".`);
  const { label, by, measures } = definition;
  const groups = new Map<string, Row>();
  for (const row of cube.rows) {
    if (region && row.region !== region) continue;
    const key = by.map((dimension) => row[dimension]).join("|");
    const group =
      groups.get(key) ??
      (Object.fromEntries([
        ...by.map((dimension) => [dimension, row[dimension]]),
        ...measures.map((measure) => [measure, 0]),
      ]) as Row);
    for (const measure of measures) {
      group[measure] = (group[measure] as number) + (row[measure] as number);
    }
    groups.set(key, group);
  }
  const rows = [...groups.values()].sort((a, b) =>
    by.includes("month") ? String(a.month).localeCompare(String(b.month)) : 0,
  );
  const columns: string[] = [...by, ...measures];
  return {
    schemaVersion: "1",
    id: region ? `${resource}--${region.toLowerCase()}` : resource,
    fields: cube.fields.filter((field) => columns.includes(field.id)),
    rows,
    grain: "aggregated",
    primaryKey: by,
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: {
      provider: "fixture",
      resourceLabel: region ? `${label} · ${region}` : label,
      resourceRef: cube.id,
      retrievedAt: cube.source.retrievedAt,
    },
    warnings: [],
  };
}

export const previewQuery: OverviewQuery = async (resource, filters) =>
  previewDataset(resource, filters.region);
