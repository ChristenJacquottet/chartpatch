"use client";

import {
  CartesianGrid,
  Legend,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { useRevealOnce } from "../hooks/use-reduced-motion.js";
import { axisTick, type PlotProps, TooltipBody } from "./common.js";

/** Scatter plot for `ChartRenderer`. */
export function ScatterPlot({ model, onSelect }: PlotProps) {
  const reveal = useRevealOnce(300);
  return (
    <ScatterChart accessibilityLayer>
      {model.showGrid ? <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.4} /> : null}
      <XAxis
        type="number"
        dataKey="x"
        tick={axisTick}
        tickLine={false}
        axisLine={false}
        tickFormatter={(v: number) => model.formatValue("x", v)}
      />
      <YAxis
        type="number"
        dataKey="y"
        tick={axisTick}
        tickLine={false}
        axisLine={false}
        width={56}
        tickFormatter={(v: number) => model.formatAxis(v)}
      />
      <ZAxis range={[48, 48]} />
      <Tooltip
        content={({ active, payload }) =>
          active && payload?.length ? (
            <TooltipBody
              model={model}
              items={payload.map((p) => ({ key: String(p.dataKey), value: p.value }))}
            />
          ) : null
        }
      />
      {model.legend === "show" ? <Legend /> : null}
      {model.series.map((s) => (
        <Scatter
          key={s.key}
          name={s.label}
          data={model.data.filter((d) => d.series === s.key)}
          fill={s.color}
          fillOpacity={0.75}
          onClick={(point: { payload?: (typeof model.data)[number] }) => {
            const sel = point?.payload ? model.toSelection(point.payload, s.key) : null;
            if (sel) onSelect?.(sel);
          }}
          {...reveal}
        />
      ))}
    </ScatterChart>
  );
}
