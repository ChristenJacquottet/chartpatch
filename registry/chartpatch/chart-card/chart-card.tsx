"use client";

import type { ChartDataset } from "@chartpatch/core";
import type { ChartModel } from "@chartpatch/react";
import { BarChart3, Table2 } from "lucide-react";
import * as React from "react";
import {
  ChartEmptyState,
  ChartErrorState,
  ChartSkeleton,
  ChartSource,
  type SkeletonShape,
} from "@/components/chartpatch/chart-card/chart-states";
import { ChartDataTable } from "@/components/chartpatch/chart-data-table/chart-data-table";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type ChartCardSize = "sm" | "md" | "lg";
export type ChartCardStatus = "loading" | "ready" | "error";

/** Plot heights per size. `sm` fits a chat bubble (~280 px card), `md` a dashboard card. */
export const PLOT_HEIGHT: Record<ChartCardSize, number> = { sm: 180, md: 280, lg: 420 };

export interface ChartCardProps {
  /** The compiled model from `useChartModel`. Supplies title, text alternative, and table. */
  model: ChartModel;
  dataset: Pick<ChartDataset, "source" | "completeness">;
  /** Controlled data state. Data errors come from the host; spec errors come from the model. */
  status?: ChartCardStatus;
  error?: { message: string; retryable?: boolean } | undefined;
  /** Keep showing the previous result after a failed refresh, visibly labeled stale. */
  stale?: boolean;
  onRetry?: () => void;
  description?: string | undefined;
  size?: ChartCardSize;
  /** Override the plot height in CSS px (for example a compact KPI). */
  plotHeight?: number;
  skeleton?: SkeletonShape;
  /** Extra toolbar actions, rendered before the chart/table switch. */
  actions?: React.ReactNode;
  locale?: string | undefined;
  className?: string;
  /** The plot. Rendered only when the model is ready. */
  children: React.ReactNode;
}

/**
 * Editable card chrome around a chart: title, toolbar, states, provenance, and the
 * keyboard-reachable table view. This file is yours: restyle or restructure it freely.
 */
export function ChartCard({
  model,
  dataset,
  status = "ready",
  error,
  stale = false,
  onRetry,
  description,
  size = "md",
  plotHeight,
  skeleton = "bar",
  actions,
  locale,
  className,
  children,
}: ChartCardProps) {
  const [view, setView] = React.useState<"chart" | "table">("chart");
  const titleId = React.useId();
  const descId = React.useId();
  const viewHintId = React.useId();
  const height = plotHeight ?? model.height ?? PLOT_HEIGHT[size];
  const canChart = model.status === "ready" && model.type !== "table";
  const showTable = view === "table" || model.status === "invalid" || model.type === "table";
  // A row left out of the chart is still in the table, so that note hides there. It keeps its space.
  const chartOnly = (code: string) => code === "excluded-null-dimension" && view === "table";

  let body: React.ReactNode;
  if (status === "loading") {
    body = (
      <div style={{ height }} aria-busy="true">
        <ChartSkeleton shape={skeleton} />
      </div>
    );
  } else if (status === "error" && !stale) {
    body = (
      <div style={{ minHeight: height }}>
        <ChartErrorState
          title="The data could not be loaded"
          message={error?.message ?? "The request failed."}
          onRetry={error?.retryable === false ? undefined : onRetry}
        />
      </div>
    );
  } else if (model.status === "empty") {
    body = (
      <div style={{ height }}>
        <ChartEmptyState />
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-3">
        {model.status === "invalid" ? (
          <ChartErrorState
            message={model.issues[0]?.message ?? "The chart configuration is not valid."}
          />
        ) : null}
        {showTable ? (
          <ChartDataTable
            table={model.table}
            caption={`${model.title} data`}
            // The table takes the plot's exact place, so switching views never moves the page.
            height={canChart ? height : undefined}
          />
        ) : (
          <div
            style={{ height }}
            // Recharts 3 draws axis labels in its own gray, where shadcn's chart styles no longer
            // reach them. It is too dim on dark cards.
            className="w-full [&_.recharts-cartesian-axis-tick-value]:fill-muted-foreground"
          >
            {children}
          </div>
        )}
      </div>
    );
  }

  return (
    <Card
      role="figure"
      aria-labelledby={titleId}
      aria-describedby={descId}
      data-size={size}
      className={cn("@container/chart-card gap-4", size === "sm" ? "py-4" : "py-6", className)}
    >
      <CardHeader className={cn(size === "sm" ? "px-4" : "px-6")}>
        <CardTitle id={titleId} className="truncate leading-snug" title={model.title}>
          {model.title}
        </CardTitle>
        {description ? (
          <CardDescription className="line-clamp-1" title={description}>
            {description}
          </CardDescription>
        ) : null}
        <CardAction className="flex items-center gap-1">
          {actions}
          {canChart && status !== "loading" ? (
            <fieldset className="m-0 flex rounded-md border p-0.5" aria-label="View">
              <span id={viewHintId} className="sr-only">
                Use Tab or Shift+Tab to move between buttons. Press Enter or Space to select a view.
              </span>
              <Button
                variant={view === "chart" ? "secondary" : "ghost"}
                size="icon"
                className="size-7"
                aria-pressed={view === "chart"}
                aria-label="Show chart"
                aria-describedby={viewHintId}
                onClick={() => setView("chart")}
              >
                <BarChart3 aria-hidden="true" />
              </Button>
              <Button
                variant={view === "table" ? "secondary" : "ghost"}
                size="icon"
                className="size-7"
                aria-pressed={view === "table"}
                aria-label="Show table"
                aria-describedby={viewHintId}
                onClick={() => setView("table")}
              >
                <Table2 aria-hidden="true" />
              </Button>
            </fieldset>
          ) : null}
        </CardAction>
      </CardHeader>
      <CardContent className={cn("flex flex-col gap-2", size === "sm" ? "px-4" : "px-6")}>
        <p id={descId} className="sr-only">
          {status === "loading" ? "Loading chart." : model.description}
        </p>
        {status === "error" && stale ? (
          <p
            role="status"
            className="rounded-md border border-destructive/40 px-3 py-2 text-xs text-destructive"
          >
            Refresh failed; showing the previous result. {error?.message}
          </p>
        ) : null}
        {body}
        {status === "ready" && model.warnings.length > 0 ? (
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {model.warnings.map((w) => (
              <li
                key={w.code + (w.fieldId ?? "")}
                className={chartOnly(w.code) ? "invisible" : undefined}
              >
                {w.message}
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
      {status === "ready" || stale ? (
        <CardFooter className={cn(size === "sm" ? "px-4" : "px-6")}>
          <ChartSource
            source={dataset.source}
            completeness={dataset.completeness}
            partialSummary={model.table.partialSummary}
            locale={locale}
          />
        </CardFooter>
      ) : null}
    </Card>
  );
}
