import {
  CHART_TYPES,
  type ChartDataset,
  ChartHistory,
  type ChartSpec,
  type ChartType,
  type Issue,
  suggestCharts,
  validateChart,
} from "@chartpatch/core";
import { useCallback, useMemo, useRef, useState } from "react";

export interface TypeOption {
  type: ChartType;
  /** A complete validated spec for this type, or null when the data cannot support it. */
  spec: ChartSpec | null;
  /** Why the type is unavailable; shown next to the disabled option. */
  reason?: string;
}

/**
 * Presentation editing with bounded Undo (SPEC.md §8.1). Every edit is validated as a complete
 * spec; a failed edit leaves the chart unchanged and reports issues. History holds specs only
 * and resets when the dataset identity changes. Edits never request data.
 */
export function useChartEditor(dataset: ChartDataset, initial: ChartSpec) {
  const history = useRef<ChartHistory | null>(null);
  const datasetRef = useRef<ChartDataset | null>(null);
  if (history.current === null || datasetRef.current !== dataset) {
    history.current = new ChartHistory(initial);
    datasetRef.current = dataset;
  }
  const [, setVersion] = useState(0);
  const [issues, setIssues] = useState<Issue[]>([]);
  const h = history.current;

  const apply = useCallback(
    (edit: unknown) => {
      const result = h.apply(dataset, edit);
      setIssues(result.ok ? [] : result.issues);
      setVersion((v) => v + 1);
      return result;
    },
    [h, dataset],
  );

  const undo = useCallback(() => {
    h.undo();
    setIssues([]);
    setVersion((v) => v + 1);
  }, [h]);

  const reset = useCallback(
    (spec: ChartSpec = initial) => {
      h.reset(spec);
      setIssues([]);
      setVersion((v) => v + 1);
    },
    [h, initial],
  );

  const typeOptions = useMemo(() => chartTypeOptions(dataset, h.current), [dataset, h.current]);

  return { spec: h.current, issues, canUndo: h.canUndo, apply, undo, reset, typeOptions };
}

/**
 * Compatible chart types for a dataset, keeping the current title and presentation where the
 * new type supports them. A type switch is a full validated replacement spec.
 */
export function chartTypeOptions(dataset: ChartDataset, current: ChartSpec): TypeOption[] {
  const suggestions = suggestCharts(dataset, { maxSuggestions: 50 });
  return CHART_TYPES.map((type) => {
    if (type === current.type) return { type, spec: current };
    const candidate =
      suggestions.find((s) => s.spec.type === type) ??
      suggestCharts(dataset, { preferredType: type, maxSuggestions: 5 }).find(
        (s) => s.spec.type === type,
      );
    if (!candidate) {
      return { type, spec: null, reason: unavailableReason(type, dataset) };
    }
    const keepVariant = current.presentation?.variant;
    const spec = {
      ...candidate.spec,
      id: current.id,
      title: current.title,
      ...(current.description ? { description: current.description } : {}),
      presentation: { ...(current.presentation ?? {}) },
    } as ChartSpec;
    // Drop presentation the new type cannot use rather than failing the switch.
    if (keepVariant && !validateChart(dataset, spec).ok) {
      spec.presentation = { ...spec.presentation, variant: "default" };
    }
    if (
      spec.type === "table" ||
      spec.type === "kpi" ||
      spec.type === "donut" ||
      spec.type === "scatter" ||
      spec.type === "funnel" ||
      spec.type === "waterfall" ||
      spec.type === "heatmap"
    ) {
      const { sort: _s, ...rest } = spec.presentation ?? {};
      spec.presentation = rest;
    }
    const ok = validateChart(dataset, spec);
    return ok.ok
      ? { type, spec }
      : { type, spec: null, reason: ok.issues[0]?.message ?? "Not valid for this data." };
  });
}

function unavailableReason(type: ChartType, dataset: ChartDataset): string {
  switch (type) {
    case "kpi":
      return dataset.rows.length === 1
        ? "No single reliable measure."
        : "A KPI needs exactly one row.";
    case "line":
    case "area":
      return "Needs a date field with one row per date (and series).";
    case "donut":
      return "Needs a complete result with a nonnegative, additive measure and at most 8 categories.";
    case "scatter":
      return "Needs two numeric measures.";
    case "bar":
      return "Needs a category with unique values and a measure.";
    case "combo":
      return "Needs a category or date field and at least two measures (with dualAxis labels when units differ).";
    case "funnel":
      return "Needs a complete result with 2–12 unique stages and a nonnegative, additive measure starting above zero.";
    case "waterfall":
      return "Needs unique categories and an additive measure (at most 30 steps; use roleField for totals).";
    case "heatmap":
      return "Needs two distinct dimensions with unique (x, y) pairs (up to 24×24, 400 cells) and a measure.";
    default:
      return "Not valid for this data.";
  }
}
