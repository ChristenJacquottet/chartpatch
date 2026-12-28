import { fromRows, type KpiSpec } from "@chartpatch/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KpiSingle, type KpiSingleProps } from "../../../registry/chartpatch/kpi-single/kpi-single";

const adapted = fromRows([{ orders: 42596 }], {
  id: "total-orders",
  source: { label: "Synthetic orders" },
} as Parameters<typeof fromRows>[1]);
if (!adapted.ok) throw new Error("fixture must adapt");
const dataset = adapted.value;

const spec: KpiSpec = {
  schemaVersion: "1",
  id: "orders-kpi",
  datasetId: dataset.id,
  title: "Total orders",
  type: "kpi",
  value: "orders",
};

const render = (props: Partial<KpiSingleProps> = {}) =>
  renderToStaticMarkup(<KpiSingle dataset={dataset} spec={spec} {...props} />);

describe("KpiSingle density", () => {
  it("keeps the default sizes when omitted", () => {
    expect(render({ density: "default" })).toBe(render());
    expect(render()).toContain("height:96px");
    expect(render()).toContain("text-4xl");
    expect(render()).toContain("py-6");
    expect(render({ size: "sm" })).toContain("height:72px");
  });

  it("takes less room when compact and keeps the numerals, footer and table switch", () => {
    const html = render({ density: "compact", className: "col-span-2" });
    expect(html).toContain("height:52px");
    expect(html).toContain("text-2xl");
    expect(html).toContain("py-3");
    expect(html).not.toContain("py-4");
    expect(html).toContain("col-span-2");
    expect(html).toContain("tabular-nums");
    expect(html).toContain("42,596");
    expect(html).toContain('data-slot="card-footer"');
    expect(html).toContain('aria-label="Show table"');
  });

  it("looks the same for every size when compact", () => {
    expect(render({ density: "compact", size: "lg" })).toBe(render({ density: "compact" }));
  });
});
