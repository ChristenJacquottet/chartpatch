"use client";

import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartDatum } from "../compiler/model.js";
import { useRevealOnce } from "../hooks/use-reduced-motion.js";
import { axisTick, type PlotProps, TooltipBody } from "./common.js";

/** Bar family plot (vertical/horizontal, grouped/stacked) for `ChartRenderer`. */
export function BarPlot({ model, onSelect }: PlotProps) {
  const reveal = useRevealOnce();
  const spec = model.spec?.type === "bar" ? model.spec : null;
  const horizontal = spec?.orientation === "horizontal";
  const stacked = spec?.stacking === "normal";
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
      <Tooltip
        content={({ active, payload, label }) =>
          active && payload?.length ? (
            <TooltipBody
              model={model}
              label={String(label)}
              items={payload.map((p) => ({ key: String(p.dataKey), value: p.value }))}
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
          {...reveal}
        />
      ))}
    </BarChart>
  );
}
