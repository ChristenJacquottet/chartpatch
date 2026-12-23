"use client";

import type { ChartDataset, TableSpec } from "@chartpatch/core";
import { useChartModel } from "@chartpatch/react";
import type * as React from "react";
import {
  ChartCard,
  type ChartCardProps,
  type ChartCardSize,
} from "@/components/chartpatch/chart-card/chart-card";

export const DATA_TABLE_VARIANTS = ["default"] as const;

export interface DataTableProps {
  dataset: ChartDataset;
  /** A table spec listing the columns to show, in order of the dataset fields. */
  spec: TableSpec;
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
 * Exact values with unit-aware formatting and client pagination (50 rows per page) over rows
 * that were already authorized. Nothing is rounded for display.
 */
export function DataTable({
  dataset,
  spec,
  size = "md",
  locale,
  className,
  ...card
}: DataTableProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  return (
    <ChartCard
      model={model}
      dataset={dataset}
      size={size}
      skeleton="table"
      description={model.spec?.description}
      locale={locale}
      className={className}
      {...card}
    >
      {null}
    </ChartCard>
  );
}
