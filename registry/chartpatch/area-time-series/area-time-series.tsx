"use client";

import type { AreaSpec, ChartDataset } from "@chartpatch/core";
import {
  buildMarkContextMenuEvent,
  type ChartMarkContextMenuEvent,
  type ChartReferenceLine,
  type ChartSelection,
  useChartModel,
  useRevealOnce,
} from "@chartpatch/react";
import type * as React from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts";
import {
  ChartCard,
  type ChartCardProps,
  type ChartCardSize,
} from "@/components/chartpatch/chart-card/chart-card";
import {
  SeriesLegend,
  useHiddenSeries,
  useSeriesPaint,
} from "@/components/chartpatch/chart-defs/chart-defs";
import {
  ChartContainer,
  ChartLegend,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

export const AREA_TIME_SERIES_VARIANTS = [
  "default",
  "gradient",
  "dotted",
  "hatched",
  "dashed",
  "glow",
] as const;

export interface AreaTimeSeriesProps {
  dataset: ChartDataset;
  /** An area ChartSpec over a date field, typically one additive measure. */
  spec: AreaSpec;
  size?: ChartCardSize;
  status?: ChartCardProps["status"];
  error?: ChartCardProps["error"];
  stale?: boolean;
  onRetry?: () => void;
  onSelect?: (selection: ChartSelection) => void;
  onMarkContextMenu?: (event: ChartMarkContextMenuEvent) => void;
  referenceLines?: readonly ChartReferenceLine[];
  tooltipHint?: string;
  actions?: React.ReactNode;
  locale?: string;
  className?: string;
}

/** A measure over time, filled from a zero baseline. */
export function AreaTimeSeries({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  onMarkContextMenu,
  referenceLines,
  tooltipHint,
  className,
  ...card
}: AreaTimeSeriesProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce(400);
  // The default look is a soft fade to transparent; other variants come from chart-defs.
  const { hidden, toggle } = useHiddenSeries();
  const paint = useSeriesPaint(
    model.variant === "default" ? "gradient" : model.variant,
    model.series,
    "vertical",
    model.variant === "gradient" ? "area-strong" : "area",
  );
  const solidish = model.variant === "glow" || model.variant === "dashed";
  const validReferenceLines = referenceLines?.filter((line) => Number.isFinite(line.value)) ?? [];
  const hint = tooltipHint?.trim() || undefined;

  const formatTooltipRow = (value: unknown, _name: unknown, item: { dataKey?: unknown }) => (
    <div className="flex w-full items-center gap-2">
      <span
        aria-hidden="true"
        className="size-2.5 shrink-0 rounded-[2px]"
        style={{ background: `var(--color-${String(item.dataKey)})` }}
      />
      <span className="text-muted-foreground">{model.config[String(item.dataKey)]?.label}</span>
      <span className="ml-auto font-mono font-medium text-foreground tabular-nums">
        {model.formatValue(String(item.dataKey), value)}
      </span>
    </div>
  );

  return (
    <ChartCard
      model={model}
      dataset={dataset}
      size={size}
      skeleton="line"
      description={model.spec?.description}
      locale={locale}
      className={className}
      {...card}
    >
      <ChartContainer config={model.config} className="aspect-auto h-full w-full tabular-nums">
        <AreaChart
          accessibilityLayer
          data={model.data}
          margin={{ top: 8, right: 20, left: 0, bottom: 0 }}
          onClick={(state) => {
            const index = Number(state?.activeTooltipIndex);
            const datum = Number.isInteger(index) ? model.data[index] : undefined;
            const selection = datum ? model.toSelection(datum) : null;
            if (selection) onSelect?.(selection);
          }}
          onContextMenu={
            onMarkContextMenu
              ? (state, event) => {
                  if (!state?.isTooltipActive || state.activeTooltipIndex == null) return;
                  const index =
                    typeof state.activeTooltipIndex === "number"
                      ? state.activeTooltipIndex
                      : Number(state.activeTooltipIndex);
                  const datum = Number.isInteger(index) ? model.data[index] : undefined;
                  if (!datum) return;
                  const activeSeries =
                    model.series.find((s) => !hidden.has(s.key)) ?? model.series[0];
                  const markEvent = buildMarkContextMenuEvent({
                    model,
                    dataset,
                    datum,
                    index,
                    ...(activeSeries ? { seriesKey: activeSeries.key } : {}),
                    anchor: { x: event.clientX, y: event.clientY },
                    trigger: "contextmenu",
                  });
                  if (!markEvent) return;
                  event.preventDefault();
                  onMarkContextMenu(markEvent);
                }
              : undefined
          }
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
            minTickGap={24}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            width={56}
            domain={[0, "auto"]}
            tickFormatter={(v: number) => model.formatAxis(v)}
          />
          {validReferenceLines.map((line, idx) => (
            <ReferenceLine
              key={line.id ?? `ref-${idx}-${line.value}`}
              y={line.value}
              ifOverflow="extendDomain"
              stroke={line.muted ? "var(--muted-foreground)" : "var(--foreground)"}
              strokeOpacity={line.muted ? 0.55 : 0.75}
              strokeWidth={line.muted ? 1 : 1.5}
              strokeDasharray="4 4"
              label={{
                value: line.label,
                position: "insideTopRight",
                fill: line.muted ? "var(--muted-foreground)" : "var(--foreground)",
                fontSize: 11,
                fontWeight: line.muted ? 400 : 500,
              }}
            />
          ))}
          <ChartTooltip
            cursor={{ strokeDasharray: "3 3" }}
            content={
              hint ? (
                (tooltipProps) =>
                  tooltipProps.active && tooltipProps.payload?.length ? (
                    <div className="grid min-w-[8rem] overflow-hidden rounded-lg border border-border/50 bg-background text-xs shadow-xl">
                      <ChartTooltipContent
                        active={tooltipProps.active}
                        payload={tooltipProps.payload}
                        label={tooltipProps.label}
                        indicator="dot"
                        className="border-0 bg-transparent shadow-none"
                        formatter={formatTooltipRow}
                      />
                      <p className="border-t border-border/50 px-2.5 py-1 text-[11px] text-muted-foreground">
                        {hint}
                      </p>
                    </div>
                  ) : null
              ) : (
                <ChartTooltipContent indicator="dot" formatter={formatTooltipRow} />
              )
            }
          />
          {model.legend === "show" ? (
            <ChartLegend
              content={<SeriesLegend series={model.series} hidden={hidden} onToggle={toggle} />}
            />
          ) : null}
          {model.series.map((s) => (
            <Area
              key={s.key}
              hide={hidden.has(s.key)}
              dataKey={s.key}
              name={s.key}
              type="monotone"
              baseValue={0}
              fill={solidish ? paint.stroke(s.key) : paint.fill(s.key)}
              fillOpacity={solidish ? 0.18 : 1}
              stroke={paint.stroke(s.key)}
              strokeWidth={2}
              strokeDasharray={paint.strokeDasharray}
              filter={paint.filter}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
              connectNulls={false}
              {...reveal}
            />
          ))}
        </AreaChart>
      </ChartContainer>
    </ChartCard>
  );
}
