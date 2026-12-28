"use client";

import type { ChartDataset, DonutSpec } from "@chartpatch/core";
import {
  buildMarkContextMenuEvent,
  type ChartMarkContextMenuEvent,
  type ChartSelection,
  type MarkVisualState,
  useChartModel,
  usePrefersReducedMotion,
  useRevealOnce,
} from "@chartpatch/react";
import type * as React from "react";
import { Cell, Label, Pie, PieChart } from "recharts";
import {
  ChartCard,
  type ChartCardProps,
  type ChartCardSize,
} from "@/components/chartpatch/chart-card/chart-card";
import { SeriesLegend, useSeriesPaint } from "@/components/chartpatch/chart-defs/chart-defs";
import {
  ChartContainer,
  ChartLegend,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

export const DONUT_SHARE_VARIANTS = ["default", "gradient", "hatched"] as const;

export interface DonutShareProps {
  dataset: ChartDataset;
  /** A donut ChartSpec. Validation requires a complete, nonnegative, additive result with ≤ 8 slices. */
  spec: DonutSpec;
  size?: ChartCardSize;
  status?: ChartCardProps["status"];
  error?: ChartCardProps["error"];
  stale?: boolean;
  onRetry?: () => void;
  onSelect?: (selection: ChartSelection) => void;
  onMarkContextMenu?: (event: ChartMarkContextMenuEvent) => void;
  getMarkState?: (selection: ChartSelection) => MarkVisualState;
  tooltipHint?: string;
  actions?: React.ReactNode;
  locale?: string;
  className?: string;
}

/** Shares of a complete total. Zero slices are omitted with a visible note; bars stay the default. */
export function DonutShare({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  onMarkContextMenu,
  getMarkState,
  tooltipHint,
  className,
  ...card
}: DonutShareProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce(400);
  const reducedMotion = usePrefersReducedMotion();
  const paint = useSeriesPaint(model.variant, model.series);
  const total = model.data.reduce((n, d) => n + (typeof d.value === "number" ? d.value : 0), 0);
  const hint = tooltipHint?.trim() || undefined;

  const formatTooltipRow = (
    value: unknown,
    _name: unknown,
    item: { payload?: { key?: unknown } },
  ) => {
    const key = String(item.payload?.key);
    return (
      <div className="flex w-full items-center gap-2">
        <span
          aria-hidden="true"
          className="size-2.5 shrink-0 rounded-full"
          style={{ background: `var(--color-${key})` }}
        />
        <span className="text-muted-foreground">{model.config[key]?.label}</span>
        <span className="ml-auto font-mono font-medium text-foreground tabular-nums">
          {model.formatValue(key, value)}
        </span>
      </div>
    );
  };

  return (
    <ChartCard
      model={model}
      dataset={dataset}
      size={size}
      skeleton="donut"
      description={model.spec?.description}
      locale={locale}
      className={className}
      {...card}
    >
      <ChartContainer config={model.config} className="aspect-auto h-full w-full tabular-nums">
        <PieChart accessibilityLayer>
          {paint.defs}
          <ChartTooltip
            content={
              hint ? (
                (tooltipProps) =>
                  tooltipProps.active && tooltipProps.payload?.length ? (
                    <div className="grid min-w-[8rem] overflow-hidden rounded-lg border border-border/50 bg-background text-xs shadow-xl">
                      <ChartTooltipContent
                        active={tooltipProps.active}
                        payload={tooltipProps.payload}
                        label={tooltipProps.label}
                        hideLabel
                        className="border-0 bg-transparent shadow-none"
                        formatter={formatTooltipRow}
                      />
                      <p className="border-t border-border/50 px-2.5 py-1 text-[11px] text-muted-foreground">
                        {hint}
                      </p>
                    </div>
                  ) : null
              ) : (
                <ChartTooltipContent hideLabel formatter={formatTooltipRow} />
              )
            }
          />
          <Pie
            data={model.data}
            dataKey="value"
            nameKey="key"
            innerRadius="58%"
            outerRadius="85%"
            paddingAngle={2}
            cornerRadius={6}
            strokeWidth={0}
            onClick={(_: unknown, index: number) => {
              const datum = model.data[index];
              const selection = datum ? model.toSelection(datum) : null;
              if (selection) onSelect?.(selection);
            }}
            onContextMenu={
              onMarkContextMenu
                ? (_entry: unknown, index: number, event: React.MouseEvent) => {
                    const datum = model.data[index];
                    if (!datum) return;
                    const markEvent = buildMarkContextMenuEvent({
                      model,
                      dataset,
                      datum,
                      index,
                      ...(typeof datum.key === "string" ? { seriesKey: datum.key } : {}),
                      anchor: { x: event.clientX, y: event.clientY },
                      trigger: "contextmenu",
                    });
                    if (!markEvent) return;
                    event.preventDefault();
                    onMarkContextMenu(markEvent);
                  }
                : undefined
            }
            className={onSelect || onMarkContextMenu ? "cursor-pointer" : undefined}
            {...reveal}
          >
            {model.data.map((d) => {
              const state = getMarkState
                ? (() => {
                    const selection = model.toSelection(d);
                    return selection ? getMarkState(selection) : "default";
                  })()
                : undefined;
              return (
                <Cell
                  key={String(d.key)}
                  fill={paint.fill(String(d.key))}
                  {...(state !== undefined ? sliceCellProps(state, reducedMotion) : {})}
                />
              );
            })}
            <Label
              content={({ viewBox }) => {
                if (!viewBox || !("cx" in viewBox)) return null;
                return (
                  <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                    <tspan
                      x={viewBox.cx}
                      y={viewBox.cy}
                      className="fill-foreground text-xl font-semibold"
                    >
                      {model.formatAxis(total)}
                    </tspan>
                    <tspan
                      x={viewBox.cx}
                      y={(viewBox.cy ?? 0) + 20}
                      className="fill-muted-foreground text-xs"
                    >
                      Total
                    </tspan>
                  </text>
                );
              }}
            />
          </Pie>
          {model.legend === "show" ? (
            <ChartLegend content={<SeriesLegend series={model.series} />} />
          ) : null}
        </PieChart>
      </ChartContainer>
    </ChartCard>
  );
}

function sliceCellProps(
  state: MarkVisualState,
  reducedMotion: boolean,
): React.SVGProps<SVGElement> {
  const transition = reducedMotion
    ? undefined
    : { transition: "fill-opacity 160ms ease, stroke 160ms ease" };
  switch (state) {
    case "selected":
      return {
        fillOpacity: 1,
        stroke: "var(--ring)",
        strokeWidth: 2,
        style: transition,
      };
    case "dimmed":
      return {
        fillOpacity: 0.35,
        stroke: "none",
        strokeWidth: 0,
        style: transition,
      };
    case "excluded":
      return {
        fillOpacity: 0.08,
        stroke: "var(--muted-foreground)",
        strokeWidth: 1.5,
        strokeDasharray: "4 3",
        style: transition,
      };
    default:
      return {
        fillOpacity: 1,
        stroke: "none",
        strokeWidth: 0,
        style: transition,
      };
  }
}
