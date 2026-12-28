"use client";

import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import type {
  ChartMarkContextMenuEvent,
  ChartReferenceLine,
  ChartSelection,
  MarkVisualState,
} from "@chartpatch/react";
import type * as React from "react";
import { AreaTimeSeries } from "@/components/chartpatch/area-time-series/area-time-series";
import { BarBasic } from "@/components/chartpatch/bar-basic/bar-basic";
import { BarGrouped } from "@/components/chartpatch/bar-grouped/bar-grouped";
import { BarStacked } from "@/components/chartpatch/bar-stacked/bar-stacked";
import type { ChartCardProps, ChartCardSize } from "@/components/chartpatch/chart-card/chart-card";
import { ComboBarLine } from "@/components/chartpatch/combo-bar-line/combo-bar-line";
import { DataTable } from "@/components/chartpatch/data-table/data-table";
import { DonutShare } from "@/components/chartpatch/donut-share/donut-share";
import { FunnelConversion } from "@/components/chartpatch/funnel-conversion/funnel-conversion";
import { HeatmapMatrix } from "@/components/chartpatch/heatmap-matrix/heatmap-matrix";
import { KpiSingle } from "@/components/chartpatch/kpi-single/kpi-single";
import { KpiTrend } from "@/components/chartpatch/kpi-trend/kpi-trend";
import { LineTimeSeries } from "@/components/chartpatch/line-time-series/line-time-series";
import { ScatterCorrelation } from "@/components/chartpatch/scatter-correlation/scatter-correlation";
import { WaterfallVariance } from "@/components/chartpatch/waterfall-variance/waterfall-variance";

export interface ChartViewProps {
  dataset: ChartDataset;
  spec: ChartSpec;
  /** Defaults to the block matching the spec type. */
  block?: string;
  size?: ChartCardSize;
  status?: ChartCardProps["status"];
  error?: ChartCardProps["error"];
  stale?: boolean;
  onRetry?: () => void;
  onSelect?: (selection: ChartSelection) => void;
  onMarkContextMenu?: (event: ChartMarkContextMenuEvent) => void;
  getMarkState?: (selection: ChartSelection) => MarkVisualState;
  referenceLines?: readonly ChartReferenceLine[];
  tooltipHint?: string;
  actions?: React.ReactNode;
  className?: string;
}

/**
 * Render any validated ChartSpec with the block for its type. Install only the blocks you use
 * and delete the other cases; each block validates the spec itself.
 */
export function ChartView({
  block,
  spec,
  onMarkContextMenu,
  getMarkState,
  referenceLines,
  tooltipHint,
  ...props
}: ChartViewProps) {
  const name = block ?? defaultBlock(spec);
  // Blocks validate the spec themselves; the casts only pick the component.
  const s = spec as never;
  const markProps = {
    ...(onMarkContextMenu ? { onMarkContextMenu } : {}),
    ...(tooltipHint ? { tooltipHint } : {}),
  };
  const markStateProps = getMarkState ? { getMarkState } : {};
  const refLineProps = referenceLines ? { referenceLines } : {};

  switch (name) {
    case "bar-grouped":
      return (
        <BarGrouped {...props} {...markProps} {...markStateProps} {...refLineProps} spec={s} />
      );
    case "bar-stacked":
      return (
        <BarStacked {...props} {...markProps} {...markStateProps} {...refLineProps} spec={s} />
      );
    case "line-time-series":
      return <LineTimeSeries {...props} {...markProps} {...refLineProps} spec={s} />;
    case "area-time-series":
      return <AreaTimeSeries {...props} {...markProps} {...refLineProps} spec={s} />;
    case "donut-share":
      return <DonutShare {...props} {...markProps} {...markStateProps} spec={s} />;
    case "scatter-correlation":
      return <ScatterCorrelation {...props} {...markProps} spec={s} />;
    case "kpi-single":
      return <KpiSingle {...props} spec={s} />;
    case "kpi-trend":
      return <KpiTrend {...props} spec={s} />;
    case "data-table":
      return <DataTable {...props} spec={s} />;
    case "combo-bar-line":
      return <ComboBarLine {...props} {...markProps} spec={s} />;
    case "funnel-conversion":
      return <FunnelConversion {...props} {...markProps} spec={s} />;
    case "waterfall-variance":
      return <WaterfallVariance {...props} {...markProps} spec={s} />;
    case "heatmap-matrix":
      return <HeatmapMatrix {...props} {...markProps} spec={s} />;
    default:
      return <BarBasic {...props} {...markProps} {...markStateProps} {...refLineProps} spec={s} />;
  }
}

export function defaultBlock(spec: ChartSpec): string {
  switch (spec.type) {
    case "bar":
      return spec.stacking === "normal" ? "bar-stacked" : spec.series ? "bar-grouped" : "bar-basic";
    case "line":
      return "line-time-series";
    case "area":
      return "area-time-series";
    case "donut":
      return "donut-share";
    case "scatter":
      return "scatter-correlation";
    case "kpi":
      return spec.trend ? "kpi-trend" : "kpi-single";
    case "table":
      return "data-table";
    case "combo":
      return "combo-bar-line";
    case "funnel":
      return "funnel-conversion";
    case "waterfall":
      return "waterfall-variance";
    case "heatmap":
      return "heatmap-matrix";
  }
}
