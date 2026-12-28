import {
  type ChartDataset,
  type ChartSpec,
  createFieldFormatter,
  DEFAULT_LOCALE,
  type Field,
  type FormatOptions,
  formatValue,
  type Issue,
  isAdditive,
  isTemporal,
  LIMITS,
  type Palette,
  type Scalar,
  temporalKey,
  toPlotNumber,
  type Variant,
  validateChart,
} from "@chartpatch/core";
import { paletteColor, tokenColor } from "./palette.js";

/** Structurally compatible with the shadcn `ChartConfig` type. */
export type ChartConfig = Record<string, { label: string; color: string }>;

export interface SeriesModel {
  /** Safe Recharts dataKey (`s0`, `s1`, …). Never a user-supplied string. */
  key: string;
  label: string;
  /** `var(--chart-N)`; the shadcn primitive turns it into `--color-<key>`. */
  color: string;
  /** Emphasis for sequential palettes (1 = full strength). */
  opacity: number;
  fieldId: string;
  seriesFieldId?: string;
  seriesValue?: Scalar;
}

/** One plotted row. `category` holds the display label; `raw` the original value. */
export type ChartDatum = { category: string; raw: Scalar } & Record<
  string,
  number | string | null | Scalar | readonly [number, number]
>;

export interface TableColumn {
  id: string;
  label: string;
  align: "left" | "right";
}
export interface TableModel {
  /** Query scope for partial results, independent of client-side pagination. */
  partialSummary?: string;
  columns: TableColumn[];
  /** Exact formatted text per cell; values are never rounded for display. */
  rows: { key: string; cells: { text: string; raw: Scalar }[] }[];
}

export interface KpiModel {
  label: string;
  text: string;
  raw: Scalar;
  /** "Latest" label for trend KPIs; undefined for a plain KPI. */
  qualifier?: string;
  trend?: { category: string; value: number | null }[];
}

export interface ComboModel {
  dualAxis: boolean;
  barAxisLabel?: string;
  lineAxisLabel?: string;
  barKeys: string[];
  lineKeys: string[];
  formatLineAxis: (value: unknown) => string;
}

export interface FunnelStage {
  key: string;
  stage: string;
  raw: Scalar;
  value: number;
  text: string;
  pctOfFirst: number;
  pctOfPrev: number | null;
  fill: string;
}

export interface FunnelModel {
  stages: FunnelStage[];
  showConversion: boolean;
}

export type WaterfallStepRole = "start" | "delta" | "subtotal" | "total";

export interface WaterfallStep {
  key: string;
  category: string;
  raw: Scalar;
  role: WaterfallStepRole;
  value: number;
  start: number;
  end: number;
  range: [number, number];
  text: string;
  fill: string;
}

export interface WaterfallModel {
  steps: WaterfallStep[];
}

export interface HeatmapCell {
  xIndex: number;
  yIndex: number;
  xLabel: string;
  yLabel: string;
  xRaw: Scalar;
  yRaw: Scalar;
  value: number | null;
  text: string;
  intensity: number;
}

export interface HeatmapModel {
  xLabels: string[];
  yLabels: string[];
  xRaw: Scalar[];
  yRaw: Scalar[];
  scale: "sequential" | "diverging";
  min: number;
  max: number;
  cells: HeatmapCell[];
}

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

export type MarkVisualState = "default" | "selected" | "dimmed" | "excluded";

export interface ChartMarkContextMenuEvent {
  selection: ChartSelection;
  displayLabel: string;
  measureFieldId?: string;
  measureValue?: number | null;
  formattedValue?: string;
  /** Optional share of total — ONLY populate when measure is additive AND completeness.status === "complete"! Never for averages/rates/partial data (Rule 9)! */
  share?: string;
  /** Optional period-over-period delta for ordered time-series points. */
  change?: string;
  anchor: ChartContextMenuAnchor;
  trigger: "contextmenu" | "keyboard" | "button";
}

export interface ChartReferenceLine {
  id?: string;
  value: number;
  label: string;
  /** Optional visual mute state when scope differs (never auto-rescale a goal!). */
  muted?: boolean;
}

export interface BuildMarkContextMenuEventInput {
  model: ChartModel;
  dataset: ChartDataset;
  datum: ChartDatum;
  index: number;
  seriesKey?: string;
  anchor: ChartContextMenuAnchor;
  trigger: ChartMarkContextMenuEvent["trigger"];
}

const NON_ADDITIVE_WARNING_CODES: ReadonlySet<string> = new Set([
  "unresolved-percent-scale",
  "percent-scale-missing",
  "conflicting-field-metadata",
]);

function isMeasureAdditiveInDataset(dataset: ChartDataset, field: Field): boolean {
  if (!isAdditive(field)) return false;
  return !dataset.warnings.some(
    (w) => w.fieldId === field.id && NON_ADDITIVE_WARNING_CODES.has(w.code),
  );
}

function computeHonestShare(
  dataset: ChartDataset,
  measureField: Field | undefined,
  measureValue: number | null,
): string | undefined {
  if (
    !measureField ||
    dataset.completeness.status !== "complete" ||
    !isMeasureAdditiveInDataset(dataset, measureField) ||
    measureValue === null ||
    !Number.isFinite(measureValue) ||
    measureValue < 0
  ) {
    return undefined;
  }
  let total = 0;
  for (const row of dataset.rows) {
    const val = toPlotNumber(measureField, row[measureField.id]);
    if (val === null) continue;
    if (!Number.isFinite(val) || val < 0) return undefined;
    total += val;
  }
  if (total <= 0) return undefined;
  return `${((measureValue / total) * 100).toFixed(1)}%`;
}

function computePeriodChange(
  model: ChartModel,
  valueKey: string,
  index: number,
  currentValue: number | null,
): string | undefined {
  if (currentValue === null || !Number.isFinite(currentValue) || index <= 0) return undefined;
  for (let i = index - 1; i >= 0; i -= 1) {
    const prevDatum = model.data[i];
    if (!prevDatum) continue;
    const prevVal = prevDatum[valueKey];
    if (typeof prevVal === "number" && Number.isFinite(prevVal)) {
      if (prevVal === 0) return undefined;
      const pct = ((currentValue - prevVal) / Math.abs(prevVal)) * 100;
      const isZero = Math.abs(pct) < 0.05;
      const formattedPct = isZero ? "0.0%" : `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
      return `${formattedPct} vs ${prevDatum.category}`;
    }
  }
  return undefined;
}

/**
 * Builds a normalized `ChartMarkContextMenuEvent` for a plotted datum, applying Rule 9:
 * - `share` is only included for nonnegative additive measures on complete datasets.
 * - `change` is computed against the previous visible numeric point for ordered time series.
 */
export function buildMarkContextMenuEvent(
  input: BuildMarkContextMenuEventInput,
): ChartMarkContextMenuEvent | null {
  const { model, dataset, datum, index, seriesKey, anchor, trigger } = input;
  const selection = model.toSelection(datum, seriesKey);
  if (!selection) return null;

  const datumSeriesKey =
    seriesKey ??
    (typeof datum.key === "string"
      ? datum.key
      : typeof datum.series === "string"
        ? datum.series
        : model.series[0]?.key);
  const series = datumSeriesKey
    ? model.series.find((s) => s.key === datumSeriesKey)
    : model.series[0];

  const displayLabel =
    datum.category.length > 0
      ? datum.category
      : series?.label
        ? series.label
        : selection.value === null
          ? "Null"
          : String(selection.value);

  const isDatumValueChart =
    model.type === "donut" ||
    model.type === "funnel" ||
    model.type === "waterfall" ||
    model.type === "heatmap";
  const valueKey =
    model.type === "scatter"
      ? "y"
      : isDatumValueChart
        ? "value"
        : (seriesKey ?? series?.key ?? "s0");
  const formatKey =
    model.type === "scatter"
      ? "y"
      : isDatumValueChart
        ? (series?.key ?? "s0")
        : (seriesKey ?? series?.key ?? "s0");

  const rawValue = datum[valueKey];
  const measureValue = typeof rawValue === "number" && Number.isFinite(rawValue) ? rawValue : null;
  const measureFieldId = series?.fieldId;
  const formattedValue =
    measureValue !== null ? model.formatValue(formatKey, measureValue) : undefined;
  const measureField = measureFieldId
    ? dataset.fields.find((f) => f.id === measureFieldId)
    : undefined;

  const isComboLine =
    model.type === "combo" && Boolean(series?.key && model.combo?.lineKeys.includes(series.key));
  const isComboBar =
    model.type === "combo" && Boolean(series?.key && model.combo?.barKeys.includes(series.key));

  const allowShare =
    model.type === "bar" || model.type === "donut" || model.type === "funnel" || isComboBar;
  const share = allowShare ? computeHonestShare(dataset, measureField, measureValue) : undefined;

  const allowChange =
    model.temporal && (model.type === "line" || model.type === "area" || isComboLine);
  const change = allowChange
    ? computePeriodChange(model, valueKey, index, measureValue)
    : undefined;

  return {
    selection,
    displayLabel,
    ...(measureFieldId !== undefined ? { measureFieldId } : {}),
    ...(measureValue !== undefined ? { measureValue } : {}),
    ...(formattedValue !== undefined ? { formattedValue } : {}),
    ...(share !== undefined ? { share } : {}),
    ...(change !== undefined ? { change } : {}),
    anchor,
    trigger,
  };
}

export type ChartModelStatus = "ready" | "empty" | "invalid";

export interface ChartModel {
  status: ChartModelStatus;
  /** The validated spec, or null when invalid. */
  spec: ChartSpec | null;
  type: ChartSpec["type"] | null;
  variant: Variant;
  palette: Palette;
  issues: Issue[];
  warnings: Issue[];
  title: string;
  /** Concise deterministic description for screen readers. */
  description: string;
  data: ChartDatum[];
  series: SeriesModel[];
  config: ChartConfig;
  /** Category / x field, when the chart has one. */
  categoryField?: Field;
  /** True when the category axis is temporal (order is fixed, sort is ignored). */
  temporal: boolean;
  /** Exact value text for tooltips. */
  formatValue: (seriesKey: string, value: unknown) => string;
  /** Short axis tick text, for example "$125K". */
  formatAxis: (value: unknown) => string;
  table: TableModel;
  kpi?: KpiModel;
  combo?: ComboModel;
  funnel?: FunnelModel;
  waterfall?: WaterfallModel;
  heatmap?: HeatmapModel;
  /** Set when visible categories were limited; the table still holds every row. */
  truncation?: { shown: number; total: number };
  legend: "show" | "hide";
  showGrid: boolean;
  showLabels: boolean;
  height?: number;
  /** Map a plotted datum and series back to a normalized selection event. */
  toSelection: (datum: ChartDatum, seriesKey?: string) => ChartSelection | null;
}

export interface ChartModelOptions extends FormatOptions {}

const EMPTY_TABLE: TableModel = { columns: [], rows: [] };

/**
 * Compile a dataset and an untrusted spec into everything a block needs to render.
 * Pure and deterministic: the same inputs produce the same model.
 */
export function buildChartModel(
  dataset: ChartDataset,
  specInput: unknown,
  options: ChartModelOptions = {},
): ChartModel {
  const fields = new Map(dataset.fields.map((f) => [f.id, f]));
  const table = buildTable(dataset, options);
  const result = validateChart(dataset, specInput);
  const fallbackTitle =
    typeof (specInput as { title?: unknown })?.title === "string"
      ? String((specInput as { title: string }).title).slice(0, 200)
      : (dataset.source.resourceLabel ?? "Chart");

  if (!result.ok) {
    return {
      ...baseModel(table, fallbackTitle),
      status: "invalid",
      issues: result.issues,
      warnings: result.warnings,
      description: `This chart could not be drawn: ${result.issues[0]?.message ?? "invalid configuration"} The table shows the exact values.`,
    };
  }

  const spec = result.value;
  const p = spec.presentation ?? {};
  const palette = p.palette ?? "default";
  const common = {
    ...baseModel(table, spec.title),
    spec,
    type: spec.type,
    variant: p.variant ?? "default",
    palette,
    warnings: result.warnings,
    showGrid: p.showGrid ?? true,
    showLabels: p.showLabels ?? false,
    ...(p.height !== undefined ? { height: p.height } : {}),
  };

  if (dataset.rows.length === 0) {
    return {
      ...common,
      status: "empty",
      description: `${spec.title}: no rows were returned.`,
    };
  }

  switch (spec.type) {
    case "bar":
    case "line":
    case "area": {
      const catId = spec.type === "bar" ? spec.category : spec.x;
      const cat = fields.get(catId)!;
      const temporal = spec.type !== "bar" || isTemporal(cat) ? isTemporal(cat) : false;
      const built = buildCartesian(dataset, spec, cat, fields, palette, options, temporal);
      const legend =
        p.legend === "show"
          ? "show"
          : p.legend === "hide"
            ? "hide"
            : built.series.length > 1
              ? "show"
              : "hide";
      return {
        ...common,
        ...built,
        status: "ready",
        categoryField: cat,
        temporal,
        legend,
        description: describeCartesian(spec, cat, built, options),
      };
    }
    case "donut": {
      const cat = fields.get(spec.category)!;
      const value = fields.get(spec.value)!;
      const fmtCat = createFieldFormatter(cat, options);
      const fmtVal = createFieldFormatter(value, options);
      let rows = dataset.rows.filter(
        (r) => r[cat.id] !== null && (toPlotNumber(value, r[value.id]) ?? 0) > 0,
      );
      rows = sortRows(rows, cat, value.id, p.sort, false);
      const series: SeriesModel[] = rows.map((r, i) => ({
        key: `s${i}`,
        label: fmtCat(r[cat.id]),
        color: overrideColor(p.series, String(r[cat.id])) ?? paletteColor(palette, i),
        opacity: 1,
        fieldId: value.id,
        seriesFieldId: cat.id,
        seriesValue: r[cat.id] ?? null,
      }));
      const data: ChartDatum[] = rows.map((r, i) => ({
        category: fmtCat(r[cat.id]),
        raw: r[cat.id] ?? null,
        value: toPlotNumber(value, r[value.id]),
        fill: `var(--color-s${i})`,
        key: `s${i}`,
      }));
      const total = data.reduce((n, d) => n + ((d.value as number) ?? 0), 0);
      return {
        ...common,
        status: "ready",
        data,
        series,
        config: toConfig(series),
        categoryField: cat,
        legend: p.legend === "hide" ? "hide" : "show",
        formatValue: (_k, v) => formatValue(value, v as Scalar, options),
        formatAxis: (v) => formatValue(value, v as Scalar, { ...options, compact: true }),
        description: `Donut chart of ${value.label} by ${cat.label}. ${data.length} slices totalling ${fmtVal(total)}. ${data
          .map(
            (d) =>
              `${d.category}: ${fmtVal(d.value as number)} (${percent(d.value as number, total)})`,
          )
          .join("; ")}.`,
        toSelection: (d) => ({ fieldId: cat.id, value: d.raw }),
      };
    }
    case "scatter": {
      const x = fields.get(spec.x)!;
      const y = fields.get(spec.y)!;
      const color = spec.color ? fields.get(spec.color) : undefined;
      const groups = new Map<string, { value: Scalar; rows: ChartDataset["rows"] }>();
      for (const r of dataset.rows) {
        if (r[x.id] === null || r[y.id] === null) continue;
        const gv = color ? (r[color.id] ?? null) : null;
        const gk = JSON.stringify(gv);
        if (!groups.has(gk)) groups.set(gk, { value: gv, rows: [] });
        groups.get(gk)!.rows.push(r);
      }
      const ordered = [...groups.values()].sort((a, b) => compareScalar(a.value, b.value));
      const fmtColor = color ? createFieldFormatter(color, options) : undefined;
      const series: SeriesModel[] = ordered.map((g, i) => ({
        key: `s${i}`,
        label: fmtColor ? fmtColor(g.value) : `${y.label} vs ${x.label}`,
        color: overrideColor(p.series, String(g.value)) ?? paletteColor(palette, i),
        opacity: 1,
        fieldId: y.id,
        ...(color ? { seriesFieldId: color.id, seriesValue: g.value } : {}),
      }));
      const labelField = spec.label ? fields.get(spec.label) : undefined;
      const data: ChartDatum[] = ordered.flatMap((g, i) =>
        g.rows.map((r) => ({
          category: labelField ? formatValue(labelField, r[labelField.id], options) : "",
          raw: labelField ? (r[labelField.id] ?? null) : null,
          x: toPlotNumber(x, r[x.id]),
          y: toPlotNumber(y, r[y.id]),
          series: `s${i}`,
        })),
      );
      return {
        ...common,
        status: "ready",
        data,
        series,
        config: toConfig(series),
        legend: p.legend === "show" || (p.legend !== "hide" && series.length > 1) ? "show" : "hide",
        formatValue: (k, v) => formatValue(k === "x" ? x : y, v as Scalar, options),
        formatAxis: (v) => formatValue(y, v as Scalar, { ...options, compact: true }),
        description: `Scatter plot of ${y.label} against ${x.label}, ${data.length} points${color ? ` in ${series.length} groups by ${color.label}` : ""}.`,
        toSelection: (d, seriesKey) => {
          const resolvedKey =
            seriesKey !== undefined
              ? seriesKey
              : typeof d.series === "string"
                ? d.series
                : undefined;
          const s = resolvedKey ? series.find((item) => item.key === resolvedKey) : undefined;
          const seriesFieldId = s?.seriesFieldId;
          const seriesValue = s?.seriesValue;
          if (labelField) {
            return {
              fieldId: labelField.id,
              value: d.raw,
              ...(seriesFieldId !== undefined
                ? { seriesFieldId, seriesValue: seriesValue ?? null }
                : {}),
            };
          }
          if (seriesFieldId !== undefined) {
            return {
              fieldId: seriesFieldId,
              value: seriesValue ?? null,
            };
          }
          return null;
        },
      };
    }
    case "kpi": {
      const value = fields.get(spec.value)!;
      let kpi: KpiModel;
      if (spec.trend) {
        const x = fields.get(spec.trend.x)!;
        const ordered = [...dataset.rows]
          .filter((r) => r[x.id] !== null)
          .sort((a, b) => temporalKey(a[x.id]) - temporalKey(b[x.id]));
        const latest = [...ordered].reverse().find((r) => r[value.id] !== null);
        kpi = {
          label: value.label,
          raw: latest ? (latest[value.id] ?? null) : null,
          text: formatValue(value, latest ? latest[value.id] : null, options),
          qualifier: latest ? `Latest · ${formatValue(x, latest[x.id], options)}` : "No value",
          trend: ordered.map((r) => ({
            category: formatValue(x, r[x.id], options),
            value: toPlotNumber(value, r[value.id]),
          })),
        };
      } else {
        const raw = dataset.rows[0]?.[value.id] ?? null;
        kpi = { label: value.label, raw, text: formatValue(value, raw, options) };
      }
      const series: SeriesModel[] = [
        {
          key: "s0",
          label: value.label,
          color: paletteColor(palette, 0),
          opacity: 1,
          fieldId: value.id,
        },
      ];
      return {
        ...common,
        status: "ready",
        kpi,
        series,
        config: toConfig(series),
        data: (kpi.trend ?? []).map((t) => ({
          category: t.category,
          raw: t.category,
          s0: t.value,
        })),
        formatValue: (_k, v) => formatValue(value, v as Scalar, options),
        formatAxis: (v) => formatValue(value, v as Scalar, { ...options, compact: true }),
        description: `${value.label}: ${kpi.text}${kpi.qualifier ? ` (${kpi.qualifier})` : ""}.`,
      };
    }
    case "table": {
      const visible = new Set(spec.columns);
      const t: TableModel = {
        ...table,
        columns: table.columns.filter((c) => visible.has(c.id)),
        rows: table.rows.map((r) => ({
          key: r.key,
          cells: r.cells.filter((_, i) => visible.has(table.columns[i]!.id)),
        })),
      };
      return {
        ...common,
        status: "ready",
        table: t,
        description: `Table of ${t.rows.length} rows and ${t.columns.length} columns.`,
      };
    }
    case "combo": {
      const cat = fields.get(spec.category)!;
      const temporal = isTemporal(cat);
      const barFields = spec.barMeasures.map((m) => fields.get(m)!);
      const lineFields = spec.lineMeasures.map((m) => fields.get(m)!);
      const allMeasures = [...barFields, ...lineFields];
      const fmtCat = createFieldFormatter(cat, options);
      const series: SeriesModel[] = allMeasures.map((m, i) => ({
        key: `s${i}`,
        label: p.series?.[m.id]?.label ?? m.label,
        color: overrideColor(p.series, m.id) ?? paletteColor(palette, i),
        opacity: palette === "sequential" ? 1 - (i / Math.max(allMeasures.length, 1)) * 0.6 : 1,
        fieldId: m.id,
      }));
      const barKeys = barFields.map((_, i) => `s${i}`);
      const lineKeys = lineFields.map((_, i) => `s${barFields.length + i}`);
      const barSeries = series.slice(0, barFields.length);

      const rows = dataset.rows.filter((r) => r[cat.id] !== null);
      let data: ChartDatum[] = rows.map((r) => {
        const raw = r[cat.id] ?? null;
        const d: ChartDatum = { category: fmtCat(raw), raw };
        allMeasures.forEach((m, i) => {
          d[`s${i}`] = toPlotNumber(m, r[m.id]);
        });
        return d;
      });
      if (temporal) {
        data.sort((a, b) => temporalKey(a.raw) - temporalKey(b.raw));
      } else if (p.sort) {
        const dir = p.sort.direction === "asc" ? 1 : -1;
        data.sort((a, b) =>
          p.sort!.by === "category"
            ? compareScalar(a.raw, b.raw) * dir
            : (sumOf(a, barSeries) - sumOf(b, barSeries)) * dir || compareScalar(a.raw, b.raw),
        );
      }
      let truncation: ChartModel["truncation"];
      if (data.length > LIMITS.visibleBarCategories) {
        truncation = { shown: LIMITS.visibleBarCategories, total: data.length };
        data = data.slice(0, LIMITS.visibleBarCategories);
      }
      const fieldOf = new Map(series.map((s) => [s.key, fields.get(s.fieldId)!]));
      const firstBar = barFields[0]!;
      const firstLine = lineFields[0]!;
      const dualAxis = spec.dualAxis === true;
      const combo: ComboModel = {
        dualAxis,
        ...(spec.barAxisLabel ? { barAxisLabel: spec.barAxisLabel } : {}),
        ...(spec.lineAxisLabel ? { lineAxisLabel: spec.lineAxisLabel } : {}),
        barKeys,
        lineKeys,
        formatLineAxis: (v) => formatValue(firstLine, v as Scalar, { ...options, compact: true }),
      };
      const legend =
        p.legend === "show"
          ? "show"
          : p.legend === "hide"
            ? "hide"
            : series.length > 1
              ? "show"
              : "hide";
      const barNames = barSeries.map((s) => s.label).join(", ");
      const lineNames = series
        .slice(barFields.length)
        .map((s) => s.label)
        .join(", ");
      return {
        ...common,
        status: "ready",
        data,
        series,
        config: toConfig(series),
        categoryField: cat,
        temporal,
        legend,
        combo,
        formatValue: (key, v) => formatValue(fieldOf.get(key) ?? firstBar, v as Scalar, options),
        formatAxis: (v) => formatValue(firstBar, v as Scalar, { ...options, compact: true }),
        description: `Combo chart of ${barNames} (bars) and ${lineNames} (lines) by ${cat.label}${dualAxis ? ` on dual axes (${spec.barAxisLabel} and ${spec.lineAxisLabel})` : ""}. ${data.length} categories.${truncation ? ` Showing the first ${truncation.shown} of ${truncation.total} categories; the table lists all.` : ""}`,
        toSelection: (d) => ({ fieldId: cat.id, value: d.raw }),
        ...(truncation ? { truncation } : {}),
      };
    }
    case "funnel": {
      const stageField = fields.get(spec.stage)!;
      const valueField = fields.get(spec.value)!;
      const fmtStage = createFieldFormatter(stageField, options);
      const fmtVal = createFieldFormatter(valueField, options);
      const rows = dataset.rows.filter((r) => r[stageField.id] !== null);
      const firstValue = toPlotNumber(valueField, rows[0]?.[valueField.id]) ?? 0;

      const series: SeriesModel[] = [];
      const stages: FunnelStage[] = [];
      const data: ChartDatum[] = [];

      rows.forEach((r, i) => {
        const raw = r[stageField.id] ?? null;
        const label = fmtStage(raw);
        const val = toPlotNumber(valueField, r[valueField.id]) ?? 0;
        const prevVal =
          i > 0 ? (toPlotNumber(valueField, rows[i - 1]?.[valueField.id]) ?? 0) : null;
        const pctOfFirst = firstValue > 0 ? (val / firstValue) * 100 : 0;
        const pctOfPrev =
          i === 0 ? null : prevVal !== null && prevVal > 0 ? (val / prevVal) * 100 : 0;
        const key = `s${i}`;
        const color = overrideColor(p.series, String(raw)) ?? paletteColor(palette, i);
        const fill = `var(--color-${key})`;
        const text = fmtVal(r[valueField.id]);
        series.push({
          key,
          label,
          color,
          opacity: 1,
          fieldId: valueField.id,
          seriesFieldId: stageField.id,
          seriesValue: raw,
        });
        stages.push({ key, stage: label, raw, value: val, text, pctOfFirst, pctOfPrev, fill });
        data.push({
          category: label,
          raw,
          value: val,
          pctOfFirst,
          pctOfPrev,
          fill,
          key,
        });
      });

      const funnel: FunnelModel = {
        stages,
        showConversion: spec.showConversion !== false,
      };
      return {
        ...common,
        status: "ready",
        data,
        series,
        config: toConfig(series),
        categoryField: stageField,
        legend: p.legend === "show" ? "show" : "hide",
        funnel,
        formatValue: (_k, v) => formatValue(valueField, v as Scalar, options),
        formatAxis: (v) => formatValue(valueField, v as Scalar, { ...options, compact: true }),
        description: `Funnel chart of ${valueField.label} across ${stages.length} stages by ${stageField.label}. ${stages.map((s) => `${s.stage}: ${s.text} (${s.pctOfFirst.toFixed(1)}% of start)`).join("; ")}.`,
        toSelection: (d) => ({ fieldId: stageField.id, value: d.raw }),
      };
    }
    case "waterfall": {
      const cat = fields.get(spec.category)!;
      const valueField = fields.get(spec.value)!;
      const roleField = spec.roleField ? fields.get(spec.roleField) : undefined;
      const fmtCat = createFieldFormatter(cat, options);
      const fmtVal = createFieldFormatter(valueField, options);
      const rows = dataset.rows.filter((r) => r[cat.id] !== null);

      const usedKeys = new Set<string>();
      const steps: WaterfallStep[] = [];
      const data: ChartDatum[] = [];
      let running = 0;

      for (const r of rows) {
        const raw = r[cat.id] ?? null;
        const category = fmtCat(raw);
        const val = toPlotNumber(valueField, r[valueField.id]) ?? 0;
        const role: WaterfallStepRole = roleField
          ? (r[roleField.id] as WaterfallStepRole)
          : "delta";
        let start: number;
        let end: number;
        let key: string;
        if (role === "start") {
          start = 0;
          end = val;
          running = val;
          key = "s2";
        } else if (role === "subtotal" || role === "total") {
          start = 0;
          end = val;
          key = "s2";
        } else {
          start = running;
          end = running + val;
          running = end;
          key = val >= 0 ? "s0" : "s1";
        }
        usedKeys.add(key);
        const range: [number, number] = [Math.min(start, end), Math.max(start, end)];
        const fill = `var(--color-${key})`;
        const text = fmtVal(r[valueField.id]);
        steps.push({ key, category, raw, role, value: val, start, end, range, text, fill });
        data.push({
          category,
          raw,
          value: val,
          start,
          end,
          range,
          stepRole: role,
          key,
          fill,
        });
      }

      const roleSeriesDefs: { key: string; label: string; color: string }[] = [
        { key: "s0", label: "Increase", color: paletteColor(palette, 0) },
        { key: "s1", label: "Decrease", color: paletteColor(palette, 1) },
        { key: "s2", label: "Total", color: paletteColor(palette, 2) },
      ];
      const series: SeriesModel[] = roleSeriesDefs
        .filter((d) => usedKeys.has(d.key))
        .map((d) => ({
          key: d.key,
          label: d.label,
          color: d.color,
          opacity: 1,
          fieldId: valueField.id,
        }));
      const waterfall: WaterfallModel = { steps };
      const legend =
        p.legend === "show"
          ? "show"
          : p.legend === "hide"
            ? "hide"
            : series.length > 1
              ? "show"
              : "hide";
      return {
        ...common,
        status: "ready",
        data,
        series,
        config: toConfig(series),
        categoryField: cat,
        legend,
        waterfall,
        formatValue: (_k, v) => formatValue(valueField, v as Scalar, options),
        formatAxis: (v) => formatValue(valueField, v as Scalar, { ...options, compact: true }),
        description: `Waterfall chart of ${valueField.label} by ${cat.label}. ${steps.length} steps: ${steps.map((s) => `${s.category} (${s.role}: ${s.text})`).join("; ")}.`,
        toSelection: (d) => ({ fieldId: cat.id, value: d.raw }),
      };
    }
    case "heatmap": {
      const xField = fields.get(spec.x)!;
      const yField = fields.get(spec.y)!;
      const valueField = fields.get(spec.value)!;
      const scale = spec.scale ?? "sequential";
      const fmtX = createFieldFormatter(xField, options);
      const fmtY = createFieldFormatter(yField, options);
      const fmtVal = createFieldFormatter(valueField, options);

      const xRaw: Scalar[] = [];
      const xSeen = new Set<string>();
      const yRaw: Scalar[] = [];
      const ySeen = new Set<string>();
      const cellLookup = new Map<string, { rawVal: Scalar; num: number | null }>();

      for (const r of dataset.rows) {
        const xv = r[xField.id];
        const yv = r[yField.id];
        if (xv === null || xv === undefined || yv === null || yv === undefined) continue;
        const xk = JSON.stringify(xv);
        if (!xSeen.has(xk)) {
          xSeen.add(xk);
          xRaw.push(xv);
        }
        const yk = JSON.stringify(yv);
        if (!ySeen.has(yk)) {
          ySeen.add(yk);
          yRaw.push(yv);
        }
        cellLookup.set(JSON.stringify([xv, yv]), {
          rawVal: r[valueField.id] ?? null,
          num: toPlotNumber(valueField, r[valueField.id]),
        });
      }

      if (isTemporal(xField)) xRaw.sort((a, b) => temporalKey(a) - temporalKey(b));
      if (isTemporal(yField)) yRaw.sort((a, b) => temporalKey(a) - temporalKey(b));

      const xLabels = xRaw.map((v) => fmtX(v));
      const yLabels = yRaw.map((v) => fmtY(v));

      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      for (const entry of cellLookup.values()) {
        if (entry.num !== null) {
          if (entry.num < min) min = entry.num;
          if (entry.num > max) max = entry.num;
        }
      }
      if (!Number.isFinite(min)) min = 0;
      if (!Number.isFinite(max)) max = 0;
      const absMax = Math.max(Math.abs(min), Math.abs(max));

      const cells: HeatmapCell[] = [];
      const data: ChartDatum[] = [];
      for (let yi = 0; yi < yRaw.length; yi++) {
        for (let xi = 0; xi < xRaw.length; xi++) {
          const xv = xRaw[xi]!;
          const yv = yRaw[yi]!;
          const entry = cellLookup.get(JSON.stringify([xv, yv]));
          const val = entry?.num ?? null;
          let intensity = 0;
          if (val !== null) {
            if (scale === "diverging") {
              intensity = absMax === 0 ? 0 : Math.max(-1, Math.min(1, val / absMax));
            } else {
              intensity =
                max === min
                  ? val === 0
                    ? 0
                    : 1
                  : Math.max(0, Math.min(1, (val - min) / (max - min)));
            }
          }
          const text = entry ? fmtVal(entry.rawVal) : "—";
          const cell: HeatmapCell = {
            xIndex: xi,
            yIndex: yi,
            xLabel: xLabels[xi]!,
            yLabel: yLabels[yi]!,
            xRaw: xv,
            yRaw: yv,
            value: val,
            text,
            intensity,
          };
          cells.push(cell);
          data.push({
            category: `${cell.yLabel} · ${cell.xLabel}`,
            raw: xv,
            xRaw: xv,
            yRaw: yv,
            xLabel: cell.xLabel,
            yLabel: cell.yLabel,
            value: val,
            intensity,
          });
        }
      }

      const series: SeriesModel[] =
        scale === "diverging"
          ? [
              {
                key: "s0",
                label: "Positive",
                color: paletteColor(palette, 0),
                opacity: 1,
                fieldId: valueField.id,
              },
              {
                key: "s1",
                label: "Negative",
                color: paletteColor(palette, 1),
                opacity: 1,
                fieldId: valueField.id,
              },
            ]
          : [
              {
                key: "s0",
                label: valueField.label,
                color: paletteColor(palette, 0),
                opacity: 1,
                fieldId: valueField.id,
              },
            ];

      const heatmap: HeatmapModel = {
        xLabels,
        yLabels,
        xRaw,
        yRaw,
        scale,
        min,
        max,
        cells,
      };
      return {
        ...common,
        status: "ready",
        data,
        series,
        config: toConfig(series),
        categoryField: xField,
        legend: p.legend === "hide" ? "hide" : "show",
        heatmap,
        formatValue: (_k, v) => formatValue(valueField, v as Scalar, options),
        formatAxis: (v) => formatValue(valueField, v as Scalar, { ...options, compact: true }),
        description: `Heatmap of ${valueField.label} by ${xField.label} (${xLabels.length}) and ${yField.label} (${yLabels.length}), ${scale} scale from ${fmtVal(min)} to ${fmtVal(max)}.`,
        toSelection: (d) => ({
          fieldId: xField.id,
          value: (d.xRaw as Scalar) ?? d.raw,
          seriesFieldId: yField.id,
          seriesValue: (d.yRaw as Scalar) ?? null,
        }),
      };
    }
  }
}

function baseModel(table: TableModel, title: string): ChartModel {
  return {
    status: "invalid",
    spec: null,
    type: null,
    variant: "default",
    palette: "default",
    issues: [],
    warnings: [],
    title,
    description: "",
    data: [],
    series: [],
    config: {},
    temporal: false,
    formatValue: (_k, v) => (v === null || v === undefined ? "—" : String(v)),
    formatAxis: (v) => (v === null || v === undefined ? "" : String(v)),
    table: table ?? EMPTY_TABLE,
    legend: "hide",
    showGrid: true,
    showLabels: false,
    toSelection: () => null,
  };
}

function partialSummary(
  { returnedRows, totalRows }: ChartDataset["completeness"],
  locale = DEFAULT_LOCALE,
): string {
  const count = new Intl.NumberFormat(locale);
  const total = totalRows === undefined ? "" : ` of ${count.format(totalRows)}`;
  const unit = (totalRows ?? returnedRows) === 1 ? "row" : "rows";
  return `Partial: ${count.format(returnedRows)}${total} ${unit}`;
}

function buildTable(dataset: ChartDataset, options: FormatOptions): TableModel {
  const columns: TableColumn[] = dataset.fields.map((f) => ({
    id: f.id,
    label: f.label,
    align: f.type === "number" || f.type === "decimal" ? "right" : "left",
  }));
  const fmts = dataset.fields.map((f) => createFieldFormatter(f, options));
  return {
    ...(dataset.completeness.status === "partial"
      ? { partialSummary: partialSummary(dataset.completeness, options.locale) }
      : {}),
    columns,
    rows: dataset.rows.map((r, i) => ({
      key: String(i),
      cells: dataset.fields.map((f, j) => ({ text: fmts[j]!(r[f.id]), raw: r[f.id] ?? null })),
    })),
  };
}

type Cartesian = Pick<
  ChartModel,
  "data" | "series" | "config" | "formatValue" | "formatAxis" | "toSelection" | "truncation"
>;

function buildCartesian(
  dataset: ChartDataset,
  spec: Extract<ChartSpec, { type: "bar" | "line" | "area" }>,
  cat: Field,
  fields: Map<string, Field>,
  palette: Palette,
  options: FormatOptions,
  temporal: boolean,
): Cartesian {
  const p = spec.presentation ?? {};
  const fmtCat = createFieldFormatter(cat, options);
  const seriesField = spec.series ? fields.get(spec.series) : undefined;
  const measureFields = spec.measures.map((m) => fields.get(m)!);
  let rows = dataset.rows.filter((r) => r[cat.id] !== null);

  // Series definitions: one per measure, or one per distinct value of the series field.
  let series: SeriesModel[];
  if (seriesField) {
    const m = measureFields[0]!;
    const values = [...new Set(rows.map((r) => r[seriesField.id] ?? null))]
      .filter((v) => v !== null)
      .sort(compareScalar);
    const fmtS = createFieldFormatter(seriesField, options);
    series = values.map((v, i) => ({
      key: `s${i}`,
      label: p.series?.[String(v)]?.label ?? fmtS(v),
      color: overrideColor(p.series, String(v)) ?? paletteColor(palette, i),
      opacity: palette === "sequential" ? 1 - (i / Math.max(values.length, 1)) * 0.6 : 1,
      fieldId: m.id,
      seriesFieldId: seriesField.id,
      seriesValue: v,
    }));
  } else {
    series = measureFields.map((m, i) => ({
      key: `s${i}`,
      label: p.series?.[m.id]?.label ?? m.label,
      color: overrideColor(p.series, m.id) ?? paletteColor(palette, i),
      opacity: palette === "sequential" ? 1 - (i / Math.max(measureFields.length, 1)) * 0.6 : 1,
      fieldId: m.id,
    }));
  }

  // Pivot rows into one datum per category value.
  const byCat = new Map<string, ChartDatum>();
  const order: string[] = [];
  for (const r of rows) {
    const raw = r[cat.id] ?? null;
    const k = JSON.stringify(raw);
    let d = byCat.get(k);
    if (!d) {
      d = { category: fmtCat(raw), raw };
      for (const s of series) d[s.key] = null;
      byCat.set(k, d);
      order.push(k);
    }
    if (seriesField) {
      const s = series.find((x) => x.seriesValue === (r[seriesField.id] ?? null));
      if (s) d[s.key] = toPlotNumber(measureFields[0]!, r[measureFields[0]!.id]);
    } else {
      measureFields.forEach((m, i) => {
        d![`s${i}`] = toPlotNumber(m, r[m.id]);
      });
    }
  }
  let data = order.map((k) => byCat.get(k)!);
  if (temporal) {
    data.sort((a, b) => temporalKey(a.raw) - temporalKey(b.raw));
  } else if (p.sort) {
    const dir = p.sort.direction === "asc" ? 1 : -1;
    data.sort((a, b) =>
      p.sort!.by === "category"
        ? compareScalar(a.raw, b.raw) * dir
        : (sumOf(a, series) - sumOf(b, series)) * dir || compareScalar(a.raw, b.raw),
    );
  }
  rows = [];
  let truncation: ChartModel["truncation"];
  if (spec.type === "bar" && data.length > LIMITS.visibleBarCategories) {
    truncation = { shown: LIMITS.visibleBarCategories, total: data.length };
    data = data.slice(0, LIMITS.visibleBarCategories);
  }

  const fieldOf = new Map(series.map((s) => [s.key, fields.get(s.fieldId)!]));
  const first = measureFields[0]!;
  return {
    data,
    series,
    config: toConfig(series),
    formatValue: (key, v) => formatValue(fieldOf.get(key) ?? first, v as Scalar, options),
    formatAxis: (v) => formatValue(first, v as Scalar, { ...options, compact: true }),
    toSelection: (d, key) => {
      const s = key ? series.find((x) => x.key === key) : undefined;
      return {
        fieldId: cat.id,
        value: d.raw,
        ...(s?.seriesFieldId
          ? { seriesFieldId: s.seriesFieldId, seriesValue: s.seriesValue ?? null }
          : {}),
      };
    },
    ...(truncation ? { truncation } : {}),
  };
}

function describeCartesian(
  spec: Extract<ChartSpec, { type: "bar" | "line" | "area" }>,
  cat: Field,
  built: Cartesian,
  options: FormatOptions,
): string {
  const kind =
    spec.type === "bar"
      ? spec.stacking === "normal"
        ? "Stacked bar chart"
        : "Bar chart"
      : spec.type === "line"
        ? "Line chart"
        : "Area chart";
  const names = built.series.map((s) => s.label).join(", ");
  const parts = [
    `${kind} of ${names} by ${cat.label}.`,
    `${built.data.length} ${spec.type === "bar" ? "categories" : "points"}.`,
  ];
  if (built.series.length === 1) {
    const s = built.series[0]!;
    const points = built.data.filter((d) => typeof d[s.key] === "number");
    if (points.length > 0) {
      const max = points.reduce((a, b) => ((b[s.key] as number) > (a[s.key] as number) ? b : a));
      const min = points.reduce((a, b) => ((b[s.key] as number) < (a[s.key] as number) ? b : a));
      parts.push(`Highest: ${max.category} (${built.formatValue(s.key, max[s.key])}).`);
      parts.push(`Lowest: ${min.category} (${built.formatValue(s.key, min[s.key])}).`);
      if (spec.type !== "bar") {
        const firstP = points[0]!;
        const lastP = points.at(-1)!;
        parts.push(
          `From ${built.formatValue(s.key, firstP[s.key])} in ${firstP.category} to ${built.formatValue(s.key, lastP[s.key])} in ${lastP.category}.`,
        );
      }
    }
  } else {
    parts.push(`${built.series.length} series.`);
  }
  if (built.truncation)
    parts.push(
      `Showing the first ${built.truncation.shown} of ${built.truncation.total} categories; the table lists all.`,
    );
  void options;
  return parts.join(" ");
}

function toConfig(series: SeriesModel[]): ChartConfig {
  return Object.fromEntries(series.map((s) => [s.key, { label: s.label, color: s.color }]));
}

function overrideColor(
  series: Record<string, { color?: string | undefined }> | undefined,
  key: string,
) {
  const token = series?.[key]?.color;
  return token ? tokenColor(token as `chart-${number}` as never) : undefined;
}

function sumOf(d: ChartDatum, series: SeriesModel[]) {
  return series.reduce((n, s) => n + (typeof d[s.key] === "number" ? (d[s.key] as number) : 0), 0);
}

function sortRows(
  rows: ChartDataset["rows"],
  cat: Field,
  valueId: string,
  sort: { by: string; direction: string } | undefined,
  _t: boolean,
) {
  if (!sort) return rows;
  const dir = sort.direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) =>
    sort.by === "category"
      ? compareScalar(a[cat.id] ?? null, b[cat.id] ?? null) * dir
      : (Number(a[valueId] ?? 0) - Number(b[valueId] ?? 0)) * dir,
  );
}

export function compareScalar(a: Scalar | undefined, b: Scalar | undefined): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function percent(v: number, total: number) {
  return total > 0 ? `${((v / total) * 100).toFixed(1)}%` : "—";
}
