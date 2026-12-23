"use client";

import type { ChartDataset, LineSpec } from "@chartpatch/core";
import { type ChartSelection, useChartModel, useRevealOnce } from "@chartpatch/react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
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

export const LINE_TIME_SERIES_VARIANTS = ["default", "dashed", "glow"] as const;

export interface LineTimeSeriesProps {
  dataset: ChartDataset;
  /** A line ChartSpec over a date field; one or several series. */
  spec: LineSpec;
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

/**
 * One or several temporal series in time order. Points stay hidden until hover; missing
 * values leave gaps (v0.1 never connects nulls).
 */
export function LineTimeSeries({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  className,
  ...card
}: LineTimeSeriesProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce(400);
  const { hidden, toggle } = useHiddenSeries();
  const paint = useSeriesPaint(model.variant, model.series);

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
        <LineChart
          accessibilityLayer
          data={model.data}
          margin={{ top: 8, right: 20, left: 0, bottom: 0 }}
          onClick={(state) => {
            const index =
              typeof state?.activeTooltipIndex === "number"
                ? state.activeTooltipIndex
                : Number(state?.activeTooltipIndex);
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
            interval="preserveStartEnd"
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            width={56}
            tickFormatter={(v: number) => model.formatAxis(v)}
          />
          <ChartTooltip
            cursor={{ strokeDasharray: "3 3" }}
            content={
              <ChartTooltipContent
                indicator="line"
                formatter={(value, _name, item) => (
                  <div className="flex w-full items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-0.5 w-3 shrink-0 rounded"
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
            <Line
              key={s.key}
              hide={hidden.has(s.key)}
              dataKey={s.key}
              name={s.key}
              type="monotone"
              stroke={paint.stroke(s.key)}
              strokeOpacity={s.opacity}
              strokeWidth={2}
              strokeDasharray={paint.strokeDasharray}
              filter={paint.filter}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
              connectNulls={false}
              {...reveal}
            />
          ))}
        </LineChart>
      </ChartContainer>
    </ChartCard>
  );
}
