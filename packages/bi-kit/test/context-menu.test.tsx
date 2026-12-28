import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ChartContextMenu,
  type ChartContextMenuItem,
  type DrillLevel,
  useDrillDown,
} from "../src/index.js";

const DRILL_LEVELS: readonly DrillLevel[] = [
  { id: "region", label: "Region", dimensionField: "region" },
  { id: "channel", label: "Channel", dimensionField: "channel" },
  { id: "month", label: "Month", dimensionField: "month" },
];

describe("ChartContextMenu", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders into document.body portal outside overflow-hidden containers with header, dividers, and disabled reasons", () => {
    const onKeep = vi.fn();
    const onDisabled = vi.fn();
    const onClose = vi.fn();

    const items: ChartContextMenuItem[] = [
      { id: "keep", label: 'Keep only "West"', onSelect: onKeep },
      { id: "div-1", type: "divider" },
      {
        id: "drill",
        label: "Drill down by",
        disabled: true,
        disabledReason: "No more fields to drill by",
        onSelect: onDisabled,
      },
    ];

    const { container } = render(
      <div style={{ overflow: "hidden", width: 100, height: 100 }}>
        <ChartContextMenu
          open={true}
          anchor={{ x: 120, y: 140 }}
          header={{ title: "West", subtitle: "$1,335,627 · 30.3% of total" }}
          items={items}
          onClose={onClose}
        />
      </div>,
    );

    const menu = screen.getByRole("menu", { name: "Chart mark actions" });
    expect(menu).toBeInTheDocument();
    // Portaled directly under document.body, NOT inside the overflow-hidden wrapper
    expect(container.contains(menu)).toBe(false);
    expect(menu.parentElement).toBe(document.body);

    expect(screen.getByText("West")).toBeInTheDocument();
    expect(screen.getByText("$1,335,627 · 30.3% of total")).toBeInTheDocument();
    expect(screen.getByRole("separator")).toBeInTheDocument();

    const disabledItem = screen.getByRole("menuitem", { name: /Drill down by/ });
    expect(disabledItem).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("No more fields to drill by")).toBeInTheDocument();

    fireEvent.click(disabledItem);
    expect(onDisabled).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("menuitem", { name: 'Keep only "West"' }));
    expect(onKeep).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports keyboard roving focus, nested submenu open/close/select, and focus restoration", () => {
    const onDrillChannel = vi.fn();
    const onDrillMonth = vi.fn();
    const onExclude = vi.fn();

    function Harness() {
      const [open, setOpen] = useState(false);
      const [triggerEl, setTriggerEl] = useState<HTMLButtonElement | null>(null);

      const items: ChartContextMenuItem[] = [
        {
          id: "drill",
          label: "Drill down by",
          children: [
            { id: "drill-channel", label: "Channel", onSelect: onDrillChannel },
            { id: "drill-month", label: "Month", onSelect: onDrillMonth },
          ],
        },
        { id: "div", type: "divider" },
        { id: "exclude", label: 'Exclude "West"', destructive: true, onSelect: onExclude },
      ];

      return (
        <div>
          <button ref={setTriggerEl} type="button" onClick={() => setOpen(true)}>
            Open mark menu
          </button>
          <ChartContextMenu
            open={open}
            anchor={{ x: 100, y: 100 }}
            items={items}
            onClose={() => setOpen(false)}
            restoreFocusTo={triggerEl}
          />
        </div>
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "Open mark menu" });
    trigger.focus();
    fireEvent.click(trigger);

    const rootMenu = screen.getByRole("menu", { name: "Chart mark actions" });
    const drillItem = screen.getByRole("menuitem", { name: "Drill down by" });
    const excludeItem = screen.getByRole("menuitem", { name: 'Exclude "West"' });

    // First enabled item receives focus automatically
    expect(document.activeElement).toBe(drillItem);

    // ArrowDown skips divider and moves to Exclude; ArrowUp returns to Drill
    fireEvent.keyDown(rootMenu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(excludeItem);
    fireEvent.keyDown(rootMenu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(drillItem);

    // ArrowRight opens submenu and focuses its first child ("Channel")
    fireEvent.keyDown(rootMenu, { key: "ArrowRight" });
    const submenu = screen.getByRole("menu", { name: "Drill down by" });
    const channelItem = screen.getByRole("menuitem", { name: "Channel" });
    const monthItem = screen.getByRole("menuitem", { name: "Month" });
    expect(submenu).toBeInTheDocument();
    expect(document.activeElement).toBe(channelItem);

    // ArrowLeft closes submenu and returns focus to parent trigger item
    fireEvent.keyDown(submenu, { key: "ArrowLeft" });
    expect(screen.queryByRole("menu", { name: "Drill down by" })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(drillItem);

    // Enter re-opens submenu, ArrowDown moves to Month, Enter selects Month and restores focus
    fireEvent.keyDown(rootMenu, { key: "Enter" });
    const reopenedSubmenu = screen.getByRole("menu", { name: "Drill down by" });
    fireEvent.keyDown(reopenedSubmenu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Month" }));
    expect(monthItem).not.toBeNull();
    fireEvent.keyDown(reopenedSubmenu, { key: "Enter" });

    expect(onDrillMonth).toHaveBeenCalledTimes(1);
    expect(onDrillChannel).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu", { name: "Chart mark actions" })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on Escape WITHOUT triggering useDrillDown escapeToStepBack behind it", () => {
    function DrillWithMenu() {
      const drill = useDrillDown({
        levels: DRILL_LEVELS,
        availableDimensions: DRILL_LEVELS,
        escapeToStepBack: true,
      });
      const [menuOpen, setMenuOpen] = useState(false);

      return (
        <div>
          <span data-testid="depth">{drill.currentDepth}</span>
          <button type="button" onClick={() => drill.drillInto("East", "East", "channel")}>
            Drill East
          </button>
          <button type="button" onClick={() => setMenuOpen(true)}>
            Open menu
          </button>
          <ChartContextMenu
            open={menuOpen}
            anchor={{ x: 80, y: 80 }}
            items={[{ id: "copy", label: "Copy value", onSelect: () => {} }]}
            onClose={() => setMenuOpen(false)}
          />
        </div>
      );
    }

    render(<DrillWithMenu />);
    fireEvent.click(screen.getByRole("button", { name: "Drill East" }));
    expect(screen.getByTestId("depth")).toHaveTextContent("1");

    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(screen.getByRole("menu", { name: "Chart mark actions" })).toBeInTheDocument();

    // First Escape closes ONLY the context menu — drill depth MUST stay at 1!
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "Chart mark actions" })).not.toBeInTheDocument();
    expect(screen.getByTestId("depth")).toHaveTextContent("1");

    // Second Escape (now that menu is closed) steps back drill level to 0!
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("depth")).toHaveTextContent("0");
  });

  it("clamps menu position inside viewport edges and flips nested submenus left near right edge", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });

    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.getAttribute("data-chart-context-menu") === "true") {
        return {
          left: 760,
          top: 560,
          right: 1024,
          bottom: 760,
          width: 264,
          height: 200,
          x: 760,
          y: 560,
          toJSON: () => ({}),
        } as DOMRect;
      }
      if (this.getAttribute("data-chart-context-submenu") === "true") {
        return {
          left: 700,
          top: 360,
          right: 912,
          bottom: 480,
          width: 212,
          height: 120,
          x: 700,
          y: 360,
          toJSON: () => ({}),
        } as DOMRect;
      }
      // Submenu trigger near right edge
      return {
        left: 520,
        top: 380,
        right: 780,
        bottom: 412,
        width: 260,
        height: 32,
        x: 520,
        y: 380,
        toJSON: () => ({}),
      } as DOMRect;
    });

    render(
      <ChartContextMenu
        open={true}
        anchor={{ x: 760, y: 560 }}
        items={[
          {
            id: "drill",
            label: "Drill down by",
            children: [{ id: "month", label: "Month", onSelect: () => {} }],
          },
        ]}
        onClose={() => {}}
      />,
    );

    const rootMenu = screen.getByRole("menu", { name: "Chart mark actions" });
    const leftPx = Number.parseInt(rootMenu.style.left, 10);
    const topPx = Number.parseInt(rootMenu.style.top, 10);
    // Clamped inside 800x600 viewport (800 - 264 - 8 = 528, or flipped 760 - 264 = 496)
    expect(leftPx + 264).toBeLessThanOrEqual(800 - 8);
    expect(topPx + 200).toBeLessThanOrEqual(600 - 8);
    expect(leftPx).toBeGreaterThanOrEqual(8);
    expect(topPx).toBeGreaterThanOrEqual(8);

    // Open submenu near right edge -> flips left
    fireEvent.keyDown(rootMenu, { key: "ArrowRight" });
    const submenu = screen.getByRole("menu", { name: "Drill down by" });
    expect(submenu).toHaveAttribute("data-flipped-left", "true");
    const subLeft = Number.parseInt(submenu.style.left, 10);
    expect(subLeft).toBeLessThan(520);
  });

  it("dismisses on outside pointerdown and window resize", () => {
    const onClose = vi.fn();
    render(
      <div>
        <button type="button">Outside target</button>
        <ChartContextMenu
          open={true}
          anchor={{ x: 50, y: 50 }}
          items={[{ id: "copy", label: "Copy", onSelect: () => {} }]}
          onClose={onClose}
        />
      </div>,
    );

    act(() => {
      fireEvent.pointerDown(screen.getByRole("button", { name: "Outside target" }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
