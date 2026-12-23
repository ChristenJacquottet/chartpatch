import { type ChartSpec, validateChart, validateDataset } from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import { PREVIEW_PANELS, previewDataset, previewQuery } from "../lib/overview-preview";
import { resolveFixtureResource } from "../server/resources";

describe("the /blocks overview preview", () => {
  it("answers every preview panel with a dataset that validates against the panel's spec", () => {
    expect(PREVIEW_PANELS.map((panel) => panel.id)).toEqual([
      "revenue",
      "orders",
      "trend",
      "regions",
    ]);
    for (const panel of PREVIEW_PANELS) {
      for (const region of [undefined, "West"]) {
        const dataset = previewDataset(panel.resource, region);
        expect(validateDataset(dataset).ok, `${panel.id} dataset`).toBe(true);
        const spec = { ...panel.spec, datasetId: dataset.id } as ChartSpec;
        expect(validateChart(dataset, spec).ok, `${panel.id} chart`).toBe(true);
      }
    }
  });

  it("returns the same rows as the server gateway's fixture resources", () => {
    for (const panel of PREVIEW_PANELS) {
      for (const region of [undefined, "East"] as const) {
        const served = resolveFixtureResource(
          panel.resource as Parameters<typeof resolveFixtureResource>[0],
          region ? { region } : {},
        );
        expect(previewDataset(panel.resource, region).rows, `${panel.id} ${region}`).toEqual(
          served.rows,
        );
      }
    }
  });

  it("applies the region filter and rejects an unknown resource", async () => {
    const all = await previewQuery("overview-revenue", {}, new AbortController().signal);
    const west = await previewQuery(
      "overview-revenue",
      { region: "West" },
      new AbortController().signal,
    );
    expect(Number(west.rows[0]?.revenue)).toBeLessThan(Number(all.rows[0]?.revenue));
    expect(all.rows[0]?.revenue).toBe(4406860);
    expect(() => previewDataset("overview-nope")).toThrow(/no data/);
  });
});
