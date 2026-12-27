import { validateDataset } from "@chartpatch/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BiFeaturesProvider, filterUnderlyingRows, UnderlyingDataDrawer } from "../src/index.js";
import { MULTI_DIM_DATASET } from "./fixtures.js";

describe("filterUnderlyingRows and UnderlyingDataDrawer", () => {
  it("filters rows by dimension, dimension + series, and formatted/raw search", () => {
    const eastOnly = filterUnderlyingRows(MULTI_DIM_DATASET, {
      fieldId: "region",
      value: "East",
    });
    expect(eastOnly.rows).toHaveLength(2);
    expect(eastOnly.completeness.returnedRows).toBe(2);
    expect(validateDataset(eastOnly).ok).toBe(true);

    const eastDirect = filterUnderlyingRows(MULTI_DIM_DATASET, {
      fieldId: "region",
      value: "East",
      seriesFieldId: "channel",
      seriesValue: "Direct",
    });
    expect(eastDirect.rows).toHaveLength(1);
    expect(eastDirect.rows[0]?.revenue).toBe(65000);

    // Search matches formatted currency text ("$72,000")
    const searched = filterUnderlyingRows(MULTI_DIM_DATASET, null, {
      search: "$72,000",
      locale: "en-US",
    });
    expect(searched.rows).toHaveLength(1);
    expect(searched.rows[0]?.region).toBe("Central");
  });

  it("opens as an accessible dialog, searches, paginates, exports, and closes on Escape", () => {
    const onClose = vi.fn();
    const onExport = vi.fn();

    render(
      <UnderlyingDataDrawer
        open={true}
        onClose={onClose}
        dataset={MULTI_DIM_DATASET}
        selection={{ fieldId: "channel", value: "Direct" }}
        pageSize={2}
        locale="en-US"
        onExport={onExport}
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Underlying data" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByText("Channel: Direct · 3 matching rows")).toBeInTheDocument();

    // Pagination: 3 rows with pageSize 2 -> page 1 of 2
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(screen.getByText("$65,000")).toBeInTheDocument();
    expect(screen.queryByText("$58,000")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByText("$58,000")).toBeInTheDocument();

    // Search filters rows and resets pagination
    const searchInput = screen.getByRole("searchbox", { name: "Search underlying rows" });
    fireEvent.change(searchInput, { target: { value: "Central" } });
    expect(screen.getByText("Channel: Direct · 1 matching row")).toBeInTheDocument();
    expect(screen.getByText("$72,000")).toBeInTheDocument();

    // 1-click exports (CSV, JSON, Markdown)
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(onExport).toHaveBeenLastCalledWith(
      "csv",
      expect.stringContaining("Central,Direct,2026-01-01,72000,0.39"),
      "synthetic-sales-breakdown.csv",
    );

    fireEvent.click(screen.getByRole("button", { name: "Export JSON" }));
    expect(onExport).toHaveBeenLastCalledWith(
      "json",
      expect.stringContaining('"region": "Central"'),
      "synthetic-sales-breakdown.json",
    );

    fireEvent.click(screen.getByRole("button", { name: "Export Markdown" }));
    expect(onExport).toHaveBeenLastCalledWith(
      "markdown",
      expect.stringContaining("| Central | Direct |"),
      "synthetic-sales-breakdown.md",
    );

    // Escape closes drawer
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("hides export buttons when exportData flag is false", () => {
    render(
      <BiFeaturesProvider features={{ exportData: false }}>
        <UnderlyingDataDrawer open={true} onClose={vi.fn()} dataset={MULTI_DIM_DATASET} />
      </BiFeaturesProvider>,
    );

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export CSV" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export JSON" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export Markdown" })).not.toBeInTheDocument();
  });
});
