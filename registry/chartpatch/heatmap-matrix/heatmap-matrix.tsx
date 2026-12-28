"use client";

import type { ChartDataset, HeatmapSpec } from "@chartpatch/core";
import {
  buildMarkContextMenuEvent,
  type ChartMarkContextMenuEvent,
  type ChartSelection,
  useChartModel,
  useForcedColors,
} from "@chartpatch/react";
import * as React from "react";
import {
  ChartCard,
  type ChartCardProps,
  type ChartCardSize,
} from "@/components/chartpatch/chart-card/chart-card";
import { cn } from "@/lib/utils";

/** Variants this block implements (`meta.variants` in the registry item). */
export const HEATMAP_MATRIX_VARIANTS = ["default", "dotted"] as const;

export interface HeatmapMatrixProps {
  dataset: ChartDataset;
  /** A heatmap ChartSpec over two distinct dimensions (at most 24×24 bins, 400 cells). */
  spec: HeatmapSpec;
  size?: ChartCardSize;
  status?: ChartCardProps["status"];
  error?: ChartCardProps["error"];
  stale?: boolean;
  onRetry?: () => void;
  onSelect?: (selection: ChartSelection) => void;
  onMarkContextMenu?: (event: ChartMarkContextMenuEvent) => void;
  tooltipHint?: string;
  actions?: React.ReactNode;
  locale?: string;
  className?: string;
}

/**
 * Accessible 2D matrix with SVG cell fills, contrast-safe sequential and zero-anchored
 * diverging color ramps built from CSS theme tokens, keyboard arrow-key navigation, and
 * exact-value readout.
 */
export function HeatmapMatrix({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  onMarkContextMenu,
  tooltipHint,
  className,
  ...card
}: HeatmapMatrixProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const forced = useForcedColors();
  const id = React.useId().replace(/:/g, "");
  const [focusIndex, setFocusIndex] = React.useState(0);
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null);
  const buttonRefs = React.useRef<(HTMLButtonElement | null)[]>([]);

  const heatmap = model.heatmap;
  const cols = heatmap?.xLabels.length ?? 0;
  const rows = heatmap?.yLabels.length ?? 0;
  const cells = heatmap?.cells ?? [];
  const scale = heatmap?.scale ?? "sequential";
  const dotted = model.variant === "dotted" && !forced;
  const dotPatternId = `${id}-hm-dots`;
  const showCellText = model.showLabels && size !== "sm" && cols <= 8 && rows <= 8;
  const activeCell = activeIndex !== null ? cells[activeIndex] : undefined;
  const hint = tooltipHint?.trim() || undefined;

  const moveFocus = (next: number) => {
    const clamped = Math.max(0, Math.min(cells.length - 1, next));
    setFocusIndex(clamped);
    setActiveIndex(clamped);
    buttonRefs.current[clamped]?.focus();
  };

  const triggerMarkContextMenu = (
    idx: number,
    anchor: { x: number; y: number },
    trigger: "contextmenu" | "keyboard",
    preventDefault: () => void,
  ) => {
    if (!onMarkContextMenu) return;
    const datum = model.data[idx];
    if (!datum) return;
    const markEvent = buildMarkContextMenuEvent({
      model,
      dataset,
      datum,
      index: idx,
      anchor,
      trigger,
    });
    if (!markEvent) return;
    preventDefault();
    onMarkContextMenu(markEvent);
  };

  return (
    <ChartCard
      model={model}
      dataset={dataset}
      size={size}
      skeleton="table"
      description={model.spec?.description}
      locale={locale}
      className={className}
      {...card}
    >
      {heatmap && cols > 0 && rows > 0 ? (
        <div className="flex h-full w-full flex-col gap-2">
          {dotted ? (
            <svg width="0" height="0" aria-hidden="true" className="absolute">
              <defs>
                <pattern id={dotPatternId} width="6" height="6" patternUnits="userSpaceOnUse">
                  <circle cx="3" cy="3" r="1.05" fill="var(--background)" fillOpacity={0.35} />
                </pattern>
              </defs>
            </svg>
          ) : null}

          <div className="min-h-0 flex-1 overflow-auto">
            <table
              aria-label={model.title}
              className="h-full w-full table-fixed border-separate border-spacing-1 select-none"
            >
              <thead>
                <tr>
                  <th
                    scope="col"
                    className={cn(
                      "font-normal text-muted-foreground",
                      size === "sm" ? "w-16" : "w-24",
                    )}
                  >
                    <span className="sr-only">Row</span>
                  </th>
                  {heatmap.xLabels.map((label, xi) => (
                    <th
                      key={`x-${xi}`}
                      scope="col"
                      title={label}
                      className="truncate pb-1 text-center text-[11px] font-medium text-muted-foreground"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {heatmap.yLabels.map((yLabel, yi) => (
                  <tr key={`y-${yi}`}>
                    <th
                      scope="row"
                      title={yLabel}
                      className="truncate pr-1.5 text-right text-[11px] font-medium text-muted-foreground"
                    >
                      {yLabel}
                    </th>
                    {heatmap.xLabels.map((_, xi) => {
                      const idx = yi * cols + xi;
                      const cell = cells[idx]!;
                      const mag = Math.abs(cell.intensity);
                      const isActive = activeIndex === idx;
                      const fill =
                        cell.value === null
                          ? "var(--muted)"
                          : scale === "diverging" && cell.intensity < 0
                            ? "var(--chart-2)"
                            : "var(--chart-1)";
                      const fillOpacity =
                        cell.value === null
                          ? 1
                          : scale === "diverging" && cell.intensity === 0
                            ? 0
                            : 0.16 + mag * 0.76;
                      const highContrast = cell.value !== null && mag >= 0.55;
                      const datum = model.data[idx];

                      return (
                        <td key={`${yi}-${xi}`} className="h-full p-0 align-middle">
                          <button
                            ref={(el) => {
                              buttonRefs.current[idx] = el;
                            }}
                            type="button"
                            tabIndex={idx === focusIndex ? 0 : -1}
                            aria-label={`${cell.yLabel}, ${cell.xLabel}: ${cell.text}`}
                            onMouseEnter={() => setActiveIndex(idx)}
                            onMouseLeave={() => setActiveIndex(null)}
                            onFocus={() => {
                              setFocusIndex(idx);
                              setActiveIndex(idx);
                            }}
                            onClick={() => {
                              setFocusIndex(idx);
                              setActiveIndex(idx);
                              const selection = datum ? model.toSelection(datum) : null;
                              if (selection) onSelect?.(selection);
                            }}
                            onContextMenu={
                              onMarkContextMenu
                                ? (e) =>
                                    triggerMarkContextMenu(
                                      idx,
                                      { x: e.clientX, y: e.clientY },
                                      "contextmenu",
                                      () => e.preventDefault(),
                                    )
                                : undefined
                            }
                            onKeyDown={(e) => {
                              if (e.key === "ArrowRight") {
                                e.preventDefault();
                                if (xi < cols - 1) moveFocus(idx + 1);
                              } else if (e.key === "ArrowLeft") {
                                e.preventDefault();
                                if (xi > 0) moveFocus(idx - 1);
                              } else if (e.key === "ArrowDown") {
                                e.preventDefault();
                                if (yi < rows - 1) moveFocus(idx + cols);
                              } else if (e.key === "ArrowUp") {
                                e.preventDefault();
                                if (yi > 0) moveFocus(idx - cols);
                              } else if (e.key === "Home") {
                                e.preventDefault();
                                moveFocus(yi * cols);
                              } else if (e.key === "End") {
                                e.preventDefault();
                                moveFocus(yi * cols + (cols - 1));
                              } else if (
                                onMarkContextMenu &&
                                ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu")
                              ) {
                                const rect = e.currentTarget.getBoundingClientRect();
                                triggerMarkContextMenu(
                                  idx,
                                  { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
                                  "keyboard",
                                  () => e.preventDefault(),
                                );
                              }
                            }}
                            className={cn(
                              "relative flex h-full min-h-6 w-full items-center justify-center overflow-hidden rounded border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              isActive ? "border-foreground/80" : "border-border/40",
                              highContrast ? "text-background" : "text-foreground",
                              (onSelect || onMarkContextMenu) && "cursor-pointer",
                            )}
                          >
                            {cell.value !== null ? (
                              <svg
                                viewBox="0 0 100 40"
                                preserveAspectRatio="none"
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 h-full w-full"
                              >
                                <rect
                                  width="100"
                                  height="40"
                                  fill={fill}
                                  fillOpacity={fillOpacity}
                                />
                                {dotted ? (
                                  <rect width="100" height="40" fill={`url(#${dotPatternId})`} />
                                ) : null}
                              </svg>
                            ) : null}
                            {showCellText ? (
                              <span className="relative z-10 font-mono text-[11px] font-medium tabular-nums">
                                {cell.text}
                              </span>
                            ) : null}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-1.5 text-xs text-muted-foreground tabular-nums">
            <span role="status" aria-live="polite" className="truncate">
              {activeCell ? (
                <>
                  <strong className="font-medium text-foreground">
                    {activeCell.yLabel} · {activeCell.xLabel}
                  </strong>
                  : <span className="font-mono text-foreground">{activeCell.text}</span>
                </>
              ) : (
                (hint ?? "Focus or hover a cell for exact value")
              )}
            </span>
            {model.legend === "show" ? (
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="font-mono text-[11px]">
                  {model.formatValue("s0", heatmap.min)}
                </span>
                <div
                  className="h-2.5 w-20 rounded-xs border border-border/50"
                  style={{
                    background:
                      scale === "diverging"
                        ? "linear-gradient(to right, var(--chart-2), var(--muted), var(--chart-1))"
                        : "linear-gradient(to right, var(--muted), var(--chart-1))",
                  }}
                />
                <span className="font-mono text-[11px]">
                  {model.formatValue("s0", heatmap.max)}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </ChartCard>
  );
}
