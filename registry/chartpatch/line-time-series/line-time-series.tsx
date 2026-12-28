"use client";

import type { ChartDataset, LineSpec } from "@chartpatch/core";
import {
  buildMarkContextMenuEvent,
  type ChartMarkContextMenuEvent,
  type ChartReferenceLine,
  type ChartSelection,
  useChartModel,
  useRevealOnce,
} from "@chartpatch/react";
import type * as React from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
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

export const LINE_TIME_SERIES_VARIANTS = ["default", "dashed", "glow"] as const;

/** `showDots="auto"` marks every point while the chart has fewer rows than this. */
const AUTO_DOTS_MAX_ROWS = 12;

export interface LineTimeSeriesProps {
  dataset: ChartDataset;
  /** A line ChartSpec over a date field; one or several series. */
  spec: LineSpec;
  size?: ChartCardSize;
  status?: ChartCardProps["status"];
  error?: ChartCardProps["error"];
  stale?: boolean;
  onRetry?: () => void;
  onSelect?: (selection: ChartSelection) => void;
  onMarkContextMenu?: (event: ChartMarkContextMenuEvent) => void;
  referenceLines?: readonly ChartReferenceLine[];
  tooltipHint?: string;
  /** Mark every point with a dot. `"auto"` does so for charts with fewer than 12 rows. Default `false`. */
  showDots?: boolean | "auto";
  actions?: React.ReactNode;
  locale?: string;
  className?: string;
}

/**
 * One or several temporal series in time order. Points stay hidden until hover unless
 * `showDots` is set; missing values leave gaps (v0.1 never connects nulls).
 */
export function LineTimeSeries({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  onMarkContextMenu,
  referenceLines,
  tooltipHint,
  showDots = false,
  className,
  ...card
}: LineTimeSeriesProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce(400);
  const { hidden, toggle } = useHiddenSeries();
  const paint = useSeriesPaint(model.variant, model.series);
  const validReferenceLines = referenceLines?.filter((line) => Number.isFinite(line.value)) ?? [];
  const dots = showDots === "auto" ? model.data.length < AUTO_DOTS_MAX_ROWS : showDots;
  const hint = tooltipHint?.trim() || undefined;

  const formatTooltipRow = (value: unknown, _name: unknown, item: { dataKey?: unknown }) => (
    <div className="flex w-full items-center gap-2">
      <span
        aria-hidden="true"
        className="h-0.5 w-3 shrink-0 rounded"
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
        <LineChart
          accessibilityLayer
          data={model.data}
          margin={{ top: 8, right: 20, left: 0, bottom: 0 }}
          onClick={(state) => {
            const index =
              typeof state?.activeTooltipIndex === "number"
                ? state.activeTooltipIndex
                : Number(state?.activeTooltipIndex);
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
            interval="preserveStartEnd"
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            width={56}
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
                        indicator="line"
                        className="border-0 bg-transparent shadow-none"
                        formatter={formatTooltipRow}
                      />
                      <p className="border-t border-border/50 px-2.5 py-1 text-[11px] text-muted-foreground">
                        {hint}
                      </p>
                    </div>
                  ) : null
              ) : (
                <ChartTooltipContent indicator="line" formatter={formatTooltipRow} />
              )
            }
          />
          {model.legend === "show" ? (
            <ChartLegend
              content={<SeriesLegend series={model.series} hidden={hidden} onToggle={toggle} />}
            />
          ) : null}
          {model.series.map((s) => (
            <Line
              key={s.key}
              hide={hidden.has(s.key)}
              dataKey={s.key}
              name={s.key}
              type="monotone"
              stroke={paint.stroke(s.key)}
              strokeOpacity={s.opacity}
              strokeWidth={2}
              strokeDasharray={paint.strokeDasharray}
              filter={paint.filter}
              dot={
                dots
                  ? { r: 3, strokeWidth: 0, fill: paint.stroke(s.key), fillOpacity: s.opacity }
                  : false
              }
              activeDot={{ r: 4, strokeWidth: 0 }}
              connectNulls={false}
              {...reveal}
            />
          ))}
        </LineChart>
      </ChartContainer>
    </ChartCard>
  );
}
