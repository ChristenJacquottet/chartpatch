"use client";

import type { ChartDataset, FunnelSpec } from "@chartpatch/core";
import {
  buildMarkContextMenuEvent,
  type ChartMarkContextMenuEvent,
  type ChartSelection,
  useChartModel,
  useForcedColors,
  usePrefersReducedMotion,
} from "@chartpatch/react";
import * as React from "react";
import {
  ChartCard,
  type ChartCardProps,
  type ChartCardSize,
} from "@/components/chartpatch/chart-card/chart-card";
import { cn } from "@/lib/utils";

/** Variants this block implements (`meta.variants` in the registry item). */
export const FUNNEL_CONVERSION_VARIANTS = ["default", "gradient"] as const;

export interface FunnelConversionProps {
  dataset: ChartDataset;
  /** A funnel ChartSpec. Requires a complete, nonnegative, additive result with 2–12 stages. */
  spec: FunnelSpec;
  size?: ChartCardSize;
  status?: ChartCardProps["status"];
  error?: ChartCardProps["error"];
  stale?: boolean;
  onRetry?: () => void;
  onSelect?: (selection: ChartSelection) => void;
  onMarkContextMenu?: (event: ChartMarkContextMenuEvent) => void;
  tooltipHint?: string;
  actions?: React.ReactNode;
  locale?: string;
  className?: string;
}

/**
 * Conversion funnel with centered tapered horizontal bars, exact stage counts, and
 * deterministic cumulative + step-to-step conversion percentages.
 */
export function FunnelConversion({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  onMarkContextMenu,
  tooltipHint,
  className,
  ...card
}: FunnelConversionProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const forced = useForcedColors();
  const reducedMotion = usePrefersReducedMotion();
  const id = React.useId().replace(/:/g, "");
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null);

  const stages = model.funnel?.stages ?? [];
  const showConversion = model.funnel?.showConversion ?? true;
  const maxValue = stages.reduce((m, s) => Math.max(m, s.value), 0);
  const gradient = model.variant === "gradient" && !forced;
  const colorByKey = new Map(model.series.map((s) => [s.key, s.color]));
  const activeStage = activeIndex !== null ? stages[activeIndex] : undefined;
  const hint = tooltipHint?.trim() || undefined;

  const triggerMarkContextMenu = (
    index: number,
    stageKey: string,
    anchor: { x: number; y: number },
    trigger: "contextmenu" | "keyboard",
    preventDefault: () => void,
  ) => {
    if (!onMarkContextMenu) return;
    const datum = model.data[index];
    if (!datum) return;
    const markEvent = buildMarkContextMenuEvent({
      model,
      dataset,
      datum,
      index,
      seriesKey: stageKey,
      anchor,
      trigger,
    });
    if (!markEvent) return;
    preventDefault();
    onMarkContextMenu(markEvent);
  };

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
      <div className="flex h-full w-full flex-col gap-2">
        <ol
          aria-label={model.title}
          className="flex min-h-0 flex-1 flex-col justify-between gap-1.5 overflow-y-auto py-0.5"
        >
          {stages.map((stage, i) => {
            const topW = maxValue > 0 ? Math.max(14, (stage.value / maxValue) * 200) : 14;
            const nextVal = stages[i + 1]?.value ?? stage.value * 0.88;
            const botW = maxValue > 0 ? Math.max(10, (nextVal / maxValue) * 200) : 10;
            const x1 = 100 - topW / 2;
            const x2 = 100 + topW / 2;
            const x3 = 100 + botW / 2;
            const x4 = 100 - botW / 2;
            const color = colorByKey.get(stage.key) ?? "var(--chart-1)";
            const gradId = `${id}-fg-${stage.key}`;
            const isActive = activeIndex === i;
            const datum = model.data[i];

            return (
              <li key={stage.key} className="flex min-h-7 flex-1 items-center">
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(i)}
                  onMouseLeave={() => setActiveIndex(null)}
                  onFocus={() => setActiveIndex(i)}
                  onBlur={() => setActiveIndex(null)}
                  onClick={() => {
                    const selection = datum ? model.toSelection(datum, stage.key) : null;
                    if (selection) onSelect?.(selection);
                  }}
                  onContextMenu={
                    onMarkContextMenu
                      ? (e) =>
                          triggerMarkContextMenu(
                            i,
                            stage.key,
                            { x: e.clientX, y: e.clientY },
                            "contextmenu",
                            () => e.preventDefault(),
                          )
                      : undefined
                  }
                  onKeyDown={
                    onMarkContextMenu
                      ? (e) => {
                          if ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu") {
                            const rect = e.currentTarget.getBoundingClientRect();
                            triggerMarkContextMenu(
                              i,
                              stage.key,
                              { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
                              "keyboard",
                              () => e.preventDefault(),
                            );
                          }
                        }
                      : undefined
                  }
                  className={cn(
                    "group flex h-full w-full items-center gap-2.5 rounded-md px-1.5 py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    (onSelect || onMarkContextMenu) && "cursor-pointer",
                    isActive && "bg-accent/50",
                  )}
                >
                  <span
                    className={cn(
                      "shrink-0 truncate text-xs text-muted-foreground group-hover:text-foreground",
                      size === "sm" ? "w-24" : "w-32",
                    )}
                    title={stage.stage}
                  >
                    {stage.stage}
                  </span>
                  <div className="flex h-full min-h-5 flex-1 items-center">
                    <svg
                      viewBox="0 0 200 28"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      className="h-full max-h-10 w-full overflow-visible"
                    >
                      {gradient ? (
                        <defs>
                          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor={color} stopOpacity={0.55} />
                            <stop offset="50%" stopColor={color} stopOpacity={0.95} />
                            <stop offset="100%" stopColor={color} stopOpacity={0.55} />
                          </linearGradient>
                        </defs>
                      ) : null}
                      <polygon
                        points={`${x1},1 ${x2},1 ${x3},27 ${x4},27`}
                        fill={gradient ? `url(#${gradId})` : color}
                        fillOpacity={gradient ? 1 : isActive ? 1 : 0.88}
                        className={reducedMotion ? undefined : "transition-opacity duration-150"}
                      />
                    </svg>
                  </div>
                  <div className="flex shrink-0 items-center justify-end gap-1.5 tabular-nums">
                    <span className="font-mono text-xs font-medium text-foreground">
                      {stage.text}
                    </span>
                    {showConversion ? (
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {stage.pctOfFirst.toFixed(1)}%
                      </span>
                    ) : null}
                    {showConversion && size !== "sm" && stage.pctOfPrev !== null ? (
                      <span
                        className="hidden font-mono text-[11px] text-muted-foreground @md/chart-card:inline"
                        title="Conversion from previous stage"
                      >
                        ({stage.pctOfPrev.toFixed(0)}% step)
                      </span>
                    ) : null}
                    <span className="sr-only">
                      {` — ${stage.pctOfFirst.toFixed(1)}% of first stage`}
                      {stage.pctOfPrev !== null
                        ? `, ${stage.pctOfPrev.toFixed(1)}% from previous stage`
                        : ""}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
        {size !== "sm" && showConversion ? (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 border-t pt-1.5 text-xs text-muted-foreground tabular-nums"
          >
            {activeStage ? (
              <span>
                <strong className="font-medium text-foreground">{activeStage.stage}</strong>:{" "}
                {activeStage.text} · {activeStage.pctOfFirst.toFixed(1)}% overall
                {activeStage.pctOfPrev !== null
                  ? ` · ${activeStage.pctOfPrev.toFixed(1)}% from previous`
                  : ""}
              </span>
            ) : (
              <span>
                Overall conversion:{" "}
                <strong className="font-medium text-foreground">
                  {stages.length > 0 ? `${stages[stages.length - 1]!.pctOfFirst.toFixed(1)}%` : "—"}
                </strong>
              </span>
            )}
            {hint ? <span className="text-[11px] text-muted-foreground">{hint}</span> : null}
          </div>
        ) : hint ? (
          <p className="border-t pt-1 text-[11px] text-muted-foreground">{hint}</p>
        ) : null}
      </div>
    </ChartCard>
  );
}
