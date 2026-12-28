export { compileEChartsOption, escapeHtml, escapeTooltipText } from "./compiler/index.js";
export { EChartsChart } from "./react/index.js";
export { renderChartToSvg } from "./ssr.js";
export {
  DEFAULT_DARK_THEME_TOKENS,
  DEFAULT_LIGHT_THEME_TOKENS,
  mergeThemeTokens,
  PALETTE_ORDER,
  readDocumentThemeTokens,
  resolveCssColor,
  selectPaletteColor,
  useEChartsThemeTokens,
  usePrefersReducedMotion,
} from "./theme.js";
export type {
  ChartContextMenuAnchor,
  ChartMarkContextMenuEvent,
  ChartSelection,
  CompiledEChartsFailure,
  CompiledEChartsSuccess,
  CompiledKpiSummary,
  CompileEChartsOptions,
  CompileEChartsResult,
  EChartsChartProps,
  EChartsRenderer,
  EChartsRenderMetrics,
  EChartsSamplingStrategy,
  EChartsSelectionEventParams,
  EChartsSeriesMeta,
  EChartsThemeTokens,
  RenderChartToSvgFailure,
  RenderChartToSvgOptions,
  RenderChartToSvgResult,
  RenderChartToSvgSuccess,
  SamplingDisclosure,
} from "./types.js";
