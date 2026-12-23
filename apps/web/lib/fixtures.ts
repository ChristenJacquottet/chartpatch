import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import revenueDataset from "@/fixtures/datasets/revenue-by-region.json";
import revenueSpec from "@/fixtures/specs/revenue-by-region-bar.json";

/** Synthetic fixtures (SPEC.md §7.3). Validated at render time by the blocks. */
export const revenueByRegion = revenueDataset as ChartDataset;
export const revenueByRegionBar = revenueSpec as ChartSpec;
