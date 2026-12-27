import type { ChartDataset } from "@chartpatch/core";
import { formatInstant } from "@chartpatch/core";
import { AlertTriangle, Inbox, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type SkeletonShape = "bar" | "line" | "donut" | "kpi" | "table";

const BAR_HEIGHTS = [62, 84, 48, 92, 70, 56, 78];

/** A placeholder shaped like its chart. The shimmer stops under reduced motion. */
export function ChartSkeleton({
  shape = "bar",
  className,
}: {
  shape?: SkeletonShape;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-label="Loading chart"
      className={cn("relative flex h-full w-full items-end gap-3 overflow-hidden p-2", className)}
    >
      {shape === "bar" &&
        BAR_HEIGHTS.map((h, i) => (
          <div
            key={i}
            className="flex-1 rounded-t-lg bg-muted motion-safe:animate-pulse"
            style={{ height: `${h}%`, animationDelay: `${i * 80}ms` }}
          />
        ))}
      {shape === "line" && (
        <svg
          viewBox="0 0 100 40"
          preserveAspectRatio="none"
          className="h-full w-full text-muted"
          aria-hidden="true"
        >
          <path
            d="M0 30 L15 24 L30 27 L45 15 L60 19 L75 9 L100 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            className="motion-safe:animate-pulse"
          />
        </svg>
      )}
      {shape === "donut" && (
        <div className="m-auto aspect-square h-4/5 rounded-full border-[18px] border-muted motion-safe:animate-pulse" />
      )}
      {shape === "kpi" && (
        <div className="flex w-full flex-col gap-3 self-center">
          <div className="h-10 w-1/2 rounded-md bg-muted motion-safe:animate-pulse" />
          <div className="h-12 w-full rounded-md bg-muted motion-safe:animate-pulse" />
        </div>
      )}
      {shape === "table" && (
        <div className="flex w-full flex-col gap-2 self-start">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-6 w-full rounded bg-muted motion-safe:animate-pulse" />
          ))}
        </div>
      )}
      <span className="sr-only">Loading chart</span>
    </div>
  );
}

export function ChartEmptyState({
  message = "No rows were returned for this query.",
}: {
  message?: string;
}) {
  return (
    <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
      <Inbox className="size-5" aria-hidden="true" />
      <p className="font-medium text-foreground">No data</p>
      <p>{message}</p>
    </div>
  );
}

export function ChartErrorState({
  title = "This chart could not be shown",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: (() => void) | undefined;
}) {
  return (
    <div
      role="alert"
      className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 text-center text-sm"
    >
      <AlertTriangle className="size-5 text-destructive" aria-hidden="true" />
      <p className="font-medium">{title}</p>
      <p className="max-w-prose text-muted-foreground">{message}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCcw aria-hidden="true" />
          Retry
        </Button>
      ) : null}
    </div>
  );
}

/** Provenance footer: provider mode, resource, retrieval time, and completeness. */
export function ChartSource({
  source,
  completeness,
  partialSummary,
  locale,
}: {
  source: ChartDataset["source"];
  completeness?: ChartDataset["completeness"] | undefined;
  partialSummary?: string | undefined;
  locale?: string | undefined;
}) {
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      {source.provider === "fixture" ? <Badge variant="secondary">Sample data</Badge> : null}
      {source.resourceLabel ? (
        <span className="min-w-0 max-w-full truncate" title={source.resourceLabel}>
          {source.resourceLabel}
        </span>
      ) : null}
      <span>
        Retrieved{" "}
        <time dateTime={source.retrievedAt}>
          {formatInstant(source.retrievedAt, locale ? { locale } : {})}
        </time>
      </span>
      {completeness && completeness.status !== "complete" ? (
        <Badge variant="outline">
          {completeness.status === "partial"
            ? (partialSummary ??
              `Partial: ${completeness.returnedRows}${completeness.totalRows !== undefined ? ` of ${completeness.totalRows}` : ""} rows`)
            : "Completeness unknown"}
        </Badge>
      ) : null}
    </div>
  );
}
