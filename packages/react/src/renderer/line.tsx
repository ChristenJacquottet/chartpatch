"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useRevealOnce } from "../hooks/use-reduced-motion.js";
import { axisTick, type PlotProps, TooltipBody } from "./common.js";

/** Line and area family plot for `ChartRenderer`. Points stay in time order; nulls leave gaps. */
export function LinePlot({ model, onSelect }: PlotProps) {
  const reveal = useRevealOnce(400);
  const area = model.type === "area";
  const Chart = area ? AreaChart : LineChart;
  return (
    <Chart
      data={model.data}
      accessibilityLayer
      onClick={(state) => {
        const i = Number(state?.activeTooltipIndex);
        const d = Number.isInteger(i) ? model.data[i] : undefined;
        const sel = d ? model.toSelection(d) : null;
        if (sel) onSelect?.(sel);
      }}
    >
      {model.showGrid ? (
        <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.4} />
      ) : null}
      <XAxis dataKey="category" tick={axisTick} tickLine={false} axisLine={false} minTickGap={24} />
      <YAxis
        tick={axisTick}
        tickLine={false}
        axisLine={false}
        width={56}
        tickFormatter={(v: number) => model.formatAxis(v)}
      />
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
      {model.series.map((s) =>
        area ? (
          <Area
            key={s.key}
            dataKey={s.key}
            name={s.label}
            type="monotone"
            stroke={s.color}
            fill={s.color}
            fillOpacity={0.2}
            strokeWidth={2}
            dot={false}
            connectNulls={false}
            {...reveal}
          />
        ) : (
          <Line
            key={s.key}
            dataKey={s.key}
            name={s.label}
            type="monotone"
            stroke={s.color}
            strokeOpacity={s.opacity}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4 }}
            connectNulls={false}
            {...reveal}
          />
        ),
      )}
    </Chart>
  );
}
