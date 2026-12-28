import type { Issue } from "../errors.js";
import { warning } from "../errors.js";
import { fieldMap, isTemporal, toPlotNumber, unitSignature } from "../fields.js";
import type { ChartDataset, Field } from "../schemas/dataset.js";
import type { ChartSpec } from "../schemas/spec.js";

/**
 * Design lints (SPEC.md §9.1), inspired by Draco's rules and implemented as plain checks.
 * Every lint returns a warning with a stable code; hard rules live in `validateChart`.
 */
export const LINT_CODES = {
  lineOverCategories: "lint/line-unordered-x",
  lineSinglePoint: "lint/line-single-point",
  dualUnit: "lint/dual-unit",
  manySeries: "lint/many-series",
  donutManySlices: "lint/donut-many-slices",
  partialData: "lint/partial-data",
  unknownCompleteness: "lint/unknown-completeness",
  sampledData: "lint/sampled-data",
  unknownAggregation: "lint/unknown-aggregation",
  possibleTotalRow: "lint/possible-total-row",
  funnelNonMonotonic: "lint/funnel-non-monotonic",
  heatmapDivergingRecommended: "lint/heatmap-diverging-recommended",
} as const;

/** Lints that should make a suggestion require confirmation before use. */
export const CONFIRMATION_LINTS: ReadonlySet<string> = new Set([
  LINT_CODES.dualUnit,
  LINT_CODES.possibleTotalRow,
  LINT_CODES.lineOverCategories,
]);

const TOTAL_LABEL = /^(grand\s+)?(sub)?totals?$|^all$/i;

export function lintChart(dataset: ChartDataset, spec: ChartSpec): Issue[] {
  const fields = fieldMap(dataset);
  const out: Issue[] = [];
  const get = (id: string | undefined) => (id ? fields.get(id) : undefined);

  if (dataset.completeness.status === "partial") {
    out.push(
      warning(
        LINT_CODES.partialData,
        dataset.completeness.reason === "sampling"
          ? "This result is sampled; the chart does not show every row."
          : "This result is partial; the chart does not show every row.",
      ),
    );
  } else if (dataset.completeness.status === "unknown") {
    out.push(
      warning(
        LINT_CODES.unknownCompleteness,
        "The source did not confirm that this result is complete.",
      ),
    );
  }

  let measures: Field[] = [];
  let dimension: Field | undefined;
  let series: Field | undefined;
  switch (spec.type) {
    case "bar":
      measures = spec.measures.map(get).filter(isField);
      dimension = get(spec.category);
      series = get(spec.series);
      break;
    case "line":
    case "area":
      measures = spec.measures.map(get).filter(isField);
      dimension = get(spec.x);
      series = get(spec.series);
      if (dimension && !isTemporal(dimension)) {
        out.push(
          warning(
            LINT_CODES.lineOverCategories,
            `A ${spec.type} implies order, but "${dimension.id}" is not a date. Consider bars.`,
            { fieldId: dimension.id },
          ),
        );
      }
      if (dimension && plottedRows(dataset, dimension, measures) === 1) {
        out.push(
          warning(
            LINT_CODES.lineSinglePoint,
            "This chart has only one plotted point, so it cannot show a trend. Consider a KPI card or a bar chart.",
          ),
        );
      }
      break;
    case "donut": {
      const value = get(spec.value);
      measures = [value].filter(isField);
      dimension = get(spec.category);
      if (!value) break;
      let positive = 0;
      for (const row of dataset.rows) {
        const n = toPlotNumber(value, row[value.id]);
        if (n !== null && n > 0) positive++;
        if (positive > 7) {
          out.push(
            warning(
              LINT_CODES.donutManySlices,
              "More than seven slices are hard to compare. Consider a bar chart.",
            ),
          );
          break;
        }
      }
      break;
    }
    case "scatter":
      measures = [get(spec.x), get(spec.y)].filter(isField);
      series = get(spec.color);
      break;
    case "kpi":
      measures = [get(spec.value)].filter(isField);
      break;
    case "table":
      break;
    case "combo":
      measures = [...spec.barMeasures, ...spec.lineMeasures].map(get).filter(isField);
      dimension = get(spec.category);
      break;
    case "funnel": {
      const valueField = get(spec.value);
      const stageField = get(spec.stage);
      measures = [valueField].filter(isField);
      dimension = stageField;
      if (valueField && stageField) {
        let prev: number | null = null;
        let nonMonotonic = false;
        for (const r of dataset.rows) {
          if (r[stageField.id] === null) continue;
          const n = toPlotNumber(valueField, r[valueField.id]);
          if (n === null) continue;
          if (prev !== null && n > prev) {
            nonMonotonic = true;
            break;
          }
          prev = n;
        }
        if (nonMonotonic) {
          out.push(
            warning(
              LINT_CODES.funnelNonMonotonic,
              `A later stage in "${valueField.id}" exceeds the preceding stage; verify stage ordering or use bars.`,
              { fieldId: valueField.id },
            ),
          );
        }
      }
      break;
    }
    case "waterfall":
      measures = [get(spec.value)].filter(isField);
      dimension = get(spec.category);
      break;
    case "heatmap": {
      const valueField = get(spec.value);
      measures = [valueField].filter(isField);
      dimension = get(spec.x);
      if (valueField && (spec.scale ?? "sequential") === "sequential") {
        let hasNeg = false;
        let hasPos = false;
        for (const r of dataset.rows) {
          const n = toPlotNumber(valueField, r[valueField.id]);
          if (n === null) continue;
          if (n < 0) hasNeg = true;
          if (n > 0) hasPos = true;
          if (hasNeg && hasPos) break;
        }
        if (hasNeg && hasPos) {
          out.push(
            warning(
              LINT_CODES.heatmapDivergingRecommended,
              `"${valueField.id}" contains both negative and positive values; consider scale: "diverging" to anchor zero visually.`,
              { fieldId: valueField.id },
            ),
          );
        }
      }
      break;
    }
  }

  if (spec.type === "bar" || spec.type === "line" || spec.type === "area") {
    const units = new Set(measures.map(unitSignature));
    if (units.size > 1) {
      out.push(
        warning(
          LINT_CODES.dualUnit,
          "These measures use different units on one axis. Chartpatch has no dual axis; consider separate charts.",
        ),
      );
    }
  }

  const seriesCount = series
    ? new Set(dataset.rows.map((r) => r[series.id]).filter((v) => v !== null)).size
    : spec.type === "bar" || spec.type === "line" || spec.type === "area" || spec.type === "combo"
      ? measures.length
      : 0;
  if (seriesCount > 8) {
    out.push(
      warning(
        LINT_CODES.manySeries,
        `${seriesCount} series are hard to tell apart; consider fewer.`,
      ),
    );
  }

  for (const m of measures) {
    if (m.aggregation === "unknown") {
      out.push(
        warning(
          LINT_CODES.unknownAggregation,
          `The aggregation of "${m.id}" is unknown; read values with care.`,
          { fieldId: m.id },
        ),
      );
    }
  }

  if (dimension && dimension.type === "string" && !(spec.type === "waterfall" && spec.roleField)) {
    const hasTotal = dataset.rows.some(
      (r) =>
        typeof r[dimension.id] === "string" && TOTAL_LABEL.test((r[dimension.id] as string).trim()),
    );
    if (hasTotal) {
      out.push(
        warning(
          LINT_CODES.possibleTotalRow,
          // Names the field id, not the cell or arbitrary label: warnings reach the model.
          `A row in "${dimension.id}" looks like a total. Plotting it beside its parts misleads; separate it first.`,
          { fieldId: dimension.id },
        ),
      );
    }
  }
  return out;
}

/** Rows with an x value and at least one plotted measure; stops at two, enough for a trend. */
function plottedRows(dataset: ChartDataset, x: Field, measures: Field[]): number {
  let count = 0;
  for (const row of dataset.rows) {
    const value = row[x.id];
    if (value === null || value === undefined) continue;
    if (measures.some((m) => toPlotNumber(m, row[m.id]) !== null)) count++;
    if (count > 1) break;
  }
  return count;
}

function isField(f: Field | undefined): f is Field {
  return f !== undefined;
}
