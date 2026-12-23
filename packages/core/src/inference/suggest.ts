import { isAdditive, isTemporal } from "../fields.js";
import { LIMITS } from "../limits.js";
import type { ChartDataset, Field } from "../schemas/dataset.js";
import type { ChartSpec, ChartSuggestion, ChartType } from "../schemas/spec.js";
import { CHART_TYPES } from "../schemas/spec.js";
import { validateChart } from "../validate/chart.js";
import { CONFIRMATION_LINTS } from "./lints.js";

export interface SuggestOptions {
  /** Leave the type open with "auto" (or omit it) and let the rules choose. */
  preferredType?: ChartType | "auto";
  maxSuggestions?: number;
  /**
   * An upstream chart-type hint (for example a Spotter answer's chart type). It only breaks
   * ties between otherwise equal candidates and is always cited in the reasons.
   */
  upstreamHint?: { chartType: ChartType; source: string };
}

/**
 * Score table (SPEC.md §9.1). Higher ranks first; ties break by chart type order, then spec id.
 * Scores are a ranking heuristic, not probabilities.
 */
export const SUGGESTION_SCORES = {
  kpi: 100,
  multiSeriesLine: 92,
  line: 90,
  groupedBar: 82,
  bar: 80,
  area: 70,
  stackedBar: 60,
  scatter: 50,
  donut: 40,
  table: 10,
  ambiguityPenalty: 30,
  preferredBonus: 1000,
  hintBonus: 1,
} as const;

interface Candidate {
  spec: ChartSpec;
  score: number;
  reasons: string[];
  uncertain: boolean;
}

/**
 * Deterministic, explained chart suggestions. Metadata (roles, types, units) outranks names;
 * column names are never used as evidence. The same input always yields the same order.
 */
export function suggestCharts(
  dataset: ChartDataset,
  options: SuggestOptions = {},
): ChartSuggestion[] {
  const max = options.maxSuggestions ?? 5;
  const fields = dataset.fields;
  const candidates: Candidate[] = [];
  const allColumns = fields.map((f) => f.id);

  if (dataset.rows.length === 0) {
    return [
      {
        spec: tableSpec(dataset, allColumns, "No rows"),
        score: SUGGESTION_SCORES.table,
        reasons: ["The result has no rows, so there is nothing to plot. Showing the empty table."],
        warnings: ["No rows were returned. This is not the same as a zero value."],
        requiresConfirmation: false,
      },
    ];
  }

  const reliableMeasures = fields.filter((f) => isNumber(f) && f.role === "measure");
  const uncertainMeasures = fields.filter((f) => isNumber(f) && f.role === "unknown");
  const measures = reliableMeasures.length > 0 ? reliableMeasures : uncertainMeasures;
  const uncertain = reliableMeasures.length === 0;
  const temporal = fields.filter((f) => f.role !== "measure" && isTemporal(f));
  const categorical = fields.filter(
    (f) =>
      f.role !== "measure" &&
      !isTemporal(f) &&
      (f.type === "string" || f.type === "boolean" || f.role === "dimension"),
  );
  const distinct = (f: Field) =>
    new Set(dataset.rows.map((r) => r[f.id]).filter((v) => v !== null)).size;
  const smallSeries = categorical.filter((f) => {
    const n = distinct(f);
    return n >= 2 && n <= LIMITS.seriesPerPlot;
  });
  const units = new Set(measures.map((m) => `${m.unit ?? "number"}:${m.currency ?? ""}`));
  const sameUnit = units.size <= 1;
  const uncertainty = uncertain
    ? `No field is marked as a measure; "${measures.map((m) => m.label).join('", "')}" ${measures.length === 1 ? "is" : "are"} numeric with an unknown role.`
    : undefined;
  const push = (spec: ChartSpec, score: number, reasons: string[]) => {
    candidates.push({
      spec,
      score: uncertain ? score - SUGGESTION_SCORES.ambiguityPenalty : score,
      reasons: uncertainty ? [...reasons, uncertainty] : reasons,
      uncertain,
    });
  };

  const m0 = measures[0];
  if (m0) {
    // One row, one reliable measure → KPI (never summed).
    if (dataset.rows.length === 1 && reliableMeasures.length === 1) {
      push(
        { ...base(dataset, "kpi", [m0.id], m0.label), type: "kpi", value: m0.id },
        SUGGESTION_SCORES.kpi,
        [`One row with one measure ("${m0.label}") is a single value.`],
      );
    }

    const plotted = sameUnit ? measures.slice(0, LIMITS.seriesPerPlot) : [m0];
    const t0 = temporal[0];
    if (t0) {
      push(
        {
          ...base(
            dataset,
            "line",
            [t0.id, ...plotted.map((m) => m.id)],
            `${listLabels(plotted)} over ${t0.label}`,
          ),
          type: "line",
          x: t0.id,
          measures: plotted.map((m) => m.id),
        },
        SUGGESTION_SCORES.line,
        [`"${t0.label}" is a ${t0.type} field, so a line shows change over time.`],
      );
      const s = smallSeries[0];
      if (s) {
        push(
          {
            ...base(
              dataset,
              "line",
              [t0.id, m0.id, s.id],
              `${m0.label} over ${t0.label} by ${s.label}`,
            ),
            type: "line",
            x: t0.id,
            measures: [m0.id],
            series: s.id,
          },
          SUGGESTION_SCORES.multiSeriesLine,
          [
            `"${t0.label}" orders the points in time.`,
            `"${s.label}" has ${distinct(s)} values, few enough for one line each.`,
          ],
        );
      }
      if (isAdditive(m0)) {
        push(
          {
            ...base(dataset, "area", [t0.id, m0.id], `${m0.label} over ${t0.label}`),
            type: "area",
            x: t0.id,
            measures: [m0.id],
          },
          SUGGESTION_SCORES.area,
          [`"${m0.label}" is additive, so an area from a zero baseline is meaningful.`],
        );
      }
    }

    const c0 = categorical[0];
    if (c0) {
      push(
        {
          ...base(
            dataset,
            "bar",
            [c0.id, ...plotted.map((m) => m.id)],
            `${listLabels(plotted)} by ${c0.label}`,
          ),
          type: "bar",
          category: c0.id,
          measures: plotted.map((m) => m.id),
          orientation: distinct(c0) > 6 ? "horizontal" : "vertical",
          stacking: "none",
        },
        SUGGESTION_SCORES.bar,
        [
          `"${c0.label}" is a category and "${m0.label}" is a measure; bars compare them from zero.`,
        ],
      );
      const s = smallSeries.find((f) => f.id !== c0.id);
      if (s) {
        push(
          {
            ...base(
              dataset,
              "bar",
              [c0.id, m0.id, s.id],
              `${m0.label} by ${c0.label} and ${s.label}`,
            ),
            type: "bar",
            category: c0.id,
            measures: [m0.id],
            series: s.id,
            orientation: "vertical",
            stacking: "none",
          },
          SUGGESTION_SCORES.groupedBar,
          [`"${s.label}" has ${distinct(s)} values, few enough to group bars.`],
        );
        if (isAdditive(m0)) {
          push(
            {
              ...base(
                dataset,
                "bar",
                [c0.id, m0.id, s.id, "stacked"],
                `${m0.label} by ${c0.label} and ${s.label}`,
              ),
              type: "bar",
              category: c0.id,
              measures: [m0.id],
              series: s.id,
              orientation: "vertical",
              stacking: "normal",
            },
            SUGGESTION_SCORES.stackedBar,
            [`"${m0.label}" is additive, so stacked bars show each part of the total.`],
          );
        }
      }
      if (dataset.completeness.status === "complete" && isAdditive(m0)) {
        push(
          {
            ...base(dataset, "donut", [c0.id, m0.id], `${m0.label} share by ${c0.label}`),
            type: "donut",
            category: c0.id,
            value: m0.id,
          },
          SUGGESTION_SCORES.donut,
          [
            `The result is complete and "${m0.label}" is additive, so shares of the total are defined. Bars remain the default.`,
          ],
        );
      }
    }

    const m1 = measures[1];
    if (m1) {
      push(
        {
          ...base(dataset, "scatter", [m0.id, m1.id], `${m1.label} vs ${m0.label}`),
          type: "scatter",
          x: m0.id,
          y: m1.id,
          ...(smallSeries[0] ? { color: smallSeries[0].id } : {}),
        },
        SUGGESTION_SCORES.scatter,
        [
          `"${m0.label}" and "${m1.label}" are both numeric, so a scatter can show their relationship.`,
        ],
      );
    }
  }

  // The table is always available as the exact-value alternative.
  candidates.push({
    spec: tableSpec(dataset, allColumns, dataset.source.resourceLabel ?? "Result"),
    score: SUGGESTION_SCORES.table + (measures.length === 0 || uncertain || !sameUnit ? 200 : 0),
    reasons:
      measures.length === 0
        ? ["No numeric measure was found, so a table shows the values without an analytical claim."]
        : uncertain
          ? ["Field roles are ambiguous; the table shows exact values until you confirm a mapping."]
          : !sameUnit
            ? ["The measures use different units; the table avoids mixing them on one axis."]
            : ["The table shows every exact value."],
    uncertain: false,
  });

  const out: (ChartSuggestion & { _type: ChartType })[] = [];
  for (const c of candidates) {
    const result = validateChart(dataset, c.spec);
    if (!result.ok) continue;
    let score = c.score;
    const reasons = [...c.reasons];
    if (
      options.preferredType &&
      options.preferredType !== "auto" &&
      c.spec.type === options.preferredType
    ) {
      score += SUGGESTION_SCORES.preferredBonus;
      reasons.push(`You asked for a ${c.spec.type} chart.`);
    }
    if (options.upstreamHint && options.upstreamHint.chartType === c.spec.type) {
      score += SUGGESTION_SCORES.hintBonus;
      reasons.push(
        `${options.upstreamHint.source} suggested a ${c.spec.type} chart (tie-breaker only).`,
      );
    }
    out.push({
      spec: c.spec,
      score,
      reasons,
      warnings: result.warnings.map((w) => w.message),
      requiresConfirmation:
        c.uncertain || result.warnings.some((w) => CONFIRMATION_LINTS.has(w.code)),
      _type: c.spec.type,
    });
  }

  out.sort(
    (a, b) =>
      b.score - a.score ||
      CHART_TYPES.indexOf(a._type) - CHART_TYPES.indexOf(b._type) ||
      (a.spec.id < b.spec.id ? -1 : a.spec.id > b.spec.id ? 1 : 0),
  );
  const seen = new Set<string>();
  return out
    .filter((s) => {
      if (seen.has(s.spec.id)) return false;
      seen.add(s.spec.id);
      return true;
    })
    .slice(0, max)
    .map(({ _type, ...s }) => s);
}

function isNumber(f: Field) {
  return f.type === "number" || f.type === "decimal";
}

function listLabels(fields: Field[]) {
  return fields.map((f) => f.label).join(", ");
}

function base(dataset: ChartDataset, type: ChartType, parts: string[], title: string) {
  return {
    schemaVersion: "1" as const,
    id: safeId(`${dataset.id}-${type}-${parts.join("-")}`),
    datasetId: dataset.id,
    title: toSafeTitle(title),
  };
}

function tableSpec(dataset: ChartDataset, columns: string[], title: string): ChartSpec {
  return {
    ...base(dataset, "table", ["all"], title),
    type: "table",
    columns: columns.slice(0, LIMITS.fields),
  };
}

function safeId(id: string) {
  return id.replace(/\s+/g, "_").slice(0, 200);
}

/** Derived titles come from untrusted labels; drop anything SafeTextSchema would reject. */
export function toSafeTitle(text: string): string {
  const cleaned = text
    .replace(/[<>]/g, "")
    .replace(/[a-z][a-z0-9+.-]*:\/\//gi, "")
    .replace(/(javascript|data|vbscript):/gi, "")
    .trim()
    .slice(0, 200);
  return cleaned || "Chart";
}
