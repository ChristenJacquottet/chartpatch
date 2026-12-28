"use client";

import type * as React from "react";
import { Cell, Legend, Pie, PieChart, Tooltip } from "recharts";
import { buildMarkContextMenuEvent, type MarkVisualState } from "../compiler/model.js";
import { usePrefersReducedMotion, useRevealOnce } from "../hooks/use-reduced-motion.js";
import { type PlotProps, TooltipBody } from "./common.js";

function sliceStateProps(state: MarkVisualState, reducedMotion: boolean) {
  const transition = reducedMotion
    ? undefined
    : { transition: "fill-opacity 160ms ease, stroke 160ms ease" };
  switch (state) {
    case "selected":
      return { fillOpacity: 1, stroke: "var(--ring)", strokeWidth: 2, style: transition };
    case "dimmed":
      return { fillOpacity: 0.35, stroke: "none", strokeWidth: 0, style: transition };
    case "excluded":
      return {
        fillOpacity: 0.08,
        stroke: "var(--muted-foreground)",
        strokeWidth: 1.5,
        strokeDasharray: "4 3",
        style: transition,
      };
    default:
      return { fillOpacity: 1, stroke: "none", strokeWidth: 0, style: transition };
  }
}

/** Donut plot for `ChartRenderer`. Validation already guarantees a complete, positive total. */
export function DonutPlot({
  model,
  dataset,
  onSelect,
  onMarkContextMenu,
  getMarkState,
  tooltipHint,
}: PlotProps) {
  const reveal = useRevealOnce(400);
  const reducedMotion = usePrefersReducedMotion();
  return (
    <PieChart accessibilityLayer>
      <Tooltip
        content={({ active, payload }) =>
          active && payload?.length ? (
            <TooltipBody
              model={model}
              items={payload.map((p) => ({
                key: String((p.payload as { key: string }).key),
                value: p.value,
              }))}
              tooltipHint={tooltipHint}
            />
          ) : null
        }
      />
      <Pie
        data={model.data}
        dataKey="value"
        nameKey="category"
        innerRadius="58%"
        outerRadius="85%"
        paddingAngle={2}
        strokeWidth={0}
        onClick={(_: unknown, i: number) => {
          const d = model.data[i];
          const sel = d ? model.toSelection(d) : null;
          if (sel) onSelect?.(sel);
        }}
        onContextMenu={
          onMarkContextMenu
            ? (_data: unknown, i: number, event: React.MouseEvent) => {
                const d = model.data[i];
                if (!d) return;
                const markEvent = dataset
                  ? buildMarkContextMenuEvent({
                      model,
                      dataset,
                      datum: d,
                      index: i,
                      ...(typeof d.key === "string" ? { seriesKey: d.key } : {}),
                      anchor: { x: event.clientX, y: event.clientY },
                      trigger: "contextmenu",
                    })
                  : null;
                if (markEvent) {
                  event.preventDefault();
                  onMarkContextMenu(markEvent);
                  return;
                }
                const sel = model.toSelection(d);
                if (!sel) return;
                event.preventDefault();
                onMarkContextMenu({
                  selection: sel,
                  displayLabel: d.category,
                  anchor: { x: event.clientX, y: event.clientY },
                  trigger: "contextmenu",
                });
              }
            : undefined
        }
        {...reveal}
      >
        {model.series.map((s, i) => {
          const datum = model.data[i];
          const state =
            getMarkState && datum
              ? (() => {
                  const sel = model.toSelection(datum);
                  return sel ? getMarkState(sel) : "default";
                })()
              : undefined;
          return (
            <Cell
              key={s.key}
              fill={s.color}
              {...(state !== undefined ? sliceStateProps(state, reducedMotion) : {})}
            />
          );
        })}
      </Pie>
      {model.legend === "show" ? <Legend /> : null}
    </PieChart>
  );
}
