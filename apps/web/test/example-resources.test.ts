// @vitest-environment node
import { type ChartSpec, summarizeInsights, validateChart } from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import { SUPPORT_PANELS } from "../lib/support-panels";
import { WORKBENCH_PANELS } from "../lib/workbench-panels";
import {
  REGIONS,
  type ResourceFilters,
  type ResourceKey,
  resolveFixtureResource,
} from "../server/resources";

describe("support and marketing fixture resources", () => {
  it("validates every Support Tickets dashboard panel across all regions and each single region", () => {
    const scopes: ResourceFilters[] = [{}, ...REGIONS.map((region) => ({ region }))];
    for (const filters of scopes) {
      for (const panel of SUPPORT_PANELS) {
        const ds = resolveFixtureResource(panel.resource as ResourceKey, filters);
        const spec = { ...panel.spec, datasetId: ds.id } as ChartSpec;
        const checked = validateChart(ds, spec);
        expect(
          checked.ok,
          `${panel.id} (${filters.region ?? "all"}): ${JSON.stringify(!checked.ok && checked.issues)}`,
        ).toBe(true);
      }
    }

    // Open tickets by queue reconcile with the latest-week open tickets KPI across scopes.
    const allTrend = resolveFixtureResource("support-open-tickets-trend", {});
    const allQueues = resolveFixtureResource("support-tickets-by-queue", {});
    const latestAll = allTrend.rows[allTrend.rows.length - 1]!.open_tickets as number;
    const sumQueuesAll = allQueues.rows.reduce((n, r) => n + (r.open_tickets as number), 0);
    expect(latestAll).toBe(342);
    expect(sumQueuesAll).toBe(342);

    const eastTrend = resolveFixtureResource("support-open-tickets-trend", { region: "East" });
    const eastRegions = resolveFixtureResource("support-tickets-by-region", { region: "East" });
    expect(eastTrend.rows[eastTrend.rows.length - 1]!.open_tickets).toBe(138);
    expect(eastRegions.rows).toEqual([{ region: "East", open_tickets: 138 }]);
  });

  it("validates every Marketing Growth workbench panel (funnel, combo, waterfall, heatmap, KPI trends) across scopes", () => {
    const scopes: ResourceFilters[] = [{}, ...REGIONS.map((region) => ({ region }))];
    for (const filters of scopes) {
      for (const panel of WORKBENCH_PANELS) {
        const ds = resolveFixtureResource(panel.resource as ResourceKey, filters);
        const spec = { ...panel.spec, datasetId: ds.id } as ChartSpec;
        const checked = validateChart(ds, spec);
        expect(
          checked.ok,
          `${panel.id} (${filters.region ?? "all"}): ${JSON.stringify(!checked.ok && checked.issues)}`,
        ).toBe(true);
      }
    }

    // Row-free model descriptors and metadata never leak row values across workbench cards.
    for (const panel of WORKBENCH_PANELS) {
      const ds = resolveFixtureResource(panel.resource as ResourceKey, {});
      const spec = { ...panel.spec, datasetId: ds.id } as ChartSpec;
      const insights = summarizeInsights(ds, spec);
      const modelSafe = JSON.stringify({
        fields: ds.fields,
        rowCount: ds.rows.length,
        spec,
        modelDescriptors: insights.modelDescriptors,
      });
      expect(modelSafe).not.toContain("Site visits");
      expect(modelSafe).not.toContain("Closed won");
      expect(modelSafe).not.toContain("1428000");
      expect(modelSafe).not.toContain("Starting ARR");
    }
  });
});
