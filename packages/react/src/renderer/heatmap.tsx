"use client";

import * as React from "react";
import { buildMarkContextMenuEvent } from "../compiler/model.js";
import type { PlotProps } from "./common.js";

/** Accessible 2D matrix heatmap for `ChartRenderer`. */
export function HeatmapPlot({ model, dataset, onSelect, onMarkContextMenu }: PlotProps) {
  const heatmap = model.heatmap;
  const [focusIndex, setFocusIndex] = React.useState(0);
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null);
  const buttonRefs = React.useRef<(HTMLButtonElement | null)[]>([]);

  const cols = heatmap?.xLabels.length ?? 0;
  const rows = heatmap?.yLabels.length ?? 0;
  const cells = heatmap?.cells ?? [];
  const scale = heatmap?.scale ?? "sequential";

  if (!heatmap || cols === 0 || rows === 0) return null;

  const activeCell = activeIndex !== null ? cells[activeIndex] : undefined;
  const moveFocus = (next: number) => {
    const clamped = Math.max(0, Math.min(cells.length - 1, next));
    setFocusIndex(clamped);
    setActiveIndex(clamped);
    buttonRefs.current[clamped]?.focus();
  };

  const emitContextMenu = (
    idx: number,
    anchor: { x: number; y: number },
    trigger: "contextmenu" | "keyboard",
    preventDefault: () => void,
  ) => {
    if (!onMarkContextMenu) return;
    const datum = model.data[idx];
    if (!datum) return;
    const markEvent = dataset
      ? buildMarkContextMenuEvent({
          model,
          dataset,
          datum,
          index: idx,
          anchor,
          trigger,
        })
      : null;
    if (markEvent) {
      preventDefault();
      onMarkContextMenu(markEvent);
      return;
    }
    const sel = model.toSelection(datum);
    if (!sel) return;
    preventDefault();
    onMarkContextMenu({
      selection: sel,
      displayLabel: datum.category,
      anchor,
      trigger,
    });
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        width: "100%",
        gap: 6,
      }}
    >
      <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
        <table
          aria-label={model.title}
          style={{
            width: "100%",
            height: "100%",
            borderCollapse: "separate",
            borderSpacing: 3,
            tableLayout: "fixed",
          }}
        >
          <thead>
            <tr>
              <th scope="col" style={{ width: 88, fontSize: 11, fontWeight: 500 }} />
              {heatmap.xLabels.map((label, xi) => (
                <th
                  key={`x-${xi}`}
                  scope="col"
                  style={{
                    fontSize: 11,
                    fontWeight: 500,
                    color: "var(--muted-foreground, currentColor)",
                    textAlign: "center",
                    paddingBottom: 2,
                  }}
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
                  style={{
                    fontSize: 11,
                    fontWeight: 500,
                    color: "var(--muted-foreground, currentColor)",
                    textAlign: "right",
                    paddingRight: 6,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {yLabel}
                </th>
                {heatmap.xLabels.map((_, xi) => {
                  const idx = yi * cols + xi;
                  const cell = cells[idx]!;
                  const mag = Math.abs(cell.intensity);
                  const fill =
                    cell.value === null
                      ? "var(--muted, Canvas)"
                      : scale === "diverging" && cell.intensity < 0
                        ? "var(--chart-2)"
                        : "var(--chart-1)";
                  const fillOpacity =
                    cell.value === null
                      ? 1
                      : scale === "diverging" && cell.intensity === 0
                        ? 0
                        : 0.16 + mag * 0.76;
                  const textColor =
                    cell.value !== null && mag >= 0.55
                      ? "var(--background, Canvas)"
                      : "var(--foreground, CanvasText)";
                  const datum = model.data[idx];

                  return (
                    <td key={`${yi}-${xi}`} style={{ padding: 0, height: "100%" }}>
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
                          const sel = datum ? model.toSelection(datum) : null;
                          if (sel) onSelect?.(sel);
                        }}
                        onContextMenu={
                          onMarkContextMenu
                            ? (e) =>
                                emitContextMenu(
                                  idx,
                                  { x: e.clientX, y: e.clientY },
                                  "contextmenu",
                                  () => e.preventDefault(),
                                )
                            : undefined
                        }
                        onKeyDown={(e) => {
                          if (e.key === "ArrowRight" && xi < cols - 1) {
                            e.preventDefault();
                            moveFocus(idx + 1);
                          } else if (e.key === "ArrowLeft" && xi > 0) {
                            e.preventDefault();
                            moveFocus(idx - 1);
                          } else if (e.key === "ArrowDown" && yi < rows - 1) {
                            e.preventDefault();
                            moveFocus(idx + cols);
                          } else if (e.key === "ArrowUp" && yi > 0) {
                            e.preventDefault();
                            moveFocus(idx - cols);
                          } else if (
                            onMarkContextMenu &&
                            ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu")
                          ) {
                            const rect = e.currentTarget.getBoundingClientRect();
                            emitContextMenu(
                              idx,
                              { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
                              "keyboard",
                              () => e.preventDefault(),
                            );
                          }
                        }}
                        style={{
                          position: "relative",
                          width: "100%",
                          height: "100%",
                          minHeight: 26,
                          borderRadius: 4,
                          border: "1px solid var(--border, GrayText)",
                          background: "var(--muted, Canvas)",
                          color: textColor,
                          padding: 0,
                          overflow: "hidden",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: onSelect ? "pointer" : "default",
                        }}
                      >
                        {cell.value !== null ? (
                          <svg
                            viewBox="0 0 100 40"
                            preserveAspectRatio="none"
                            aria-hidden="true"
                            style={{
                              position: "absolute",
                              inset: 0,
                              width: "100%",
                              height: "100%",
                              pointerEvents: "none",
                            }}
                          >
                            <rect width="100" height="40" fill={fill} fillOpacity={fillOpacity} />
                          </svg>
                        ) : null}
                        {cols <= 8 && rows <= 8 ? (
                          <span
                            style={{
                              position: "relative",
                              zIndex: 1,
                              fontSize: 11,
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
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
      <div
        role="status"
        aria-live="polite"
        style={{
          fontSize: 12,
          opacity: 0.8,
          minHeight: 18,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {activeCell
          ? `${activeCell.yLabel} · ${activeCell.xLabel}: ${activeCell.text}`
          : `${model.formatValue("s0", heatmap.min)} to ${model.formatValue("s0", heatmap.max)}`}
      </div>
    </div>
  );
}
