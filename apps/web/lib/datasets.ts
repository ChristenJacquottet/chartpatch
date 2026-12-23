import type { ChartDataset } from "@chartpatch/core";
import ambiguous from "@/fixtures/datasets/ambiguous-export.json";
import { EXAMPLES } from "@/lib/examples";
import { revenueByRegion } from "@/lib/fixtures";

/** Every synthetic dataset the Studio can load, keyed by dataset id. */
export const DATASETS: Record<string, ChartDataset> = Object.fromEntries(
  [
    revenueByRegion,
    ...Object.values(EXAMPLES).map((e) => e.dataset),
    ambiguous as ChartDataset,
  ].map((d) => [d.id, d]),
);
