import type { ChartDataset } from "@chartpatch/core";
import { BarChart, LineChart, PieChart, ScatterChart } from "echarts/charts";
import {
  AriaComponent,
  GraphicComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
} from "echarts/components";
import { init, use } from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import { compileEChartsOption } from "./compiler/compile.js";
import {
  DEFAULT_DARK_THEME_TOKENS,
  DEFAULT_LIGHT_THEME_TOKENS,
  mergeThemeTokens,
} from "./theme-defaults.js";
import type {
  EChartsThemeTokens,
  RenderChartToSvgFailure,
  RenderChartToSvgOptions,
  RenderChartToSvgResult,
  RenderChartToSvgSuccess,
} from "./types.js";

export type {
  RenderChartToSvgFailure,
  RenderChartToSvgOptions,
  RenderChartToSvgResult,
  RenderChartToSvgSuccess,
};

let ssrRegistered = false;

function ensureSsrRegistered(): void {
  if (ssrRegistered) return;
  use([
    SVGRenderer,
    BarChart,
    LineChart,
    PieChart,
    ScatterChart,
    GridComponent,
    LegendComponent,
    TitleComponent,
    GraphicComponent,
    AriaComponent,
  ]);
  ssrRegistered = true;
}

function resolveSsrTheme(theme: RenderChartToSvgOptions["theme"]): EChartsThemeTokens {
  if (theme === "dark") return DEFAULT_DARK_THEME_TOKENS;
  if (theme === "light" || theme === undefined) return DEFAULT_LIGHT_THEME_TOKENS;
  return mergeThemeTokens(theme);
}

function sanitizeSvgString(svg: string): string {
  // Defense-in-depth: ensure raw script tags can never survive into serialized SVG output.
  return svg
    .replace(/<\s*script\b/gi, "&lt;script")
    .replace(/<\/\s*script\s*>/gi, "&lt;/script&gt;");
}

/**
 * Render a validated `(ChartDataset, ChartSpec)` pair to a standalone SVG string
 * using Apache ECharts' DOM-free server-side SVG engine (`renderer: "svg", ssr: true`).
 * Always disposes the ECharts instance before returning.
 */
export function renderChartToSvg(
  dataset: ChartDataset,
  specInput: unknown,
  options: RenderChartToSvgOptions = {},
): RenderChartToSvgResult {
  const { width: requestedWidth, height: requestedHeight, theme, ...compileOptions } = options;
  const themeTokens = resolveSsrTheme(theme);

  const compiled = compileEChartsOption(dataset, specInput, themeTokens, {
    ...compileOptions,
    ssr: true,
    animation: false,
    renderer: "svg",
  });

  if (!compiled.ok) {
    return {
      ok: false,
      issues: compiled.issues,
      warnings: compiled.warnings,
      title: compiled.title,
      description: compiled.description,
    };
  }

  const width =
    typeof requestedWidth === "number" && Number.isFinite(requestedWidth) && requestedWidth > 0
      ? Math.round(requestedWidth)
      : 640;
  const fallbackHeight = compiled.spec.presentation?.height ?? 360;
  const height =
    typeof requestedHeight === "number" && Number.isFinite(requestedHeight) && requestedHeight > 0
      ? Math.round(requestedHeight)
      : fallbackHeight;

  ensureSsrRegistered();
  const instance = init(null, null, {
    renderer: "svg",
    ssr: true,
    width,
    height,
  });

  let svg = "";
  try {
    instance.setOption(compiled.option);
    svg = sanitizeSvgString(instance.renderToSVGString());
  } finally {
    instance.dispose();
  }

  return {
    ok: true,
    svg,
    width,
    height,
    title: compiled.title,
    description: compiled.description,
    warnings: compiled.warnings,
    sampling: compiled.sampling,
  };
}
