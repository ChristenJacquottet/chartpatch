import type { Issue } from "../errors.js";
import { warning } from "../errors.js";
import { fieldMap, isTemporal } from "../fields.js";
import type { ChartDataset, Field } from "../schemas/dataset.js";
import type { ChartSpec } from "../schemas/spec.js";

/**
 * Design lints (SPEC.md §9.1), inspired by Draco's rules and implemented as plain checks.
 * Every lint returns a warning with a stable code; hard rules live in `validateChart`.
 */
export const LINT_CODES = {
  lineOverCategories: "lint/line-unordered-x",
  dualUnit: "lint/dual-unit",
  manySeries: "lint/many-series",
  partialData: "lint/partial-data",
  unknownCompleteness: "lint/unknown-completeness",
  sampledData: "lint/sampled-data",
  unknownAggregation: "lint/unknown-aggregation",
  possibleTotalRow: "lint/possible-total-row",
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
            `A ${spec.type} implies order, but "${dimension.label}" is not a date. Consider bars.`,
            { fieldId: dimension.id },
          ),
        );
      }
      break;
    case "donut":
      measures = [get(spec.value)].filter(isField);
      dimension = get(spec.category);
      break;
    case "scatter":
      measures = [get(spec.x), get(spec.y)].filter(isField);
      series = get(spec.color);
      break;
    case "kpi":
      measures = [get(spec.value)].filter(isField);
      break;
    case "table":
      break;
  }

  if (spec.type === "bar" || spec.type === "line" || spec.type === "area") {
    const units = new Set(measures.map((m) => `${m.unit ?? "number"}:${m.currency ?? ""}`));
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
    : spec.type === "bar" || spec.type === "line" || spec.type === "area"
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
          `The aggregation of "${m.label}" is unknown; read values with care.`,
          { fieldId: m.id },
        ),
      );
    }
  }

  if (dimension && dimension.type === "string") {
    const hasTotal = dataset.rows.some(
      (r) =>
        typeof r[dimension.id] === "string" && TOTAL_LABEL.test((r[dimension.id] as string).trim()),
    );
    if (hasTotal) {
      out.push(
        warning(
          LINT_CODES.possibleTotalRow,
          // Names the field, not the cell: warnings reach the model, and cell text must not.
          `A row in "${dimension.label}" looks like a total. Plotting it beside its parts misleads; separate it first.`,
          { fieldId: dimension.id },
        ),
      );
    }
  }
  return out;
}

function isField(f: Field | undefined): f is Field {
  return f !== undefined;
}
