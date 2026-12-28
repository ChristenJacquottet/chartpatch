"use client";

import type * as React from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, Tooltip, XAxis, YAxis } from "recharts";
import { buildMarkContextMenuEvent, type ChartDatum } from "../compiler/model.js";
import { useRevealOnce } from "../hooks/use-reduced-motion.js";
import { axisTick, type PlotProps, TooltipBody } from "./common.js";

/** Combo (bar + line) plot for `ChartRenderer`. Enforces zero baseline on bars and labeled dual axes when enabled. */
export function ComboPlot({ model, dataset, onSelect, onMarkContextMenu, tooltipHint }: PlotProps) {
  const reveal = useRevealOnce();
  const combo = model.combo;
  const dualAxis = combo?.dualAxis ?? false;
  const barKeySet = new Set(combo?.barKeys ?? []);
  const lineKeySet = new Set(combo?.lineKeys ?? []);

  return (
    <ComposedChart
      data={model.data}
      accessibilityLayer
      onContextMenu={
        onMarkContextMenu
          ? (state, event) => {
              if (event.defaultPrevented) return;
              if (!state?.isTooltipActive || state.activeTooltipIndex == null) return;
              const i =
                typeof state.activeTooltipIndex === "number"
                  ? state.activeTooltipIndex
                  : Number(state.activeTooltipIndex);
              const d = Number.isInteger(i) ? model.data[i] : undefined;
              if (!d) return;
              const firstLineKey = combo?.lineKeys[0] ?? model.series[0]?.key;
              const markEvent = dataset
                ? buildMarkContextMenuEvent({
                    model,
                    dataset,
                    datum: d,
                    index: i,
                    ...(firstLineKey ? { seriesKey: firstLineKey } : {}),
                    anchor: { x: event.clientX, y: event.clientY },
                    trigger: "contextmenu",
                  })
                : null;
              if (markEvent) {
                event.preventDefault();
                onMarkContextMenu(markEvent);
                return;
              }
              const sel = model.toSelection(d, firstLineKey);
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
    >
      {model.showGrid ? (
        <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.4} />
      ) : null}
      <XAxis dataKey="category" tick={axisTick} tickLine={false} axisLine={false} minTickGap={20} />
      <YAxis
        yAxisId="left"
        domain={[0, "auto"]}
        tick={axisTick}
        tickLine={false}
        axisLine={false}
        width={60}
        tickFormatter={(v: number) => model.formatAxis(v)}
        label={
          dualAxis && combo?.barAxisLabel
            ? {
                value: combo.barAxisLabel,
                angle: -90,
                position: "insideLeft",
                style: { fill: "var(--muted-foreground, currentColor)", fontSize: 11 },
              }
            : undefined
        }
      />
      {dualAxis ? (
        <YAxis
          yAxisId="right"
          orientation="right"
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          width={60}
          tickFormatter={(v: number) => combo?.formatLineAxis(v) ?? model.formatAxis(v)}
          label={
            combo?.lineAxisLabel
              ? {
                  value: combo.lineAxisLabel,
                  angle: 90,
                  position: "insideRight",
                  style: { fill: "var(--muted-foreground, currentColor)", fontSize: 11 },
                }
              : undefined
          }
        />
      ) : null}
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
      {model.series
        .filter((s) => barKeySet.has(s.key))
        .map((s) => (
          <Bar
            key={s.key}
            yAxisId="left"
            dataKey={s.key}
            name={s.label}
            fill={s.color}
            fillOpacity={s.opacity}
            radius={[6, 6, 0, 0]}
            maxBarSize={44}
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
                      event.stopPropagation();
                      onMarkContextMenu(markEvent);
                      return;
                    }
                    const sel = model.toSelection(d, s.key);
                    if (!sel) return;
                    event.preventDefault();
                    event.stopPropagation();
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
          />
        ))}
      {model.series
        .filter((s) => lineKeySet.has(s.key))
        .map((s) => (
          <Line
            key={s.key}
            yAxisId={dualAxis ? "right" : "left"}
            dataKey={s.key}
            name={s.label}
            type="monotone"
            stroke={s.color}
            strokeOpacity={s.opacity}
            strokeWidth={2}
            dot={{ r: 3 }}
            activeDot={{ r: 4 }}
            connectNulls={false}
            {...reveal}
          />
        ))}
    </ComposedChart>
  );
}
