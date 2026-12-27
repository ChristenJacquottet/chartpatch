"use client";

import type { ChartDataset, Scalar } from "@chartpatch/core";
import {
  type CSSProperties,
  createContext,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { useBiFeatures } from "./features.js";

export interface CrossFilterSelection {
  fieldId: string;
  label: string;
  value: Scalar;
  displayValue?: string;
  sourceChartId: string;
}

export interface CrossFilterContextValue {
  filters: readonly CrossFilterSelection[];
  toggleFilter: (selection: CrossFilterSelection) => void;
  setFilter: (selection: CrossFilterSelection) => void;
  removeFilter: (fieldId: string) => void;
  clearFilters: () => void;
  isSelected: (fieldId: string, value: Scalar) => boolean;
  getFiltersForChart: (
    chartId: string,
    options?: { excludeSelf?: boolean },
  ) => CrossFilterSelection[];
}

export interface CrossFilterProviderProps {
  initialFilters?: readonly CrossFilterSelection[];
  onFiltersChange?: (filters: readonly CrossFilterSelection[]) => void;
  children: ReactNode;
}

export interface ApplyCrossFiltersOptions {
  excludeChartId?: string;
}

export interface ActiveFilterBarProps {
  filters?: readonly CrossFilterSelection[];
  onRemove?: (fieldId: string) => void;
  onClearAll?: () => void;
  enabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

const noop = () => {};

const DEFAULT_CROSS_FILTER_CONTEXT: CrossFilterContextValue = {
  filters: [],
  toggleFilter: noop,
  setFilter: noop,
  removeFilter: noop,
  clearFilters: noop,
  isSelected: () => false,
  getFiltersForChart: () => [],
};

const CrossFilterContext = createContext<CrossFilterContextValue>(DEFAULT_CROSS_FILTER_CONTEXT);

/**
 * Coordinates interactive cross-filter selections across sibling charts.
 */
export function CrossFilterProvider({
  initialFilters,
  onFiltersChange,
  children,
}: CrossFilterProviderProps): ReactElement {
  const features = useBiFeatures();
  const [filters, setFilters] = useState<readonly CrossFilterSelection[]>(() =>
    initialFilters ? [...initialFilters] : [],
  );

  const enabledRef = useRef(features.crossFilter);
  enabledRef.current = features.crossFilter;

  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const onChangeRef = useRef(onFiltersChange);
  onChangeRef.current = onFiltersChange;

  const commit = useCallback((next: readonly CrossFilterSelection[]) => {
    filtersRef.current = next;
    setFilters(next);
    onChangeRef.current?.(next);
  }, []);

  const toggleFilter = useCallback(
    (selection: CrossFilterSelection) => {
      if (!enabledRef.current) return;
      const prev = filtersRef.current;
      const existing = prev.find((f) => f.fieldId === selection.fieldId);
      let next: CrossFilterSelection[];
      if (existing && Object.is(existing.value, selection.value)) {
        next = prev.filter((f) => f.fieldId !== selection.fieldId);
      } else if (existing) {
        next = prev.map((f) => (f.fieldId === selection.fieldId ? selection : f));
      } else {
        next = [...prev, selection];
      }
      commit(next);
    },
    [commit],
  );

  const setFilter = useCallback(
    (selection: CrossFilterSelection) => {
      if (!enabledRef.current) return;
      const prev = filtersRef.current;
      const existing = prev.find((f) => f.fieldId === selection.fieldId);
      const next = existing
        ? prev.map((f) => (f.fieldId === selection.fieldId ? selection : f))
        : [...prev, selection];
      commit(next);
    },
    [commit],
  );

  const removeFilter = useCallback(
    (fieldId: string) => {
      const prev = filtersRef.current;
      const next = prev.filter((f) => f.fieldId !== fieldId);
      if (next.length === prev.length) return;
      commit(next);
    },
    [commit],
  );

  const clearFilters = useCallback(() => {
    if (filtersRef.current.length === 0) return;
    commit([]);
  }, [commit]);

  const isSelected = useCallback(
    (fieldId: string, value: Scalar): boolean =>
      filters.some((f) => f.fieldId === fieldId && Object.is(f.value, value)),
    [filters],
  );

  const getFiltersForChart = useCallback(
    (chartId: string, options?: { excludeSelf?: boolean }): CrossFilterSelection[] => {
      const excludeSelf = options?.excludeSelf ?? true;
      if (!excludeSelf) return [...filters];
      return filters.filter((f) => f.sourceChartId !== chartId);
    },
    [filters],
  );

  const value = useMemo<CrossFilterContextValue>(
    () => ({
      filters,
      toggleFilter,
      setFilter,
      removeFilter,
      clearFilters,
      isSelected,
      getFiltersForChart,
    }),
    [filters, toggleFilter, setFilter, removeFilter, clearFilters, isSelected, getFiltersForChart],
  );

  return <CrossFilterContext.Provider value={value}>{children}</CrossFilterContext.Provider>;
}

/**
 * Reads active cross-filter state and actions from the nearest `CrossFilterProvider`.
 */
export function useCrossFilter(): CrossFilterContextValue {
  return useContext(CrossFilterContext);
}

/**
 * Filters `dataset.rows` against active cross-filters whose fields exist on the dataset.
 * Updates `completeness.returnedRows` (and `totalRows` when previously complete) truthfully
 * without ever re-aggregating non-additive measures client-side.
 */
export function applyCrossFilters(
  dataset: ChartDataset,
  filters: readonly CrossFilterSelection[],
  options: ApplyCrossFiltersOptions = {},
): ChartDataset {
  if (filters.length === 0) return dataset;
  const fieldIds = new Set(dataset.fields.map((field) => field.id));
  const applicable = filters.filter(
    (filter) =>
      fieldIds.has(filter.fieldId) &&
      (options.excludeChartId === undefined || filter.sourceChartId !== options.excludeChartId),
  );
  if (applicable.length === 0) return dataset;

  const rows = dataset.rows.filter((row) =>
    applicable.every((filter) => Object.is(row[filter.fieldId], filter.value)),
  );

  const completeness: ChartDataset["completeness"] =
    dataset.completeness.status === "complete"
      ? {
          ...dataset.completeness,
          returnedRows: rows.length,
          totalRows: rows.length,
        }
      : {
          ...dataset.completeness,
          returnedRows: rows.length,
          ...(dataset.completeness.totalRows !== undefined &&
          dataset.completeness.totalRows >= rows.length
            ? { totalRows: dataset.completeness.totalRows }
            : {}),
        };

  return {
    ...dataset,
    rows,
    completeness,
  };
}

function formatFilterValue(filter: CrossFilterSelection): string {
  if (filter.displayValue !== undefined) return filter.displayValue;
  if (filter.value === null) return "Null";
  return String(filter.value);
}

const barStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "6px",
  padding: "6px 10px",
  borderRadius: "8px",
  border: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--muted, #f3f4f6)",
  color: "var(--card-foreground, #111827)",
  fontSize: "12px",
};

const pillStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "2px 6px 2px 8px",
  borderRadius: "9999px",
  border: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--card, #ffffff)",
  color: "var(--card-foreground, #111827)",
  fontSize: "12px",
  fontWeight: 500,
  lineHeight: 1.4,
};

const removeButtonStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "18px",
  height: "18px",
  padding: 0,
  borderRadius: "9999px",
  border: "none",
  backgroundColor: "var(--secondary, #e5e7eb)",
  color: "var(--secondary-foreground, #111827)",
  fontSize: "12px",
  fontWeight: 600,
  cursor: "pointer",
  lineHeight: 1,
};

const clearAllButtonStyle: CSSProperties = {
  marginLeft: "auto",
  padding: "2px 8px",
  borderRadius: "6px",
  border: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--card, #ffffff)",
  color: "var(--card-foreground, #111827)",
  fontSize: "12px",
  fontWeight: 500,
  cursor: "pointer",
  lineHeight: 1.4,
};

/**
 * Displays active cross-filter pills with individual removal buttons and a "Clear all" control.
 * Automatically hides when `crossFilter` is disabled or no filters are active.
 */
export function ActiveFilterBar({
  filters,
  onRemove,
  onClearAll,
  enabled,
  className,
  style,
}: ActiveFilterBarProps): ReactElement | null {
  const features = useBiFeatures();
  const context = useCrossFilter();
  const isEnabled = enabled ?? features.crossFilter;
  const activeFilters = filters ?? context.filters;
  const handleRemove = onRemove ?? context.removeFilter;
  const handleClearAll = onClearAll ?? context.clearFilters;

  if (!isEnabled || activeFilters.length === 0) return null;

  return (
    <section
      aria-label="Active cross-filters"
      className={className}
      style={{ ...barStyle, ...style }}
    >
      {activeFilters.map((filter) => (
        <span key={filter.fieldId} style={pillStyle}>
          <span>{`${filter.label}: ${formatFilterValue(filter)}`}</span>
          <button
            type="button"
            aria-label={`Remove ${filter.label} filter`}
            onClick={() => handleRemove(filter.fieldId)}
            style={removeButtonStyle}
          >
            <span aria-hidden="true">×</span>
          </button>
        </span>
      ))}
      <button type="button" onClick={handleClearAll} style={clearAllButtonStyle}>
        Clear all
      </button>
    </section>
  );
}
