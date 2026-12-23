import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { items } from "../../../registry/items";

/** Dogfood dataset: the registry's own items by kind, computed from registry/items.ts at build time. */
export function registryStats(): { dataset: ChartDataset; spec: ChartSpec } {
  const kinds: Record<string, number> = {};
  for (const item of items) {
    const kind =
      item.type === "registry:theme"
        ? "Theme"
        : item.categories?.includes("primitive")
          ? "Primitive"
          : (item.categories ?? []).includes("block")
            ? "Product block"
            : "Chart block";
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  }
  const rows = Object.entries(kinds).map(([kind, count]) => ({ kind, count }));
  const dataset: ChartDataset = {
    schemaVersion: "1",
    id: "chartpatch-registry-items",
    fields: [
      { id: "kind", label: "Kind", type: "string", role: "dimension", nullable: false },
      {
        id: "count",
        label: "Items",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "count",
        aggregation: "count",
      },
    ],
    rows,
    grain: "aggregated",
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: {
      provider: "custom",
      resourceLabel: "registry/items.ts in this repository",
      retrievedAt: "2026-11-04T00:00:00Z",
    },
    warnings: [],
  };
  const spec: ChartSpec = {
    schemaVersion: "1",
    id: "registry-items-by-kind",
    datasetId: dataset.id,
    title: "What the registry ships",
    description: "Installable items by kind, counted from the registry manifest.",
    type: "bar",
    category: "kind",
    measures: ["count"],
    orientation: "horizontal",
    stacking: "none",
    presentation: {
      sort: { by: "value", direction: "desc" },
      showLabels: true,
      variant: "gradient",
    },
  };
  return { dataset, spec };
}
