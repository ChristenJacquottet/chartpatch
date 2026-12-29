import {
  canBeDimension,
  canBeMeasure,
  fieldMap,
  isAdditiveInDataset,
  isTemporal,
  temporalKey,
  toPlotNumber,
} from "../fields.js";
import { type FormatOptions, formatValue } from "../formatting/format.js";
import type { ChartDataset, ChartRow, Field } from "../schemas/dataset.js";
import type {
  ChartInsights,
  InsightKind,
  ModelInsightDescriptor,
  SummarizeInsightsOptions,
  UiInsight,
} from "../schemas/insights.js";
import type { ChartSpec } from "../schemas/spec.js";
import { formatCount, resolveLocale } from "./format.js";
import {
  analyzeExtremes,
  analyzeFunnel,
  analyzeOutliers,
  analyzeShare,
  analyzeTrend,
  analyzeWaterfall,
  type InsightBatch,
  type LabeledPoint,
  type TemporalPoint,
} from "./stats.js";

export { detectAnomalies } from "./anomalies.js";
export { explainChange } from "./explain-change.js";

const DEFAULT_MAX_INSIGHTS = 5;
const DEFAULT_CONCENTRATION_THRESHOLD = 0.5;
const DEFAULT_OUTLIER_Z_THRESHOLD = 2.0;

const WATERFALL_EXCLUDED_ROLES = new Set(["start", "subtotal", "total"]);

const KIND_PRIORITY: Record<InsightKind, number> = {
  completeness: 0,
  nulls: 1,
  conversion: 2,
  variance: 2,
  trend: 2,
  concentration: 3,
  outlier: 4,
  leader: 5,
  share: 6,
  trailer: 7,
};

/**
 * Compute deterministic browser-only takeaways (`uiInsights`) and strictly row-free structural
 * tags (`modelDescriptors`) for a validated dataset and chart spec.
 */
export function summarizeInsights(
  dataset: ChartDataset,
  spec: ChartSpec,
  options: SummarizeInsightsOptions = {},
): ChartInsights {
  const maxInsights = Math.max(0, Math.floor(options.maxInsights ?? DEFAULT_MAX_INSIGHTS));
  const concentrationThreshold = options.concentrationThreshold ?? DEFAULT_CONCENTRATION_THRESHOLD;
  const outlierZThreshold = options.outlierZThreshold ?? DEFAULT_OUTLIER_Z_THRESHOLD;
  const formatOpts: FormatOptions = {
    ...(options.locale !== undefined ? { locale: options.locale } : {}),
    ...(options.timeZone !== undefined ? { timeZone: options.timeZone } : {}),
    ...(options.compact !== undefined ? { compact: options.compact } : {}),
  };
  const locale = resolveLocale(formatOpts);

  const insights: UiInsight[] = [];
  const descriptors = new Set<ModelInsightDescriptor>();

  const pushBatch = (batch: InsightBatch) => {
    insights.push(...batch.insights);
    for (const d of batch.descriptors) descriptors.add(d);
  };

  // Completeness disclosure applies even when rows are empty.
  pushBatch(analyzeCompleteness(dataset, locale));

  if (dataset.rows.length === 0) {
    descriptors.add("empty-dataset");
    return {
      schemaVersion: "1",
      datasetId: dataset.id,
      specId: spec.id,
      uiInsights: sortAndCap(insights, maxInsights),
      modelDescriptors: [...descriptors].sort(),
    };
  }

  const fields = fieldMap(dataset);
  const plotted = collectPlottedFields(fields, spec);

  // Null disclosure across all plotted fields (dimensions and measures).
  pushBatch(analyzeNulls(dataset.rows, plotted.all, locale));

  // Negative value tag across all plotted measures.
  if (hasNegativeValue(dataset.rows, plotted.measures)) {
    descriptors.add("has-negative-values");
  }

  switch (spec.type) {
    case "bar": {
      const cat = fields.get(spec.category);
      const series = spec.series ? fields.get(spec.series) : undefined;
      const measure = fields.get(spec.measures[0] ?? "");
      if (cat && measure) {
        const extracted = extractCategoricalPoints(dataset.rows, cat, measure, formatOpts, series);
        pushBatch(analyzeExtremes(extracted.points, measure, formatOpts));
        if (canComputeShare(dataset, measure, extracted.hasAnyNull)) {
          pushBatch(analyzeShare(extracted.points, measure, formatOpts, concentrationThreshold));
        }
        pushBatch(analyzeOutliers(extracted.points, measure, formatOpts, outlierZThreshold));
      }
      break;
    }

    case "donut": {
      const cat = fields.get(spec.category);
      const measure = fields.get(spec.value);
      if (cat && measure) {
        const extracted = extractCategoricalPoints(dataset.rows, cat, measure, formatOpts);
        pushBatch(analyzeExtremes(extracted.points, measure, formatOpts));
        if (canComputeShare(dataset, measure, extracted.hasAnyNull)) {
          pushBatch(analyzeShare(extracted.points, measure, formatOpts, concentrationThreshold));
        }
        pushBatch(analyzeOutliers(extracted.points, measure, formatOpts, outlierZThreshold));
      }
      break;
    }

    case "line":
    case "area": {
      const xField = fields.get(spec.x);
      const series = spec.series ? fields.get(spec.series) : undefined;
      const measure = fields.get(spec.measures[0] ?? "");
      if (xField && measure) {
        if (isTemporal(xField)) {
          if (series) {
            const primary = extractPrimarySeriesTemporalPoints(
              dataset.rows,
              xField,
              series,
              measure,
              formatOpts,
            );
            if (primary) {
              pushBatch(analyzeTrend(primary.points, measure, formatOpts, primary.seriesLabel));
            }
            const allPoints = extractCategoricalPoints(
              dataset.rows,
              xField,
              measure,
              formatOpts,
              series,
            ).points;
            pushBatch(analyzeExtremes(allPoints, measure, formatOpts));
            pushBatch(analyzeOutliers(allPoints, measure, formatOpts, outlierZThreshold));
          } else {
            const temporalPoints = extractTemporalPoints(dataset.rows, xField, measure, formatOpts);
            pushBatch(analyzeTrend(temporalPoints, measure, formatOpts));
            pushBatch(analyzeExtremes(temporalPoints, measure, formatOpts));
            pushBatch(analyzeOutliers(temporalPoints, measure, formatOpts, outlierZThreshold));
          }
        } else {
          const extracted = extractCategoricalPoints(
            dataset.rows,
            xField,
            measure,
            formatOpts,
            series,
          );
          pushBatch(analyzeExtremes(extracted.points, measure, formatOpts));
          pushBatch(analyzeOutliers(extracted.points, measure, formatOpts, outlierZThreshold));
        }
      }
      break;
    }

    case "kpi": {
      if (spec.trend) {
        const xField = fields.get(spec.trend.x);
        const measure = fields.get(spec.trend.value);
        if (xField && measure && isTemporal(xField)) {
          const temporalPoints = extractTemporalPoints(dataset.rows, xField, measure, formatOpts);
          pushBatch(analyzeTrend(temporalPoints, measure, formatOpts));
          pushBatch(analyzeExtremes(temporalPoints, measure, formatOpts));
          pushBatch(analyzeOutliers(temporalPoints, measure, formatOpts, outlierZThreshold));
        }
      }
      break;
    }

    case "combo": {
      const cat = fields.get(spec.category);
      const measure = fields.get(spec.barMeasures[0] ?? spec.lineMeasures[0] ?? "");
      if (cat && measure) {
        if (isTemporal(cat)) {
          const temporalPoints = extractTemporalPoints(dataset.rows, cat, measure, formatOpts);
          pushBatch(analyzeTrend(temporalPoints, measure, formatOpts));
          pushBatch(analyzeExtremes(temporalPoints, measure, formatOpts));
          pushBatch(analyzeOutliers(temporalPoints, measure, formatOpts, outlierZThreshold));
        } else {
          const extracted = extractCategoricalPoints(dataset.rows, cat, measure, formatOpts);
          pushBatch(analyzeExtremes(extracted.points, measure, formatOpts));
          if (canComputeShare(dataset, measure, extracted.hasAnyNull)) {
            pushBatch(analyzeShare(extracted.points, measure, formatOpts, concentrationThreshold));
          }
          pushBatch(analyzeOutliers(extracted.points, measure, formatOpts, outlierZThreshold));
        }
      }
      break;
    }

    case "funnel": {
      const stage = fields.get(spec.stage);
      const measure = fields.get(spec.value);
      if (stage && measure) {
        const extracted = extractCategoricalPoints(dataset.rows, stage, measure, formatOpts);
        pushBatch(analyzeFunnel(extracted.points, measure, formatOpts));
        pushBatch(analyzeExtremes(extracted.points, measure, formatOpts));
        pushBatch(analyzeOutliers(extracted.points, measure, formatOpts, outlierZThreshold));
      }
      break;
    }

    case "waterfall": {
      const cat = fields.get(spec.category);
      const measure = fields.get(spec.value);
      const roleField = spec.roleField ? fields.get(spec.roleField) : undefined;
      if (cat && measure) {
        const deltaPoints = extractWaterfallDeltaPoints(
          dataset.rows,
          cat,
          measure,
          formatOpts,
          roleField,
        );
        pushBatch(analyzeWaterfall(deltaPoints, measure, formatOpts));
        pushBatch(analyzeExtremes(deltaPoints, measure, formatOpts));
        pushBatch(analyzeOutliers(deltaPoints, measure, formatOpts, outlierZThreshold));
      }
      break;
    }

    case "heatmap": {
      const xField = fields.get(spec.x);
      const yField = fields.get(spec.y);
      const measure = fields.get(spec.value);
      if (xField && yField && measure) {
        const extracted = extractCategoricalPoints(
          dataset.rows,
          xField,
          measure,
          formatOpts,
          yField,
        );
        pushBatch(analyzeExtremes(extracted.points, measure, formatOpts));
        if (canComputeShare(dataset, measure, extracted.hasAnyNull)) {
          pushBatch(analyzeShare(extracted.points, measure, formatOpts, concentrationThreshold));
        }
        pushBatch(analyzeOutliers(extracted.points, measure, formatOpts, outlierZThreshold));
      }
      break;
    }

    case "scatter": {
      const xField = fields.get(spec.x);
      const yField = fields.get(spec.y);
      const labelField = spec.label ? fields.get(spec.label) : undefined;
      const colorField = spec.color ? fields.get(spec.color) : undefined;
      if (xField && yField) {
        const points = extractScatterPoints(
          dataset.rows,
          xField,
          yField,
          formatOpts,
          labelField ?? colorField,
        );
        pushBatch(analyzeExtremes(points, yField, formatOpts));
        pushBatch(analyzeOutliers(points, yField, formatOpts, outlierZThreshold));
      }
      break;
    }

    case "table": {
      const cols = spec.columns
        .map((id) => fields.get(id))
        .filter((f): f is Field => f !== undefined);
      const measure = cols.find((f) => canBeMeasure(f));
      const dim = cols.find((f) => canBeDimension(f));
      if (measure) {
        const extracted = dim
          ? extractCategoricalPoints(dataset.rows, dim, measure, formatOpts)
          : extractIndexedPoints(dataset.rows, measure);
        pushBatch(analyzeExtremes(extracted.points, measure, formatOpts));
        if (canComputeShare(dataset, measure, extracted.hasAnyNull)) {
          pushBatch(analyzeShare(extracted.points, measure, formatOpts, concentrationThreshold));
        }
        pushBatch(analyzeOutliers(extracted.points, measure, formatOpts, outlierZThreshold));
      }
      break;
    }

    default: {
      const _exhaustive: never = spec;
      void _exhaustive;
      break;
    }
  }

  return {
    schemaVersion: "1",
    datasetId: dataset.id,
    specId: spec.id,
    uiInsights: sortAndCap(insights, maxInsights),
    modelDescriptors: [...descriptors].sort(),
  };
}

function sortAndCap(insights: readonly UiInsight[], maxInsights: number): UiInsight[] {
  if (maxInsights <= 0) return [];
  return [...insights]
    .sort((a, b) => KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind])
    .slice(0, maxInsights);
}

function canComputeShare(dataset: ChartDataset, measure: Field, hasAnyNull: boolean): boolean {
  if (
    dataset.completeness.status !== "complete" ||
    !isAdditiveInDataset(dataset, measure) ||
    hasAnyNull
  ) {
    return false;
  }
  return true;
}

function analyzeCompleteness(dataset: ChartDataset, locale: string): InsightBatch {
  const { status, returnedRows, totalRows, reason } = dataset.completeness;
  if (status === "partial") {
    const returnedText = formatCount(returnedRows, locale);
    const value =
      totalRows !== undefined
        ? `${returnedText} / ${formatCount(totalRows, locale)}`
        : `${returnedText} rows`;
    const scope =
      totalRows !== undefined
        ? `Showing ${returnedText} of ${formatCount(totalRows, locale)} rows`
        : `Showing ${returnedText} rows`;
    const reasonSuffix = reason ? ` (${reason})` : "";
    return {
      insights: [
        {
          id: "completeness",
          kind: "completeness",
          severity: "caution",
          label: "Partial data",
          value,
          detail: `${scope}${reasonSuffix}; shares and full totals cannot be inferred from partial results.`,
        },
      ],
      descriptors: ["partial-completeness"],
    };
  }
  if (status === "unknown") {
    return {
      insights: [
        {
          id: "completeness",
          kind: "completeness",
          severity: "caution",
          label: "Completeness",
          value: "Unknown",
          detail: "Result completeness is unknown; full totals and shares are withheld.",
        },
      ],
      descriptors: ["unknown-completeness"],
    };
  }
  return { insights: [], descriptors: [] };
}

function analyzeNulls(
  rows: readonly ChartRow[],
  fields: readonly Field[],
  locale: string,
): InsightBatch {
  let totalNulls = 0;
  const affected: Field[] = [];

  for (const field of fields) {
    let fieldNulls = 0;
    for (const row of rows) {
      const v = row[field.id];
      if (v === null || v === undefined) fieldNulls++;
    }
    if (fieldNulls > 0) {
      totalNulls += fieldNulls;
      affected.push(field);
    }
  }

  if (totalNulls === 0) return { insights: [], descriptors: [] };

  const countText = formatCount(totalNulls, locale);
  const fieldNames = affected.map((f) => f.label).join(", ");
  const noun = totalNulls === 1 ? "missing value" : "missing values";

  return {
    insights: [
      {
        id: "nulls",
        kind: "nulls",
        severity: "caution",
        label: "Missing values",
        value: `${countText} missing`,
        detail: `${countText} ${noun} in ${fieldNames}; missing points are not interpolated.`,
        ...(affected.length === 1 ? { fieldId: affected[0]!.id } : {}),
      },
    ],
    descriptors: ["has-nulls"],
  };
}

function hasNegativeValue(rows: readonly ChartRow[], measures: readonly Field[]): boolean {
  for (const field of measures) {
    for (const row of rows) {
      const n = toPlotNumber(field, row[field.id]);
      if (n !== null && Number.isFinite(n) && n < 0) return true;
    }
  }
  return false;
}

function collectPlottedFields(
  fields: Map<string, Field>,
  spec: ChartSpec,
): { all: Field[]; measures: Field[] } {
  const allIds: string[] = [];
  const measureIds: string[] = [];

  const addAll = (id: string | undefined) => {
    if (id && !allIds.includes(id)) allIds.push(id);
  };
  const addMeasure = (id: string | undefined) => {
    if (id && !measureIds.includes(id)) measureIds.push(id);
    addAll(id);
  };

  switch (spec.type) {
    case "bar":
      addAll(spec.category);
      addAll(spec.series);
      for (const m of spec.measures) addMeasure(m);
      break;
    case "line":
    case "area":
      addAll(spec.x);
      addAll(spec.series);
      for (const m of spec.measures) addMeasure(m);
      break;
    case "donut":
      addAll(spec.category);
      addMeasure(spec.value);
      break;
    case "scatter":
      addMeasure(spec.x);
      addMeasure(spec.y);
      addAll(spec.color);
      addAll(spec.label);
      break;
    case "kpi":
      addMeasure(spec.value);
      if (spec.trend) {
        addAll(spec.trend.x);
        addMeasure(spec.trend.value);
      }
      break;
    case "table":
      for (const col of spec.columns) {
        const f = fields.get(col);
        if (f && canBeMeasure(f)) addMeasure(col);
        else addAll(col);
      }
      break;
    case "combo":
      addAll(spec.category);
      for (const m of spec.barMeasures) addMeasure(m);
      for (const m of spec.lineMeasures) addMeasure(m);
      break;
    case "funnel":
      addAll(spec.stage);
      addMeasure(spec.value);
      break;
    case "waterfall":
      addAll(spec.category);
      addAll(spec.roleField);
      addMeasure(spec.value);
      break;
    case "heatmap":
      addAll(spec.x);
      addAll(spec.y);
      addMeasure(spec.value);
      break;
    default: {
      const _exhaustive: never = spec;
      void _exhaustive;
      break;
    }
  }

  return {
    all: allIds.map((id) => fields.get(id)).filter((f): f is Field => f !== undefined),
    measures: measureIds.map((id) => fields.get(id)).filter((f): f is Field => f !== undefined),
  };
}

function extractCategoricalPoints(
  rows: readonly ChartRow[],
  dim: Field,
  measure: Field,
  formatOpts: FormatOptions,
  secondaryDim?: Field,
): { points: LabeledPoint[]; hasAnyNull: boolean } {
  const points: LabeledPoint[] = [];
  let hasAnyNull = false;

  for (const row of rows) {
    const dimVal = row[dim.id];
    const secVal = secondaryDim ? row[secondaryDim.id] : undefined;
    const raw = row[measure.id];

    if (
      dimVal === null ||
      dimVal === undefined ||
      (secondaryDim && (secVal === null || secVal === undefined)) ||
      raw === null ||
      raw === undefined
    ) {
      hasAnyNull = true;
      continue;
    }

    const num = toPlotNumber(measure, raw);
    if (num === null || !Number.isFinite(num)) {
      hasAnyNull = true;
      continue;
    }

    const primaryLabel = formatValue(dim, dimVal, formatOpts);
    const label = secondaryDim
      ? `${primaryLabel} · ${formatValue(secondaryDim, secVal, formatOpts)}`
      : primaryLabel;

    points.push({ label, raw, num });
  }

  return { points, hasAnyNull };
}

function extractIndexedPoints(
  rows: readonly ChartRow[],
  measure: Field,
): { points: LabeledPoint[]; hasAnyNull: boolean } {
  const points: LabeledPoint[] = [];
  let hasAnyNull = false;

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i]![measure.id];
    if (raw === null || raw === undefined) {
      hasAnyNull = true;
      continue;
    }
    const num = toPlotNumber(measure, raw);
    if (num === null || !Number.isFinite(num)) {
      hasAnyNull = true;
      continue;
    }
    points.push({ label: `Row ${i + 1}`, raw, num });
  }

  return { points, hasAnyNull };
}

function extractTemporalPoints(
  rows: readonly ChartRow[],
  xField: Field,
  measure: Field,
  formatOpts: FormatOptions,
): TemporalPoint[] {
  const points: TemporalPoint[] = [];

  for (const row of rows) {
    const xRaw = row[xField.id];
    const raw = row[measure.id];
    if (xRaw === null || xRaw === undefined || raw === null || raw === undefined) continue;
    const timeKey = temporalKey(xRaw);
    const num = toPlotNumber(measure, raw);
    if (Number.isNaN(timeKey) || num === null || !Number.isFinite(num)) continue;
    points.push({
      timeKey,
      label: formatValue(xField, xRaw, formatOpts),
      raw,
      num,
    });
  }

  return points.sort((a, b) => a.timeKey - b.timeKey);
}

function extractPrimarySeriesTemporalPoints(
  rows: readonly ChartRow[],
  xField: Field,
  seriesField: Field,
  measure: Field,
  formatOpts: FormatOptions,
): { seriesLabel: string; points: TemporalPoint[] } | null {
  const groups = new Map<string, TemporalPoint[]>();

  for (const row of rows) {
    const sRaw = row[seriesField.id];
    const xRaw = row[xField.id];
    const raw = row[measure.id];
    if (
      sRaw === null ||
      sRaw === undefined ||
      xRaw === null ||
      xRaw === undefined ||
      raw === null ||
      raw === undefined
    ) {
      continue;
    }
    const timeKey = temporalKey(xRaw);
    const num = toPlotNumber(measure, raw);
    if (Number.isNaN(timeKey) || num === null || !Number.isFinite(num)) continue;

    const sLabel = formatValue(seriesField, sRaw, formatOpts);
    let list = groups.get(sLabel);
    if (!list) {
      list = [];
      groups.set(sLabel, list);
    }
    list.push({
      timeKey,
      label: formatValue(xField, xRaw, formatOpts),
      raw,
      num,
    });
  }

  let best: { seriesLabel: string; points: TemporalPoint[]; latest: number } | null = null;
  for (const [seriesLabel, list] of groups) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.timeKey - b.timeKey);
    const latest = list[list.length - 1]!.num;
    if (
      !best ||
      latest > best.latest ||
      (latest === best.latest && seriesLabel.localeCompare(best.seriesLabel) < 0)
    ) {
      best = { seriesLabel, points: list, latest };
    }
  }

  return best ? { seriesLabel: best.seriesLabel, points: best.points } : null;
}

function extractWaterfallDeltaPoints(
  rows: readonly ChartRow[],
  cat: Field,
  measure: Field,
  formatOpts: FormatOptions,
  roleField?: Field,
): LabeledPoint[] {
  const points: LabeledPoint[] = [];

  for (const row of rows) {
    if (roleField) {
      const roleVal = row[roleField.id];
      if (
        typeof roleVal === "string" &&
        WATERFALL_EXCLUDED_ROLES.has(roleVal.trim().toLowerCase())
      ) {
        continue;
      }
    }
    const catVal = row[cat.id];
    const raw = row[measure.id];
    if (catVal === null || catVal === undefined || raw === null || raw === undefined) continue;
    const num = toPlotNumber(measure, raw);
    if (num === null || !Number.isFinite(num)) continue;
    points.push({
      label: formatValue(cat, catVal, formatOpts),
      raw,
      num,
    });
  }

  return points;
}

function extractScatterPoints(
  rows: readonly ChartRow[],
  xField: Field,
  yField: Field,
  formatOpts: FormatOptions,
  labelField?: Field,
): LabeledPoint[] {
  const points: LabeledPoint[] = [];

  for (const row of rows) {
    const xRaw = row[xField.id];
    const yRaw = row[yField.id];
    if (xRaw === null || xRaw === undefined || yRaw === null || yRaw === undefined) continue;
    const xNum = toPlotNumber(xField, xRaw);
    const yNum = toPlotNumber(yField, yRaw);
    if (xNum === null || yNum === null || !Number.isFinite(xNum) || !Number.isFinite(yNum)) {
      continue;
    }
    const labelRaw = labelField ? row[labelField.id] : undefined;
    const label =
      labelField && labelRaw !== null && labelRaw !== undefined
        ? formatValue(labelField, labelRaw, formatOpts)
        : formatValue(xField, xRaw, formatOpts);
    points.push({ label, raw: yRaw, num: yNum });
  }

  return points;
}
