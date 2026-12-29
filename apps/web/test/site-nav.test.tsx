import { CHART_TYPES, type ChartSpec } from "@chartpatch/core";
import type { TypeOption } from "@chartpatch/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PageHeader } from "@/components/page-header";
import { ICONS } from "@/lib/brand/art";
import {
  currentDestination,
  currentExample,
  DESTINATIONS,
  EXAMPLE_ENTRIES,
  EXAMPLE_GROUPS,
  founderBookingUrl,
} from "@/lib/site";
import { ChartTypePicker } from "../../../registry/chartpatch/chart-toolbar/chart-toolbar";

afterEach(() => vi.unstubAllEnvs());

describe("founder booking link", () => {
  it("is used only when it is a full https address", () => {
    for (const [value, expected] of [
      ["", null],
      ["cal.example/founder", null],
      ["http://cal.example/founder", null],
      ["javascript:alert(1)", null],
      [" https://cal.example/founder ", "https://cal.example/founder"],
    ] as const) {
      vi.stubEnv("NEXT_PUBLIC_FOUNDER_BOOKING_URL", value);
      expect(founderBookingUrl(), value).toBe(expected);
    }
  });
});

describe("site navigation data", () => {
  it("lists the seven top-level sections in header order", () => {
    expect(DESTINATIONS.map((d) => [d.label, d.href])).toEqual([
      ["Docs", "/docs"],
      ["Gallery", "/charts"],
      ["Blocks", "/blocks"],
      ["Studio", "/playground"],
      ["Examples", "/examples"],
      ["Agents", "/docs/agents"],
      ["Cloud", "/cloud"],
    ]);
  });

  it("groups all six examples into Ask, Explore, and Ship with distinct brand icons", () => {
    expect(EXAMPLE_GROUPS.map((g) => g.label)).toEqual(["Ask", "Explore", "Ship"]);
    expect(EXAMPLE_ENTRIES.map((e) => [e.group, e.label, e.href])).toEqual([
      ["ask", "Chat", "/examples/chat"],
      ["ask", "AI SDK starter", "/examples/ai-sdk-starter"],
      ["explore", "Patchboard", "/examples/patchboard"],
      ["explore", "Workbench", "/examples/workbench"],
      ["ship", "Dashboard", "/examples/dashboard"],
      ["ship", "High-density", "/examples/high-density"],
    ]);

    const icons = EXAMPLE_ENTRIES.map((e) => e.icon);
    expect(new Set(icons).size).toBe(EXAMPLE_ENTRIES.length);
    for (const icon of icons) {
      expect(Object.hasOwn(ICONS, icon), icon).toBe(true);
    }

    for (const entry of EXAMPLE_ENTRIES) {
      expect(entry.blurb).not.toContain("!");
      expect(entry.summary).not.toContain("!");
    }
  });

  it("resolves active destinations and examples by longest prefix match", () => {
    expect(currentDestination("/docs/theming")?.label).toBe("Docs");
    expect(currentDestination("/docs/agents")?.label).toBe("Agents");
    expect(currentDestination("/examples")?.label).toBe("Examples");
    expect(currentDestination("/examples/patchboard")?.label).toBe("Examples");
    expect(currentDestination("/examples/high-density")?.label).toBe("Examples");
    expect(currentDestination("/examples/ai-sdk-starter")?.label).toBe("Examples");
    expect(currentDestination("/cloud")?.label).toBe("Cloud");
    expect(currentDestination("/")?.label).toBeUndefined();

    expect(currentExample("/examples")).toBeUndefined();
    expect(currentExample("/examples/patchboard")?.label).toBe("Patchboard");
    expect(currentExample("/examples/ai-sdk-starter")?.label).toBe("AI SDK starter");
    expect(currentExample("/examples/high-density")?.label).toBe("High-density");
  });
});

describe("PageHeader", () => {
  it("keeps the tall lilac band by default", () => {
    const html = renderToStaticMarkup(
      <PageHeader title="Gallery" icon="gallery">
        Fourteen chart blocks.
      </PageHeader>,
    );
    expect(html).toContain("text-4xl");
    expect(html).toContain("Fourteen chart blocks.");
    expect(html).not.toContain('data-page-header="compact"');
    expect(html).not.toContain("About this page");
  });

  it("renders a 56px compact row with a 24px icon, mobile info disclosure, and actions slot", () => {
    const html = renderToStaticMarkup(
      <PageHeader
        variant="compact"
        title="Examples"
        icon="dashboard"
        actions={<a href="/playground">Open Studio</a>}
      >
        Six interactive demos on synthetic data.
      </PageHeader>,
    );
    expect(html).toContain('data-page-header="compact"');
    expect(html).toContain("h-14");
    expect(html).toContain("size-6");
    expect(html).toContain("text-xl");
    expect(html).toContain('aria-label="About this page"');
    expect(html).toContain("Six interactive demos on synthetic data.");
    expect(html).toContain("Open Studio");
  });
});

describe("ChartTypePicker labels", () => {
  it("renders human-readable labels for every chart type including BI blocks", () => {
    const options: TypeOption[] = CHART_TYPES.map((type) => ({
      type,
      spec: null,
      reason: `Needs fields for ${type}`,
    }));
    const html = renderToStaticMarkup(
      <ChartTypePicker value="bar" options={options} onChange={(_spec: ChartSpec) => undefined} />,
    );

    const expectedLabels = [
      "Bar",
      "Line",
      "Area",
      "Donut",
      "Scatter",
      "KPI",
      "Table",
      "Combo",
      "Funnel",
      "Waterfall",
      "Heatmap",
    ];
    for (const label of expectedLabels) {
      expect(html).toContain(`>${label}<`);
    }
    for (const rawId of ["combo", "funnel", "waterfall", "heatmap"]) {
      expect(html).not.toContain(`>${rawId}<`);
    }
  });
});
