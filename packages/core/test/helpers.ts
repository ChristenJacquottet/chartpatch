import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ChartDataset, ChartSpec } from "../src/index.js";

const root = fileURLToPath(new URL("../../../fixtures/", import.meta.url));
export function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(root + path, "utf8")) as T;
}
export const revenueDataset = () => loadJson<ChartDataset>("datasets/revenue-by-region.json");
export const revenueSpec = () => loadJson<ChartSpec>("specs/revenue-by-region-bar.json");

export function dataset(
  partial: Partial<ChartDataset> & Pick<ChartDataset, "fields" | "rows">,
): ChartDataset {
  return {
    schemaVersion: "1",
    id: "ds",
    grain: "aggregated",
    completeness: {
      status: "complete",
      returnedRows: partial.rows.length,
      totalRows: partial.rows.length,
    },
    source: { provider: "fixture", retrievedAt: "2026-10-31T12:00:00Z" },
    warnings: [],
    ...partial,
  };
}
