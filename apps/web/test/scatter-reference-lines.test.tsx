import { fromRows, type ScatterSpec } from "@chartpatch/core";
import { Children, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReferenceLineProps } from "recharts";
import { describe, expect, it, vi } from "vitest";
import {
  ScatterCorrelation,
  type ScatterCorrelationProps,
} from "../../../registry/chartpatch/scatter-correlation/scatter-correlation";

const lines = vi.hoisted(() => [] as ReferenceLineProps[]);

// Recharts draws marks only in a browser, so record which reference lines the chart asks for.
vi.mock("recharts", async (importOriginal) => {
  const recharts = await importOriginal<typeof import("recharts")>();
  return {
    ...recharts,
    ScatterChart: ({ children }: { children?: ReactNode }) => {
      for (const child of Children.toArray(children)) {
        if (!isValidElement<ReferenceLineProps>(child)) continue;
        if (child.type === recharts.ReferenceLine) lines.push(child.props);
      }
      return null;
    },
  };
});

function render(refs: Pick<ScatterCorrelationProps, "xRef" | "yRef"> = {}) {
  const adapted = fromRows(
    [
      { campaign: "A", spend: 100, roas: 1.5 },
      { campaign: "B", spend: 250, roas: 3.2 },
      { campaign: "C", spend: 400, roas: 2.1 },
    ],
    { id: "campaigns" },
  );
  if (!adapted.ok) throw new Error("fixture must adapt");
  const spec: ScatterSpec = {
    schemaVersion: "1",
    id: "spend-roas",
    datasetId: adapted.value.id,
    title: "Spend and ROAS",
    type: "scatter",
    x: "spend",
    y: "roas",
  };
  lines.length = 0;
  const html = renderToStaticMarkup(
    <ScatterCorrelation dataset={adapted.value} spec={spec} {...refs} />,
  );
  expect(html).toContain("Spend and ROAS");
  return [...lines];
}

describe("ScatterCorrelation reference lines", () => {
  it("draws none by default", () => {
    expect(render()).toEqual([]);
  });

  it("draws a dashed line in theme colors for each finite value", () => {
    const [x, y, ...rest] = render({ xRef: 200, yRef: { value: 0, label: " Break-even <b> " } });
    expect(rest).toEqual([]);
    expect(x).toMatchObject({ x: 200, strokeDasharray: "4 4", stroke: "var(--muted-foreground)" });
    expect(x).not.toHaveProperty("y");
    expect(x).not.toHaveProperty("label");
    expect(y).toMatchObject({ y: 0, ifOverflow: "extendDomain" });
    expect(y).not.toHaveProperty("x");
    expect(y?.label).toMatchObject({ value: "Break-even <b>", fill: "var(--muted-foreground)" });
  });

  it("ignores values that are not finite, and blank labels", () => {
    expect(render({ xRef: Number.NaN, yRef: Number.POSITIVE_INFINITY })).toEqual([]);
    expect(render({ xRef: { value: Number.NEGATIVE_INFINITY, label: "Target" } })).toEqual([]);
    expect(render({ yRef: { value: 2, label: "  " } })[0]).not.toHaveProperty("label");
  });
});
