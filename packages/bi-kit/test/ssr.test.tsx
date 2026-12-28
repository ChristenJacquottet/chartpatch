// @vitest-environment node
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ActiveFilterBar,
  BiFeaturesProvider,
  buildPatchboardScopeKey,
  CacheFreshnessBadge,
  ChartContextMenu,
  CrossFilterProvider,
  createLocalStorageLiveboardStorage,
  DrillBreadcrumb,
  downloadTextFile,
  PinButton,
} from "../src/index.js";

describe("SSR safety", () => {
  it("imports, renders, and runs storage/export helpers cleanly without DOM globals", () => {
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined");

    const storage = createLocalStorageLiveboardStorage("ssr.test");
    expect(storage.load()).toEqual([]);
    expect(() => storage.save([])).not.toThrow();
    expect(() => downloadTextFile("test.csv", "a,b\r\n1,2")).not.toThrow();
    expect(buildPatchboardScopeKey("tenant-ssr", "read")).toBe('["tenant-ssr","read"]');

    const html = renderToString(
      <BiFeaturesProvider>
        <CrossFilterProvider
          initialFilters={[
            { fieldId: "region", label: "Region", value: "East", sourceChartId: "c1" },
            {
              fieldId: "region",
              label: "Region",
              value: "West",
              sourceChartId: "c1",
              operator: "exclude",
            },
          ]}
        >
          <DrillBreadcrumb
            levels={[{ id: "region", label: "Region", dimensionField: "region" }]}
            path={[]}
            onJumpTo={() => {}}
          />
          <PinButton pinned={false} onToggle={() => {}} />
          <ActiveFilterBar />
          <CacheFreshnessBadge metadata={{ status: "hit", ageMs: 14000 }} />
          <ChartContextMenu
            open={true}
            anchor={{ x: 100, y: 100 }}
            header={{ title: "West" }}
            items={[{ id: "copy", label: "Copy value", onSelect: () => {} }]}
            onClose={() => {}}
          />
        </CrossFilterProvider>
      </BiFeaturesProvider>,
    );

    expect(html).toContain("Drill-down path");
    expect(html).toContain("Pin");
    expect(html).toContain("Region: East");
    expect(html).toContain("Region: not West");
    expect(html).toContain("Cached (14s ago)");
  });
});
