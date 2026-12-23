"use client";

import type { ChartDataset, ScatterSpec } from "@chartpatch/core";
import { type ChartSelection, useChartModel, useRevealOnce } from "@chartpatch/react";
import { CartesianGrid, Scatter, ScatterChart, XAxis, YAxis, ZAxis } from "recharts";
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
          <ChartTooltip
            cursor={{ strokeDasharray: "3 3" }}
            content={
              <ChartTooltipContent
                hideLabel
                formatter={(value, _name, item) => (
                  <div className="flex w-full items-center gap-2">
                    <span className="text-muted-foreground">
                      {String(item.dataKey) === "x" ? xLabel : yLabel}
                    </span>
                    <span className="ml-auto font-mono font-medium text-foreground tabular-nums">
                      {model.formatValue(String(item.dataKey), value)}
                    </span>
                  </div>
                )}
              />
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
              {...reveal}
            />
          ))}
        </ScatterChart>
      </ChartContainer>
    </ChartCard>
  );
}
