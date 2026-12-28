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
import { buildMarkContextMenuEvent, type ChartDatum } from "../compiler/model.js";
import { useRevealOnce } from "../hooks/use-reduced-motion.js";
import { axisTick, type PlotProps, TooltipBody } from "./common.js";

/** Variance waterfall bridge plot for `ChartRenderer`. */
export function WaterfallPlot({
  model,
  dataset,
  onSelect,
  onMarkContextMenu,
  tooltipHint,
}: PlotProps) {
  const reveal = useRevealOnce();
  const steps = model.waterfall?.steps ?? [];
  const colorByKey = new Map(model.series.map((s) => [s.key, s.color]));

  return (
    <BarChart data={model.data} accessibilityLayer>
      {model.showGrid ? (
        <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.4} />
      ) : null}
      <XAxis dataKey="category" tick={axisTick} tickLine={false} axisLine={false} />
      <YAxis
        tick={axisTick}
        tickLine={false}
        axisLine={false}
        width={64}
        tickFormatter={(v: number) => model.formatAxis(v)}
      />
      <ReferenceLine y={0} stroke="var(--border, currentColor)" strokeOpacity={0.6} />
      <Tooltip
        content={({ active, payload, label }) => {
          if (!active || !payload?.length) return null;
          const p = payload[0]?.payload as { key?: string; value?: number } | undefined;
          return (
            <TooltipBody
              model={model}
              label={String(label)}
              items={[{ key: p?.key ?? "s0", value: p?.value }]}
              tooltipHint={tooltipHint}
            />
          );
        }}
      />
      {model.legend === "show" ? <Legend /> : null}
      <Bar
        dataKey="range"
        name={model.title}
        radius={4}
        maxBarSize={48}
        onClick={(_: unknown, index: number) => {
          const d = model.data[index] as ChartDatum | undefined;
          const sel = d ? model.toSelection(d) : null;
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
        {steps.map((step, i) => (
          <Cell key={`${step.key}-${i}`} fill={colorByKey.get(step.key) ?? "var(--chart-1)"} />
        ))}
      </Bar>
    </BarChart>
  );
}
