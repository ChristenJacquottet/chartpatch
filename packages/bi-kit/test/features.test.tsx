import { render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  ActiveFilterBar,
  BI_FEATURE_LABELS,
  BiFeaturesProvider,
  CacheFreshnessBadge,
  DEFAULT_BI_FEATURES,
  DrillBreadcrumb,
  PinButton,
  UnderlyingDataDrawer,
  useBiFeatures,
} from "../src/index.js";
import { REGION_REVENUE_DATASET } from "./fixtures.js";

describe("BiFeaturesProvider and useBiFeatures", () => {
  it("exposes all feature flags enabled by default and labels every key", () => {
    const { result } = renderHook(() => useBiFeatures());
    expect(result.current).toEqual(DEFAULT_BI_FEATURES);
    expect(Object.values(result.current).every((value) => value === true)).toBe(true);
    expect(Object.keys(BI_FEATURE_LABELS).sort()).toEqual(Object.keys(DEFAULT_BI_FEATURES).sort());
  });

  it("supports global provider overrides and nested provider merging", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <BiFeaturesProvider features={{ drillDown: false, pinToBoard: false }}>
        <BiFeaturesProvider features={{ pinToBoard: true, cacheStatus: false }}>
          {children}
        </BiFeaturesProvider>
      </BiFeaturesProvider>
    );

    const { result } = renderHook(() => useBiFeatures(), { wrapper });
    expect(result.current).toEqual({
      ...DEFAULT_BI_FEATURES,
      drillDown: false,
      pinToBoard: true,
      cacheStatus: false,
    });
  });

  it("merges per-chart hook overrides over context", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <BiFeaturesProvider features={{ crossFilter: false, exportData: false }}>
        {children}
      </BiFeaturesProvider>
    );

    const { result } = renderHook(
      () => useBiFeatures({ crossFilter: true, referenceLines: false }),
      { wrapper },
    );

    expect(result.current.crossFilter).toBe(true);
    expect(result.current.exportData).toBe(false);
    expect(result.current.referenceLines).toBe(false);
  });

  it("hides BI UI components when their corresponding feature flag is disabled", () => {
    render(
      <BiFeaturesProvider
        features={{
          drillDown: false,
          pinToBoard: false,
          crossFilter: false,
          underlyingData: false,
          cacheStatus: false,
        }}
      >
        <DrillBreadcrumb
          levels={[{ id: "region", label: "Region", dimensionField: "region" }]}
          path={[]}
          onJumpTo={vi.fn()}
        />
        <PinButton pinned={false} onToggle={vi.fn()} />
        <ActiveFilterBar
          filters={[
            { fieldId: "region", label: "Region", value: "East", sourceChartId: "chart-1" },
          ]}
          onRemove={vi.fn()}
          onClearAll={vi.fn()}
        />
        <UnderlyingDataDrawer open={true} onClose={vi.fn()} dataset={REGION_REVENUE_DATASET} />
        <CacheFreshnessBadge metadata={{ status: "hit", ageMs: 5000 }} onRefresh={vi.fn()} />
      </BiFeaturesProvider>,
    );

    expect(screen.queryByRole("navigation", { name: "Drill-down path" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pin" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Active cross-filters" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText(/Cached/)).not.toBeInTheDocument();
  });
});
