import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChartRenderer } from "../src/renderer/index.js";

const load = <T,>(p: string) =>
  JSON.parse(readFileSync(resolve(__dirname, "../../../fixtures", p), "utf8")) as T;
const ds = load<ChartDataset>("datasets/revenue-by-region.json");
const spec = load<ChartSpec>("specs/revenue-by-region-bar.json");

describe("ChartRenderer", () => {
  afterEach(() => cleanup());

  it("names and describes the figure", () => {
    render(<ChartRenderer dataset={ds} spec={spec} />);
    const fig = screen.getByRole("figure", { name: "Revenue by region" });
    expect(fig).toHaveAccessibleDescription(
      "Bar chart of Revenue by Region. 3 categories. Highest: East ($125,000). Lowest: West ($98,000).",
    );
  });

  it("shows a controlled table fallback and reports issues for an invalid spec", () => {
    const onError = vi.fn();
    render(
      <ChartRenderer dataset={ds} spec={{ ...spec, measures: ["profit"] }} onError={onError} />,
    );
    expect(screen.getByRole("alert").textContent).toContain('Field "profit" does not exist');
    expect(screen.getAllByRole("row")).toHaveLength(4);
    expect(onError).toHaveBeenCalledWith([expect.objectContaining({ code: "unknown-field" })]);
  });

  it("renders a KPI as text", () => {
    const one: ChartDataset = {
      ...ds,
      rows: [ds.rows[0]!],
      completeness: { status: "complete", returnedRows: 1, totalRows: 1 },
    };
    render(
      <ChartRenderer
        dataset={one}
        spec={{
          schemaVersion: "1",
          id: "k",
          datasetId: ds.id,
          title: "Revenue",
          type: "kpi",
          value: "revenue",
        }}
      />,
    );
    expect(screen.getAllByText("$125,000").length).toBeGreaterThan(0);
  });

  it("wires contextmenu and Shift+F10 keyboard trigger on funnel and heatmap marks", () => {
    const onMarkContextMenu = vi.fn();
    const funnelDs = load<ChartDataset>("datasets/retail-conversion-funnel.json");
    const funnelSpec: ChartSpec = {
      schemaVersion: "1",
      id: "fn-1",
      datasetId: funnelDs.id,
      title: "Conversion Funnel",
      type: "funnel",
      stage: "stage",
      value: "sessions",
    };

    const { unmount } = render(
      <ChartRenderer dataset={funnelDs} spec={funnelSpec} onMarkContextMenu={onMarkContextMenu} />,
    );

    const firstStageBtn = screen.getAllByRole("button")[0]!;
    fireEvent.contextMenu(firstStageBtn, { clientX: 220, clientY: 140 });
    expect(onMarkContextMenu).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selection: { fieldId: "stage", value: funnelDs.rows[0]!.stage },
        anchor: { x: 220, y: 140 },
        trigger: "contextmenu",
      }),
    );

    fireEvent.keyDown(firstStageBtn, { key: "F10", shiftKey: true });
    expect(onMarkContextMenu).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selection: { fieldId: "stage", value: funnelDs.rows[0]!.stage },
        trigger: "keyboard",
      }),
    );

    unmount();
    onMarkContextMenu.mockClear();

    const hmDs = load<ChartDataset>("datasets/retail-region-quarter-heatmap.json");
    const hmSpec: ChartSpec = {
      schemaVersion: "1",
      id: "hm-1",
      datasetId: hmDs.id,
      title: "Region Quarter Heatmap",
      type: "heatmap",
      x: "quarter",
      y: "region",
      value: "growth_pct",
    };
    render(<ChartRenderer dataset={hmDs} spec={hmSpec} onMarkContextMenu={onMarkContextMenu} />);
    const cellBtn = screen.getAllByRole("button")[0]!;
    fireEvent.keyDown(cellBtn, { key: "ContextMenu" });
    expect(onMarkContextMenu).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger: "keyboard",
        selection: expect.objectContaining({
          fieldId: "quarter",
          seriesFieldId: "region",
        }),
      }),
    );
  });
});
