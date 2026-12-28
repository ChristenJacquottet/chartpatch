import {
  type AreaSpec,
  type BarSpec,
  type ChartDataset,
  type ChartSpec,
  ChartSpecSchema,
  type ColorToken,
  createFieldFormatter,
  type DonutSpec,
  type Field,
  type FormatOptions,
  formatValue,
  type Issue,
  issue,
  isTemporal,
  type KpiSpec,
  LIMITS,
  type LineSpec,
  lintChart,
  NULL_DISPLAY,
  type Palette,
  type Scalar,
  type ScatterSpec,
  temporalKey,
  toPlotNumber,
  type Variant,
  validateChart,
} from "@chartpatch/core";
import type {
  BarSeriesOption,
  LineSeriesOption,
  PieSeriesOption,
  ScatterSeriesOption,
} from "echarts/charts";
import type {
  AriaComponentOption,
  BrushComponentOption,
  DataZoomComponentOption,
  GraphicComponentOption,
  GridComponentOption,
  LegendComponentOption,
  TitleComponentOption,
  ToolboxComponentOption,
  TooltipComponentOption,
} from "echarts/components";
import type { EChartsCoreOption } from "echarts/core";
import { mergeThemeTokens, selectPaletteColor } from "../theme-defaults.js";
import type {
  ChartSelection,
  CompiledEChartsFailure,
  CompiledEChartsSuccess,
  CompiledKpiSummary,
  CompileEChartsOptions,
  CompileEChartsResult,
  EChartsSamplingStrategy,
  EChartsSelectionEventParams,
  EChartsSeriesMeta,
  EChartsThemeTokens,
  SamplingDisclosure,
} from "../types.js";
import { escapeHtml, escapeTooltipText } from "./escape.js";

const DEFAULT_MAX_PLOTTED_POINTS = 250_000;

type HighDensityLineSeriesOption = LineSeriesOption & {
  large?: boolean;
  largeThreshold?: number;
};

interface TooltipParamItem {
  seriesIndex?: number;
  dataIndex?: number;
  seriesName?: string;
  name?: string;
  axisValue?: string | number;
  value?: unknown;
  percent?: number;
  color?: unknown;
}

interface LinearGradientFill {
  type: "linear";
  x: number;
  y: number;
  x2: number;
  y2: number;
  colorStops: { offset: number; color: string }[];
}

interface DecalPattern {
  symbol: "circle" | "rect";
  dashArrayX: number[];
  dashArrayY: number[];
  rotation?: number;
  color: string;
}

/**
 * Compile a Chartpatch `(dataset, specInput)` pair into a validated, theme-aware
 * Apache ECharts option bag with escaped tooltips, honest sampling disclosures,
 * and normalized selection resolution.
 */
export function compileEChartsOption(
  dataset: ChartDataset,
  specInput: unknown,
  themeTokens?: Partial<EChartsThemeTokens>,
  options: CompileEChartsOptions = {},
): CompileEChartsResult {
  const tokens = mergeThemeTokens(themeTokens);
  const fallbackTitle = extractFallbackTitle(dataset, specInput);
  const highDensityEnabled = options.highDensityMode !== false;
  const maxPlottedPoints = options.maxPlottedPoints ?? DEFAULT_MAX_PLOTTED_POINTS;
  const highDensityThreshold = options.highDensityThreshold ?? LIMITS.plottedPoints;
  const ssr = options.ssr === true;
  const formatOptions = extractFormatOptions(options);

  const validation = validateChart(dataset, specInput);
  let spec: ChartSpec;
  let warnings: Issue[];

  if (validation.ok) {
    spec = validation.value;
    warnings = validation.warnings;
  } else if (
    highDensityEnabled &&
    validation.issues.length > 0 &&
    validation.issues.every((i) => i.code === "too-many-points")
  ) {
    const parsed = ChartSpecSchema.safeParse(specInput);
    if (!parsed.success) {
      return makeFailure(validation.issues, validation.warnings, fallbackTitle);
    }
    const candidate = parsed.data;
    const totalPoints = countRawPlottedPoints(dataset, candidate);
    if (totalPoints > maxPlottedPoints) {
      const limitIssue = issue(
        "too-many-points",
        `${totalPoints} points exceed the ${maxPlottedPoints}-point high-density limit.`,
      );
      return makeFailure([limitIssue], validation.warnings, candidate.title);
    }
    spec = candidate;
    warnings = [...validation.warnings, ...lintChart(dataset, spec)];
  } else {
    return makeFailure(validation.issues, validation.warnings, fallbackTitle);
  }

  if (dataset.rows.length === 0) {
    return compileEmpty(spec, warnings, tokens, ssr);
  }

  const fields = new Map<string, Field>(dataset.fields.map((f) => [f.id, f]));

  switch (spec.type) {
    case "bar":
    case "line":
    case "area":
      return compileCartesian(dataset, spec, fields, warnings, tokens, {
        formatOptions,
        highDensityEnabled,
        highDensityThreshold,
        samplingStrategy: options.sampling ?? "lttb",
        requestedAnimation: options.animation ?? true,
        dataZoom: options.dataZoom === true && !ssr,
        brush: options.brush === true && !ssr,
        ssr,
      });
    case "donut":
      return compileDonut(dataset, spec, fields, warnings, tokens, {
        formatOptions,
        requestedAnimation: options.animation ?? true,
        ssr,
      });
    case "scatter":
      return compileScatter(dataset, spec, fields, warnings, tokens, {
        formatOptions,
        highDensityEnabled,
        highDensityThreshold,
        requestedAnimation: options.animation ?? true,
        dataZoom: options.dataZoom === true && !ssr,
        brush: options.brush === true && !ssr,
        ssr,
      });
    case "kpi":
      return compileKpi(dataset, spec, fields, warnings, tokens, {
        formatOptions,
        requestedAnimation: options.animation ?? true,
        ssr,
      });
    case "table":
      return compileTablePlaceholder(dataset, spec, warnings, tokens, ssr);
    case "combo":
    case "funnel":
    case "waterfall":
    case "heatmap":
      return makeFailure(
        [
          issue(
            "unsupported-chart-type",
            `@chartpatch/echarts does not yet render "${spec.type}" charts; use the Recharts/SVG block or table.`,
            { path: ["type"] },
          ),
        ],
        warnings,
        spec.title,
      );
  }
}

function extractFallbackTitle(dataset: ChartDataset, specInput: unknown): string {
  if (
    typeof specInput === "object" &&
    specInput !== null &&
    "title" in specInput &&
    typeof (specInput as { title?: unknown }).title === "string"
  ) {
    return (specInput as { title: string }).title.slice(0, 200);
  }
  return dataset.source.resourceLabel ?? "Chart";
}

function extractFormatOptions(options: CompileEChartsOptions): FormatOptions {
  return {
    ...(options.locale !== undefined ? { locale: options.locale } : {}),
    ...(options.timeZone !== undefined ? { timeZone: options.timeZone } : {}),
  };
}

function makeFailure(issues: Issue[], warnings: Issue[], title: string): CompiledEChartsFailure {
  return {
    ok: false,
    status: "invalid",
    issues,
    warnings,
    title,
    description: `This chart could not be drawn: ${issues[0]?.message ?? "invalid configuration"} The table shows the exact values.`,
  };
}

function inactiveSampling(plottedPoints: number, totalRows: number): SamplingDisclosure {
  return {
    active: false,
    downsampled: false,
    strategy: "none",
    plottedPoints,
    totalRows,
    message: "",
  };
}

function countRawPlottedPoints(dataset: ChartDataset, spec: ChartSpec): number {
  const rows = dataset.rows;
  switch (spec.type) {
    case "line":
    case "area": {
      const measures = spec.measures;
      let count = 0;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]!;
        for (let m = 0; m < measures.length; m++) {
          const val = row[measures[m]!];
          if (val !== null && val !== undefined) count++;
        }
      }
      return count;
    }
    case "scatter": {
      let count = 0;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]!;
        if (
          row[spec.x] !== null &&
          row[spec.x] !== undefined &&
          row[spec.y] !== null &&
          row[spec.y] !== undefined
        ) {
          count++;
        }
      }
      return count;
    }
    case "bar": {
      let count = 0;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]!;
        if (row[spec.category] === null || row[spec.category] === undefined) continue;
        for (let m = 0; m < spec.measures.length; m++) {
          const val = row[spec.measures[m]!];
          if (val !== null && val !== undefined) count++;
        }
      }
      return count;
    }
    case "donut":
      return rows.length;
    case "kpi":
      return spec.trend ? rows.length : rows.length > 0 ? 1 : 0;
    case "table":
      return 0;
    case "combo":
    case "funnel":
    case "waterfall":
    case "heatmap":
      return rows.length;
  }
}

function compileEmpty(
  spec: ChartSpec,
  warnings: Issue[],
  tokens: EChartsThemeTokens,
  ssr: boolean,
): CompiledEChartsSuccess {
  const description = `${spec.title}: no rows were returned.`;
  const option: EChartsCoreOption = {
    backgroundColor: ssr ? tokens.background : "transparent",
    animation: false,
    aria: buildAriaOption(description),
    title: {
      text: "No data available",
      subtext: spec.title,
      left: "center",
      top: "middle",
      textStyle: {
        color: tokens.mutedForeground,
        fontSize: 14,
        fontWeight: 500,
        fontFamily: tokens.fontFamily,
      },
      subtextStyle: {
        color: tokens.mutedForeground,
        fontSize: 12,
        fontFamily: tokens.fontFamily,
      },
    } satisfies TitleComponentOption,
  };
  return {
    ok: true,
    status: "empty",
    spec,
    option,
    series: [],
    warnings,
    title: spec.title,
    description,
    plottedPoints: 0,
    sampling: inactiveSampling(0, 0),
    resolveSelection: () => null,
  };
}

function compileTablePlaceholder(
  dataset: ChartDataset,
  spec: Extract<ChartSpec, { type: "table" }>,
  warnings: Issue[],
  tokens: EChartsThemeTokens,
  ssr: boolean,
): CompiledEChartsSuccess {
  const description = `Table of ${dataset.rows.length} rows and ${spec.columns.length} columns.`;
  const option: EChartsCoreOption = {
    backgroundColor: ssr ? tokens.background : "transparent",
    animation: false,
    aria: buildAriaOption(description),
    title: {
      text: spec.title,
      subtext: `${dataset.rows.length.toLocaleString("en-US")} rows · ${spec.columns.length} columns`,
      left: "center",
      top: "middle",
      textStyle: {
        color: tokens.foreground,
        fontSize: 15,
        fontWeight: 600,
        fontFamily: tokens.fontFamily,
      },
      subtextStyle: {
        color: tokens.mutedForeground,
        fontSize: 12,
        fontFamily: tokens.fontFamily,
      },
    } satisfies TitleComponentOption,
  };
  return {
    ok: true,
    status: "ready",
    spec,
    option,
    series: [],
    warnings,
    title: spec.title,
    description,
    plottedPoints: 0,
    sampling: inactiveSampling(0, dataset.rows.length),
    resolveSelection: () => null,
  };
}

interface CartesianCompileConfig {
  formatOptions: FormatOptions;
  highDensityEnabled: boolean;
  highDensityThreshold: number;
  samplingStrategy: EChartsSamplingStrategy;
  requestedAnimation: boolean;
  dataZoom: boolean;
  brush: boolean;
  ssr: boolean;
}

function compileCartesian(
  dataset: ChartDataset,
  spec: BarSpec | LineSpec | AreaSpec,
  fields: Map<string, Field>,
  warnings: Issue[],
  tokens: EChartsThemeTokens,
  cfg: CartesianCompileConfig,
): CompiledEChartsSuccess {
  const p = spec.presentation ?? {};
  const palette: Palette = p.palette ?? "default";
  const variant: Variant = p.variant ?? "default";
  const showGrid = p.showGrid ?? true;
  const showLabels = p.showLabels ?? false;

  const catId = spec.type === "bar" ? spec.category : spec.x;
  const catField = fields.get(catId)!;
  const temporal = isTemporal(catField);
  const seriesField = spec.series ? fields.get(spec.series) : undefined;
  const measureFields = spec.measures.map((id) => fields.get(id)!);
  const firstMeasure = measureFields[0]!;

  // 1. Build series metadata and dense per-series numeric arrays.
  let seriesMeta: EChartsSeriesMeta[];
  let seriesFields: Field[];
  let rawCategories: Scalar[];
  let seriesValues: (number | null)[][];

  const rows = dataset.rows;
  const rowCount = rows.length;

  if (seriesField) {
    const measure = firstMeasure;
    const distinctSet = new Set<Scalar>();
    for (let i = 0; i < rowCount; i++) {
      const r = rows[i]!;
      const cv = r[catId];
      if (cv === null || cv === undefined) continue;
      const sv = r[seriesField.id];
      if (sv !== null && sv !== undefined) distinctSet.add(sv);
    }
    const distinctSeries = [...distinctSet].sort(compareScalar);
    const fmtSeries = createFieldFormatter(seriesField, cfg.formatOptions);
    const seriesIndexByVal = new Map<Scalar, number>();

    seriesMeta = distinctSeries.map((sv, i) => {
      seriesIndexByVal.set(sv, i);
      const override = p.series?.[String(sv)];
      return {
        key: `s${i}`,
        label: override?.label ?? fmtSeries(sv),
        color: selectPaletteColor(tokens, palette, i, override?.color as ColorToken | undefined),
        fieldId: measure.id,
        seriesFieldId: seriesField.id,
        seriesValue: sv,
      };
    });
    seriesFields = seriesMeta.map(() => measure);

    const catIndexByRaw = new Map<Scalar, number>();
    rawCategories = [];
    const sCount = seriesMeta.length;
    seriesValues = Array.from({ length: sCount }, () => []);

    for (let i = 0; i < rowCount; i++) {
      const r = rows[i]!;
      const rawCat = r[catId];
      if (rawCat === null || rawCat === undefined) continue;
      let catIdx = catIndexByRaw.get(rawCat);
      if (catIdx === undefined) {
        catIdx = rawCategories.length;
        catIndexByRaw.set(rawCat, catIdx);
        rawCategories.push(rawCat);
        for (let s = 0; s < sCount; s++) {
          seriesValues[s]!.push(null);
        }
      }
      const sv = r[seriesField.id];
      if (sv !== null && sv !== undefined) {
        const sIdx = seriesIndexByVal.get(sv);
        if (sIdx !== undefined) {
          seriesValues[sIdx]![catIdx] = toPlotNumber(measure, r[measure.id]);
        }
      }
    }
  } else {
    // Fast path: uniqueKeys already guaranteed every non-null category row is unique.
    const mCount = measureFields.length;
    seriesMeta = measureFields.map((m, i) => {
      const override = p.series?.[m.id];
      return {
        key: `s${i}`,
        label: override?.label ?? m.label,
        color: selectPaletteColor(tokens, palette, i, override?.color as ColorToken | undefined),
        fieldId: m.id,
      };
    });
    seriesFields = measureFields;

    rawCategories = [];
    seriesValues = Array.from({ length: mCount }, () => []);

    for (let i = 0; i < rowCount; i++) {
      const r = rows[i]!;
      const rawCat = r[catId];
      if (rawCat === null || rawCat === undefined) continue;
      rawCategories.push(rawCat);
      for (let m = 0; m < mCount; m++) {
        const mf = measureFields[m]!;
        seriesValues[m]!.push(toPlotNumber(mf, r[mf.id]));
      }
    }
  }

  // 2. Sort categories cleanly without recomputing temporal keys in comparators.
  const catCount = rawCategories.length;
  if (catCount > 1) {
    if (temporal) {
      const keys = new Float64Array(catCount);
      let isSorted = true;
      let prev = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < catCount; i++) {
        const k = temporalKey(rawCategories[i]);
        keys[i] = k;
        if (i > 0 && k < prev) isSorted = false;
        prev = k;
      }
      if (!isSorted) {
        const perm = createIndexArray(catCount);
        perm.sort((a, b) => keys[a]! - keys[b]!);
        rawCategories = reorderArray(rawCategories, perm);
        for (let s = 0; s < seriesValues.length; s++) {
          seriesValues[s] = reorderArray(seriesValues[s]!, perm);
        }
      }
    } else if (p.sort) {
      const dir = p.sort.direction === "asc" ? 1 : -1;
      const perm = createIndexArray(catCount);
      if (p.sort.by === "category") {
        perm.sort((a, b) => compareScalar(rawCategories[a], rawCategories[b]) * dir);
      } else {
        const sums = new Float64Array(catCount);
        for (let s = 0; s < seriesValues.length; s++) {
          const arr = seriesValues[s]!;
          for (let i = 0; i < catCount; i++) {
            const v = arr[i];
            if (typeof v === "number") sums[i] = sums[i]! + v;
          }
        }
        perm.sort(
          (a, b) =>
            (sums[a]! - sums[b]!) * dir || compareScalar(rawCategories[a], rawCategories[b]),
        );
      }
      rawCategories = reorderArray(rawCategories, perm);
      for (let s = 0; s < seriesValues.length; s++) {
        seriesValues[s] = reorderArray(seriesValues[s]!, perm);
      }
    }
  }

  // 3. Enforce visible bar category cap with honest truncation metadata.
  let truncation: { shown: number; total: number } | undefined;
  if (spec.type === "bar" && rawCategories.length > LIMITS.visibleBarCategories) {
    truncation = { shown: LIMITS.visibleBarCategories, total: rawCategories.length };
    rawCategories = rawCategories.slice(0, LIMITS.visibleBarCategories);
    for (let s = 0; s < seriesValues.length; s++) {
      seriesValues[s] = seriesValues[s]!.slice(0, LIMITS.visibleBarCategories);
    }
  }

  // 4. Count plotted points across the final series arrays.
  let plottedPoints = 0;
  for (let s = 0; s < seriesValues.length; s++) {
    const arr = seriesValues[s]!;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] !== null && arr[i] !== undefined) plottedPoints++;
    }
  }

  // 5. High-density mode & honest sampling disclosure.
  const isTemporalChart = spec.type === "line" || spec.type === "area";
  const isHighDensity =
    isTemporalChart && cfg.highDensityEnabled && plottedPoints > cfg.highDensityThreshold;
  const activeSamplingStrategy =
    isHighDensity && cfg.samplingStrategy !== "none" ? cfg.samplingStrategy : "none";

  const sampling: SamplingDisclosure =
    activeSamplingStrategy !== "none"
      ? {
          active: true,
          downsampled: true,
          strategy: activeSamplingStrategy,
          plottedPoints,
          totalRows: dataset.rows.length,
          message: `Visual downsampling (${activeSamplingStrategy.toUpperCase()}) is active for ${plottedPoints.toLocaleString("en-US")} plotted points. Zoom in for full detail; exact values remain in the accessible data table.`,
        }
      : inactiveSampling(plottedPoints, dataset.rows.length);

  const animation = cfg.requestedAnimation && !cfg.ssr && !isHighDensity;
  const legendVisible =
    p.legend === "show" ? true : p.legend === "hide" ? false : seriesMeta.length > 1;
  const isHorizontal = spec.type === "bar" && spec.orientation === "horizontal";

  // 6. Category axis labels:
  //    - For bar (<= 30 items): format eagerly for crisp, direct axis labels.
  //    - For line/area (up to 250k items): store raw string keys and format lazily via axisLabel.formatter.
  const fmtCat = createFieldFormatter(catField, cfg.formatOptions);
  const categoryAxisData: string[] =
    spec.type === "bar"
      ? rawCategories.map((raw) => fmtCat(raw))
      : rawCategories.map((raw) => String(raw));

  const formatCompactValue = (val: number | string) =>
    formatValue(firstMeasure, val as Scalar, { ...cfg.formatOptions, compact: true });

  const categoryAxisOption = {
    type: "category" as const,
    data: categoryAxisData,
    ...(isHorizontal ? { inverse: true } : {}),
    ...(isTemporalChart ? { boundaryGap: false } : {}),
    axisLine: { lineStyle: { color: tokens.border } },
    axisTick: { show: !isHorizontal, alignWithLabel: true, lineStyle: { color: tokens.border } },
    axisLabel: {
      color: tokens.mutedForeground,
      fontFamily: tokens.fontFamily,
      fontSize: 11,
      hideOverlap: true,
      ...(!isHorizontal ? { alignMinLabel: "left" as const, alignMaxLabel: "right" as const } : {}),
      ...(isTemporalChart
        ? {
            formatter: (val: string) =>
              formatValue(catField, parseRawAxisValue(catField, val), cfg.formatOptions),
          }
        : {}),
    },
    splitLine: { show: false },
  };

  const valueAxisOption = {
    type: "value" as const,
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: {
      color: tokens.mutedForeground,
      fontFamily: tokens.fontFamily,
      fontSize: 11,
      formatter: formatCompactValue,
    },
    splitLine: {
      show: showGrid,
      lineStyle: { color: tokens.border, type: "dashed" as const },
    },
  };

  // 7. Build ECharts series definitions.
  const echartsSeries: (BarSeriesOption | HighDensityLineSeriesOption)[] = seriesMeta.map(
    (meta, idx) => {
      const seqOpacity =
        palette === "sequential" ? 1 - (idx / Math.max(seriesMeta.length, 1)) * 0.6 : 1;
      const values = seriesValues[idx]!;
      const measureField = seriesFields[idx]!;

      if (spec.type === "bar") {
        const isStacked = spec.stacking === "normal";
        const isTopOfStack = !isStacked || idx === seriesMeta.length - 1;
        const radius = isTopOfStack ? (isHorizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]) : [0, 0, 0, 0];

        const barColor =
          variant === "gradient"
            ? isHorizontal
              ? horizontalGradient(withAlpha(meta.color, 0.38), withAlpha(meta.color, 0.96))
              : verticalGradient(withAlpha(meta.color, 0.96), withAlpha(meta.color, 0.38))
            : variant === "dotted" || variant === "hatched"
              ? withAlpha(meta.color, 0.88)
              : meta.color;

        const barItemStyle: BarSeriesOption["itemStyle"] = {
          color: barColor,
          borderRadius: radius,
          opacity: seqOpacity,
          ...(variant === "dotted"
            ? {
                borderColor: meta.color,
                borderWidth: 1,
                borderType: "dotted",
                ...(!cfg.ssr ? { decal: makeDecal("dotted", tokens.background, tokens.dark) } : {}),
              }
            : {}),
          ...(variant === "hatched"
            ? {
                borderColor: meta.color,
                borderWidth: 1,
                ...(!cfg.ssr
                  ? { decal: makeDecal("hatched", tokens.background, tokens.dark) }
                  : {}),
              }
            : {}),
          ...(variant === "glow"
            ? {
                shadowBlur: 12,
                shadowColor: withAlpha(meta.color, 0.52),
                shadowOffsetX: 0,
                shadowOffsetY: 0,
              }
            : {}),
        };

        const barSeries: BarSeriesOption = {
          type: "bar",
          id: meta.key,
          name: meta.label,
          data: values,
          ...(isStacked ? { stack: "total" } : {}),
          barMaxWidth: 44,
          itemStyle: barItemStyle,
          emphasis: { focus: seriesMeta.length > 1 ? "series" : "none" },
          ...(showLabels
            ? {
                label: {
                  show: true,
                  position: isStacked ? "inside" : isHorizontal ? "right" : "top",
                  color: tokens.foreground,
                  fontFamily: tokens.fontFamily,
                  fontSize: 11,
                  formatter: (params: { value?: unknown }) =>
                    formatValue(measureField, params.value as Scalar, {
                      ...cfg.formatOptions,
                      compact: true,
                    }),
                },
              }
            : {}),
        };
        return barSeries;
      }

      // Line or Area series.
      const isArea = spec.type === "area";
      const lineDash: "solid" | "dashed" | "dotted" =
        variant === "dashed" ? "dashed" : variant === "dotted" ? "dotted" : "solid";

      const areaStyle: LineSeriesOption["areaStyle"] = isArea
        ? {
            color:
              variant === "gradient" || variant === "glow"
                ? verticalGradient(withAlpha(meta.color, 0.4), withAlpha(meta.color, 0.03))
                : withAlpha(meta.color, variant === "dotted" ? 0.16 : 0.22),
            opacity: seqOpacity,
          }
        : undefined;

      const lineSeries: HighDensityLineSeriesOption = {
        type: "line",
        id: meta.key,
        name: meta.label,
        data: values,
        connectNulls: false,
        showSymbol: !isHighDensity && rawCategories.length <= 40,
        symbolSize: 5,
        itemStyle: { color: meta.color, opacity: seqOpacity },
        lineStyle: {
          color: meta.color,
          width: variant === "glow" ? 2.5 : 2,
          type: lineDash,
          opacity: seqOpacity,
          ...(variant === "glow"
            ? {
                shadowBlur: 10,
                shadowColor: withAlpha(meta.color, 0.55),
              }
            : {}),
        },
        ...(areaStyle ? { areaStyle } : {}),
        ...(isHighDensity ? { large: true, largeThreshold: 2000 } : {}),
        ...(activeSamplingStrategy !== "none" ? { sampling: activeSamplingStrategy } : {}),
        ...(showLabels && !isHighDensity
          ? {
              label: {
                show: true,
                position: "top",
                color: tokens.foreground,
                fontFamily: tokens.fontFamily,
                fontSize: 11,
                formatter: (params: { value?: unknown }) =>
                  formatValue(measureField, params.value as Scalar, {
                    ...cfg.formatOptions,
                    compact: true,
                  }),
              },
            }
          : {}),
      };
      return lineSeries;
    },
  );

  // 8. Accessible description (O(N), calls formatValue at most 4 times).
  const description = describeCartesian(
    spec,
    catField,
    seriesMeta,
    seriesFields,
    rawCategories,
    seriesValues,
    cfg.formatOptions,
    truncation,
  );

  // 9. Grid, legend, interactive controls (omitted in SSR), and escaped tooltip.
  const grid: GridComponentOption = {
    left: 16,
    right: 24,
    top: legendVisible || cfg.brush ? 40 : 18,
    bottom: cfg.dataZoom ? 54 : 18,
    outerBoundsMode: "same",
    outerBoundsContain: "axisLabel",
  };

  const legend: LegendComponentOption = {
    show: legendVisible,
    top: 4,
    left: 12,
    type: "scroll",
    textStyle: {
      color: tokens.mutedForeground,
      fontFamily: tokens.fontFamily,
      fontSize: 12,
    },
    pageTextStyle: { color: tokens.mutedForeground },
  };

  const primaryColor = seriesMeta[0]?.color ?? tokens.chartColors[0] ?? "#5b3df0";

  const option: EChartsCoreOption = {
    backgroundColor: cfg.ssr ? tokens.background : "transparent",
    color: seriesMeta.map((s) => s.color),
    animation,
    textStyle: {
      color: tokens.foreground,
      fontFamily: tokens.fontFamily,
    },
    aria: buildAriaOption(description),
    grid,
    legend,
    xAxis: isHorizontal ? valueAxisOption : categoryAxisOption,
    yAxis: isHorizontal ? categoryAxisOption : valueAxisOption,
    series: echartsSeries,
    ...(!cfg.ssr
      ? {
          tooltip: {
            ...baseTooltip(tokens, "axis"),
            axisPointer: {
              type: spec.type === "bar" ? "shadow" : "line",
              lineStyle: { color: tokens.border },
              shadowStyle: { color: withAlpha(tokens.mutedForeground, 0.08) },
            },
            formatter: (rawParams: unknown) =>
              formatCartesianTooltip(
                rawParams,
                catField,
                rawCategories,
                seriesMeta,
                seriesFields,
                cfg.formatOptions,
                tokens,
              ),
          } satisfies TooltipComponentOption,
        }
      : {}),
    ...(cfg.dataZoom
      ? {
          dataZoom: buildCartesianDataZoom(primaryColor, tokens, isHorizontal),
        }
      : {}),
    ...(cfg.brush
      ? {
          brush: buildCartesianBrush(primaryColor, isHorizontal),
          toolbox: buildBrushToolbox(tokens),
        }
      : {}),
  };

  // 10. Normalized selection resolver.
  const resolveSelection = (params: EChartsSelectionEventParams): ChartSelection | null => {
    let idx = params.dataIndex;
    if (idx === undefined || idx < 0 || idx >= rawCategories.length) {
      if (params.name !== undefined) {
        idx = categoryAxisData.indexOf(params.name);
        if (idx === -1) {
          idx = rawCategories.findIndex((raw) => String(raw) === params.name);
        }
      }
    }
    if (idx === undefined || idx < 0 || idx >= rawCategories.length) return null;
    const rawCat = rawCategories[idx] ?? null;
    const meta = params.seriesIndex !== undefined ? seriesMeta[params.seriesIndex] : undefined;
    return {
      fieldId: catField.id,
      value: rawCat,
      ...(meta?.seriesFieldId
        ? { seriesFieldId: meta.seriesFieldId, seriesValue: meta.seriesValue ?? null }
        : {}),
    };
  };

  return {
    ok: true,
    status: "ready",
    spec,
    option,
    series: seriesMeta,
    warnings,
    title: spec.title,
    description,
    plottedPoints,
    sampling,
    ...(truncation ? { truncation } : {}),
    resolveSelection,
  };
}

interface DonutCompileConfig {
  formatOptions: FormatOptions;
  requestedAnimation: boolean;
  ssr: boolean;
}

function compileDonut(
  dataset: ChartDataset,
  spec: DonutSpec,
  fields: Map<string, Field>,
  warnings: Issue[],
  tokens: EChartsThemeTokens,
  cfg: DonutCompileConfig,
): CompiledEChartsSuccess {
  const p = spec.presentation ?? {};
  const palette: Palette = p.palette ?? "default";
  const variant: Variant = p.variant ?? "default";
  const showLabels = p.showLabels ?? false;
  const catField = fields.get(spec.category)!;
  const valueField = fields.get(spec.value)!;
  const fmtCat = createFieldFormatter(catField, cfg.formatOptions);
  const fmtVal = createFieldFormatter(valueField, cfg.formatOptions);

  interface SliceItem {
    rawCat: Scalar;
    rawVal: Scalar;
    label: string;
    numVal: number;
  }

  const slices: SliceItem[] = [];
  for (let i = 0; i < dataset.rows.length; i++) {
    const r = dataset.rows[i]!;
    const rawCat = r[catField.id];
    if (rawCat === null || rawCat === undefined) continue;
    const numVal = toPlotNumber(valueField, r[valueField.id]);
    if (numVal === null || numVal <= 0) continue;
    const override = p.series?.[String(rawCat)];
    slices.push({
      rawCat,
      rawVal: r[valueField.id] ?? numVal,
      label: override?.label ?? fmtCat(rawCat),
      numVal,
    });
  }

  if (p.sort) {
    const dir = p.sort.direction === "asc" ? 1 : -1;
    slices.sort((a, b) =>
      p.sort!.by === "category"
        ? compareScalar(a.rawCat, b.rawCat) * dir
        : (a.numVal - b.numVal) * dir || compareScalar(a.rawCat, b.rawCat),
    );
  } else {
    slices.sort((a, b) => b.numVal - a.numVal || compareScalar(a.rawCat, b.rawCat));
  }

  const total = slices.reduce((acc, s) => acc + s.numVal, 0);
  const seriesMeta: EChartsSeriesMeta[] = slices.map((slice, i) => {
    const override = p.series?.[String(slice.rawCat)];
    return {
      key: `s${i}`,
      label: slice.label,
      color: selectPaletteColor(tokens, palette, i, override?.color as ColorToken | undefined),
      fieldId: valueField.id,
      seriesFieldId: catField.id,
      seriesValue: slice.rawCat,
    };
  });

  const legendVisible = p.legend !== "hide";
  const animation = cfg.requestedAnimation && !cfg.ssr;

  const pieData: NonNullable<PieSeriesOption["data"]> = slices.map((slice, i) => {
    const color = seriesMeta[i]!.color;
    return {
      name: slice.label,
      value: slice.numVal,
      itemStyle: {
        color: variant === "gradient" ? verticalGradient(color, withAlpha(color, 0.72)) : color,
        borderColor: tokens.card,
        borderWidth: 2,
        borderRadius: 4,
      },
    };
  });

  const pieSeries: PieSeriesOption = {
    type: "pie",
    id: "donut",
    name: valueField.label,
    radius: ["54%", "78%"],
    center: legendVisible ? ["50%", "54%"] : ["50%", "50%"],
    padAngle: 1.5,
    avoidLabelOverlap: true,
    label: {
      show: showLabels,
      color: tokens.foreground,
      fontFamily: tokens.fontFamily,
      fontSize: 11,
      formatter: (params: { name?: string; percent?: number }) =>
        `${params.name ?? ""} (${formatPercent(params.percent ?? 0)})`,
    },
    labelLine: { show: showLabels, lineStyle: { color: tokens.border } },
    emphasis: {
      scale: true,
      scaleSize: 4,
    },
    data: pieData,
  };

  const description = `Donut chart of ${valueField.label} by ${catField.label}. ${slices.length} slices totalling ${fmtVal(total)}. ${slices
    .map(
      (s) =>
        `${s.label}: ${fmtVal(s.rawVal)} (${total > 0 ? `${((s.numVal / total) * 100).toFixed(1)}%` : NULL_DISPLAY})`,
    )
    .join("; ")}.`;

  const option: EChartsCoreOption = {
    backgroundColor: cfg.ssr ? tokens.background : "transparent",
    color: seriesMeta.map((s) => s.color),
    animation,
    textStyle: {
      color: tokens.foreground,
      fontFamily: tokens.fontFamily,
    },
    aria: buildAriaOption(description),
    legend: {
      show: legendVisible,
      top: 4,
      left: "center",
      type: "scroll",
      textStyle: {
        color: tokens.mutedForeground,
        fontFamily: tokens.fontFamily,
        fontSize: 12,
      },
      pageTextStyle: { color: tokens.mutedForeground },
    } satisfies LegendComponentOption,
    series: [pieSeries],
    ...(!cfg.ssr
      ? {
          tooltip: {
            ...baseTooltip(tokens, "item"),
            formatter: (rawParams: unknown) => {
              const item = (Array.isArray(rawParams) ? rawParams[0] : rawParams) as
                | TooltipParamItem
                | undefined;
              if (!item) return "";
              const idx = item.dataIndex;
              const slice = idx !== undefined ? slices[idx] : undefined;
              const color =
                (idx !== undefined ? seriesMeta[idx]?.color : undefined) ??
                tokens.chartColors[0] ??
                "#5b3df0";
              const label = escapeHtml(slice ? slice.label : String(item.name ?? ""));
              const formattedVal = escapeHtml(
                slice
                  ? fmtVal(slice.rawVal)
                  : formatValue(valueField, item.value as Scalar, cfg.formatOptions),
              );
              const pct =
                slice && total > 0
                  ? `${((slice.numVal / total) * 100).toFixed(1)}%`
                  : typeof item.percent === "number"
                    ? `${item.percent.toFixed(1)}%`
                    : NULL_DISPLAY;
              return `<div style="font-weight:600;margin-bottom:4px;">${formatTooltipDot(color)}${label}</div><div>${escapeHtml(valueField.label)}: <strong>${formattedVal}</strong> (${escapeHtml(pct)})</div>`;
            },
          } satisfies TooltipComponentOption,
        }
      : {}),
  };

  const resolveSelection = (params: EChartsSelectionEventParams): ChartSelection | null => {
    let idx = params.dataIndex;
    if (idx === undefined || idx < 0 || idx >= slices.length) {
      if (params.name !== undefined) {
        idx = slices.findIndex((s) => s.label === params.name);
      }
    }
    if (idx === undefined || idx < 0 || idx >= slices.length) return null;
    const slice = slices[idx]!;
    return {
      fieldId: catField.id,
      value: slice.rawCat,
    };
  };

  return {
    ok: true,
    status: "ready",
    spec,
    option,
    series: seriesMeta,
    warnings,
    title: spec.title,
    description,
    plottedPoints: slices.length,
    sampling: inactiveSampling(slices.length, dataset.rows.length),
    resolveSelection,
  };
}

interface ScatterCompileConfig {
  formatOptions: FormatOptions;
  highDensityEnabled: boolean;
  highDensityThreshold: number;
  requestedAnimation: boolean;
  dataZoom: boolean;
  brush: boolean;
  ssr: boolean;
}

function compileScatter(
  dataset: ChartDataset,
  spec: ScatterSpec,
  fields: Map<string, Field>,
  warnings: Issue[],
  tokens: EChartsThemeTokens,
  cfg: ScatterCompileConfig,
): CompiledEChartsSuccess {
  const p = spec.presentation ?? {};
  const palette: Palette = p.palette ?? "default";
  const variant: Variant = p.variant ?? "default";
  const showGrid = p.showGrid ?? true;

  const xField = fields.get(spec.x)!;
  const yField = fields.get(spec.y)!;
  const colorField = spec.color ? fields.get(spec.color) : undefined;
  const labelField = spec.label ? fields.get(spec.label) : undefined;

  interface ScatterGroup {
    value: Scalar;
    points: [number, number][];
    labels: Scalar[];
  }

  let orderedGroups: ScatterGroup[];
  let plottedPoints = 0;
  const rows = dataset.rows;

  if (!colorField) {
    const points: [number, number][] = [];
    const labels: Scalar[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      const xn = toPlotNumber(xField, r[xField.id]);
      const yn = toPlotNumber(yField, r[yField.id]);
      if (xn === null || yn === null) continue;
      points.push([xn, yn]);
      if (labelField) labels.push(r[labelField.id] ?? null);
    }
    plottedPoints = points.length;
    orderedGroups = [{ value: null, points, labels }];
  } else {
    const groupMap = new Map<Scalar, ScatterGroup>();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      const xn = toPlotNumber(xField, r[xField.id]);
      const yn = toPlotNumber(yField, r[yField.id]);
      if (xn === null || yn === null) continue;
      const gv = r[colorField.id] ?? null;
      let group = groupMap.get(gv);
      if (!group) {
        group = { value: gv, points: [], labels: [] };
        groupMap.set(gv, group);
      }
      group.points.push([xn, yn]);
      if (labelField) group.labels.push(r[labelField.id] ?? null);
      plottedPoints++;
    }
    orderedGroups = [...groupMap.values()].sort((a, b) => compareScalar(a.value, b.value));
  }

  const fmtColor = colorField ? createFieldFormatter(colorField, cfg.formatOptions) : undefined;
  const seriesMeta: EChartsSeriesMeta[] = orderedGroups.map((g, i) => {
    const override = colorField ? p.series?.[String(g.value)] : undefined;
    return {
      key: `s${i}`,
      label:
        override?.label ?? (fmtColor ? fmtColor(g.value) : `${yField.label} vs ${xField.label}`),
      color: selectPaletteColor(tokens, palette, i, override?.color as ColorToken | undefined),
      fieldId: yField.id,
      ...(colorField ? { seriesFieldId: colorField.id, seriesValue: g.value } : {}),
    };
  });

  const isHighDensity = cfg.highDensityEnabled && plottedPoints > cfg.highDensityThreshold;
  const sampling: SamplingDisclosure = isHighDensity
    ? {
        active: true,
        downsampled: false,
        strategy: "large-canvas",
        plottedPoints,
        totalRows: dataset.rows.length,
        message: `High-density Canvas large-mode batching is active for ${plottedPoints.toLocaleString("en-US")} scatter points without downsampling; exact rows remain in the accessible data table.`,
      }
    : inactiveSampling(plottedPoints, dataset.rows.length);

  const animation = cfg.requestedAnimation && !cfg.ssr && !isHighDensity;
  const legendVisible = p.legend === "show" || (p.legend !== "hide" && seriesMeta.length > 1);

  const echartsSeries: ScatterSeriesOption[] = orderedGroups.map((group, i) => {
    const meta = seriesMeta[i]!;
    return {
      type: "scatter",
      id: meta.key,
      name: meta.label,
      data: group.points,
      symbolSize: isHighDensity ? 4 : 8,
      ...(isHighDensity
        ? {
            large: true,
            largeThreshold: 2000,
            progressive: 4000,
            progressiveThreshold: 5000,
          }
        : {}),
      itemStyle: {
        color: meta.color,
        opacity: isHighDensity ? 0.65 : 0.82,
        ...(variant === "glow"
          ? {
              shadowBlur: 10,
              shadowColor: withAlpha(meta.color, 0.55),
            }
          : {}),
      },
      emphasis: {
        scale: isHighDensity ? false : 1.35,
      },
    };
  });

  const description = `Scatter plot of ${yField.label} against ${xField.label}, ${plottedPoints} points${colorField ? ` in ${seriesMeta.length} groups by ${colorField.label}` : ""}.`;
  const primaryColor = seriesMeta[0]?.color ?? tokens.chartColors[0] ?? "#5b3df0";

  const option: EChartsCoreOption = {
    backgroundColor: cfg.ssr ? tokens.background : "transparent",
    color: seriesMeta.map((s) => s.color),
    animation,
    textStyle: {
      color: tokens.foreground,
      fontFamily: tokens.fontFamily,
    },
    aria: buildAriaOption(description),
    grid: {
      left: 20,
      right: 24,
      top: legendVisible || cfg.brush ? 40 : 20,
      bottom: cfg.dataZoom ? 56 : 24,
      outerBoundsMode: "same",
      outerBoundsContain: "all",
    } satisfies GridComponentOption,
    legend: {
      show: legendVisible,
      top: 4,
      left: 12,
      type: "scroll",
      textStyle: {
        color: tokens.mutedForeground,
        fontFamily: tokens.fontFamily,
        fontSize: 12,
      },
      pageTextStyle: { color: tokens.mutedForeground },
    } satisfies LegendComponentOption,
    xAxis: {
      type: "value",
      name: xField.label,
      nameLocation: "middle",
      nameGap: 24,
      nameTextStyle: { color: tokens.mutedForeground, fontFamily: tokens.fontFamily, fontSize: 11 },
      scale: true,
      axisLine: { lineStyle: { color: tokens.border } },
      axisTick: { lineStyle: { color: tokens.border } },
      axisLabel: {
        color: tokens.mutedForeground,
        fontFamily: tokens.fontFamily,
        fontSize: 11,
        formatter: (v: number) => formatValue(xField, v, { ...cfg.formatOptions, compact: true }),
      },
      splitLine: {
        show: showGrid,
        lineStyle: { color: tokens.border, type: "dashed" },
      },
    },
    yAxis: {
      type: "value",
      name: yField.label,
      nameTextStyle: { color: tokens.mutedForeground, fontFamily: tokens.fontFamily, fontSize: 11 },
      scale: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: tokens.mutedForeground,
        fontFamily: tokens.fontFamily,
        fontSize: 11,
        formatter: (v: number) => formatValue(yField, v, { ...cfg.formatOptions, compact: true }),
      },
      splitLine: {
        show: showGrid,
        lineStyle: { color: tokens.border, type: "dashed" },
      },
    },
    series: echartsSeries,
    ...(!cfg.ssr
      ? {
          tooltip: {
            ...baseTooltip(tokens, "item"),
            formatter: (rawParams: unknown) => {
              const item = (Array.isArray(rawParams) ? rawParams[0] : rawParams) as
                | TooltipParamItem
                | undefined;
              if (!item) return "";
              const sIdx = item.seriesIndex ?? 0;
              const dIdx = item.dataIndex;
              const group = orderedGroups[sIdx];
              const meta = seriesMeta[sIdx];
              const color = meta?.color ?? tokens.chartColors[0] ?? "#5b3df0";
              const coords = Array.isArray(item.value) ? (item.value as unknown[]) : undefined;
              const xVal = coords?.[0] as Scalar | undefined;
              const yVal = coords?.[1] as Scalar | undefined;

              const lines: string[] = [];
              if (
                labelField &&
                group &&
                dIdx !== undefined &&
                dIdx >= 0 &&
                dIdx < group.labels.length
              ) {
                const rawLbl = group.labels[dIdx];
                const formattedLbl = formatValue(labelField, rawLbl, cfg.formatOptions);
                lines.push(
                  `<div style="font-weight:600;margin-bottom:4px;">${formatTooltipDot(color)}${escapeHtml(formattedLbl)}</div>`,
                );
              } else if (colorField && meta) {
                lines.push(
                  `<div style="font-weight:600;margin-bottom:4px;">${formatTooltipDot(color)}${escapeHtml(meta.label)}</div>`,
                );
              }
              if (colorField && labelField && meta) {
                lines.push(
                  `<div style="opacity:0.85;margin-bottom:2px;">${escapeHtml(colorField.label)}: ${escapeHtml(meta.label)}</div>`,
                );
              }
              lines.push(
                `<div>${escapeHtml(xField.label)}: <strong>${escapeHtml(formatValue(xField, xVal, cfg.formatOptions))}</strong></div>`,
              );
              lines.push(
                `<div>${escapeHtml(yField.label)}: <strong>${escapeHtml(formatValue(yField, yVal, cfg.formatOptions))}</strong></div>`,
              );
              return lines.join("");
            },
          } satisfies TooltipComponentOption,
        }
      : {}),
    ...(cfg.dataZoom
      ? {
          dataZoom: buildCartesianDataZoom(primaryColor, tokens, false),
        }
      : {}),
    ...(cfg.brush
      ? {
          brush: {
            toolbox: ["rect", "polygon", "clear"],
            xAxisIndex: 0,
            yAxisIndex: 0,
            brushStyle: {
              borderWidth: 1,
              color: withAlpha(primaryColor, 0.14),
              borderColor: primaryColor,
            },
          } satisfies BrushComponentOption,
          toolbox: {
            right: 8,
            top: 0,
            feature: {
              brush: { type: ["rect", "polygon", "clear"] },
            },
            iconStyle: { borderColor: tokens.mutedForeground },
          } satisfies ToolboxComponentOption,
        }
      : {}),
  };

  const resolveSelection = (params: EChartsSelectionEventParams): ChartSelection | null => {
    const sIdx = params.seriesIndex ?? 0;
    const dIdx = params.dataIndex;
    const group = orderedGroups[sIdx];
    const meta = seriesMeta[sIdx];
    if (!group || !meta) return null;
    if (labelField) {
      if (dIdx === undefined || dIdx < 0 || dIdx >= group.labels.length) return null;
      return {
        fieldId: labelField.id,
        value: group.labels[dIdx] ?? null,
        ...(colorField ? { seriesFieldId: colorField.id, seriesValue: group.value } : {}),
      };
    }
    if (colorField) {
      return {
        fieldId: colorField.id,
        value: group.value,
      };
    }
    return null;
  };

  return {
    ok: true,
    status: "ready",
    spec,
    option,
    series: seriesMeta,
    warnings,
    title: spec.title,
    description,
    plottedPoints,
    sampling,
    resolveSelection,
  };
}

interface KpiCompileConfig {
  formatOptions: FormatOptions;
  requestedAnimation: boolean;
  ssr: boolean;
}

function compileKpi(
  dataset: ChartDataset,
  spec: KpiSpec,
  fields: Map<string, Field>,
  warnings: Issue[],
  tokens: EChartsThemeTokens,
  cfg: KpiCompileConfig,
): CompiledEChartsSuccess {
  const p = spec.presentation ?? {};
  const palette: Palette = p.palette ?? "default";
  const variant: Variant = p.variant ?? "default";
  const valueField = fields.get(spec.value)!;
  const primaryColor = selectPaletteColor(
    tokens,
    palette,
    0,
    p.series?.[valueField.id]?.color as ColorToken | undefined,
  );
  const animation = cfg.requestedAnimation && !cfg.ssr;

  const seriesMeta: EChartsSeriesMeta[] = [
    {
      key: "s0",
      label: p.series?.[valueField.id]?.label ?? valueField.label,
      color: primaryColor,
      fieldId: valueField.id,
    },
  ];

  if (spec.trend) {
    const xField = fields.get(spec.trend.x)!;
    const ordered = dataset.rows
      .filter((r) => r[xField.id] !== null && r[xField.id] !== undefined)
      .map((r) => ({ row: r, key: temporalKey(r[xField.id]) }))
      .sort((a, b) => a.key - b.key);

    let latestRow: ChartDataset["rows"][number] | undefined;
    for (let i = ordered.length - 1; i >= 0; i--) {
      const candidate = ordered[i]!.row;
      if (candidate[valueField.id] !== null && candidate[valueField.id] !== undefined) {
        latestRow = candidate;
        break;
      }
    }

    const rawLatest: Scalar = latestRow ? (latestRow[valueField.id] ?? null) : null;
    const textLatest = formatValue(valueField, rawLatest, cfg.formatOptions);
    const qualifier = latestRow
      ? `Latest · ${formatValue(xField, latestRow[xField.id], cfg.formatOptions)}`
      : "No value";

    const kpi: CompiledKpiSummary = {
      label: valueField.label,
      text: textLatest,
      raw: rawLatest,
      qualifier,
    };

    const rawTrendX = ordered.map((item) => item.row[xField.id] ?? null);
    const trendStrings = rawTrendX.map((v) => String(v));
    const trendValues = ordered.map((item) => toPlotNumber(valueField, item.row[valueField.id]));
    const plottedPoints = trendValues.filter((v) => v !== null).length;
    const description = `${valueField.label}: ${kpi.text} (${qualifier}).`;

    const sparklineSeries: LineSeriesOption = {
      type: "line",
      id: "s0",
      name: seriesMeta[0]!.label,
      data: trendValues,
      connectNulls: false,
      showSymbol: false,
      smooth: false,
      lineStyle: { color: primaryColor, width: 2 },
      itemStyle: { color: primaryColor },
      areaStyle: {
        color:
          variant === "gradient"
            ? verticalGradient(withAlpha(primaryColor, 0.38), withAlpha(primaryColor, 0.02))
            : withAlpha(primaryColor, 0.16),
      },
    };

    const option: EChartsCoreOption = {
      backgroundColor: cfg.ssr ? tokens.background : "transparent",
      color: [primaryColor],
      animation,
      textStyle: {
        color: tokens.foreground,
        fontFamily: tokens.fontFamily,
      },
      aria: buildAriaOption(description),
      title: {
        text: kpi.text,
        subtext: `${kpi.label} · ${qualifier}`,
        left: 16,
        top: 12,
        itemGap: 4,
        textStyle: {
          color: tokens.foreground,
          fontSize: 28,
          fontWeight: 600,
          fontFamily: tokens.fontFamily,
        },
        subtextStyle: {
          color: tokens.mutedForeground,
          fontSize: 12,
          fontFamily: tokens.fontFamily,
        },
      } satisfies TitleComponentOption,
      grid: {
        left: 16,
        right: 16,
        top: 80,
        bottom: 16,
        outerBoundsMode: "none",
      } satisfies GridComponentOption,
      xAxis: {
        type: "category",
        show: false,
        boundaryGap: false,
        data: trendStrings,
      },
      yAxis: {
        type: "value",
        show: false,
        scale: true,
      },
      series: [sparklineSeries],
      ...(!cfg.ssr
        ? {
            tooltip: {
              ...baseTooltip(tokens, "axis"),
              formatter: (rawParams: unknown) =>
                formatCartesianTooltip(
                  rawParams,
                  xField,
                  rawTrendX,
                  seriesMeta,
                  [valueField],
                  cfg.formatOptions,
                  tokens,
                ),
            } satisfies TooltipComponentOption,
          }
        : {}),
    };

    const resolveSelection = (params: EChartsSelectionEventParams): ChartSelection | null => {
      const idx = params.dataIndex;
      if (idx === undefined || idx < 0 || idx >= rawTrendX.length) return null;
      return {
        fieldId: xField.id,
        value: rawTrendX[idx] ?? null,
      };
    };

    return {
      ok: true,
      status: "ready",
      spec,
      option,
      series: seriesMeta,
      warnings,
      title: spec.title,
      description,
      plottedPoints,
      sampling: inactiveSampling(plottedPoints, dataset.rows.length),
      kpi,
      resolveSelection,
    };
  }

  // Single-value KPI card (no trend).
  const rawVal: Scalar = dataset.rows[0]?.[valueField.id] ?? null;
  const textVal = formatValue(valueField, rawVal, cfg.formatOptions);
  const kpi: CompiledKpiSummary = {
    label: valueField.label,
    text: textVal,
    raw: rawVal,
  };
  const description = `${valueField.label}: ${kpi.text}.`;
  const accentFill =
    variant === "gradient"
      ? horizontalGradient(primaryColor, withAlpha(primaryColor, 0.35))
      : primaryColor;

  const graphic: GraphicComponentOption = {
    type: "rect",
    left: "center",
    top: "26%",
    shape: { width: 48, height: 4, r: 2 },
    style: { fill: accentFill },
    silent: true,
  };

  const option: EChartsCoreOption = {
    backgroundColor: cfg.ssr ? tokens.background : "transparent",
    color: [primaryColor],
    animation: false,
    textStyle: {
      color: tokens.foreground,
      fontFamily: tokens.fontFamily,
    },
    aria: buildAriaOption(description),
    graphic: [graphic],
    title: {
      text: kpi.text,
      subtext: kpi.label,
      left: "center",
      top: "middle",
      itemGap: 8,
      textStyle: {
        color: tokens.foreground,
        fontSize: 36,
        fontWeight: 600,
        fontFamily: tokens.fontFamily,
      },
      subtextStyle: {
        color: tokens.mutedForeground,
        fontSize: 13,
        fontFamily: tokens.fontFamily,
      },
    } satisfies TitleComponentOption,
  };

  return {
    ok: true,
    status: "ready",
    spec,
    option,
    series: seriesMeta,
    warnings,
    title: spec.title,
    description,
    plottedPoints: rawVal !== null ? 1 : 0,
    sampling: inactiveSampling(rawVal !== null ? 1 : 0, dataset.rows.length),
    kpi,
    resolveSelection: () => null,
  };
}

function buildAriaOption(description: string): AriaComponentOption {
  return {
    enabled: true,
    label: {
      enabled: true,
      description,
    },
  };
}

function baseTooltip(tokens: EChartsThemeTokens, trigger: "axis" | "item"): TooltipComponentOption {
  return {
    trigger,
    confine: true,
    backgroundColor: tokens.popover,
    borderColor: tokens.border,
    borderWidth: 1,
    padding: [8, 10],
    textStyle: {
      color: tokens.popoverForeground,
      fontFamily: tokens.fontFamily,
      fontSize: 12,
    },
  };
}

function formatTooltipDot(color: string): string {
  return `<span style="display:inline-block;margin-right:6px;border-radius:50%;width:8px;height:8px;background-color:${escapeHtml(color)};"></span>`;
}

function formatCartesianTooltip(
  rawParams: unknown,
  catField: Field,
  rawCategories: Scalar[],
  seriesMeta: EChartsSeriesMeta[],
  seriesFields: Field[],
  formatOptions: FormatOptions,
  tokens: EChartsThemeTokens,
): string {
  const items = (Array.isArray(rawParams) ? rawParams : [rawParams]).filter(
    (item): item is TooltipParamItem => typeof item === "object" && item !== null,
  );
  if (items.length === 0) return "";
  const first = items[0]!;
  const dIdx = first.dataIndex;
  const rawCat =
    dIdx !== undefined && dIdx >= 0 && dIdx < rawCategories.length
      ? rawCategories[dIdx]
      : first.axisValue !== undefined
        ? parseRawAxisValue(catField, String(first.axisValue))
        : (first.name ?? null);
  const headerText = formatValue(catField, rawCat as Scalar, formatOptions);

  const lines: string[] = [
    `<div style="font-weight:600;margin-bottom:4px;">${escapeHtml(headerText)}</div>`,
  ];

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const sIdx = item.seriesIndex ?? i;
    const meta = seriesMeta[sIdx];
    const measureField = seriesFields[sIdx] ?? seriesFields[0];
    const color = meta?.color ?? tokens.chartColors[0] ?? "#5b3df0";
    const seriesLabel = meta?.label ?? String(item.seriesName ?? "");
    const rawVal = Array.isArray(item.value) ? item.value[1] : item.value;
    const formattedVal = measureField
      ? formatValue(measureField, rawVal as Scalar, formatOptions)
      : escapeTooltipText(rawVal);

    lines.push(
      `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">` +
        `<span>${formatTooltipDot(color)}${escapeHtml(seriesLabel)}</span>` +
        `<strong>${escapeHtml(formattedVal)}</strong>` +
        `</div>`,
    );
  }
  return lines.join("");
}

function buildCartesianDataZoom(
  primaryColor: string,
  tokens: EChartsThemeTokens,
  isHorizontal: boolean,
): DataZoomComponentOption[] {
  const axisRef = isHorizontal ? { yAxisIndex: 0 } : { xAxisIndex: 0 };
  return [
    {
      type: "inside",
      ...axisRef,
      filterMode: "none",
    },
    {
      type: "slider",
      ...axisRef,
      height: 22,
      bottom: 8,
      borderColor: tokens.border,
      fillerColor: withAlpha(primaryColor, 0.16),
      handleStyle: { color: primaryColor, borderColor: primaryColor },
      textStyle: {
        color: tokens.mutedForeground,
        fontFamily: tokens.fontFamily,
        fontSize: 11,
      },
    },
  ];
}

function buildCartesianBrush(primaryColor: string, isHorizontal: boolean): BrushComponentOption {
  return {
    toolbox: ["rect", isHorizontal ? "lineY" : "lineX", "clear"],
    ...(isHorizontal ? { yAxisIndex: 0 } : { xAxisIndex: 0 }),
    brushStyle: {
      borderWidth: 1,
      color: withAlpha(primaryColor, 0.14),
      borderColor: primaryColor,
    },
  };
}

function buildBrushToolbox(tokens: EChartsThemeTokens): ToolboxComponentOption {
  return {
    right: 8,
    top: 0,
    feature: {
      brush: { type: ["rect", "lineX", "clear"] },
    },
    iconStyle: { borderColor: tokens.mutedForeground },
  };
}

function describeCartesian(
  spec: BarSpec | LineSpec | AreaSpec,
  catField: Field,
  seriesMeta: EChartsSeriesMeta[],
  seriesFields: Field[],
  rawCategories: Scalar[],
  seriesValues: (number | null)[][],
  formatOptions: FormatOptions,
  truncation?: { shown: number; total: number },
): string {
  const kind =
    spec.type === "bar"
      ? spec.stacking === "normal"
        ? "Stacked bar chart"
        : "Bar chart"
      : spec.type === "line"
        ? "Line chart"
        : "Area chart";
  const names = seriesMeta.map((s) => s.label).join(", ");
  const parts = [
    `${kind} of ${names} by ${catField.label}.`,
    `${rawCategories.length} ${spec.type === "bar" ? "categories" : "points"}.`,
  ];

  if (seriesMeta.length === 1 && seriesValues[0] && seriesFields[0]) {
    const arr = seriesValues[0];
    const measureField = seriesFields[0];
    let maxIdx = -1;
    let minIdx = -1;
    let firstIdx = -1;
    let lastIdx = -1;
    let maxVal = Number.NEGATIVE_INFINITY;
    let minVal = Number.POSITIVE_INFINITY;

    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (typeof v !== "number") continue;
      if (firstIdx === -1) firstIdx = i;
      lastIdx = i;
      if (v > maxVal) {
        maxVal = v;
        maxIdx = i;
      }
      if (v < minVal) {
        minVal = v;
        minIdx = i;
      }
    }

    if (maxIdx !== -1 && minIdx !== -1) {
      const maxCat = formatValue(catField, rawCategories[maxIdx], formatOptions);
      const minCat = formatValue(catField, rawCategories[minIdx], formatOptions);
      parts.push(`Highest: ${maxCat} (${formatValue(measureField, maxVal, formatOptions)}).`);
      parts.push(`Lowest: ${minCat} (${formatValue(measureField, minVal, formatOptions)}).`);
      if (spec.type !== "bar" && firstIdx !== -1 && lastIdx !== -1) {
        const firstCat = formatValue(catField, rawCategories[firstIdx], formatOptions);
        const lastCat = formatValue(catField, rawCategories[lastIdx], formatOptions);
        parts.push(
          `From ${formatValue(measureField, arr[firstIdx]!, formatOptions)} in ${firstCat} to ${formatValue(measureField, arr[lastIdx]!, formatOptions)} in ${lastCat}.`,
        );
      }
    }
  } else {
    parts.push(`${seriesMeta.length} series.`);
  }

  if (truncation) {
    parts.push(
      `Showing the first ${truncation.shown} of ${truncation.total} categories; the table lists all.`,
    );
  }
  return parts.join(" ");
}

function parseRawAxisValue(field: Field, axisText: string): Scalar {
  if (field.type === "boolean") return axisText === "true";
  if (field.type === "number") {
    const n = Number(axisText);
    return Number.isFinite(n) ? n : axisText;
  }
  return axisText;
}

function compareScalar(a: Scalar | undefined, b: Scalar | undefined): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function createIndexArray(length: number): number[] {
  const arr = new Array<number>(length);
  for (let i = 0; i < length; i++) arr[i] = i;
  return arr;
}

function reorderArray<T>(source: T[], perm: number[]): T[] {
  const out = new Array<T>(perm.length);
  for (let i = 0; i < perm.length; i++) {
    out[i] = source[perm[i]!]!;
  }
  return out;
}

function formatPercent(value: number): string {
  return Number.isFinite(value) ? `${value.toFixed(1)}%` : NULL_DISPLAY;
}

function verticalGradient(topColor: string, bottomColor: string): LinearGradientFill {
  return {
    type: "linear",
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: topColor },
      { offset: 1, color: bottomColor },
    ],
  };
}

function horizontalGradient(leftColor: string, rightColor: string): LinearGradientFill {
  return {
    type: "linear",
    x: 0,
    y: 0,
    x2: 1,
    y2: 0,
    colorStops: [
      { offset: 0, color: leftColor },
      { offset: 1, color: rightColor },
    ],
  };
}

function makeDecal(
  variant: "dotted" | "hatched",
  surfaceColor: string,
  dark: boolean,
): DecalPattern {
  const ink = withAlpha(surfaceColor, dark ? 0.28 : 0.35);
  if (variant === "dotted") {
    return {
      symbol: "circle",
      dashArrayX: [1, 0],
      dashArrayY: [2, 5],
      color: ink,
    };
  }
  return {
    symbol: "rect",
    dashArrayX: [1, 0],
    dashArrayY: [2, 5],
    rotation: -Math.PI / 4,
    color: ink,
  };
}

function withAlpha(color: string, alpha: number): string {
  const clamped = Math.max(0, Math.min(1, alpha));
  const trimmed = color.trim();
  const hex6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(trimmed);
  if (hex6) {
    const r = Number.parseInt(hex6[1]!, 16);
    const g = Number.parseInt(hex6[2]!, 16);
    const b = Number.parseInt(hex6[3]!, 16);
    return `rgba(${r}, ${g}, ${b}, ${clamped})`;
  }
  const hex3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(trimmed);
  if (hex3) {
    const r = Number.parseInt(hex3[1]! + hex3[1]!, 16);
    const g = Number.parseInt(hex3[2]! + hex3[2]!, 16);
    const b = Number.parseInt(hex3[3]! + hex3[3]!, 16);
    return `rgba(${r}, ${g}, ${b}, ${clamped})`;
  }
  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(trimmed);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${clamped})`;
  }
  return trimmed;
}
