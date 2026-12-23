import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChartRenderer } from "../src/renderer/index.js";

const load = <T,>(p: string) =>
  JSON.parse(readFileSync(resolve(__dirname, "../../../fixtures", p), "utf8")) as T;
const ds = load<ChartDataset>("datasets/revenue-by-region.json");
const spec = load<ChartSpec>("specs/revenue-by-region-bar.json");

describe("ChartRenderer", () => {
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
});
