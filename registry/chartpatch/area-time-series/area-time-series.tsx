"use client";

import type { AreaSpec, ChartDataset } from "@chartpatch/core";
import { type ChartSelection, useChartModel, useRevealOnce } from "@chartpatch/react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartCard,
  type ChartCardProps,
  type ChartCardSize,
} from "@/components/chartpatch/chart-card/chart-card";
import {
  SeriesLegend,
  useHiddenSeries,
  useSeriesPaint,
} from "@/components/chartpatch/chart-defs/chart-defs";
import {
  ChartContainer,
  ChartLegend,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

export const AREA_TIME_SERIES_VARIANTS = [
  "default",
  "gradient",
  "dotted",
  "hatched",
  "dashed",
  "glow",
] as const;

export interface AreaTimeSeriesProps {
  dataset: ChartDataset;
  /** An area ChartSpec over a date field, typically one additive measure. */
  spec: AreaSpec;
  size?: ChartCardSize;
  status?: ChartCardProps["status"];
  error?: ChartCardProps["error"];
  stale?: boolean;
  onRetry?: () => void;
  onSelect?: (selection: ChartSelection) => void;
  actions?: React.ReactNode;
  locale?: string;
  className?: string;
}

/** A measure over time, filled from a zero baseline. */
export function AreaTimeSeries({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  className,
  ...card
}: AreaTimeSeriesProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce(400);
  // The default look is a soft fade to transparent; other variants come from chart-defs.
  const { hidden, toggle } = useHiddenSeries();
  const paint = useSeriesPaint(
    model.variant === "default" ? "gradient" : model.variant,
    model.series,
    "vertical",
    model.variant === "gradient" ? "area-strong" : "area",
  );
  const solidish = model.variant === "glow" || model.variant === "dashed";

  return (
    <ChartCard
      model={model}
      dataset={dataset}
      size={size}
      skeleton="line"
      description={model.spec?.description}
      locale={locale}
      className={className}
      {...card}
    >
      <ChartContainer config={model.config} className="aspect-auto h-full w-full tabular-nums">
        <AreaChart
          accessibilityLayer
          data={model.data}
          margin={{ top: 8, right: 20, left: 0, bottom: 0 }}
          onClick={(state) => {
            const index = Number(state?.activeTooltipIndex);
            const datum = Number.isInteger(index) ? model.data[index] : undefined;
            const selection = datum ? model.toSelection(datum) : null;
            if (selection) onSelect?.(selection);
          }}
        >
          {paint.defs}
          {model.showGrid ? (
            <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.6} />
          ) : null}
          <XAxis
            dataKey="category"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={24}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            width={56}
            domain={[0, "auto"]}
            tickFormatter={(v: number) => model.formatAxis(v)}
          />
          <ChartTooltip
            cursor={{ strokeDasharray: "3 3" }}
            content={
              <ChartTooltipContent
                indicator="dot"
                formatter={(value, _name, item) => (
                  <div className="flex w-full items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-[2px]"
                      style={{ background: `var(--color-${String(item.dataKey)})` }}
                    />
                    <span className="text-muted-foreground">
                      {model.config[String(item.dataKey)]?.label}
                    </span>
                    <span className="ml-auto font-mono font-medium text-foreground tabular-nums">
                      {model.formatValue(String(item.dataKey), value)}
                    </span>
                  </div>
                )}
              />
            }
          />
          {model.legend === "show" ? (
            <ChartLegend
              content={<SeriesLegend series={model.series} hidden={hidden} onToggle={toggle} />}
            />
          ) : null}
          {model.series.map((s) => (
            <Area
              key={s.key}
              hide={hidden.has(s.key)}
              dataKey={s.key}
              name={s.key}
              type="monotone"
              baseValue={0}
              fill={solidish ? paint.stroke(s.key) : paint.fill(s.key)}
              fillOpacity={solidish ? 0.18 : 1}
              stroke={paint.stroke(s.key)}
              strokeWidth={2}
              strokeDasharray={paint.strokeDasharray}
              filter={paint.filter}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
              connectNulls={false}
              {...reveal}
            />
          ))}
        </AreaChart>
      </ChartContainer>
    </ChartCard>
  );
}
