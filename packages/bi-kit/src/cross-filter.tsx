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

export type CrossFilterOperator = "include" | "exclude";

export interface CrossFilterSelection {
  fieldId: string;
  label: string;
  value: Scalar;
  displayValue?: string;
  sourceChartId: string;
  /** Defaults to `"include"` when omitted (100% backward-compatible). */
  operator?: CrossFilterOperator;
}

export interface CrossFilterContextValue {
  filters: readonly CrossFilterSelection[];
  toggleFilter: (selection: CrossFilterSelection) => void;
  setFilter: (selection: CrossFilterSelection) => void;
  excludeFilter: (selection: Omit<CrossFilterSelection, "operator">) => void;
  removeFilter: (fieldId: string, value?: Scalar, operator?: CrossFilterOperator) => void;
  clearFilters: () => void;
  isSelected: (fieldId: string, value: Scalar) => boolean;
  isExcluded: (fieldId: string, value: Scalar) => boolean;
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
  onRemove?: (fieldId: string, value?: Scalar, operator?: CrossFilterOperator) => void;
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
  excludeFilter: noop,
  removeFilter: noop,
  clearFilters: noop,
  isSelected: () => false,
  isExcluded: () => false,
  getFiltersForChart: () => [],
};

const CrossFilterContext = createContext<CrossFilterContextValue>(DEFAULT_CROSS_FILTER_CONTEXT);

function getOperator(filter: CrossFilterSelection): CrossFilterOperator {
  return filter.operator ?? "include";
}

/**
 * Coordinates interactive include and exclude cross-filter selections across sibling charts.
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

  const excludeFilter = useCallback(
    (selection: Omit<CrossFilterSelection, "operator">) => {
      if (!enabledRef.current) return;
      const prev = filtersRef.current;
      const alreadyExcluded = prev.some(
        (f) =>
          f.fieldId === selection.fieldId &&
          getOperator(f) === "exclude" &&
          Object.is(f.value, selection.value),
      );
      if (alreadyExcluded) return;
      // Drop any "include" filter on the same field while preserving coexisting "exclude" filters.
      const withoutFieldIncludes = prev.filter(
        (f) => !(f.fieldId === selection.fieldId && getOperator(f) === "include"),
      );
      commit([...withoutFieldIncludes, { ...selection, operator: "exclude" }]);
    },
    [commit],
  );

  const toggleFilter = useCallback(
    (selection: CrossFilterSelection) => {
      if (!enabledRef.current) return;
      const op = getOperator(selection);
      const prev = filtersRef.current;

      if (op === "exclude") {
        const exists = prev.some(
          (f) =>
            f.fieldId === selection.fieldId &&
            getOperator(f) === "exclude" &&
            Object.is(f.value, selection.value),
        );
        if (exists) {
          commit(
            prev.filter(
              (f) =>
                !(
                  f.fieldId === selection.fieldId &&
                  getOperator(f) === "exclude" &&
                  Object.is(f.value, selection.value)
                ),
            ),
          );
        } else {
          const withoutFieldIncludes = prev.filter(
            (f) => !(f.fieldId === selection.fieldId && getOperator(f) === "include"),
          );
          commit([...withoutFieldIncludes, { ...selection, operator: "exclude" }]);
        }
        return;
      }

      const existingInclude = prev.find(
        (f) => f.fieldId === selection.fieldId && getOperator(f) === "include",
      );
      if (existingInclude && Object.is(existingInclude.value, selection.value)) {
        commit(prev.filter((f) => f.fieldId !== selection.fieldId));
        return;
      }

      const firstIndex = prev.findIndex((f) => f.fieldId === selection.fieldId);
      if (firstIndex >= 0) {
        const next: CrossFilterSelection[] = [];
        let inserted = false;
        for (const f of prev) {
          if (f.fieldId === selection.fieldId) {
            if (!inserted) {
              next.push(selection);
              inserted = true;
            }
          } else {
            next.push(f);
          }
        }
        commit(next);
      } else {
        commit([...prev, selection]);
      }
    },
    [commit],
  );

  const setFilter = useCallback(
    (selection: CrossFilterSelection) => {
      if (!enabledRef.current) return;
      if (getOperator(selection) === "exclude") {
        excludeFilter(selection);
        return;
      }
      const prev = filtersRef.current;
      const firstIndex = prev.findIndex((f) => f.fieldId === selection.fieldId);
      if (firstIndex >= 0) {
        const next: CrossFilterSelection[] = [];
        let inserted = false;
        for (const f of prev) {
          if (f.fieldId === selection.fieldId) {
            if (!inserted) {
              next.push(selection);
              inserted = true;
            }
          } else {
            next.push(f);
          }
        }
        commit(next);
      } else {
        commit([...prev, selection]);
      }
    },
    [commit, excludeFilter],
  );

  const removeFilter = useCallback(
    (fieldId: string, value?: Scalar, operator?: CrossFilterOperator) => {
      const prev = filtersRef.current;
      const next = prev.filter((f) => {
        if (f.fieldId !== fieldId) return true;
        if (value === undefined && operator === undefined) return false;
        const valueMatches = value === undefined || Object.is(f.value, value);
        const opMatches = operator === undefined || getOperator(f) === operator;
        return !(valueMatches && opMatches);
      });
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
      filters.some(
        (f) => f.fieldId === fieldId && getOperator(f) === "include" && Object.is(f.value, value),
      ),
    [filters],
  );

  const isExcluded = useCallback(
    (fieldId: string, value: Scalar): boolean =>
      filters.some(
        (f) => f.fieldId === fieldId && getOperator(f) === "exclude" && Object.is(f.value, value),
      ),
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
      excludeFilter,
      removeFilter,
      clearFilters,
      isSelected,
      isExcluded,
      getFiltersForChart,
    }),
    [
      filters,
      toggleFilter,
      setFilter,
      excludeFilter,
      removeFilter,
      clearFilters,
      isSelected,
      isExcluded,
      getFiltersForChart,
    ],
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
 * Filters `dataset.rows` against active include/exclude cross-filters whose fields exist
 * on the dataset. Updates `completeness.returnedRows` (and `totalRows` when previously
 * complete) truthfully without ever re-aggregating non-additive measures client-side.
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
    applicable.every((filter) =>
      filter.operator === "exclude"
        ? !Object.is(row[filter.fieldId], filter.value)
        : Object.is(row[filter.fieldId], filter.value),
    ),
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
  border: "1px solid var(--border)",
  backgroundColor: "var(--muted)",
  color: "var(--card-foreground)",
  fontSize: "12px",
};

const pillStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "2px 6px 2px 8px",
  borderRadius: "9999px",
  border: "1px solid var(--border)",
  backgroundColor: "var(--card)",
  color: "var(--card-foreground)",
  fontSize: "12px",
  fontWeight: 500,
  lineHeight: 1.4,
};

const excludePillStyle: CSSProperties = {
  ...pillStyle,
  borderColor: "var(--destructive)",
  color: "var(--destructive)",
};

const excludeTextStyle: CSSProperties = {
  textDecoration: "line-through",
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
  backgroundColor: "var(--secondary)",
  color: "var(--secondary-foreground)",
  fontSize: "12px",
  fontWeight: 600,
  cursor: "pointer",
  lineHeight: 1,
};

const excludeRemoveButtonStyle: CSSProperties = {
  ...removeButtonStyle,
  color: "var(--destructive)",
};

const clearAllButtonStyle: CSSProperties = {
  marginLeft: "auto",
  padding: "2px 8px",
  borderRadius: "6px",
  border: "1px solid var(--border)",
  backgroundColor: "var(--card)",
  color: "var(--card-foreground)",
  fontSize: "12px",
  fontWeight: 500,
  cursor: "pointer",
  lineHeight: 1.4,
};

/**
 * Displays active include and exclude cross-filter pills with individual removal buttons
 * and a "Clear all" control. Automatically hides when `crossFilter` is disabled or empty.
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
      {activeFilters.map((filter) => {
        const operator = getOperator(filter);
        const isExclude = operator === "exclude";
        const valueText = formatFilterValue(filter);
        const pillKey = `${filter.fieldId}:${operator}:${String(filter.value)}`;
        return (
          <span
            key={pillKey}
            data-operator={operator}
            style={isExclude ? excludePillStyle : pillStyle}
          >
            {isExclude ? (
              <span style={excludeTextStyle}>{`${filter.label}: not ${valueText}`}</span>
            ) : (
              <span>{`${filter.label}: ${valueText}`}</span>
            )}
            <button
              type="button"
              aria-label={
                isExclude
                  ? `Remove exclude ${filter.label} ${valueText} filter`
                  : `Remove ${filter.label} filter`
              }
              onClick={() => handleRemove(filter.fieldId, filter.value, operator)}
              style={isExclude ? excludeRemoveButtonStyle : removeButtonStyle}
            >
              <span aria-hidden="true">×</span>
            </button>
          </span>
        );
      })}
      <button type="button" onClick={handleClearAll} style={clearAllButtonStyle}>
        Clear all
      </button>
    </section>
  );
}
