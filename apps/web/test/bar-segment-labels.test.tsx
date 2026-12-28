import { type BarSpec, fromRows } from "@chartpatch/core";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { BarProps, LabelListProps } from "recharts";
import { describe, expect, it, vi } from "vitest";
import { BarBasic } from "../../../registry/chartpatch/bar-basic/bar-basic";
import { BarStacked } from "../../../registry/chartpatch/bar-stacked/bar-stacked";

type Margin = { top: number; right: number };
type DrawLabel = (box: Record<string, unknown>) => ReactElement | null;

const chart = vi.hoisted(() => ({
  labels: [] as LabelListProps[],
  margin: undefined as Margin | undefined,
}));

// Recharts draws marks only in a browser, so record the labels that each bar asks for.
vi.mock("recharts", async (importOriginal) => {
  const recharts = await importOriginal<typeof import("recharts")>();
  return {
    ...recharts,
    BarChart: ({ children, margin }: { children?: ReactNode; margin: Margin }) => {
      chart.margin = margin;
      for (const bar of Children.toArray(children)) {
        if (!isValidElement<BarProps & { children?: ReactNode }>(bar)) continue;
        if (bar.type !== recharts.Bar) continue;
        for (const label of Children.toArray(bar.props.children)) {
          if (isValidElement<LabelListProps>(label)) chart.labels.push(label.props);
        }
      }
      return null;
    },
  };
});

const adapted = fromRows(
  [
    { month: "Jan", online: 1200, store: 0 },
    { month: "Feb", online: 1500, store: 900 },
  ],
  { id: "orders" },
);
if (!adapted.ok) throw new Error("fixture must adapt");
const dataset = adapted.value;

const spec = (over: Partial<BarSpec> = {}): BarSpec => ({
  schemaVersion: "1",
  id: "orders-stacked",
  datasetId: dataset.id,
  title: "Orders by channel",
  type: "bar",
  category: "month",
  measures: ["online", "store"],
  orientation: "vertical",
  stacking: "normal",
  ...over,
});

function render(element: ReactElement) {
  chart.labels.length = 0;
  renderToStaticMarkup(element);
  return [...chart.labels];
}

/** The text drawn for one segment of this size; empty when the label is left out. */
function draw(label: LabelListProps | undefined, value: number, width: number, height: number) {
  if (!label) throw new Error("no segment label was asked for");
  return renderToStaticMarkup((label.content as DrawLabel)({ x: 10, y: 20, width, height, value }));
}

describe("BarStacked showSegmentLabels", () => {
  it("changes nothing by default", () => {
    expect(render(<BarStacked dataset={dataset} spec={spec()} />)).toEqual([]);
    const outside = spec({ presentation: { showLabels: true } });
    for (const props of [{}, { showSegmentLabels: false }]) {
      const labels = render(<BarStacked dataset={dataset} spec={outside} {...props} />);
      expect(labels.map((l) => [l.position, l.content])).toEqual([
        ["top", undefined],
        ["top", undefined],
      ]);
      expect(chart.margin?.top).toBe(20);
    }
  });

  it.each(["vertical", "horizontal"] as const)("centers formatted values in %s bars", (o) => {
    const stacked = spec({ orientation: o, presentation: { showLabels: true } });
    const labels = render(<BarStacked dataset={dataset} spec={stacked} showSegmentLabels />);
    // One label per series, in place of the labels outside and the room kept for them.
    expect(labels.map((l) => l.position)).toEqual(["center", "center"]);
    expect(chart.margin).toMatchObject({ top: 8, right: 20 });

    const html = draw(labels[0], 1500, 60, 40);
    expect(html).toContain("1.5K");
    expect(html).toContain('x="40" y="40" text-anchor="middle"');
    expect(html).toContain("fill-foreground stroke-card");
  });

  it("leaves out zero and cramped segments", () => {
    const [label] = render(<BarStacked dataset={dataset} spec={spec()} showSegmentLabels />);
    expect(draw(label, 0, 60, 40)).toBe("");
    expect(draw(label, 1500, 60, 10)).toBe("");
    expect(draw(label, 1500, 20, 40)).toBe("");
    expect(draw(label, 1500, Number.NaN, 40)).toBe("");
  });

  it("has no effect on bars that are not stacked", () => {
    expect(
      render(<BarBasic dataset={dataset} spec={spec({ stacking: "none" })} showSegmentLabels />),
    ).toEqual([]);
  });
});
