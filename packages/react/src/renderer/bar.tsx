"use client";

import type * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  buildMarkContextMenuEvent,
  type ChartDatum,
  type MarkVisualState,
} from "../compiler/model.js";
import { usePrefersReducedMotion, useRevealOnce } from "../hooks/use-reduced-motion.js";
import { axisTick, type PlotProps, TooltipBody } from "./common.js";

function markCellStyle(state: MarkVisualState, baseOpacity: number, reducedMotion: boolean) {
  const transition = reducedMotion
    ? undefined
    : { transition: "fill-opacity 160ms ease, stroke 160ms ease" };
  switch (state) {
    case "selected":
      return {
        fillOpacity: 1,
        stroke: "var(--ring)",
        strokeWidth: 2,
        style: transition,
      };
    case "dimmed":
      return {
        fillOpacity: 0.35 * baseOpacity,
        stroke: "none",
        strokeWidth: 0,
        style: transition,
      };
    case "excluded":
      return {
        fillOpacity: 0.08,
        stroke: "var(--muted-foreground)",
        strokeWidth: 1.5,
        strokeDasharray: "4 3",
        style: transition,
      };
    default:
      return {
        fillOpacity: baseOpacity,
        stroke: "none",
        strokeWidth: 0,
        style: transition,
      };
  }
}

/** Bar family plot (vertical/horizontal, grouped/stacked) for `ChartRenderer`. */
export function BarPlot({
  model,
  dataset,
  onSelect,
  onMarkContextMenu,
  getMarkState,
  referenceLines,
  tooltipHint,
}: PlotProps) {
  const reveal = useRevealOnce();
  const reducedMotion = usePrefersReducedMotion();
  const spec = model.spec?.type === "bar" ? model.spec : null;
  const horizontal = spec?.orientation === "horizontal";
  const stacked = spec?.stacking === "normal";
  const validLines = referenceLines?.filter((line) => Number.isFinite(line.value)) ?? [];

  return (
    <BarChart data={model.data} layout={horizontal ? "vertical" : "horizontal"} accessibilityLayer>
      {model.showGrid ? (
        <CartesianGrid
          vertical={horizontal}
          horizontal={!horizontal}
          strokeDasharray="3 3"
          strokeOpacity={0.4}
        />
      ) : null}
      {horizontal ? (
        <>
          <XAxis
            type="number"
            tick={axisTick}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => model.formatAxis(v)}
          />
          <YAxis
            type="category"
            dataKey="category"
            tick={axisTick}
            tickLine={false}
            axisLine={false}
            width={96}
          />
        </>
      ) : (
        <>
          <XAxis dataKey="category" tick={axisTick} tickLine={false} axisLine={false} />
          <YAxis
            tick={axisTick}
            tickLine={false}
            axisLine={false}
            width={56}
            tickFormatter={(v: number) => model.formatAxis(v)}
          />
        </>
      )}
      {validLines.map((line, idx) => (
        <ReferenceLine
          key={line.id ?? `ref-${idx}-${line.value}`}
          {...(horizontal ? { x: line.value } : { y: line.value })}
          ifOverflow="extendDomain"
          stroke={line.muted ? "var(--muted-foreground)" : "var(--foreground)"}
          strokeOpacity={line.muted ? 0.55 : 0.75}
          strokeWidth={line.muted ? 1 : 1.5}
          strokeDasharray="4 4"
          label={{
            value: line.label,
            position: "insideTopRight",
            fill: line.muted ? "var(--muted-foreground)" : "var(--foreground)",
            fontSize: 11,
          }}
        />
      ))}
      <Tooltip
        content={({ active, payload, label }) =>
          active && payload?.length ? (
            <TooltipBody
              model={model}
              label={String(label)}
              items={payload.map((p) => ({ key: String(p.dataKey), value: p.value }))}
              tooltipHint={tooltipHint}
            />
          ) : null
        }
      />
      {model.legend === "show" ? <Legend /> : null}
      {model.series.map((s, i) => (
        <Bar
          key={s.key}
          dataKey={s.key}
          name={s.label}
          fill={s.color}
          fillOpacity={s.opacity}
          stackId={stacked ? "stack" : undefined}
          radius={
            !stacked || i === model.series.length - 1
              ? horizontal
                ? [0, 6, 6, 0]
                : [6, 6, 0, 0]
              : 0
          }
          onClick={(_: unknown, index: number) => {
            const d = model.data[index] as ChartDatum | undefined;
            const sel = d ? model.toSelection(d, s.key) : null;
            if (sel) onSelect?.(sel);
          }}
          onContextMenu={
            onMarkContextMenu
              ? (_data: unknown, index: number, event: React.MouseEvent) => {
                  const d = model.data[index] as ChartDatum | undefined;
                  if (!d) return;
                  const markEvent = dataset
                    ? buildMarkContextMenuEvent({
                        model,
                        dataset,
                        datum: d,
                        index,
                        seriesKey: s.key,
                        anchor: { x: event.clientX, y: event.clientY },
                        trigger: "contextmenu",
                      })
                    : null;
                  if (markEvent) {
                    event.preventDefault();
                    onMarkContextMenu(markEvent);
                    return;
                  }
                  const sel = model.toSelection(d, s.key);
                  if (!sel) return;
                  event.preventDefault();
                  const val = typeof d[s.key] === "number" ? (d[s.key] as number) : null;
                  onMarkContextMenu({
                    selection: sel,
                    displayLabel: d.category,
                    measureFieldId: s.fieldId,
                    measureValue: val,
                    ...(val !== null ? { formattedValue: model.formatValue(s.key, val) } : {}),
                    anchor: { x: event.clientX, y: event.clientY },
                    trigger: "contextmenu",
                  });
                }
              : undefined
          }
          {...reveal}
        >
          {getMarkState
            ? model.data.map((d, index) => {
                const sel = model.toSelection(d, s.key);
                const state = sel ? getMarkState(sel) : "default";
                return (
                  <Cell
                    key={`${s.key}-${index}`}
                    fill={s.color}
                    {...markCellStyle(state, s.opacity, reducedMotion)}
                  />
                );
              })
            : null}
        </Bar>
      ))}
    </BarChart>
  );
}
