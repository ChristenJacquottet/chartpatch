"use client";

import type { ChartDataset, DonutSpec } from "@chartpatch/core";
import { type ChartSelection, useChartModel, useRevealOnce } from "@chartpatch/react";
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

export const DONUT_SHARE_VARIANTS = ["default", "gradient"] as const;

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
  className,
  ...card
}: DonutShareProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce(400);
  const paint = useSeriesPaint(model.variant, model.series);
  const total = model.data.reduce((n, d) => n + (typeof d.value === "number" ? d.value : 0), 0);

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
              <ChartTooltipContent
                hideLabel
                formatter={(value, _name, item) => {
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
                }}
              />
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
            {...reveal}
          >
            {model.data.map((d) => (
              <Cell key={String(d.key)} fill={paint.fill(String(d.key))} />
            ))}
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
