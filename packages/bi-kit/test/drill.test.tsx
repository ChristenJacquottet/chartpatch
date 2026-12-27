import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  BiFeaturesProvider,
  DrillBreadcrumb,
  type DrillLevel,
  useDrillDown,
} from "../src/index.js";

const LEVELS: readonly DrillLevel[] = [
  { id: "region", label: "Region", dimensionField: "region" },
  { id: "channel", label: "Channel", dimensionField: "channel" },
  { id: "month", label: "Month", dimensionField: "month" },
];

describe("useDrillDown and DrillBreadcrumb", () => {
  it("throws when levels is empty", () => {
    expect(() => renderHook(() => useDrillDown({ levels: [] }))).toThrow(RangeError);
  });

  it("drills across region -> channel -> month and emits activeFilters", () => {
    const onDrillChange = vi.fn();
    const { result } = renderHook(() =>
      useDrillDown({
        levels: LEVELS,
        onDrillChange,
      }),
    );

    expect(result.current.currentLevel.id).toBe("region");
    expect(result.current.currentDepth).toBe(0);
    expect(result.current.canDrillFurther).toBe(true);
    expect(result.current.activeFilters).toEqual({});

    let drilled = false;
    act(() => {
      drilled = result.current.drillInto("East");
    });
    expect(drilled).toBe(true);
    expect(result.current.currentLevel.id).toBe("channel");
    expect(result.current.currentDepth).toBe(1);
    expect(result.current.canDrillFurther).toBe(true);
    expect(result.current.activeFilters).toEqual({ region: "East" });
    expect(onDrillChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        currentDepth: 1,
        activeFilters: { region: "East" },
      }),
    );

    act(() => {
      drilled = result.current.drillInto("Direct", "Direct Sales");
    });
    expect(drilled).toBe(true);
    expect(result.current.currentLevel.id).toBe("month");
    expect(result.current.currentDepth).toBe(2);
    expect(result.current.canDrillFurther).toBe(false);
    expect(result.current.activeFilters).toEqual({ region: "East", channel: "Direct" });
    expect(result.current.path[1]?.displayValue).toBe("Direct Sales");

    // Cannot drill past deepest level
    act(() => {
      drilled = result.current.drillInto("2026-01-01");
    });
    expect(drilled).toBe(false);
    expect(onDrillChange).toHaveBeenCalledTimes(2);

    // stepBack moves from depth 2 -> 1
    act(() => {
      result.current.stepBack();
    });
    expect(result.current.currentDepth).toBe(1);
    expect(result.current.currentLevel.id).toBe("channel");
    expect(result.current.activeFilters).toEqual({ region: "East" });

    // drill back down and jumpTo(0) / reset
    act(() => {
      result.current.drillInto("Partner");
    });
    expect(result.current.currentDepth).toBe(2);

    act(() => {
      result.current.jumpTo(1);
    });
    expect(result.current.currentDepth).toBe(1);

    act(() => {
      result.current.reset();
    });
    expect(result.current.currentDepth).toBe(0);
    expect(result.current.path).toHaveLength(0);
    expect(result.current.activeFilters).toEqual({});
  });

  it("refuses drilling when disabled directly or via BiFeaturesProvider", () => {
    const onDrillChange = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <BiFeaturesProvider features={{ drillDown: false }}>{children}</BiFeaturesProvider>
    );

    const { result } = renderHook(() => useDrillDown({ levels: LEVELS, onDrillChange }), {
      wrapper,
    });

    expect(result.current.canDrillFurther).toBe(false);
    let ok = true;
    act(() => {
      ok = result.current.drillInto("East");
    });
    expect(ok).toBe(false);
    expect(result.current.path).toHaveLength(0);
    expect(onDrillChange).not.toHaveBeenCalled();
  });

  it("renders accessible breadcrumbs and handles click navigation and reset", () => {
    const onJumpTo = vi.fn();
    const onReset = vi.fn();

    render(
      <DrillBreadcrumb
        levels={LEVELS}
        rootLabel="All Regions"
        path={[
          { levelId: "region", levelLabel: "Region", dimensionField: "region", value: "East" },
          {
            levelId: "channel",
            levelLabel: "Channel",
            dimensionField: "channel",
            value: "Direct",
            displayValue: "Direct Sales",
          },
        ]}
        onJumpTo={onJumpTo}
        onReset={onReset}
      />,
    );

    const nav = screen.getByRole("navigation", { name: "Drill-down path" });
    expect(nav).toBeInTheDocument();

    const rootBtn = screen.getByRole("button", { name: "All Regions" });
    const eastBtn = screen.getByRole("button", { name: "East" });
    const directBtn = screen.getByRole("button", { name: "Direct Sales" });
    const resetBtn = screen.getByRole("button", { name: "Reset" });

    expect(directBtn).toHaveAttribute("aria-current", "location");
    expect(eastBtn).not.toHaveAttribute("aria-current");

    fireEvent.click(eastBtn);
    expect(onJumpTo).toHaveBeenCalledWith(1);

    fireEvent.click(rootBtn);
    expect(onJumpTo).toHaveBeenCalledWith(0);

    fireEvent.click(resetBtn);
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
