"use client";

import type { ChartDataset, KpiSpec } from "@chartpatch/core";
import { useChartModel, useRevealOnce } from "@chartpatch/react";
import type * as React from "react";
import { Area, AreaChart, YAxis } from "recharts";
import {
  ChartCard,
  type ChartCardProps,
  type ChartCardSize,
} from "@/components/chartpatch/chart-card/chart-card";
import { useSeriesPaint } from "@/components/chartpatch/chart-defs/chart-defs";
import { ChartContainer } from "@/components/ui/chart";

export const KPI_TREND_VARIANTS = ["default", "gradient"] as const;

export interface KpiTrendProps {
  dataset: ChartDataset;
  /** A KPI spec with `trend`: ordered dated rows; the latest non-null value is displayed. */
  spec: KpiSpec;
  size?: ChartCardSize;
  status?: ChartCardProps["status"];
  error?: ChartCardProps["error"];
  stale?: boolean;
  onRetry?: () => void;
  actions?: React.ReactNode;
  locale?: string;
  className?: string;
}

/**
 * The latest value, labeled as latest, with a sparkline of its history. The trend is never
 * summed, and v0.1 shows no delta (comparison periods are not yet defined).
 */
export function KpiTrend({
  dataset,
  spec,
  size = "md",
  locale,
  className,
  ...card
}: KpiTrendProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce(400);
  // The default sparkline already fades softly to transparent. `gradient` uses the full-bodied
  // fill (0.9 → 0.15) so the whole area reads as filled and the two variants differ visibly.
  const paint = useSeriesPaint(
    model.variant === "default" ? "gradient" : model.variant,
    model.series,
    "vertical",
    model.variant === "gradient" ? "bar" : "area",
  );
  return (
    <ChartCard
      model={model}
      dataset={dataset}
      size={size}
      plotHeight={size === "sm" ? 112 : 148}
      skeleton="kpi"
      description={model.spec?.description}
      locale={locale}
      className={className}
      {...card}
    >
      <div className="flex h-full flex-col gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <p
            className={
              size === "sm"
                ? "text-3xl font-semibold tabular-nums"
                : "text-4xl font-semibold tracking-tight tabular-nums"
            }
          >
            {model.kpi?.text}
          </p>
          <p className="text-sm text-muted-foreground">{model.kpi?.qualifier}</p>
        </div>
        <ChartContainer
          config={model.config}
          className="aspect-auto min-h-0 w-full flex-1"
          aria-hidden="true"
          inert
        >
          <AreaChart data={model.data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
            {paint.defs}
            <YAxis hide domain={["dataMin", "dataMax"]} />
            <Area
              dataKey="s0"
              type="monotone"
              stroke="var(--color-s0)"
              strokeWidth={2}
              fill={paint.fill("s0")}
              dot={false}
              isAnimationActive={reveal.isAnimationActive}
              animationDuration={reveal.animationDuration}
              onAnimationEnd={reveal.onAnimationEnd}
            />
          </AreaChart>
        </ChartContainer>
      </div>
    </ChartCard>
  );
}
