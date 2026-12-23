"use client";

import type { Variant } from "@chartpatch/core";
import { type SeriesModel, useForcedColors } from "@chartpatch/react";
import * as React from "react";

/**
 * SVG definitions for the closed variant vocabulary (SPEC.md §10.5): gradient fades, dot and
 * hatch patterns, and a soft glow filter. Fills reference `--color-<key>` from ChartConfig.
 * Under forced colors every variant degrades to solid fills and strokes.
 */
export function useSeriesPaint(
  variant: Variant,
  series: SeriesModel[],
  direction: "vertical" | "horizontal" = "vertical",
  /** `area` fades softly to transparent; `bar` keeps the mark solid near its end. */
  surface: "bar" | "area" | "area-strong" = "bar",
) {
  const forced = useForcedColors();
  const id = React.useId().replace(/:/g, "");
  const effective: Variant = forced && variant !== "dashed" ? "default" : variant;
  const solid = (key: string) => `var(--color-${key})`;
  const fill = (key: string) =>
    effective === "gradient" || effective === "dotted" || effective === "hatched"
      ? `url(#${id}-${effective}-${key})`
      : solid(key);
  const defs =
    effective === "default" || effective === "dashed" ? null : (
      <defs>
        {series.map((s) => (
          <SeriesDef
            key={s.key}
            surface={surface}
            id={id}
            variant={effective}
            seriesKey={s.key}
            direction={direction}
          />
        ))}
        {effective === "glow" ? (
          <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        ) : null}
      </defs>
    );
  return {
    variant: effective,
    defs,
    fill,
    stroke: solid,
    filter: effective === "glow" ? `url(#${id}-glow)` : undefined,
    strokeDasharray: effective === "dashed" ? "6 4" : undefined,
  };
}

function SeriesDef({
  surface,
  id,
  variant,
  seriesKey,
  direction,
}: {
  surface: "bar" | "area" | "area-strong";
  id: string;
  variant: Variant;
  seriesKey: string;
  direction: "vertical" | "horizontal";
}) {
  const color = `var(--color-${seriesKey})`;
  if (variant === "gradient") {
    const horizontal = direction === "horizontal";
    if (surface === "area" || surface === "area-strong") {
      return (
        <linearGradient id={`${id}-gradient-${seriesKey}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={surface === "area" ? 0.42 : 0.8} />
          <stop offset="100%" stopColor={color} stopOpacity={0.02} />
        </linearGradient>
      );
    }
    return (
      <linearGradient
        id={`${id}-gradient-${seriesKey}`}
        x1="0"
        y1="0"
        x2={horizontal ? "1" : "0"}
        y2={horizontal ? "0" : "1"}
      >
        <stop offset="0%" stopColor={color} stopOpacity={horizontal ? 0.3 : 0.9} />
        <stop offset="100%" stopColor={color} stopOpacity={horizontal ? 0.9 : 0.15} />
      </linearGradient>
    );
  }
  if (variant === "dotted") {
    return (
      <pattern id={`${id}-dotted-${seriesKey}`} width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="6" fill={color} fillOpacity={0.18} />
        <circle cx="3" cy="3" r="1.4" fill={color} />
      </pattern>
    );
  }
  if (variant === "hatched") {
    return (
      <pattern
        id={`${id}-hatched-${seriesKey}`}
        width="6"
        height="6"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <rect width="6" height="6" fill={color} fillOpacity={0.18} />
        <line x1="0" y1="0" x2="0" y2="6" stroke={color} strokeWidth="2.5" />
      </pattern>
    );
  }
  return null;
}

/** Hidden-series state for legend toggles. Hiding is presentation only; rows are unchanged. */
export function useHiddenSeries() {
  const [hidden, setHidden] = React.useState<ReadonlySet<string>>(() => new Set());
  const toggle = React.useCallback((key: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  return { hidden, toggle };
}

/**
 * Legend with swatches from `--color-<key>` (pattern fills cannot be CSS backgrounds). With
 * `onToggle`, each entry is a keyboard-operable button that shows or hides its series.
 */
export function SeriesLegend({
  series,
  hidden,
  onToggle,
}: {
  series: SeriesModel[];
  hidden?: ReadonlySet<string>;
  onToggle?: (key: string) => void;
}) {
  return (
    <ul className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-3 text-xs">
      {series.map((s) => {
        const off = hidden?.has(s.key) ?? false;
        const swatch = (
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-[2px]"
            style={{ background: `var(--color-${s.key})` }}
          />
        );
        return (
          <li key={s.key}>
            {onToggle ? (
              <button
                type="button"
                aria-pressed={!off}
                onClick={() => onToggle(s.key)}
                className="flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-accent focus-visible:outline-2 aria-[pressed=false]:opacity-45"
              >
                {swatch}
                <span className={off ? "line-through" : undefined}>{s.label}</span>
                <span className="sr-only">{off ? "(hidden)" : "(shown)"}</span>
              </button>
            ) : (
              <span className="flex items-center gap-1.5 px-1">
                {swatch}
                {s.label}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Axis tick that truncates long category labels and keeps the full text in an SVG `<title>`,
 * so truncated labels stay available to assistive technology and on hover (SPEC.md §10.4).
 * Use as `tick={(props) => <CategoryTick {...props} maxChars={14} />}`.
 */
export function CategoryTick(props: {
  x?: number | string;
  y?: number | string;
  payload?: { value?: unknown };
  textAnchor?: string;
  fill?: string;
  maxChars?: number;
  dy?: number | string;
}) {
  const { x = 0, y = 0, payload, textAnchor = "middle", fill, maxChars = 14, dy } = props;
  const full = String(payload?.value ?? "");
  const short = full.length > maxChars ? `${full.slice(0, maxChars - 1)}…` : full;
  return (
    <text
      x={x}
      y={y}
      dy={dy ?? (textAnchor === "end" ? 4 : 12)}
      textAnchor={textAnchor as "start" | "middle" | "end"}
      fill={fill ?? "currentColor"}
      // Keep Recharts' class so host styles and tests treat it like any other tick label.
      className="recharts-cartesian-axis-tick-value fill-muted-foreground text-xs"
    >
      {short !== full ? <title>{full}</title> : null}
      {short}
    </text>
  );
}
