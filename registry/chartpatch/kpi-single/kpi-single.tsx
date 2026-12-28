"use client";

import type { ChartDataset, KpiSpec } from "@chartpatch/core";
import { useChartModel } from "@chartpatch/react";
import type * as React from "react";
import {
  ChartCard,
  type ChartCardProps,
  type ChartCardSize,
} from "@/components/chartpatch/chart-card/chart-card";
import { cn } from "@/lib/utils";

export const KPI_SINGLE_VARIANTS = ["default", "gradient"] as const;

export interface KpiSingleProps {
  dataset: ChartDataset;
  /** A plain KPI spec. The dataset must hold exactly one row: Chartpatch never sums implicitly. */
  spec: KpiSpec;
  size?: ChartCardSize;
  /**
   * `"compact"` takes less height, for strips of several KPIs. It sets the padding, the plot height,
   * and the numerals itself, so `size` has no effect then. Default `"default"`.
   */
  density?: "default" | "compact";
  status?: ChartCardProps["status"];
  error?: ChartCardProps["error"];
  stale?: boolean;
  onRetry?: () => void;
  actions?: React.ReactNode;
  locale?: string;
  className?: string;
}

/** One validated scalar in large tabular numerals, with its unit and provenance. */
export function KpiSingle({
  dataset,
  spec,
  size = "md",
  density = "default",
  locale,
  className,
  ...card
}: KpiSingleProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const gradient = model.variant === "gradient";
  const compact = density === "compact";
  return (
    <ChartCard
      model={model}
      dataset={dataset}
      size={compact ? "sm" : size}
      plotHeight={compact ? 52 : size === "sm" ? 72 : 96}
      skeleton="kpi"
      description={model.spec?.description}
      locale={locale}
      className={compact ? cn("gap-2 py-3", className) : className}
      {...card}
    >
      <div
        className={cn(
          "flex h-full flex-col justify-center rounded-lg",
          gradient &&
            "bg-gradient-to-br from-[var(--chart-1)]/15 to-transparent px-4 forced-colors:bg-none",
        )}
      >
        <p
          className={cn(
            "font-semibold tracking-tight tabular-nums",
            compact ? "text-2xl" : size === "sm" ? "text-3xl" : "text-4xl",
          )}
        >
          {model.kpi?.text}
        </p>
        <p
          className={cn("text-sm text-muted-foreground", compact && "truncate")}
          title={compact ? model.kpi?.label : undefined}
        >
          {model.kpi?.label}
        </p>
      </div>
    </ChartCard>
  );
}
