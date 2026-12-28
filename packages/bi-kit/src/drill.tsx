"use client";

import type { Scalar } from "@chartpatch/core";
import {
  type CSSProperties,
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useBiFeatures } from "./features.js";

export interface DrillLevel {
  id: string;
  label: string;
  dimensionField: string;
}

export interface DrillStep {
  levelId: string;
  levelLabel: string;
  dimensionField: string;
  value: Scalar;
  displayValue?: string;
  /** Target breakdown dimension chosen when drilling from this step (Drill Anywhere). */
  nextDimensionField?: string;
}

export interface DrillState {
  levels: readonly DrillLevel[];
  path: readonly DrillStep[];
  currentLevel: DrillLevel;
  currentDepth: number;
  canDrillFurther: boolean;
  activeFilters: Record<string, Scalar>;
  /**
   * Dimensions still available to drill into from the current level.
   * When `availableDimensions` is provided, contains every pool dimension not yet
   * used in `path` and not the active axis. Otherwise contains the next linear level.
   */
  remainingDimensions: readonly DrillLevel[];
}

export interface UseDrillDownOptions {
  levels: readonly DrillLevel[];
  /**
   * Optional pool of drillable dimensions for multi-dimension "Drill Anywhere".
   * When omitted, behaves identically to the linear `levels` hierarchy.
   */
  availableDimensions?: readonly DrillLevel[];
  initialPath?: readonly DrillStep[];
  /** Let an unhandled Escape step back one level. Off by default. */
  escapeToStepBack?: boolean;
  enabled?: boolean;
  onDrillChange?: (state: DrillState) => void;
}

export interface UseDrillDownReturn extends DrillState {
  drillInto: (
    value: Scalar,
    displayValue?: string,
    targetDimension?: DrillLevel | string,
  ) => boolean;
  jumpTo: (depth: number) => void;
  stepBack: () => void;
  reset: () => void;
}

export interface DrillBreadcrumbProps {
  levels: readonly DrillLevel[];
  path: readonly DrillStep[];
  onJumpTo: (depth: number) => void;
  onReset?: () => void;
  rootLabel?: string;
  /** Active breakdown level (helpful in Drill Anywhere mode when deviating from linear `levels`). */
  currentLevel?: DrillLevel;
  /** Optional pool of dimensions used to resolve `step.nextDimensionField` labels. */
  availableDimensions?: readonly DrillLevel[];
  enabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

function ownsEscape(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !==
      null
  );
}

function hasOpenDialog(): boolean {
  for (const dialog of document.querySelectorAll(
    'dialog[open], [role="dialog"], [role="alertdialog"]',
  )) {
    if (dialog.closest('[hidden], [inert], [aria-hidden="true"], dialog:not([open])')) continue;
    const style = window.getComputedStyle(dialog);
    if (style.display !== "none" && style.visibility !== "hidden") return true;
  }
  return false;
}

function dedupeLevels(list: readonly DrillLevel[]): DrillLevel[] {
  const seen = new Set<string>();
  const result: DrillLevel[] = [];
  for (const level of list) {
    if (seen.has(level.dimensionField)) continue;
    seen.add(level.dimensionField);
    result.push(level);
  }
  return result;
}

function maxDrillDepth(
  levels: readonly DrillLevel[],
  availableDimensions?: readonly DrillLevel[],
): number {
  if (availableDimensions && availableDimensions.length > 0) {
    const first = levels[0];
    const pool = dedupeLevels(first ? [first, ...availableDimensions] : availableDimensions);
    return Math.max(0, pool.length - 1);
  }
  return Math.max(0, levels.length - 1);
}

function clampPath(
  path: readonly DrillStep[],
  levels: readonly DrillLevel[],
  availableDimensions?: readonly DrillLevel[],
): readonly DrillStep[] {
  const maxDepth = maxDrillDepth(levels, availableDimensions);
  return path.length > maxDepth ? path.slice(0, maxDepth) : path;
}

function buildActiveFilters(path: readonly DrillStep[]): Record<string, Scalar> {
  const filters: Record<string, Scalar> = {};
  for (const step of path) {
    filters[step.dimensionField] = step.value;
  }
  return filters;
}

function findDimensionInPool(
  pool: readonly DrillLevel[],
  dimensionField: string,
): DrillLevel | undefined {
  return pool.find((d) => d.dimensionField === dimensionField || d.id === dimensionField);
}

function computeDrillState(
  levels: readonly DrillLevel[],
  availableDimensions: readonly DrillLevel[] | undefined,
  path: readonly DrillStep[],
  isEnabled: boolean,
): DrillState {
  const firstLevel = levels[0];
  if (!firstLevel) {
    throw new RangeError("useDrillDown requires at least one DrillLevel.");
  }

  const clampedPath = clampPath(path, levels, availableDimensions);
  const currentDepth = clampedPath.length;
  const hasPool = availableDimensions !== undefined && availableDimensions.length > 0;
  const lookupPool = hasPool ? dedupeLevels([...levels, ...availableDimensions]) : levels;

  const lastStep = clampedPath[clampedPath.length - 1];
  let currentLevel: DrillLevel;
  if (lastStep?.nextDimensionField) {
    currentLevel =
      findDimensionInPool(lookupPool, lastStep.nextDimensionField) ??
      levels[currentDepth] ??
      levels[levels.length - 1] ??
      firstLevel;
  } else {
    currentLevel = levels[currentDepth] ?? levels[levels.length - 1] ?? firstLevel;
  }

  let remainingDimensions: readonly DrillLevel[];
  if (hasPool) {
    const usedFields = new Set<string>(clampedPath.map((step) => step.dimensionField));
    usedFields.add(currentLevel.dimensionField);
    remainingDimensions = dedupeLevels(availableDimensions).filter(
      (dim) => !usedFields.has(dim.dimensionField),
    );
  } else {
    const nextLinear = levels[currentDepth + 1];
    remainingDimensions = nextLinear ? [nextLinear] : [];
  }

  return {
    levels,
    path: clampedPath,
    currentLevel,
    currentDepth,
    canDrillFurther: isEnabled && remainingDimensions.length > 0,
    activeFilters: buildActiveFilters(clampedPath),
    remainingDimensions,
  };
}

/**
 * Manages a multi-level dimension drill-down stack (both linear hierarchies and
 * multi-dimension "Drill Anywhere" via `availableDimensions`) and emits governed
 * `activeFilters` on every transition so callers can execute server-side queries safely.
 */
export function useDrillDown(options: UseDrillDownOptions): UseDrillDownReturn {
  const { levels, availableDimensions, initialPath, enabled, escapeToStepBack, onDrillChange } =
    options;
  if (levels.length === 0) {
    throw new RangeError("useDrillDown requires at least one DrillLevel.");
  }

  const features = useBiFeatures();
  const isEnabled = enabled ?? features.drillDown;

  const [path, setPath] = useState<readonly DrillStep[]>(() =>
    clampPath(initialPath ?? [], levels, availableDimensions),
  );

  const state = useMemo(
    () => computeDrillState(levels, availableDimensions, path, isEnabled),
    [levels, availableDimensions, path, isEnabled],
  );

  const levelsRef = useRef(levels);
  levelsRef.current = levels;

  const availableDimensionsRef = useRef(availableDimensions);
  availableDimensionsRef.current = availableDimensions;

  const enabledRef = useRef(isEnabled);
  enabledRef.current = isEnabled;

  const onDrillChangeRef = useRef(onDrillChange);
  onDrillChangeRef.current = onDrillChange;

  const pathRef = useRef<readonly DrillStep[]>(state.path);
  pathRef.current = state.path;

  const drillInto = useCallback(
    (value: Scalar, displayValue?: string, targetDimension?: DrillLevel | string): boolean => {
      if (!enabledRef.current) return false;
      const currentLevels = levelsRef.current;
      const currentPool = availableDimensionsRef.current;
      const currentState = computeDrillState(
        currentLevels,
        currentPool,
        pathRef.current,
        enabledRef.current,
      );
      if (currentState.remainingDimensions.length === 0) return false;

      let chosenTarget: DrillLevel | undefined;
      if (targetDimension !== undefined) {
        const key =
          typeof targetDimension === "string" ? targetDimension : targetDimension.dimensionField;
        chosenTarget = currentState.remainingDimensions.find(
          (dim) => dim.dimensionField === key || dim.id === key,
        );
        if (!chosenTarget) return false;
      } else {
        const nextLinear = currentLevels[currentState.currentDepth + 1];
        chosenTarget =
          (nextLinear &&
            currentState.remainingDimensions.find(
              (dim) => dim.dimensionField === nextLinear.dimensionField,
            )) ??
          currentState.remainingDimensions[0];
      }

      if (!chosenTarget) return false;

      const activeLevel = currentState.currentLevel;
      const useNextDimField =
        targetDimension !== undefined || (currentPool !== undefined && currentPool.length > 0);

      const step: DrillStep = {
        levelId: activeLevel.id,
        levelLabel: activeLevel.label,
        dimensionField: activeLevel.dimensionField,
        value,
        ...(displayValue !== undefined ? { displayValue } : {}),
        ...(useNextDimField ? { nextDimensionField: chosenTarget.dimensionField } : {}),
      };
      const nextPath = [...currentState.path, step];
      pathRef.current = nextPath;
      setPath(nextPath);
      onDrillChangeRef.current?.(
        computeDrillState(currentLevels, currentPool, nextPath, enabledRef.current),
      );
      return true;
    },
    [],
  );

  const jumpTo = useCallback((depth: number): void => {
    const currentLevels = levelsRef.current;
    const currentPool = availableDimensionsRef.current;
    const prevPath = clampPath(pathRef.current, currentLevels, currentPool);
    const target = Number.isFinite(depth)
      ? Math.max(0, Math.min(Math.trunc(depth), prevPath.length))
      : 0;
    if (target === prevPath.length) return;

    const nextPath = prevPath.slice(0, target);
    pathRef.current = nextPath;
    setPath(nextPath);
    onDrillChangeRef.current?.(
      computeDrillState(currentLevels, currentPool, nextPath, enabledRef.current),
    );
  }, []);

  const stepBack = useCallback((): void => {
    const prevPath = clampPath(pathRef.current, levelsRef.current, availableDimensionsRef.current);
    if (prevPath.length === 0) return;
    jumpTo(prevPath.length - 1);
  }, [jumpTo]);

  useEffect(() => {
    if (
      !escapeToStepBack ||
      !isEnabled ||
      state.currentDepth === 0 ||
      typeof window === "undefined"
    ) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        ownsEscape(event.target) ||
        ownsEscape(document.activeElement) ||
        hasOpenDialog()
      ) {
        return;
      }
      event.preventDefault();
      stepBack();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [escapeToStepBack, isEnabled, state.currentDepth, stepBack]);

  const reset = useCallback((): void => {
    jumpTo(0);
  }, [jumpTo]);

  return {
    ...state,
    drillInto,
    jumpTo,
    stepBack,
    reset,
  };
}

function formatStepLabel(step: DrillStep): string {
  if (step.displayValue !== undefined) return step.displayValue;
  if (step.value === null) return "Null";
  return String(step.value);
}

const navStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "8px",
  padding: "6px 10px",
  borderRadius: "8px",
  border: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--card, #ffffff)",
  color: "var(--card-foreground, #111827)",
  fontSize: "13px",
};

const listStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "4px",
  margin: 0,
  padding: 0,
  listStyle: "none",
};

const listItemStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
};

const separatorStyle: CSSProperties = {
  color: "var(--muted-foreground, #4b5563)",
  userSelect: "none",
  paddingInline: "2px",
};

const crumbButtonStyle: CSSProperties = {
  padding: "2px 6px",
  borderRadius: "6px",
  border: "1px solid transparent",
  backgroundColor: "transparent",
  color: "var(--muted-foreground, #4b5563)",
  fontSize: "13px",
  fontWeight: 500,
  cursor: "pointer",
  lineHeight: 1.4,
};

const activeCrumbStyle: CSSProperties = {
  ...crumbButtonStyle,
  backgroundColor: "var(--muted, #f3f4f6)",
  color: "var(--card-foreground, #111827)",
  fontWeight: 600,
};

const levelHintStyle: CSSProperties = {
  color: "var(--muted-foreground, #4b5563)",
  fontSize: "12px",
  paddingLeft: "4px",
};

const resetButtonStyle: CSSProperties = {
  marginLeft: "auto",
  padding: "2px 8px",
  borderRadius: "6px",
  border: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--secondary, #e5e7eb)",
  color: "var(--secondary-foreground, #111827)",
  fontSize: "12px",
  fontWeight: 500,
  cursor: "pointer",
  lineHeight: 1.4,
};

/**
 * Accessible breadcrumb trail for navigating active drill-down hierarchies.
 * Automatically hides when the `drillDown` feature flag is disabled.
 */
export function DrillBreadcrumb({
  levels,
  path,
  onJumpTo,
  onReset,
  rootLabel,
  currentLevel,
  availableDimensions,
  enabled,
  className,
  style,
}: DrillBreadcrumbProps): ReactElement | null {
  const features = useBiFeatures();
  const isEnabled = enabled ?? features.drillDown;
  const firstLevel = levels[0];

  if (!isEnabled || !firstLevel) return null;

  const rootText = rootLabel ?? firstLevel.label;
  const lastStep = path[path.length - 1];
  const lookupPool = availableDimensions ? [...levels, ...availableDimensions] : levels;
  const currentBreakdownLevel =
    path.length > 0
      ? (currentLevel ??
        (lastStep?.nextDimensionField
          ? findDimensionInPool(lookupPool, lastStep.nextDimensionField)
          : undefined) ??
        levels[path.length])
      : undefined;

  return (
    <nav aria-label="Drill-down path" className={className} style={{ ...navStyle, ...style }}>
      <ol style={listStyle}>
        <li style={listItemStyle}>
          <button
            type="button"
            onClick={() => onJumpTo(0)}
            aria-current={path.length === 0 ? "location" : undefined}
            style={path.length === 0 ? activeCrumbStyle : crumbButtonStyle}
          >
            {rootText}
          </button>
        </li>
        {path.map((step, index) => {
          const depth = index + 1;
          const isCurrent = depth === path.length;
          return (
            <li key={`${step.levelId}-${depth}`} style={listItemStyle}>
              <span aria-hidden="true" style={separatorStyle}>
                /
              </span>
              <button
                type="button"
                onClick={() => onJumpTo(depth)}
                aria-current={isCurrent ? "location" : undefined}
                style={isCurrent ? activeCrumbStyle : crumbButtonStyle}
              >
                {formatStepLabel(step)}
              </button>
            </li>
          );
        })}
        {currentBreakdownLevel ? (
          <li style={listItemStyle}>
            <span style={levelHintStyle}>· {currentBreakdownLevel.label}</span>
          </li>
        ) : null}
      </ol>
      {path.length > 0 ? (
        <button type="button" onClick={onReset ?? (() => onJumpTo(0))} style={resetButtonStyle}>
          Reset
        </button>
      ) : null}
    </nav>
  );
}
