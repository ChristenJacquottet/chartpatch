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
}

export interface DrillState {
  levels: readonly DrillLevel[];
  path: readonly DrillStep[];
  currentLevel: DrillLevel;
  currentDepth: number;
  canDrillFurther: boolean;
  activeFilters: Record<string, Scalar>;
}

export interface UseDrillDownOptions {
  levels: readonly DrillLevel[];
  initialPath?: readonly DrillStep[];
  /** Let an unhandled Escape step back one level. Off by default. */
  escapeToStepBack?: boolean;
  enabled?: boolean;
  onDrillChange?: (state: DrillState) => void;
}

export interface UseDrillDownReturn extends DrillState {
  drillInto: (value: Scalar, displayValue?: string) => boolean;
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

function clampPath(path: readonly DrillStep[], levelCount: number): readonly DrillStep[] {
  const maxDepth = Math.max(0, levelCount - 1);
  return path.length > maxDepth ? path.slice(0, maxDepth) : path;
}

function buildActiveFilters(path: readonly DrillStep[]): Record<string, Scalar> {
  const filters: Record<string, Scalar> = {};
  for (const step of path) {
    filters[step.dimensionField] = step.value;
  }
  return filters;
}

function computeDrillState(
  levels: readonly DrillLevel[],
  path: readonly DrillStep[],
  isEnabled: boolean,
): DrillState {
  const firstLevel = levels[0];
  if (!firstLevel) {
    throw new RangeError("useDrillDown requires at least one DrillLevel.");
  }
  const clampedPath = clampPath(path, levels.length);
  const currentDepth = clampedPath.length;
  const maxDepth = levels.length - 1;
  const currentLevel = levels[currentDepth] ?? levels[maxDepth] ?? firstLevel;

  return {
    levels,
    path: clampedPath,
    currentLevel,
    currentDepth,
    canDrillFurther: isEnabled && currentDepth < maxDepth,
    activeFilters: buildActiveFilters(clampedPath),
  };
}

/**
 * Manages a multi-level dimension drill-down stack and emits governed `activeFilters`
 * on every transition so callers can execute server-side queries safely.
 */
export function useDrillDown(options: UseDrillDownOptions): UseDrillDownReturn {
  const { levels, initialPath, enabled, escapeToStepBack, onDrillChange } = options;
  if (levels.length === 0) {
    throw new RangeError("useDrillDown requires at least one DrillLevel.");
  }

  const features = useBiFeatures();
  const isEnabled = enabled ?? features.drillDown;

  const [path, setPath] = useState<readonly DrillStep[]>(() =>
    clampPath(initialPath ?? [], levels.length),
  );

  const state = useMemo(
    () => computeDrillState(levels, path, isEnabled),
    [levels, path, isEnabled],
  );

  const levelsRef = useRef(levels);
  levelsRef.current = levels;

  const enabledRef = useRef(isEnabled);
  enabledRef.current = isEnabled;

  const onDrillChangeRef = useRef(onDrillChange);
  onDrillChangeRef.current = onDrillChange;

  const pathRef = useRef<readonly DrillStep[]>(state.path);
  pathRef.current = state.path;

  const drillInto = useCallback((value: Scalar, displayValue?: string): boolean => {
    if (!enabledRef.current) return false;
    const currentLevels = levelsRef.current;
    const prevPath = clampPath(pathRef.current, currentLevels.length);
    if (prevPath.length >= currentLevels.length - 1) return false;

    const activeLevel = currentLevels[prevPath.length];
    if (!activeLevel) return false;

    const step: DrillStep = {
      levelId: activeLevel.id,
      levelLabel: activeLevel.label,
      dimensionField: activeLevel.dimensionField,
      value,
      ...(displayValue !== undefined ? { displayValue } : {}),
    };
    const nextPath = [...prevPath, step];
    pathRef.current = nextPath;
    setPath(nextPath);
    onDrillChangeRef.current?.(computeDrillState(currentLevels, nextPath, enabledRef.current));
    return true;
  }, []);

  const jumpTo = useCallback((depth: number): void => {
    const currentLevels = levelsRef.current;
    const prevPath = clampPath(pathRef.current, currentLevels.length);
    const target = Number.isFinite(depth)
      ? Math.max(0, Math.min(Math.trunc(depth), prevPath.length))
      : 0;
    if (target === prevPath.length) return;

    const nextPath = prevPath.slice(0, target);
    pathRef.current = nextPath;
    setPath(nextPath);
    onDrillChangeRef.current?.(computeDrillState(currentLevels, nextPath, enabledRef.current));
  }, []);

  const stepBack = useCallback((): void => {
    const prevPath = clampPath(pathRef.current, levelsRef.current.length);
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
  enabled,
  className,
  style,
}: DrillBreadcrumbProps): ReactElement | null {
  const features = useBiFeatures();
  const isEnabled = enabled ?? features.drillDown;
  const firstLevel = levels[0];

  if (!isEnabled || !firstLevel) return null;

  const rootText = rootLabel ?? firstLevel.label;
  const currentBreakdownLevel = path.length > 0 ? levels[path.length] : undefined;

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
