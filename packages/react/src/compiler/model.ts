import {
  type ChartDataset,
  type ChartSpec,
  createFieldFormatter,
  type Field,
  type FormatOptions,
  formatValue,
  type Issue,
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
  number | string | null | Scalar
>;

export interface TableColumn {
  id: string;
  label: string;
  align: "left" | "right";
}
export interface TableModel {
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

export interface ChartSelection {
  fieldId: string;
  value: Scalar;
  seriesFieldId?: string;
  seriesValue?: Scalar;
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
        toSelection: (d) => (labelField ? { fieldId: labelField.id, value: d.raw } : null),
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

function buildTable(dataset: ChartDataset, options: FormatOptions): TableModel {
  const columns: TableColumn[] = dataset.fields.map((f) => ({
    id: f.id,
    label: f.label,
    align: f.type === "number" || f.type === "decimal" ? "right" : "left",
  }));
  const fmts = dataset.fields.map((f) => createFieldFormatter(f, options));
  return {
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
