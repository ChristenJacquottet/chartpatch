"use client";

import { Cell, Legend, Pie, PieChart, Tooltip } from "recharts";
import { useRevealOnce } from "../hooks/use-reduced-motion.js";
import { type PlotProps, TooltipBody } from "./common.js";

/** Donut plot for `ChartRenderer`. Validation already guarantees a complete, positive total. */
export function DonutPlot({ model, onSelect }: PlotProps) {
  const reveal = useRevealOnce(400);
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
        {...reveal}
      >
        {model.series.map((s) => (
          <Cell key={s.key} fill={s.color} />
        ))}
      </Pie>
      {model.legend === "show" ? <Legend /> : null}
    </PieChart>
  );
}
