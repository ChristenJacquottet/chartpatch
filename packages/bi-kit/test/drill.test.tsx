import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  BiFeaturesProvider,
  DrillBreadcrumb,
  type DrillLevel,
  type UseDrillDownOptions,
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

  it("opts into one step per Escape, keeping only the parent filters", () => {
    const onDrillChange = vi.fn();
    const initialProps: Pick<UseDrillDownOptions, "enabled" | "escapeToStepBack"> = {
      enabled: true,
    };
    const { result, rerender, unmount } = renderHook(
      (options) => useDrillDown({ levels: LEVELS, onDrillChange, ...options }),
      { initialProps },
    );
    const pressEscape = () => fireEvent.keyDown(window, { key: "Escape" });
    act(() => {
      result.current.drillInto("East");
      result.current.drillInto("Direct");
    });
    onDrillChange.mockClear();
    pressEscape();
    rerender({ enabled: false, escapeToStepBack: true });
    pressEscape();
    rerender({ enabled: true, escapeToStepBack: true });
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "Escape", repeat: true });
    fireEvent.keyDown(window, { key: "Escape", isComposing: true });
    expect(onDrillChange).not.toHaveBeenCalled();

    pressEscape();
    expect(result.current.currentDepth).toBe(1);
    expect(result.current.activeFilters).toEqual({ region: "East" });
    pressEscape();
    expect(result.current.currentDepth).toBe(0);
    expect(result.current.activeFilters).toEqual({});
    pressEscape();
    expect(onDrillChange).toHaveBeenCalledTimes(2);

    act(() => {
      result.current.drillInto("West");
    });
    unmount();
    pressEscape();
    expect(onDrillChange).toHaveBeenCalledTimes(3);
  });

  it("leaves Escape to editors, open dialogs and controls that already handled it", () => {
    const { result } = renderHook(() => useDrillDown({ levels: LEVELS, escapeToStepBack: true }));
    act(() => {
      result.current.drillInto("East");
    });
    const { container } = render(
      <>
        <input />
        <textarea />
        <select />
        <div contentEditable="plaintext-only" suppressContentEditableWarning>
          <span />
        </div>
        <button type="button" onKeyDown={(event) => event.preventDefault()}>
          Dismiss
        </button>
      </>,
    );
    for (const control of container.querySelectorAll("input, textarea, select, span, button")) {
      fireEvent.keyDown(control, { key: "Escape" });
    }
    const select = screen.getByRole("combobox");
    select.focus();
    fireEvent.keyDown(window, { key: "Escape" });
    select.blur();
    expect(result.current.currentDepth).toBe(1);

    const modal = render(<div role="dialog" aria-label="Details" />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(result.current.activeFilters).toEqual({ region: "East" });
    modal.rerender(<div role="dialog" aria-label="Details" hidden />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(result.current.currentDepth).toBe(0);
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

  it("supports Drill Anywhere across availableDimensions, allowlist enforcement, breadcrumbs, and Escape step-back", () => {
    const onDrillChange = vi.fn();
    const { result } = renderHook(() =>
      useDrillDown({
        levels: [LEVELS[0]!],
        availableDimensions: LEVELS,
        escapeToStepBack: true,
        onDrillChange,
      }),
    );

    // At root (Region), remainingDimensions excludes active axis Region -> [Channel, Month]
    expect(result.current.currentLevel.dimensionField).toBe("region");
    expect(result.current.remainingDimensions.map((d) => d.dimensionField)).toEqual([
      "channel",
      "month",
    ]);
    expect(result.current.canDrillFurther).toBe(true);

    // Refuses drilling into an already-active or unknown dimension
    let invalidOk = true;
    act(() => {
      invalidOk = result.current.drillInto("East", "East", "region");
    });
    expect(invalidOk).toBe(false);
    act(() => {
      invalidOk = result.current.drillInto("East", "East", "unknown_dim");
    });
    expect(invalidOk).toBe(false);

    // Drill from Region directly into Month (skipping Channel!)
    let ok = false;
    act(() => {
      ok = result.current.drillInto("East", "East", "month");
    });
    expect(ok).toBe(true);
    expect(result.current.currentDepth).toBe(1);
    expect(result.current.currentLevel.dimensionField).toBe("month");
    expect(result.current.path[0]?.nextDimensionField).toBe("month");
    expect(result.current.activeFilters).toEqual({ region: "East" });
    expect(result.current.remainingDimensions.map((d) => d.dimensionField)).toEqual(["channel"]);

    // DrillBreadcrumb renders the Drill Anywhere breakdown dimension accurately
    const { unmount } = render(
      <DrillBreadcrumb
        levels={[LEVELS[0]!]}
        availableDimensions={LEVELS}
        path={result.current.path}
        onJumpTo={result.current.jumpTo}
      />,
    );
    expect(screen.getByText("· Month")).toBeInTheDocument();
    unmount();

    // Drill second level from Month into Channel
    act(() => {
      ok = result.current.drillInto("2026-08", "Aug 2026", LEVELS[1]!);
    });
    expect(ok).toBe(true);
    expect(result.current.currentDepth).toBe(2);
    expect(result.current.currentLevel.dimensionField).toBe("channel");
    expect(result.current.activeFilters).toEqual({ region: "East", month: "2026-08" });
    expect(result.current.remainingDimensions).toEqual([]);
    expect(result.current.canDrillFurther).toBe(false);

    // Escape steps back one level at a time, restoring remainingDimensions and currentLevel
    fireEvent.keyDown(window, { key: "Escape" });
    expect(result.current.currentDepth).toBe(1);
    expect(result.current.currentLevel.dimensionField).toBe("month");
    expect(result.current.activeFilters).toEqual({ region: "East" });
    expect(result.current.remainingDimensions.map((d) => d.dimensionField)).toEqual(["channel"]);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(result.current.currentDepth).toBe(0);
    expect(result.current.currentLevel.dimensionField).toBe("region");
    expect(result.current.activeFilters).toEqual({});
    expect(result.current.remainingDimensions.map((d) => d.dimensionField)).toEqual([
      "channel",
      "month",
    ]);
  });
});
