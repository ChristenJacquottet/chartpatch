"use client";

import type { ChartDataset, ComboSpec } from "@chartpatch/core";
import { type ChartSelection, useChartModel, useRevealOnce } from "@chartpatch/react";
import type * as React from "react";
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";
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
export const COMBO_BAR_LINE_VARIANTS = ["default", "gradient", "dashed", "glow"] as const;

export interface ComboBarLineProps {
  dataset: ChartDataset;
  /** A combo ChartSpec. Mixed bar/line units require explicit `dualAxis: true` and axis labels. */
  spec: ComboSpec;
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
 * Combined bar and line chart with a zero baseline on the bar axis and explicit, labeled
 * dual axes whenever bar and line measures use different units.
 */
export function ComboBarLine({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  className,
  ...card
}: ComboBarLineProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce();
  const { hidden, toggle } = useHiddenSeries();
  const paint = useSeriesPaint(model.variant, model.series, "vertical");

  const combo = model.combo;
  const dualAxis = combo?.dualAxis ?? false;
  const barKeySet = new Set(combo?.barKeys ?? []);
  const lineKeySet = new Set(combo?.lineKeys ?? []);
  const dense = model.data.length > 12 || size === "sm";
  const radius = dense ? 4 : 6;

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
      <div className="flex h-full w-full flex-col">
        {dualAxis && (combo?.barAxisLabel || combo?.lineAxisLabel) ? (
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="truncate" title={combo.barAxisLabel}>
              {combo.barAxisLabel ? `← ${combo.barAxisLabel}` : ""}
            </span>
            <span className="truncate text-right" title={combo.lineAxisLabel}>
              {combo.lineAxisLabel ? `${combo.lineAxisLabel} →` : ""}
            </span>
          </div>
        ) : null}
        <ChartContainer
          config={model.config}
          className="aspect-auto min-h-0 w-full flex-1 tabular-nums"
        >
          <ComposedChart
            accessibilityLayer
            data={model.data}
            margin={{
              top: 8,
              right: dualAxis ? 8 : 16,
              left: 0,
              bottom: 0,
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
              minTickGap={20}
              interval="preserveStartEnd"
              tick={(props) => <CategoryTick {...props} maxChars={12} />}
            />
            <YAxis
              yAxisId="left"
              domain={[0, "auto"]}
              tickLine={false}
              axisLine={false}
              tickMargin={4}
              width={56}
              tickFormatter={(v: number) => model.formatAxis(v)}
            />
            {dualAxis ? (
              <YAxis
                yAxisId="right"
                orientation="right"
                tickLine={false}
                axisLine={false}
                tickMargin={4}
                width={52}
                tickFormatter={(v: number) => combo?.formatLineAxis(v) ?? model.formatAxis(v)}
              />
            ) : null}
            <ChartTooltip
              cursor={{ fillOpacity: 0.35 }}
              content={
                <ChartTooltipContent
                  indicator="dot"
                  formatter={(value, _name, item) => {
                    const key = String(item.dataKey);
                    const isLine = lineKeySet.has(key);
                    return (
                      <div className="flex w-full items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={
                            isLine
                              ? "h-0.5 w-3 shrink-0 rounded"
                              : "size-2.5 shrink-0 rounded-[2px]"
                          }
                          style={{ background: `var(--color-${key})` }}
                        />
                        <span className="text-muted-foreground">{model.config[key]?.label}</span>
                        <span className="ml-auto font-mono font-medium text-foreground tabular-nums">
                          {model.formatValue(key, value)}
                        </span>
                      </div>
                    );
                  }}
                />
              }
            />
            {model.legend === "show" ? (
              <ChartLegend
                content={<SeriesLegend series={model.series} hidden={hidden} onToggle={toggle} />}
              />
            ) : null}
            {model.series
              .filter((s) => barKeySet.has(s.key))
              .map((s) => (
                <Bar
                  key={s.key}
                  yAxisId="left"
                  hide={hidden.has(s.key)}
                  dataKey={s.key}
                  name={s.key}
                  fill={paint.fill(s.key)}
                  fillOpacity={s.opacity}
                  filter={paint.filter}
                  radius={[radius, radius, 0, 0]}
                  maxBarSize={44}
                  onClick={(_: unknown, index: number) => {
                    const datum = model.data[index];
                    const selection = datum ? model.toSelection(datum, s.key) : null;
                    if (selection) onSelect?.(selection);
                  }}
                  className={onSelect ? "cursor-pointer" : undefined}
                  {...reveal}
                />
              ))}
            {model.series
              .filter((s) => lineKeySet.has(s.key))
              .map((s) => (
                <Line
                  key={s.key}
                  yAxisId={dualAxis ? "right" : "left"}
                  hide={hidden.has(s.key)}
                  dataKey={s.key}
                  name={s.key}
                  type="monotone"
                  stroke={paint.stroke(s.key)}
                  strokeOpacity={s.opacity}
                  strokeWidth={2.25}
                  strokeDasharray={paint.strokeDasharray}
                  filter={paint.filter}
                  dot={{ r: 3, strokeWidth: 0 }}
                  activeDot={{ r: 5, strokeWidth: 0 }}
                  connectNulls={false}
                  {...reveal}
                />
              ))}
          </ComposedChart>
        </ChartContainer>
      </div>
    </ChartCard>
  );
}
