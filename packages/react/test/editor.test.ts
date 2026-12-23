import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { chartTypeOptions, useChartEditor } from "../src/index.js";

const load = <T>(p: string) =>
  JSON.parse(readFileSync(resolve(__dirname, "../../../fixtures", p), "utf8")) as T;

describe("useChartEditor (A10 presentation edits)", () => {
  it("applies valid edits, refuses invalid ones, and undoes", () => {
    const ds = load<ChartDataset>("datasets/revenue-by-region.json");
    const spec = load<ChartSpec>("specs/revenue-by-region-bar.json");
    const rows = JSON.stringify(ds.rows);
    const { result } = renderHook(() => useChartEditor(ds, spec));
    act(() => {
      result.current.apply({ op: "setPalette", value: "categorical" });
    });
    expect(result.current.spec.presentation?.palette).toBe("categorical");
    act(() => {
      result.current.apply({ op: "setVariant", value: "dashed" });
    });
    expect(result.current.issues[0]?.code).toBe("unsupported-variant");
    expect(result.current.spec.presentation?.variant).toBeUndefined();
    act(() => result.current.undo());
    expect(result.current.spec.presentation?.palette).toBe("default");
    expect(result.current.canUndo).toBe(false);
    expect(JSON.stringify(ds.rows)).toBe(rows);
  });

  it("offers compatible types and disables the rest with reasons", () => {
    const ds = load<ChartDataset>("datasets/retail-monthly-orders.json");
    const spec: ChartSpec = {
      schemaVersion: "1",
      id: "x",
      datasetId: ds.id,
      title: "Orders",
      type: "area",
      x: "month",
      measures: ["orders"],
    };
    const options = chartTypeOptions(ds, spec);
    const byType = Object.fromEntries(options.map((o) => [o.type, o]));
    expect(byType.line?.spec).toMatchObject({ type: "line", title: "Orders", x: "month" });
    expect(byType.kpi?.spec).toBeNull();
    expect(byType.kpi?.reason).toContain("exactly one row");
    expect(byType.table?.spec?.type).toBe("table");
  });
});
