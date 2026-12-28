import type { ChartDataset, ChartSpec, FormatOptions, Issue, Scalar } from "@chartpatch/core";
import type { EChartsCoreOption } from "echarts/core";

/** Supported Apache ECharts rendering backends. */
export type EChartsRenderer = "canvas" | "svg";

/** Sampling strategies supported by ECharts line/area series in high-density mode. */
export type EChartsSamplingStrategy = "lttb" | "average" | "min" | "max" | "none";

/** Resolved CSS color tokens bridged from the host shadcn / Chartpatch theme. */
export interface EChartsThemeTokens {
  /** Twelve resolved colors corresponding to `--chart-1` .. `--chart-12`. */
  chartColors: readonly string[];
  background: string;
  card: string;
  foreground: string;
  mutedForeground: string;
  border: string;
  popover: string;
  popoverForeground: string;
  fontFamily: string;
  dark: boolean;
}

/** Normalized click selection event matching `@chartpatch/react`'s `ChartSelection`. */
export interface ChartSelection {
  fieldId: string;
  value: Scalar;
  seriesFieldId?: string;
  seriesValue?: Scalar;
}

export interface ChartContextMenuAnchor {
  x: number;
  y: number;
}

export interface ChartMarkContextMenuEvent {
  selection: ChartSelection;
  displayLabel: string;
  measureFieldId?: string;
  measureValue?: number | null;
  formattedValue?: string;
  share?: string;
  change?: string;
  anchor: ChartContextMenuAnchor;
  trigger: "contextmenu" | "keyboard" | "button";
}

/** Metadata for one compiled ECharts series. */
export interface EChartsSeriesMeta {
  key: string;
  label: string;
  color: string;
  fieldId: string;
  seriesFieldId?: string;
  seriesValue?: Scalar;
}

/** Honest disclosure whenever high-density Canvas acceleration or LTTB downsampling is active. */
export interface SamplingDisclosure {
  /** True when visual downsampling (e.g., LTTB) or high-density large-mode batching is active. */
  active: boolean;
  /** True specifically when points are visually downsampled on screen (e.g., LTTB). */
  downsampled: boolean;
  strategy: EChartsSamplingStrategy | "large-canvas" | "none";
  plottedPoints: number;
  totalRows: number;
  message: string;
}

/** Options controlling `compileEChartsOption`. */
export interface CompileEChartsOptions extends FormatOptions {
  /**
   * Unlock 50,000+ plotted points for line, area, and scatter charts via ECharts
   * `large: true` and LTTB visual sampling. Defaults to `true`.
   * Set to `false` to enforce `@chartpatch/core`'s strict 5,000-point limit.
   */
  highDensityMode?: boolean;
  /** Maximum plotted points allowed when `highDensityMode` is enabled (default: 250_000). */
  maxPlottedPoints?: number;
  /** Point threshold above which `large: true` and sampling engage (default: 5_000). */
  highDensityThreshold?: number;
  /** Visual sampling strategy for high-density line/area series (default: `"lttb"`). */
  sampling?: EChartsSamplingStrategy;
  /** Target renderer hint (`"canvas"` or `"svg"`). */
  renderer?: EChartsRenderer;
  /** Enable entrance animation. Forced `false` in SSR and high-density mode. */
  animation?: boolean;
  /** Enable interactive inside + slider `dataZoom` on cartesian charts. */
  dataZoom?: boolean;
  /** Enable interactive brush toolbar on cartesian charts. */
  brush?: boolean;
  /** True when compiling for DOM-free server-side SVG rendering. */
  ssr?: boolean;
}

export interface CompiledKpiSummary {
  label: string;
  text: string;
  raw: Scalar;
  qualifier?: string;
}

export interface EChartsSelectionEventParams {
  seriesIndex?: number;
  dataIndex?: number;
  name?: string;
}

export interface CompiledEChartsSuccess {
  ok: true;
  status: "ready" | "empty";
  spec: ChartSpec;
  option: EChartsCoreOption;
  series: EChartsSeriesMeta[];
  warnings: Issue[];
  title: string;
  description: string;
  plottedPoints: number;
  sampling: SamplingDisclosure;
  truncation?: { shown: number; total: number };
  kpi?: CompiledKpiSummary;
  resolveSelection: (params: EChartsSelectionEventParams) => ChartSelection | null;
}

export interface CompiledEChartsFailure {
  ok: false;
  status: "invalid";
  issues: Issue[];
  warnings: Issue[];
  title: string;
  description: string;
}

export type CompileEChartsResult = CompiledEChartsSuccess | CompiledEChartsFailure;

export interface RenderChartToSvgOptions extends CompileEChartsOptions {
  /** SVG viewport width in px (default: 640). */
  width?: number;
  /** SVG viewport height in px (default: `spec.presentation.height` or 360). */
  height?: number;
  /** Built-in theme preset or explicit resolved theme tokens (default: `"light"`). */
  theme?: "light" | "dark" | Partial<EChartsThemeTokens>;
}

export interface RenderChartToSvgSuccess {
  ok: true;
  svg: string;
  width: number;
  height: number;
  title: string;
  description: string;
  warnings: Issue[];
  sampling: SamplingDisclosure;
}

export interface RenderChartToSvgFailure {
  ok: false;
  issues: Issue[];
  warnings: Issue[];
  title: string;
  description: string;
}

export type RenderChartToSvgResult = RenderChartToSvgSuccess | RenderChartToSvgFailure;

/** Client-side performance telemetry emitted after an `<EChartsChart />` render commit. */
export interface EChartsRenderMetrics {
  compileMs: number;
  renderMs: number;
  totalMs: number;
  plottedPoints: number;
  renderer: EChartsRenderer;
  /** Total number of ECharts instance initializations for the current mount (1 = zero remounts). */
  instanceCount: number;
  samplingActive: boolean;
}

/** Props for the `<EChartsChart />` React component. */
export interface EChartsChartProps {
  dataset: ChartDataset;
  spec: ChartSpec | unknown;
  /** Rendering backend: `"canvas"` (default, high-density) or `"svg"`. */
  renderer?: EChartsRenderer;
  /** Unlock 50,000+ points with `large: true` and LTTB sampling (default: `true`). */
  highDensityMode?: boolean;
  /** Visual sampling strategy when high-density mode activates (default: `"lttb"`). */
  sampling?: EChartsSamplingStrategy;
  /** Explicit chart height in px (defaults to `spec.presentation.height` or 360). */
  height?: number;
  /** Enable interactive inside + slider `dataZoom` for cartesian charts. */
  dataZoom?: boolean;
  /** Enable interactive brush selection controls for cartesian charts. */
  brush?: boolean;
  /** Override resolved CSS-variable theme tokens (primarily for tests or isolated previews). */
  themeTokens?: Partial<EChartsThemeTokens>;
  /** Locale and time zone formatting options forwarded to `@chartpatch/core`. */
  formatOptions?: FormatOptions;
  /** Normalized selection callback matching `@chartpatch/react`. */
  onSelect?: (selection: ChartSelection) => void;
  /** Normalized right-click mark callback; only calls `preventDefault()` when a mark resolves. */
  onMarkContextMenu?: (event: ChartMarkContextMenuEvent) => void;
  /** Telemetry callback emitted after each compile + render pass. */
  onRenderMetrics?: (metrics: EChartsRenderMetrics) => void;
  /** Show the built-in disclosure note when visual downsampling is active (default: `true`). */
  showSamplingDisclosure?: boolean;
  className?: string;
}
