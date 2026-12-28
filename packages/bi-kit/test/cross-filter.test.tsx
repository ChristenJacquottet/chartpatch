import { validateDataset } from "@chartpatch/core";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  ActiveFilterBar,
  applyCrossFilters,
  BiFeaturesProvider,
  CrossFilterProvider,
  type CrossFilterSelection,
  useCrossFilter,
} from "../src/index.js";
import { MULTI_DIM_DATASET } from "./fixtures.js";

describe("CrossFilterProvider, applyCrossFilters, and ActiveFilterBar", () => {
  it("toggles, replaces, removes, clears, and scopes filters per chart", () => {
    const onFiltersChange = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <CrossFilterProvider onFiltersChange={onFiltersChange}>{children}</CrossFilterProvider>
    );

    const { result } = renderHook(() => useCrossFilter(), { wrapper });

    const east: CrossFilterSelection = {
      fieldId: "region",
      label: "Region",
      value: "East",
      sourceChartId: "chart-region",
    };
    const west: CrossFilterSelection = {
      fieldId: "region",
      label: "Region",
      value: "West",
      sourceChartId: "chart-region",
    };
    const direct: CrossFilterSelection = {
      fieldId: "channel",
      label: "Channel",
      value: "Direct",
      sourceChartId: "chart-channel",
    };

    // Toggle on
    act(() => {
      result.current.toggleFilter(east);
    });
    expect(result.current.filters).toEqual([east]);
    expect(result.current.isSelected("region", "East")).toBe(true);

    // Replace same field with new value
    act(() => {
      result.current.toggleFilter(west);
    });
    expect(result.current.filters).toEqual([west]);
    expect(result.current.isSelected("region", "West")).toBe(true);
    expect(result.current.isSelected("region", "East")).toBe(false);

    // Add second dimension
    act(() => {
      result.current.toggleFilter(direct);
    });
    expect(result.current.filters).toHaveLength(2);

    // getFiltersForChart respects excludeSelf
    expect(result.current.getFiltersForChart("chart-region")).toEqual([direct]);
    expect(result.current.getFiltersForChart("chart-region", { excludeSelf: true })).toEqual([
      direct,
    ]);
    expect(result.current.getFiltersForChart("chart-region", { excludeSelf: false })).toEqual([
      west,
      direct,
    ]);

    // Toggle off same field + same value
    act(() => {
      result.current.toggleFilter(west);
    });
    expect(result.current.filters).toEqual([direct]);

    // Remove & clear
    act(() => {
      result.current.setFilter(east);
    });
    expect(result.current.filters).toHaveLength(2);

    act(() => {
      result.current.removeFilter("channel");
    });
    expect(result.current.filters).toEqual([east]);

    act(() => {
      result.current.clearFilters();
    });
    expect(result.current.filters).toEqual([]);
    expect(onFiltersChange).toHaveBeenCalled();
  });

  it("blocks adding filters when crossFilter feature flag is disabled", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <BiFeaturesProvider features={{ crossFilter: false }}>
        <CrossFilterProvider>{children}</CrossFilterProvider>
      </BiFeaturesProvider>
    );

    const { result } = renderHook(() => useCrossFilter(), { wrapper });
    act(() => {
      result.current.toggleFilter({
        fieldId: "region",
        label: "Region",
        value: "East",
        sourceChartId: "chart-a",
      });
    });
    expect(result.current.filters).toEqual([]);
  });

  it("filters rows truthfully without re-aggregating non-additive measures", () => {
    const filters: CrossFilterSelection[] = [
      { fieldId: "region", label: "Region", value: "East", sourceChartId: "chart-region" },
      { fieldId: "unknown_dim", label: "Unknown", value: "x", sourceChartId: "chart-other" },
    ];

    const filtered = applyCrossFilters(MULTI_DIM_DATASET, filters);
    expect(filtered.rows).toHaveLength(2);
    expect(filtered.rows.map((r) => r.margin_pct)).toEqual([0.42, 0.36]);
    expect(filtered.completeness).toEqual({
      status: "complete",
      returnedRows: 2,
      totalRows: 2,
    });
    expect(validateDataset(filtered).ok).toBe(true);

    // Excluding source chart returns dataset unmodified
    const selfFiltered = applyCrossFilters(MULTI_DIM_DATASET, filters, {
      excludeChartId: "chart-region",
    });
    expect(selfFiltered.rows).toHaveLength(6);
  });

  it("renders ActiveFilterBar pills with remove and Clear all controls", () => {
    const initial: CrossFilterSelection[] = [
      { fieldId: "region", label: "Region", value: "East", sourceChartId: "c1" },
      {
        fieldId: "channel",
        label: "Channel",
        value: "Direct",
        displayValue: "Direct Sales",
        sourceChartId: "c2",
      },
    ];

    render(
      <CrossFilterProvider initialFilters={initial}>
        <ActiveFilterBar />
      </CrossFilterProvider>,
    );

    expect(screen.getByText("Region: East")).toBeInTheDocument();
    expect(screen.getByText("Channel: Direct Sales")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove Region filter" }));
    expect(screen.queryByText("Region: East")).not.toBeInTheDocument();
    expect(screen.getByText("Channel: Direct Sales")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.queryByRole("region", { name: "Active cross-filters" })).not.toBeInTheDocument();
  });

  it("supports multiple exclude filters per field, include/exclude switching, applyCrossFilters, and accessible 'not ' chips", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <CrossFilterProvider>{children}</CrossFilterProvider>
    );
    const { result } = renderHook(() => useCrossFilter(), { wrapper });

    // Exclude two values on the same field ("West" and "Central")
    act(() => {
      result.current.excludeFilter({
        fieldId: "region",
        label: "Region",
        value: "West",
        sourceChartId: "chart-region",
      });
      result.current.excludeFilter({
        fieldId: "region",
        label: "Region",
        value: "Central",
        sourceChartId: "chart-region",
      });
      // Duplicate exclude is a no-op
      result.current.excludeFilter({
        fieldId: "region",
        label: "Region",
        value: "West",
        sourceChartId: "chart-region",
      });
    });

    expect(result.current.filters).toHaveLength(2);
    expect(result.current.isExcluded("region", "West")).toBe(true);
    expect(result.current.isExcluded("region", "Central")).toBe(true);
    expect(result.current.isExcluded("region", "East")).toBe(false);
    expect(result.current.isSelected("region", "West")).toBe(false);

    // applyCrossFilters drops both West and Central, keeping only East rows
    const excludedDataset = applyCrossFilters(MULTI_DIM_DATASET, result.current.filters);
    expect(excludedDataset.rows).toHaveLength(2);
    expect(excludedDataset.rows.every((r) => r.region === "East")).toBe(true);
    expect(excludedDataset.completeness).toEqual({
      status: "complete",
      returnedRows: 2,
      totalRows: 2,
    });

    // Removing a single exclude value keeps the other excluded value on the same field
    act(() => {
      result.current.removeFilter("region", "West", "exclude");
    });
    expect(result.current.filters).toHaveLength(1);
    expect(result.current.isExcluded("region", "West")).toBe(false);
    expect(result.current.isExcluded("region", "Central")).toBe(true);

    // Setting an include filter on the same field replaces prior excludes on that field
    act(() => {
      result.current.setFilter({
        fieldId: "region",
        label: "Region",
        value: "East",
        sourceChartId: "chart-region",
      });
    });
    expect(result.current.filters).toHaveLength(1);
    expect(result.current.isSelected("region", "East")).toBe(true);
    expect(result.current.isExcluded("region", "Central")).toBe(false);

    // ActiveFilterBar renders exclude chips with explicit "not ", strikethrough, and destructive token styling
    render(
      <CrossFilterProvider
        initialFilters={[
          {
            fieldId: "region",
            label: "Region",
            value: "West",
            sourceChartId: "c1",
            operator: "exclude",
          },
          {
            fieldId: "region",
            label: "Region",
            value: "Central",
            sourceChartId: "c1",
            operator: "exclude",
          },
        ]}
      >
        <ActiveFilterBar />
      </CrossFilterProvider>,
    );

    const westText = screen.getByText("Region: not West");
    expect(westText).toBeInTheDocument();
    expect(westText.style.textDecoration).toContain("line-through");
    const westPill = westText.closest('[data-operator="exclude"]') as HTMLElement;
    expect(westPill).not.toBeNull();
    expect(westPill.style.color).toContain("var(--destructive)");
    expect(westPill.style.color).not.toContain("--stamp");

    // Removing just West leaves Central excluded
    fireEvent.click(screen.getByRole("button", { name: "Remove exclude Region West filter" }));
    expect(screen.queryByText("Region: not West")).not.toBeInTheDocument();
    expect(screen.getByText("Region: not Central")).toBeInTheDocument();
  });
});
