import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EChartsChart } from "../src/react/echarts-chart.js";
import type { EChartsType } from "../src/react/echarts-runtime.js";
import {
  DEFAULT_DARK_THEME_TOKENS,
  DEFAULT_LIGHT_THEME_TOKENS,
  readDocumentThemeTokens,
  resolveCssColor,
} from "../src/theme.js";
import type {
  ChartMarkContextMenuEvent,
  ChartSelection,
  EChartsRenderer,
  EChartsRenderMetrics,
} from "../src/types.js";

interface MockEChartsInstance {
  renderer: EChartsRenderer;
  el: HTMLElement;
  setOption: ReturnType<typeof vi.fn>;
  getOption: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
  handlers: Map<string, Set<(params: unknown) => void>>;
  emit: (event: string, params: unknown) => void;
}

const runtimeMocks = vi.hoisted(() => {
  const instances: MockEChartsInstance[] = [];

  const createMockInstance = (el: HTMLElement, renderer: EChartsRenderer): MockEChartsInstance => {
    const handlers = new Map<string, Set<(params: unknown) => void>>();
    const instance: MockEChartsInstance = {
      renderer,
      el,
      setOption: vi.fn(),
      getOption: vi.fn(() => ({})),
      resize: vi.fn(),
      dispose: vi.fn(),
      on: vi.fn((event: string, cb: (params: unknown) => void) => {
        const set = handlers.get(event) ?? new Set<(params: unknown) => void>();
        set.add(cb);
        handlers.set(event, set);
      }),
      off: vi.fn((event: string, cb?: (params: unknown) => void) => {
        if (!cb) {
          handlers.delete(event);
          return;
        }
        handlers.get(event)?.delete(cb);
      }),
      handlers,
      emit: (event: string, params: unknown) => {
        for (const cb of handlers.get(event) ?? []) {
          cb(params);
        }
      },
    };
    instances.push(instance);
    return instance;
  };

  const ensureEChartsRegistered = vi.fn();
  const initEChartsInstance = vi.fn((el: HTMLElement, renderer: EChartsRenderer) =>
    createMockInstance(el, renderer),
  );

  return {
    instances,
    ensureEChartsRegistered,
    initEChartsInstance,
  };
});

vi.mock("../src/react/echarts-runtime.js", () => ({
  ensureEChartsRegistered: runtimeMocks.ensureEChartsRegistered,
  initEChartsInstance: (el: HTMLElement, renderer: EChartsRenderer) =>
    runtimeMocks.initEChartsInstance(el, renderer) as unknown as EChartsType,
}));

class MockResizeObserver {
  static instances: MockResizeObserver[] = [];

  readonly callback: ResizeObserverCallback;
  readonly observed = new Set<Element>();
  disconnected = false;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    MockResizeObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.observed.add(target);
  }

  unobserve(target: Element): void {
    this.observed.delete(target);
  }

  disconnect(): void {
    this.disconnected = true;
    this.observed.clear();
  }

  trigger(width: number, height: number): void {
    const entries = [...this.observed].map(
      (target) =>
        ({
          target,
          contentRect: {
            width,
            height,
            top: 0,
            left: 0,
            right: width,
            bottom: height,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          },
        }) as unknown as ResizeObserverEntry,
    );
    this.callback(entries, this as unknown as ResizeObserver);
  }
}

const SYNTHETIC_DATASET: ChartDataset = {
  schemaVersion: "1",
  id: "synthetic-revenue",
  grain: "aggregated",
  fields: [
    { id: "month", label: "Month", type: "string", role: "dimension", nullable: false },
    {
      id: "revenue",
      label: "Revenue",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
    },
  ],
  rows: [
    { month: "Jan", revenue: 120 },
    { month: "Feb", revenue: 185 },
    { month: "Mar", revenue: 240 },
    { month: "Apr", revenue: 210 },
  ],
  completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic monthly revenue",
    retrievedAt: "2026-01-01T00:00:00Z",
  },
  warnings: [],
};

const SYNTHETIC_BAR_SPEC: ChartSpec = {
  schemaVersion: "1",
  id: "synthetic-bar",
  datasetId: "synthetic-revenue",
  type: "bar",
  title: "Monthly Revenue",
  category: "month",
  measures: ["revenue"],
  orientation: "vertical",
  stacking: "none",
};

const SYNTHETIC_EMPTY_DATASET: ChartDataset = {
  ...SYNTHETIC_DATASET,
  id: "synthetic-empty",
  rows: [],
  completeness: { status: "complete", returnedRows: 0, totalRows: 0 },
};

const SYNTHETIC_EMPTY_SPEC: ChartSpec = {
  ...SYNTHETIC_BAR_SPEC,
  id: "synthetic-empty-bar",
  datasetId: "synthetic-empty",
};

const SYNTHETIC_TABLE_SPEC: ChartSpec = {
  schemaVersion: "1",
  id: "synthetic-table",
  datasetId: "synthetic-revenue",
  type: "table",
  title: "Revenue Table",
  columns: ["month", "revenue"],
};

function buildSyntheticHighDensityLine(): { dataset: ChartDataset; spec: ChartSpec } {
  const count = 5_200;
  const start = Date.UTC(2026, 0, 1, 0, 0, 0);
  const rows = Array.from({ length: count }, (_, index) => ({
    ts: new Date(start + index * 60_000).toISOString(),
    latency: 20 + (index % 50),
  }));
  const dataset: ChartDataset = {
    schemaVersion: "1",
    id: "synthetic-telemetry",
    grain: "raw",
    fields: [
      { id: "ts", label: "Timestamp", type: "datetime", role: "dimension", nullable: false },
      { id: "latency", label: "Latency (ms)", type: "number", role: "measure", nullable: false },
    ],
    rows,
    completeness: { status: "complete", returnedRows: count, totalRows: count },
    source: {
      provider: "fixture",
      resourceLabel: "Synthetic high-density telemetry",
      retrievedAt: "2026-01-01T00:00:00Z",
    },
    warnings: [],
  };
  const spec: ChartSpec = {
    schemaVersion: "1",
    id: "synthetic-telemetry-line",
    datasetId: "synthetic-telemetry",
    type: "line",
    title: "Service Latency",
    x: "ts",
    measures: ["latency"],
  };
  return { dataset, spec };
}

function triggerAllResizeObservers(width: number, height: number): void {
  act(() => {
    for (const observer of MockResizeObserver.instances) {
      if (!observer.disconnected) {
        observer.trigger(width, height);
      }
    }
  });
}

function stubMatchMedia(reducedMotion = false, prefersDark = false): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches:
        query === "(prefers-reduced-motion: reduce)"
          ? reducedMotion
          : query === "(prefers-color-scheme: dark)"
            ? prefersDark
            : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

const originalResizeObserver = globalThis.ResizeObserver;
const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  runtimeMocks.instances.length = 0;
  runtimeMocks.initEChartsInstance.mockClear();
  runtimeMocks.ensureEChartsRegistered.mockClear();
  MockResizeObserver.instances = [];

  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  stubMatchMedia(false, false);

  document.documentElement.className = "";
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("style");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  globalThis.ResizeObserver = originalResizeObserver;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
  document.documentElement.className = "";
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("style");
});

describe("EChartsChart lifecycle & ResizeObserver guard", () => {
  it("guards against 0x0 initialization, initializes on first non-zero size, and resizes on subsequent updates", () => {
    const { container } = render(
      <EChartsChart dataset={SYNTHETIC_DATASET} spec={SYNTHETIC_BAR_SPEC} />,
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toHaveAttribute("data-renderer", "canvas");
    expect(wrapper).toHaveAttribute("data-instance-count", "0");
    expect(screen.getByRole("figure", { name: "Monthly Revenue" })).toBeInTheDocument();
    expect(runtimeMocks.initEChartsInstance).not.toHaveBeenCalled();

    // Zero-size resize reports still must not initialize ECharts.
    triggerAllResizeObservers(0, 0);
    expect(runtimeMocks.initEChartsInstance).not.toHaveBeenCalled();

    // First non-zero size initializes ECharts exactly once with "canvas".
    triggerAllResizeObservers(640, 360);
    expect(runtimeMocks.initEChartsInstance).toHaveBeenCalledTimes(1);
    expect(runtimeMocks.initEChartsInstance).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      "canvas",
    );
    expect(wrapper).toHaveAttribute("data-instance-count", "1");

    const chart = runtimeMocks.instances[0]!;
    expect(chart.setOption).toHaveBeenCalledTimes(1);
    expect(chart.resize).not.toHaveBeenCalled();

    // Subsequent non-zero resize resizes the existing instance without re-initializing.
    triggerAllResizeObservers(800, 420);
    expect(runtimeMocks.initEChartsInstance).toHaveBeenCalledTimes(1);
    expect(chart.resize).toHaveBeenCalledTimes(1);
  });

  it("disposes the ECharts instance and disconnects ResizeObserver cleanly on unmount", () => {
    const { unmount } = render(
      <EChartsChart dataset={SYNTHETIC_DATASET} spec={SYNTHETIC_BAR_SPEC} />,
    );

    triggerAllResizeObservers(640, 360);
    expect(runtimeMocks.instances).toHaveLength(1);
    const chart = runtimeMocks.instances[0]!;
    const activeObservers = [...MockResizeObserver.instances];
    expect(activeObservers.length).toBeGreaterThan(0);

    unmount();

    expect(chart.off).toHaveBeenCalledWith("click", expect.any(Function));
    expect(chart.off).toHaveBeenCalledWith("contextmenu", expect.any(Function));
    expect(chart.dispose).toHaveBeenCalledTimes(1);
    for (const observer of activeObservers) {
      expect(observer.disconnected).toBe(true);
    }
  });

  it("falls back gracefully when ResizeObserver is unavailable", () => {
    // Remove ResizeObserver to verify graceful window-resize fallback.
    // @ts-expect-error simulating environment without ResizeObserver
    globalThis.ResizeObserver = undefined;

    let width = 640;
    const height = 360;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () =>
        ({
          width,
          height,
          top: 0,
          left: 0,
          right: width,
          bottom: height,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect,
    );

    render(<EChartsChart dataset={SYNTHETIC_DATASET} spec={SYNTHETIC_BAR_SPEC} />);

    expect(runtimeMocks.initEChartsInstance).toHaveBeenCalledTimes(1);
    const chart = runtimeMocks.instances[0]!;
    expect(chart.resize).not.toHaveBeenCalled();

    width = 900;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(chart.resize).toHaveBeenCalledTimes(1);
  });
});

describe("EChartsChart zero-remount theme bridge & preferences", () => {
  it("updates colors in place via setOption on light/dark toggle without disposing or remounting", async () => {
    const metricsCalls: EChartsRenderMetrics[] = [];
    document.documentElement.style.setProperty("--chart-1", "#123456");

    const { container } = render(
      <EChartsChart
        dataset={SYNTHETIC_DATASET}
        spec={SYNTHETIC_BAR_SPEC}
        onRenderMetrics={(metrics) => metricsCalls.push(metrics)}
      />,
    );

    triggerAllResizeObservers(640, 360);

    const wrapper = container.firstElementChild as HTMLElement;
    expect(runtimeMocks.initEChartsInstance).toHaveBeenCalledTimes(1);
    expect(wrapper).toHaveAttribute("data-instance-count", "1");

    const chart = runtimeMocks.instances[0]!;
    const lightOption = chart.setOption.mock.calls.at(-1)?.[0];
    expect(JSON.stringify(lightOption).toLowerCase()).toContain("#123456");

    const callsBeforeToggle = chart.setOption.mock.calls.length;

    // Switch to dark mode and update theme custom property.
    act(() => {
      document.documentElement.style.setProperty("--chart-1", "#abcdef");
      document.documentElement.classList.add("dark");
    });

    await waitFor(() => {
      expect(chart.setOption.mock.calls.length).toBeGreaterThan(callsBeforeToggle);
    });

    expect(chart.dispose).not.toHaveBeenCalled();
    expect(runtimeMocks.initEChartsInstance).toHaveBeenCalledTimes(1);
    expect(wrapper).toHaveAttribute("data-instance-count", "1");

    const darkOption = chart.setOption.mock.calls.at(-1)?.[0];
    expect(JSON.stringify(darkOption).toLowerCase()).toContain("#abcdef");
    expect(JSON.stringify(darkOption)).not.toEqual(JSON.stringify(lightOption));

    expect(metricsCalls.length).toBeGreaterThanOrEqual(2);
    expect(metricsCalls.at(-1)?.instanceCount).toBe(1);
    expect(metricsCalls.at(-1)?.renderer).toBe("canvas");

    // Mutating an unrelated class without changing resolved tokens does not trigger redundant setOption.
    const callsAfterDark = chart.setOption.mock.calls.length;
    act(() => {
      document.documentElement.classList.add("unrelated-marker");
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(chart.setOption.mock.calls.length).toBe(callsAfterDark);
  });

  it("compiles with animation: false when prefers-reduced-motion matches", () => {
    stubMatchMedia(true, false);

    render(<EChartsChart dataset={SYNTHETIC_DATASET} spec={SYNTHETIC_BAR_SPEC} />);
    triggerAllResizeObservers(640, 360);

    const chart = runtimeMocks.instances[0]!;
    const option = chart.setOption.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(option.animation).toBe(false);
  });
});

describe("EChartsChart interactions, renderer switching, dataZoom, brush, and disclosure", () => {
  it("normalizes ECharts click events and forwards them to onSelect", () => {
    const selections: ChartSelection[] = [];

    render(
      <EChartsChart
        dataset={SYNTHETIC_DATASET}
        spec={SYNTHETIC_BAR_SPEC}
        onSelect={(selection) => selections.push(selection)}
      />,
    );

    triggerAllResizeObservers(640, 360);
    const chart = runtimeMocks.instances[0]!;

    act(() => {
      chart.emit("click", { seriesIndex: 0, dataIndex: 1, name: "Feb" });
    });

    expect(selections).toHaveLength(1);
    expect(selections[0]).toMatchObject({
      fieldId: "month",
      value: "Feb",
    });
  });

  it("wires contextmenu listener, prevents default ONLY on resolved marks, and cleans up on unmount", () => {
    const events: ChartMarkContextMenuEvent[] = [];
    const { unmount } = render(
      <EChartsChart
        dataset={SYNTHETIC_DATASET}
        spec={SYNTHETIC_BAR_SPEC}
        onMarkContextMenu={(event) => events.push(event)}
      />,
    );

    triggerAllResizeObservers(640, 360);
    const chart = runtimeMocks.instances[0]!;
    expect(chart.on).toHaveBeenCalledWith("contextmenu", expect.any(Function));

    // Resolved mark: calls preventDefault() and emits normalized event.
    const markPreventDefault = vi.fn();
    act(() => {
      chart.emit("contextmenu", {
        seriesIndex: 0,
        dataIndex: 1,
        name: "Feb",
        value: 185,
        event: { event: { preventDefault: markPreventDefault, clientX: 310, clientY: 195 } },
      });
    });

    expect(markPreventDefault).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      selection: { fieldId: "month", value: "Feb" },
      displayLabel: "Feb",
      measureFieldId: "revenue",
      measureValue: 185,
      formattedValue: "$185",
      anchor: { x: 310, y: 195 },
      trigger: "contextmenu",
    });

    // Unresolved hit (out-of-bounds index): MUST NOT preventDefault or invoke callback.
    const blankPreventDefault = vi.fn();
    act(() => {
      chart.emit("contextmenu", {
        seriesIndex: 0,
        dataIndex: 999,
        event: { event: { preventDefault: blankPreventDefault, clientX: 20, clientY: 20 } },
      });
    });
    expect(blankPreventDefault).not.toHaveBeenCalled();
    expect(events).toHaveLength(1);

    unmount();
    expect(chart.off).toHaveBeenCalledWith("contextmenu", expect.any(Function));
  });

  it("does not preventDefault on contextmenu when onMarkContextMenu is omitted", () => {
    render(<EChartsChart dataset={SYNTHETIC_DATASET} spec={SYNTHETIC_BAR_SPEC} />);

    triggerAllResizeObservers(640, 360);
    const chart = runtimeMocks.instances[0]!;
    const nativePreventDefault = vi.fn();

    act(() => {
      chart.emit("contextmenu", {
        seriesIndex: 0,
        dataIndex: 0,
        name: "Jan",
        value: 120,
        event: { event: { preventDefault: nativePreventDefault, clientX: 50, clientY: 50 } },
      });
    });

    expect(nativePreventDefault).not.toHaveBeenCalled();
  });

  it("disposes old instance and initializes a new SVG instance when renderer switches", () => {
    const { container, rerender } = render(
      <EChartsChart dataset={SYNTHETIC_DATASET} spec={SYNTHETIC_BAR_SPEC} renderer="canvas" />,
    );

    triggerAllResizeObservers(640, 360);
    const wrapper = container.firstElementChild as HTMLElement;
    const canvasInstance = runtimeMocks.instances[0]!;

    expect(runtimeMocks.initEChartsInstance).toHaveBeenCalledTimes(1);
    expect(wrapper).toHaveAttribute("data-renderer", "canvas");
    expect(wrapper).toHaveAttribute("data-instance-count", "1");

    rerender(<EChartsChart dataset={SYNTHETIC_DATASET} spec={SYNTHETIC_BAR_SPEC} renderer="svg" />);

    expect(canvasInstance.dispose).toHaveBeenCalledTimes(1);
    expect(runtimeMocks.initEChartsInstance).toHaveBeenCalledTimes(2);
    expect(runtimeMocks.initEChartsInstance).toHaveBeenLastCalledWith(
      expect.any(HTMLElement),
      "svg",
    );
    expect(wrapper).toHaveAttribute("data-renderer", "svg");
    expect(wrapper).toHaveAttribute("data-instance-count", "2");

    const svgInstance = runtimeMocks.instances[1]!;
    expect(svgInstance.setOption).toHaveBeenCalledTimes(1);
  });

  it("flows dataZoom and brush into the compiled option and preserves zoom range across theme switches", async () => {
    render(<EChartsChart dataset={SYNTHETIC_DATASET} spec={SYNTHETIC_BAR_SPEC} dataZoom brush />);

    triggerAllResizeObservers(640, 360);
    const chart = runtimeMocks.instances[0]!;
    const initialOption = chart.setOption.mock.calls.at(-1)?.[0] as Record<string, unknown>;

    expect(initialOption.dataZoom).toBeDefined();
    expect(initialOption.brush).toBeDefined();

    // Simulate user zooming the window to 20%..65%.
    chart.getOption.mockReturnValue({
      dataZoom: [
        { type: "inside", start: 20, end: 65 },
        { type: "slider", start: 20, end: 65 },
      ],
    });

    const callsBeforeToggle = chart.setOption.mock.calls.length;

    act(() => {
      document.documentElement.classList.add("dark");
    });

    await waitFor(() => {
      expect(chart.setOption.mock.calls.length).toBeGreaterThan(callsBeforeToggle);
    });

    expect(chart.dispose).not.toHaveBeenCalled();
    expect(runtimeMocks.initEChartsInstance).toHaveBeenCalledTimes(1);

    const updatedOption = chart.setOption.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    const updatedZoom = updatedOption.dataZoom as Array<Record<string, unknown>>;
    expect(Array.isArray(updatedZoom)).toBe(true);
    for (const entry of updatedZoom) {
      expect(entry.start).toBe(20);
      expect(entry.end).toBe(65);
    }
  });

  it("renders sampling disclosure for high-density charts and respects showSamplingDisclosure=false", () => {
    const { dataset, spec } = buildSyntheticHighDensityLine();
    const { rerender } = render(<EChartsChart dataset={dataset} spec={spec} />);

    triggerAllResizeObservers(640, 360);

    const disclosure = screen.getByTestId("sampling-disclosure");
    expect(disclosure).toHaveAttribute("data-sampling-disclosure", "true");
    expect(disclosure.textContent?.length).toBeGreaterThan(0);

    rerender(<EChartsChart dataset={dataset} spec={spec} showSamplingDisclosure={false} />);
    expect(screen.queryByTestId("sampling-disclosure")).toBeNull();
  });
});

describe("EChartsChart safe fallbacks", () => {
  it("renders a role='alert' fallback with issue details on invalid spec and never initializes ECharts", () => {
    const invalidSpec = {
      schemaVersion: "1",
      id: "bad-spec",
      datasetId: "synthetic-revenue",
      type: "bar",
      title: "Broken Chart",
      category: "missing_field",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    };

    const { container } = render(<EChartsChart dataset={SYNTHETIC_DATASET} spec={invalidSpec} />);

    triggerAllResizeObservers(640, 360);

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/missing_field|not found|unknown|field/i);
    expect(runtimeMocks.initEChartsInstance).not.toHaveBeenCalled();
    expect(container.firstElementChild).toHaveAttribute("data-instance-count", "0");
  });

  it("renders a role='status' fallback on empty datasets and never initializes ECharts", () => {
    render(<EChartsChart dataset={SYNTHETIC_EMPTY_DATASET} spec={SYNTHETIC_EMPTY_SPEC} />);

    triggerAllResizeObservers(640, 360);

    const status = screen.getByRole("status");
    expect(status.textContent?.length).toBeGreaterThan(0);
    expect(runtimeMocks.initEChartsInstance).not.toHaveBeenCalled();
  });

  it("renders a role='status' fallback for table specs and never initializes ECharts", () => {
    render(<EChartsChart dataset={SYNTHETIC_DATASET} spec={SYNTHETIC_TABLE_SPEC} />);

    triggerAllResizeObservers(640, 360);

    const status = screen.getByRole("status");
    expect(status.textContent?.length).toBeGreaterThan(0);
    expect(runtimeMocks.initEChartsInstance).not.toHaveBeenCalled();
  });
});

describe("theme utilities: resolveCssColor & readDocumentThemeTokens", () => {
  it("passes through hex, rgb/rgba, hsl/hsla, and falls back on empty values", () => {
    expect(resolveCssColor("", "#111111")).toBe("#111111");
    expect(resolveCssColor("   ", "#111111")).toBe("#111111");
    expect(resolveCssColor("#abc", "#111111")).toBe("#abc");
    expect(resolveCssColor("#5b3df0", "#111111")).toBe("#5b3df0");
    expect(resolveCssColor("#5b3df080", "#111111")).toBe("#5b3df080");
    expect(resolveCssColor("rgb(10, 20, 30)", "#111111")).toBe("rgb(10, 20, 30)");
    expect(resolveCssColor("rgba(10, 20, 30, 0.5)", "#111111")).toBe("rgba(10, 20, 30, 0.5)");
    expect(resolveCssColor("hsl(200, 50%, 40%)", "#111111")).toBe("hsl(200, 50%, 40%)");
    expect(resolveCssColor("hsla(200, 50%, 40%, 0.25)", "#111111")).toBe(
      "hsla(200, 50%, 40%, 0.25)",
    );
    expect(resolveCssColor("transparent", "#111111")).toBe("transparent");
  });

  it("falls back safely for oklch when Canvas 2D is unavailable and converts via getImageData when fillStyle preserves oklch", () => {
    // Default jsdom has no Canvas 2D implementation -> returns fallback safely without throwing.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(resolveCssColor("oklch(0.55 0.2 264)", "#5b3df0")).toBe("#5b3df0");

    // Simulate a browser where ctx.fillStyle preserves oklch(...) -> uses pixel readback.
    let fill = "#000000";
    const fakeCtx = {
      get fillStyle() {
        return fill;
      },
      set fillStyle(next: string) {
        if (next === "not-a-real-color") {
          return;
        }
        fill = next;
      },
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      getImageData: vi.fn(() => ({
        data:
          fill === "oklch(1 0 0 / 10%)"
            ? new Uint8ClampedArray([255, 255, 255, 26])
            : new Uint8ClampedArray([91, 61, 240, 255]),
      })),
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fakeCtx);

    expect(resolveCssColor("oklch(0.55 0.2 264)", "#000000")).toBe("#5b3df0");
    expect(resolveCssColor("oklch(1 0 0 / 10%)", "#000000")).toBe("rgba(255, 255, 255, 0.102)");
    expect(resolveCssColor("not-a-real-color", "#999999")).toBe("#999999");
  });

  it("uses ctx.fillStyle directly without pixel readback when canvas serializes oklch to sRGB hex", () => {
    let directFill = "#000000";
    const directCtx = {
      get fillStyle() {
        return directFill;
      },
      set fillStyle(next: string) {
        directFill = next === "oklch(0.6 0.15 175)" ? "#0f9d8a" : next;
      },
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      getImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(directCtx);
    expect(resolveCssColor("oklch(0.6 0.15 175)", "#000000")).toBe("#0f9d8a");
    expect(directCtx.getImageData).not.toHaveBeenCalled();
  });

  it("reads light/dark defaults, CSS variable overrides, and nested .dark regions", () => {
    const light = readDocumentThemeTokens();
    expect(light.dark).toBe(false);
    expect(light.chartColors[0]).toBe(DEFAULT_LIGHT_THEME_TOKENS.chartColors[0]);
    expect(light.foreground).toBe(DEFAULT_LIGHT_THEME_TOKENS.foreground);

    document.documentElement.style.setProperty("--chart-1", "#336699");
    document.documentElement.style.setProperty("--foreground", "#222222");
    const overridden = readDocumentThemeTokens();
    expect(overridden.chartColors[0]).toBe("#336699");
    expect(overridden.foreground).toBe("#222222");

    document.documentElement.classList.add("dark");
    document.documentElement.style.removeProperty("--chart-1");
    document.documentElement.style.removeProperty("--foreground");
    const darkFromClass = readDocumentThemeTokens();
    expect(darkFromClass.dark).toBe(true);
    expect(darkFromClass.chartColors[0]).toBe(DEFAULT_DARK_THEME_TOKENS.chartColors[0]);
    expect(darkFromClass.foreground).toBe(DEFAULT_DARK_THEME_TOKENS.foreground);

    document.documentElement.classList.remove("dark");
    document.documentElement.setAttribute("data-theme", "dark");
    expect(readDocumentThemeTokens().dark).toBe(true);

    document.documentElement.removeAttribute("data-theme");
    const darkCard = document.createElement("div");
    darkCard.className = "dark";
    darkCard.style.setProperty("--chart-2", "#ff7fb8");
    const nestedTarget = document.createElement("div");
    darkCard.appendChild(nestedTarget);
    document.body.appendChild(darkCard);

    try {
      const nestedTokens = readDocumentThemeTokens(nestedTarget);
      expect(nestedTokens.dark).toBe(true);
      expect(nestedTokens.chartColors[0]).toBe(DEFAULT_DARK_THEME_TOKENS.chartColors[0]);
      // Direct CSS custom property on the dark container itself also resolves cleanly.
      const cardTokens = readDocumentThemeTokens(darkCard);
      expect(cardTokens.dark).toBe(true);
      expect(cardTokens.chartColors[1]).toBe("#ff7fb8");
    } finally {
      darkCard.remove();
    }
  });
});
