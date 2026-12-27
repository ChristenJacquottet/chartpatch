"use client";

import type { ChartInsights, InsightKind, InsightSeverity, UiInsight } from "@chartpatch/core";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  GitBranch,
  Info,
  Minus,
  PieChart,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

export interface ChartInsightsStripProps {
  insights: ChartInsights;
  /** Compact density for tight dashboard cards. */
  compact?: boolean;
  /** Optional heading announced to assistive tech. */
  ariaLabel?: string;
  className?: string;
}

const SEVERITY_PILL: Record<InsightSeverity, string> = {
  info: "border-border bg-muted/50 text-foreground hover:bg-muted",
  positive:
    "border-emerald-500/30 bg-emerald-500/10 text-foreground hover:bg-emerald-500/15 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:hover:bg-emerald-400/15",
  negative:
    "border-rose-500/30 bg-rose-500/10 text-foreground hover:bg-rose-500/15 dark:border-rose-400/30 dark:bg-rose-400/10 dark:hover:bg-rose-400/15",
  caution:
    "border-amber-500/35 bg-amber-500/10 text-foreground hover:bg-amber-500/15 dark:border-amber-400/30 dark:bg-amber-400/10 dark:hover:bg-amber-400/15",
};

const SEVERITY_ACCENT: Record<InsightSeverity, string> = {
  info: "text-foreground",
  positive: "text-emerald-700 dark:text-emerald-300",
  negative: "text-rose-700 dark:text-rose-300",
  caution: "text-amber-800 dark:text-amber-300",
};

const SEVERITY_ICON: Record<InsightSeverity, string> = {
  info: "text-muted-foreground",
  positive: "text-emerald-700 dark:text-emerald-300",
  negative: "text-rose-700 dark:text-rose-300",
  caution: "text-amber-800 dark:text-amber-300",
};

function InsightIcon({
  kind,
  severity,
  compact,
}: {
  kind: InsightKind;
  severity: InsightSeverity;
  compact: boolean;
}) {
  const cls = cn(compact ? "size-3" : "size-3.5", "shrink-0", SEVERITY_ICON[severity]);
  switch (kind) {
    case "leader":
      return <ArrowUp className={cls} aria-hidden="true" />;
    case "trailer":
      return <ArrowDown className={cls} aria-hidden="true" />;
    case "share":
      return <PieChart className={cls} aria-hidden="true" />;
    case "trend":
      if (severity === "positive") return <TrendingUp className={cls} aria-hidden="true" />;
      if (severity === "negative") return <TrendingDown className={cls} aria-hidden="true" />;
      return <Minus className={cls} aria-hidden="true" />;
    case "variance":
      if (severity === "positive") return <TrendingUp className={cls} aria-hidden="true" />;
      if (severity === "negative") return <TrendingDown className={cls} aria-hidden="true" />;
      return <Minus className={cls} aria-hidden="true" />;
    case "conversion":
      return <GitBranch className={cls} aria-hidden="true" />;
    case "concentration":
    case "outlier":
    case "nulls":
    case "completeness":
      return <AlertTriangle className={cls} aria-hidden="true" />;
    default:
      return <Info className={cls} aria-hidden="true" />;
  }
}

/**
 * Copy-and-own callout pill strip for deterministic, server/client-computed chart takeaways.
 * Renders browser-only `uiInsights` (never sent to an LLM). Keyboard-focusable pills toggle
 * an exact detail sentence with zero motion.
 */
export function ChartInsightsStrip({
  insights,
  compact = false,
  ariaLabel = "Chart insights",
  className,
}: ChartInsightsStripProps) {
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const detailId = React.useId();

  if (insights.uiInsights.length === 0) return null;

  const activeInsight: UiInsight | undefined = insights.uiInsights.find(
    (item) => item.id === selectedId,
  );

  return (
    <div data-chart-insights className={cn("flex flex-col gap-1.5", className)}>
      <ul
        aria-label={ariaLabel}
        className={cn("flex flex-wrap items-center gap-1.5", compact && "gap-1")}
      >
        {insights.uiInsights.map((item) => {
          const isOpen = activeInsight?.id === item.id;
          return (
            <li key={item.id} className="max-w-full">
              <button
                type="button"
                title={item.detail}
                aria-expanded={isOpen}
                aria-controls={isOpen ? detailId : undefined}
                onClick={() => setSelectedId((prev) => (prev === item.id ? null : item.id))}
                className={cn(
                  "inline-flex max-w-full items-center gap-1.5 rounded-md border text-left text-xs leading-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                  compact ? "px-2 py-1" : "px-2.5 py-1.5",
                  SEVERITY_PILL[item.severity],
                  isOpen && "ring-1 ring-ring",
                )}
              >
                <InsightIcon kind={item.kind} severity={item.severity} compact={compact} />
                <span className="truncate text-muted-foreground">{item.label}</span>
                <span className={cn("font-medium tabular-nums", SEVERITY_ACCENT[item.severity])}>
                  {item.value}
                </span>
                <span className="sr-only">. {item.detail}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {activeInsight ? (
        <p
          id={detailId}
          className="rounded-md border border-border bg-card px-2.5 py-1.5 text-xs leading-relaxed text-card-foreground tabular-nums"
        >
          <span className={cn("mr-1.5 font-medium", SEVERITY_ACCENT[activeInsight.severity])}>
            {activeInsight.label}:
          </span>
          {activeInsight.detail}
        </p>
      ) : null}
    </div>
  );
}
