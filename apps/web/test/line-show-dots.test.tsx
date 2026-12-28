import { fromRows, type LineSpec } from "@chartpatch/core";
import { Children, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LineProps } from "recharts";
import { describe, expect, it, vi } from "vitest";
import {
  LineTimeSeries,
  type LineTimeSeriesProps,
} from "../../../registry/chartpatch/line-time-series/line-time-series";

const lines = vi.hoisted(() => [] as Pick<LineProps, "dot" | "connectNulls">[]);

// Recharts draws marks only in a browser, so record what each line is asked to draw.
vi.mock("recharts", async (importOriginal) => {
  const recharts = await importOriginal<typeof import("recharts")>();
  return {
    ...recharts,
    LineChart: ({ children }: { children?: ReactNode }) => {
      for (const child of Children.toArray(children)) {
        if (!isValidElement<LineProps>(child) || child.type !== recharts.Line) continue;
        lines.push({ dot: child.props.dot, connectNulls: child.props.connectNulls });
      }
      return null;
    },
  };
});

/** Daily revenue and orders, with `orders` missing on the second day. */
function render(rowCount: number, showDots?: LineTimeSeriesProps["showDots"]) {
  const adapted = fromRows(
    Array.from({ length: rowCount }, (_, i) => ({
      day: `2026-01-${String(i + 1).padStart(2, "0")}`,
      revenue: 100 + i,
      orders: i === 1 ? null : 10 + i,
    })),
    { id: "daily" },
  );
  if (!adapted.ok) throw new Error("fixture must adapt");
  const spec: LineSpec = {
    schemaVersion: "1",
    id: "daily-line",
    datasetId: adapted.value.id,
    title: "Daily",
    type: "line",
    x: "day",
    measures: ["revenue", "orders"],
  };
  lines.length = 0;
  renderToStaticMarkup(<LineTimeSeries dataset={adapted.value} spec={spec} showDots={showDots} />);
  expect(lines).toHaveLength(2);
  return lines.map((line) => line.dot);
}

describe("LineTimeSeries showDots", () => {
  it("hides dots by default", () => {
    expect(render(6)).toEqual([false, false]);
    expect(render(6, false)).toEqual([false, false]);
  });

  it("draws dots in each series color and keeps gaps for missing values", () => {
    const [first, second] = render(12, true);
    expect(first).toMatchObject({ fill: expect.stringMatching(/^var\(--color-.+\)$/) });
    expect(second).toMatchObject({ fill: expect.stringMatching(/^var\(--color-.+\)$/) });
    expect(first).not.toEqual(second);
    expect(lines.map((line) => line.connectNulls)).toEqual([false, false]);
  });

  it('shows dots for "auto" only below 12 rows', () => {
    expect(render(11, "auto")).toEqual([expect.any(Object), expect.any(Object)]);
    expect(render(12, "auto")).toEqual([false, false]);
  });
});
