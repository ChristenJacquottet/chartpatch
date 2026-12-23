import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { BarBasic } from "@/components/chartpatch/bar-basic/bar-basic";
import { revenueByRegion, revenueByRegionBar } from "@/lib/fixtures";

type Search = Promise<Record<string, string | undefined>>;

const EMPTY: ChartDataset = {
  ...revenueByRegion,
  rows: [],
  completeness: { status: "complete", returnedRows: 0, totalRows: 0 },
};
const PARTIAL: ChartDataset = {
  ...revenueByRegion,
  completeness: { status: "partial", returnedRows: 3, totalRows: 12, reason: "limit" },
};

/** Deterministic state matrix for visual review and e2e tests. Fixture data only. */
export default async function Preview({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const size = (q.size ?? "md") as "sm" | "md" | "lg";
  const variant = (q.variant ?? "default") as "default" | "gradient";
  const spec: ChartSpec = {
    ...revenueByRegionBar,
    orientation: q.orientation === "vertical" ? "vertical" : "horizontal",
    presentation: { ...revenueByRegionBar.presentation, variant, height: undefined },
  } as ChartSpec;
  const state = q.state ?? "ready";
  const dataset = state === "empty" ? EMPTY : state === "partial" ? PARTIAL : revenueByRegion;
  const props = {
    dataset,
    spec: state === "invalid" ? ({ ...spec, measures: ["profit"] } as ChartSpec) : spec,
    size,
    ...(state === "loading" ? { status: "loading" as const } : {}),
    ...(state === "error"
      ? {
          status: "error" as const,
          error: { message: "The data source timed out.", retryable: true },
        }
      : {}),
    ...(state === "stale"
      ? { status: "error" as const, stale: true, error: { message: "The data source timed out." } }
      : {}),
  };
  return (
    <main className="mx-auto max-w-3xl p-4" data-testid="preview">
      <BarBasic {...props} />
    </main>
  );
}
