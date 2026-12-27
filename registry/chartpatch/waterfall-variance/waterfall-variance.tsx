"use client";

import type { ChartDataset, WaterfallSpec } from "@chartpatch/core";
import { type ChartSelection, useChartModel, useRevealOnce } from "@chartpatch/react";
import type * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartCard,
  type ChartCardProps,
  type ChartCardSize,
} from "@/components/chartpatch/chart-card/chart-card";
import {
  CategoryTick,
  SeriesLegend,
  useSeriesPaint,
} from "@/components/chartpatch/chart-defs/chart-defs";
import {
  ChartContainer,
  ChartLegend,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

/** Variants this block implements (`meta.variants` in the registry item). */
export const WATERFALL_VARIANCE_VARIANTS = ["default", "gradient", "hatched"] as const;

export interface WaterfallVarianceProps {
  dataset: ChartDataset;
  /** A waterfall ChartSpec. Subtotals and totals anchor at zero and never double-count. */
  spec: WaterfallSpec;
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
 * Financial and KPI variance bridge with floating positive/negative delta bars and
 * zero-anchored start, subtotal, and total columns.
 */
export function WaterfallVariance({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  className,
  ...card
}: WaterfallVarianceProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce();
  const paint = useSeriesPaint(model.variant, model.series, "vertical");
  const steps = model.waterfall?.steps ?? [];
  const dense = steps.length > 10 || size === "sm";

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
          margin={{
            top: model.showLabels ? 20 : 10,
            right: 16,
            left: 4,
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
            interval={dense ? "preserveStartEnd" : 0}
            tick={(props) => <CategoryTick {...props} maxChars={12} />}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            width={62}
            tickFormatter={(v: number) => model.formatAxis(v)}
          />
          <ReferenceLine y={0} stroke="var(--border)" strokeWidth={1} />
          <ChartTooltip
            cursor={{ fillOpacity: 0.35 }}
            content={
              <ChartTooltipContent
                indicator="dot"
                formatter={(_value, _name, item) => {
                  const payload = item.payload as {
                    key?: string;
                    value?: number;
                    stepRole?: string;
                    end?: number;
                  };
                  const key = payload?.key ?? "s0";
                  const roleLabel =
                    payload?.stepRole === "start"
                      ? "Start"
                      : payload?.stepRole === "subtotal"
                        ? "Subtotal"
                        : payload?.stepRole === "total"
                          ? "Total"
                          : (payload?.value ?? 0) >= 0
                            ? "Increase"
                            : "Decrease";
                  return (
                    <div className="flex w-full items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-[2px]"
                        style={{ background: `var(--color-${key})` }}
                      />
                      <span className="text-muted-foreground">{roleLabel}</span>
                      <span className="ml-auto font-mono font-medium text-foreground tabular-nums">
                        {model.formatValue(key, payload?.value)}
                      </span>
                    </div>
                  );
                }}
              />
            }
          />
          {model.legend === "show" ? (
            <ChartLegend content={<SeriesLegend series={model.series} />} />
          ) : null}
          <Bar
            dataKey="range"
            name="value"
            radius={dense ? 3 : 5}
            maxBarSize={48}
            onClick={(_: unknown, index: number) => {
              const datum = model.data[index];
              const selection = datum ? model.toSelection(datum) : null;
              if (selection) onSelect?.(selection);
            }}
            className={onSelect ? "cursor-pointer" : undefined}
            {...reveal}
          >
            {steps.map((step, i) => (
              <Cell key={`${step.key}-${i}`} fill={paint.fill(step.key)} />
            ))}
            {model.showLabels ? (
              <LabelList
                dataKey="value"
                position="top"
                offset={6}
                className="fill-foreground text-[11px]"
                formatter={(v: unknown) => model.formatAxis(v)}
              />
            ) : null}
          </Bar>
        </BarChart>
      </ChartContainer>
    </ChartCard>
  );
}
