"use client";

import type { ChartDataset, ScatterSpec } from "@chartpatch/core";
import {
  buildMarkContextMenuEvent,
  type ChartMarkContextMenuEvent,
  type ChartSelection,
  useChartModel,
  useRevealOnce,
} from "@chartpatch/react";
import type * as React from "react";
import { CartesianGrid, ReferenceLine, Scatter, ScatterChart, XAxis, YAxis, ZAxis } from "recharts";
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

export const SCATTER_CORRELATION_VARIANTS = ["default", "glow"] as const;

/** A target or benchmark on one axis, with an optional plain-text label. */
export type ScatterReference = number | { value: number; label?: string };

export interface ScatterCorrelationProps {
  dataset: ChartDataset;
  /** A scatter ChartSpec with two numeric measures, optional color group and point label. */
  spec: ScatterSpec;
  size?: ChartCardSize;
  status?: ChartCardProps["status"];
  error?: ChartCardProps["error"];
  stale?: boolean;
  onRetry?: () => void;
  onSelect?: (selection: ChartSelection) => void;
  onMarkContextMenu?: (event: ChartMarkContextMenuEvent) => void;
  tooltipHint?: string;
  /** Dashed vertical line at this x value, for example a spend target. */
  xRef?: ScatterReference;
  /** Dashed horizontal line at this y value. Together with `xRef` it splits the plot into quadrants. */
  yRef?: ScatterReference;
  actions?: React.ReactNode;
  locale?: string;
  className?: string;
}

/** Two numeric axes. It shows a relationship; it does not imply causation or a fitted trend. */
export function ScatterCorrelation({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  onMarkContextMenu,
  tooltipHint,
  xRef,
  yRef,
  className,
  ...card
}: ScatterCorrelationProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce(300);
  const { hidden, toggle } = useHiddenSeries();
  const paint = useSeriesPaint(model.variant, model.series);
  const scatter = model.spec?.type === "scatter" ? model.spec : undefined;
  const xLabel = dataset.fields.find((f) => f.id === scatter?.x)?.label;
  const yLabel = dataset.fields.find((f) => f.id === scatter?.y)?.label;
  const hint = tooltipHint?.trim() || undefined;
  const xLine = referenceLineProps(xRef);
  const yLine = referenceLineProps(yRef);

  const formatTooltipRow = (value: unknown, _name: unknown, item: { dataKey?: unknown }) => (
    <div className="flex w-full items-center gap-2">
      <span className="text-muted-foreground">
        {String(item.dataKey) === "x" ? xLabel : yLabel}
      </span>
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
        <ScatterChart accessibilityLayer margin={{ top: 8, right: 20, left: 0, bottom: 8 }}>
          {paint.defs}
          {model.showGrid ? <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.6} /> : null}
          <XAxis
            type="number"
            dataKey="x"
            name={xLabel}
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            tickFormatter={(v: number) => model.formatValue("x", v).replace(/\.00$/, "")}
          />
          <YAxis
            type="number"
            dataKey="y"
            name={yLabel}
            tickLine={false}
            axisLine={false}
            tickMargin={4}
            width={56}
            tickFormatter={(v: number) => model.formatAxis(v)}
          />
          <ZAxis range={[48, 48]} />
          {xLine ? <ReferenceLine x={xLine.value} {...xLine.props} /> : null}
          {yLine ? <ReferenceLine y={yLine.value} {...yLine.props} /> : null}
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
          {model.legend === "show" ? (
            <ChartLegend
              content={<SeriesLegend series={model.series} hidden={hidden} onToggle={toggle} />}
            />
          ) : null}
          {model.series.map((s) => (
            <Scatter
              key={s.key}
              hide={hidden.has(s.key)}
              name={s.key}
              data={model.data.filter((d) => d.series === s.key)}
              fill={paint.stroke(s.key)}
              fillOpacity={0.75}
              filter={paint.filter}
              onClick={(point: { payload?: (typeof model.data)[number] }) => {
                const selection = point?.payload ? model.toSelection(point.payload, s.key) : null;
                if (selection) onSelect?.(selection);
              }}
              onContextMenu={
                onMarkContextMenu
                  ? (
                      point: { payload?: (typeof model.data)[number] },
                      index: number,
                      event: React.MouseEvent,
                    ) => {
                      const datum = point?.payload;
                      if (!datum) return;
                      const markEvent = buildMarkContextMenuEvent({
                        model,
                        dataset,
                        datum,
                        index,
                        seriesKey: s.key,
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
            />
          ))}
        </ScatterChart>
      </ChartContainer>
    </ChartCard>
  );
}

/** Shared look of both reference lines; null when there is no finite value to draw. */
function referenceLineProps(ref: ScatterReference | undefined) {
  const { value, label } = typeof ref === "object" ? ref : { value: ref, label: undefined };
  if (value === undefined || !Number.isFinite(value)) return null;
  const text = label?.trim();
  return {
    value,
    props: {
      // A target outside the data still belongs on the chart.
      ifOverflow: "extendDomain" as const,
      stroke: "var(--muted-foreground)",
      strokeOpacity: 0.7,
      strokeDasharray: "4 4",
      ...(text
        ? {
            label: {
              value: text,
              position: "insideTopRight" as const,
              fill: "var(--muted-foreground)",
              fontSize: 11,
            },
          }
        : {}),
    },
  };
}
