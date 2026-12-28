"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { buildMarkContextMenuEvent } from "../compiler/model.js";
import { useRevealOnce } from "../hooks/use-reduced-motion.js";
import { axisTick, type PlotProps, TooltipBody } from "./common.js";

/** Line and area family plot for `ChartRenderer`. Points stay in time order; nulls leave gaps. */
export function LinePlot({
  model,
  dataset,
  onSelect,
  onMarkContextMenu,
  referenceLines,
  tooltipHint,
}: PlotProps) {
  const reveal = useRevealOnce(400);
  const area = model.type === "area";
  const Chart = area ? AreaChart : LineChart;
  const validLines = referenceLines?.filter((line) => Number.isFinite(line.value)) ?? [];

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
      onContextMenu={
        onMarkContextMenu
          ? (state, event) => {
              if (!state?.isTooltipActive || state.activeTooltipIndex == null) return;
              const i =
                typeof state.activeTooltipIndex === "number"
                  ? state.activeTooltipIndex
                  : Number(state.activeTooltipIndex);
              const d = Number.isInteger(i) ? model.data[i] : undefined;
              if (!d) return;
              const firstSeries = model.series[0];
              const markEvent = dataset
                ? buildMarkContextMenuEvent({
                    model,
                    dataset,
                    datum: d,
                    index: i,
                    ...(firstSeries ? { seriesKey: firstSeries.key } : {}),
                    anchor: { x: event.clientX, y: event.clientY },
                    trigger: "contextmenu",
                  })
                : null;
              if (markEvent) {
                event.preventDefault();
                onMarkContextMenu(markEvent);
                return;
              }
              const sel = model.toSelection(d, firstSeries?.key);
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
      <XAxis dataKey="category" tick={axisTick} tickLine={false} axisLine={false} minTickGap={24} />
      <YAxis
        tick={axisTick}
        tickLine={false}
        axisLine={false}
        width={56}
        tickFormatter={(v: number) => model.formatAxis(v)}
      />
      {validLines.map((line, idx) => (
        <ReferenceLine
          key={line.id ?? `ref-${idx}-${line.value}`}
          y={line.value}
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
