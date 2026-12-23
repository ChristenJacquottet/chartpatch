"use client";

import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { type ChartSelection, useChartModel, useRevealOnce } from "@chartpatch/react";
import type * as React from "react";
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts";
import {
  ChartCard,
  type ChartCardProps,
  type ChartCardSize,
} from "@/components/chartpatch/chart-card/chart-card";
import {
  CategoryTick,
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

/** Variants this block implements (`meta.variants` in the registry item). */
export const BAR_BASIC_VARIANTS = ["default", "gradient", "dotted", "hatched", "glow"] as const;

export interface BarBasicProps {
  dataset: ChartDataset;
  /** A bar ChartSpec. It is validated against the dataset before anything is drawn. */
  spec: ChartSpec;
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
 * Categorical comparison from a zero baseline. Vertical or horizontal, one or several
 * measures. Validation, formatting, and colors come from `useChartModel`; the JSX below is
 * plain Recharts on the shadcn chart primitives, so you can edit it like any component.
 */
export function BarBasic({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  className,
  ...card
}: BarBasicProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce();

  const horizontal = model.spec?.type === "bar" && model.spec.orientation === "horizontal";
  const dense = model.data.length > 12 || size === "sm";
  const radius = dense ? 4 : 8;
  const stacked = model.spec?.type === "bar" && model.spec.stacking === "normal";
  const { hidden, toggle } = useHiddenSeries();
  const paint = useSeriesPaint(model.variant, model.series, horizontal ? "horizontal" : "vertical");

  return (
    <ChartCard
      model={model}
      dataset={dataset}
      size={size}
      skeleton="bar"
      description={model.spec?.description}
      locale={locale}
      className={className}
      {...card}
    >
      <ChartContainer config={model.config} className="aspect-auto h-full w-full tabular-nums">
        <BarChart
          accessibilityLayer
          data={model.data}
          layout={horizontal ? "vertical" : "horizontal"}
          margin={{
            top: model.showLabels ? 20 : 8,
            // Room for the last value tick so it never touches the card edge.
            right: model.showLabels && horizontal ? 48 : 20,
            left: 0,
            bottom: 0,
          }}
        >
          {paint.defs}
          {model.showGrid ? (
            <CartesianGrid
              vertical={horizontal}
              horizontal={!horizontal}
              strokeDasharray="3 3"
              strokeOpacity={0.6}
            />
          ) : null}
          {horizontal ? (
            <>
              <XAxis
                type="number"
                domain={[0, "auto"]}
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                tickCount={5}
                tickFormatter={(v: number) => model.formatAxis(v)}
              />
              <YAxis
                type="category"
                dataKey="category"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                width={dense ? 72 : 96}
                tick={(props) => <CategoryTick {...props} maxChars={14} />}
              />
            </>
          ) : (
            <>
              <XAxis
                dataKey="category"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                interval="preserveStartEnd"
                tick={(props) => <CategoryTick {...props} maxChars={12} />}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tickMargin={4}
                width={56}
                domain={[0, "auto"]}
                tickFormatter={(v: number) => model.formatAxis(v)}
              />
            </>
          )}
          <ChartTooltip
            cursor={{ fillOpacity: 0.4 }}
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
          {model.series.map((s, i) => (
            <Bar
              key={s.key}
              hide={hidden.has(s.key)}
              dataKey={s.key}
              name={s.key}
              fill={paint.fill(s.key)}
              fillOpacity={s.opacity}
              filter={paint.filter}
              stackId={stacked ? "stack" : undefined}
              radius={barRadius(i, model.series.length, stacked, horizontal, radius)}
              maxBarSize={horizontal ? 36 : 56}
              onClick={(_: unknown, index: number) => {
                const datum = model.data[index];
                const selection = datum ? model.toSelection(datum, s.key) : null;
                if (selection) onSelect?.(selection);
              }}
              className={onSelect ? "cursor-pointer" : undefined}
              {...reveal}
            >
              {model.showLabels ? (
                <LabelList
                  dataKey={s.key}
                  position={horizontal ? "right" : "top"}
                  offset={6}
                  className="fill-foreground text-[11px]"
                  formatter={(v: unknown) => model.formatAxis(v)}
                />
              ) : null}
            </Bar>
          ))}
        </BarChart>
      </ChartContainer>
    </ChartCard>
  );
}

/** Round only the outer end of a bar; in a stack, only the last segment. */
function barRadius(
  index: number,
  count: number,
  stacked: boolean,
  horizontal: boolean,
  r: number,
): [number, number, number, number] {
  const outer = !stacked || index === count - 1 ? r : 0;
  return horizontal ? [0, outer, outer, 0] : [outer, outer, 0, 0];
}
