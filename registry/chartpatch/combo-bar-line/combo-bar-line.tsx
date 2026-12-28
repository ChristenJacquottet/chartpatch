"use client";

import type { ChartDataset, ComboSpec } from "@chartpatch/core";
import {
  buildMarkContextMenuEvent,
  type ChartMarkContextMenuEvent,
  type ChartSelection,
  useChartModel,
  useRevealOnce,
} from "@chartpatch/react";
import type * as React from "react";
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";
import {
  ChartCard,
  type ChartCardProps,
  type ChartCardSize,
} from "@/components/chartpatch/chart-card/chart-card";
import {
  CategoryTick,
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

/** Variants this block implements (`meta.variants` in the registry item). */
export const COMBO_BAR_LINE_VARIANTS = ["default", "gradient", "dashed", "glow"] as const;

export interface ComboBarLineProps {
  dataset: ChartDataset;
  /** A combo ChartSpec. Mixed bar/line units require explicit `dualAxis: true` and axis labels. */
  spec: ComboSpec;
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
 * Combined bar and line chart with a zero baseline on the bar axis and explicit, labeled
 * dual axes whenever bar and line measures use different units.
 */
export function ComboBarLine({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  onMarkContextMenu,
  tooltipHint,
  className,
  ...card
}: ComboBarLineProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce();
  const { hidden, toggle } = useHiddenSeries();
  const paint = useSeriesPaint(model.variant, model.series, "vertical");

  const combo = model.combo;
  const dualAxis = combo?.dualAxis ?? false;
  const barKeySet = new Set(combo?.barKeys ?? []);
  const lineKeySet = new Set(combo?.lineKeys ?? []);
  const dense = model.data.length > 12 || size === "sm";
  const radius = dense ? 4 : 6;
  const hint = tooltipHint?.trim() || undefined;

  const formatTooltipRow = (value: unknown, _name: unknown, item: { dataKey?: unknown }) => {
    const key = String(item.dataKey);
    const isLine = lineKeySet.has(key);
    return (
      <div className="flex w-full items-center gap-2">
        <span
          aria-hidden="true"
          className={isLine ? "h-0.5 w-3 shrink-0 rounded" : "size-2.5 shrink-0 rounded-[2px]"}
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
      skeleton="bar"
      description={model.spec?.description}
      locale={locale}
      className={className}
      {...card}
    >
      <div className="flex h-full w-full flex-col">
        {dualAxis && (combo?.barAxisLabel || combo?.lineAxisLabel) ? (
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="truncate" title={combo.barAxisLabel}>
              {combo.barAxisLabel ? `← ${combo.barAxisLabel}` : ""}
            </span>
            <span className="truncate text-right" title={combo.lineAxisLabel}>
              {combo.lineAxisLabel ? `${combo.lineAxisLabel} →` : ""}
            </span>
          </div>
        ) : null}
        <ChartContainer
          config={model.config}
          className="aspect-auto min-h-0 w-full flex-1 tabular-nums"
        >
          <ComposedChart
            accessibilityLayer
            data={model.data}
            margin={{
              top: 8,
              right: dualAxis ? 8 : 16,
              left: 0,
              bottom: 0,
            }}
            onContextMenu={
              onMarkContextMenu
                ? (state, event) => {
                    if (event.defaultPrevented) return;
                    if (!state?.isTooltipActive || state.activeTooltipIndex == null) return;
                    const index =
                      typeof state.activeTooltipIndex === "number"
                        ? state.activeTooltipIndex
                        : Number(state.activeTooltipIndex);
                    const datum = Number.isInteger(index) ? model.data[index] : undefined;
                    if (!datum) return;
                    const activeLine =
                      model.series.find((s) => lineKeySet.has(s.key) && !hidden.has(s.key)) ??
                      model.series.find((s) => !hidden.has(s.key)) ??
                      model.series[0];
                    const markEvent = buildMarkContextMenuEvent({
                      model,
                      dataset,
                      datum,
                      index,
                      ...(activeLine ? { seriesKey: activeLine.key } : {}),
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
              minTickGap={20}
              interval="preserveStartEnd"
              tick={(props) => <CategoryTick {...props} maxChars={12} />}
            />
            <YAxis
              yAxisId="left"
              domain={[0, "auto"]}
              tickLine={false}
              axisLine={false}
              tickMargin={4}
              width={56}
              tickFormatter={(v: number) => model.formatAxis(v)}
            />
            {dualAxis ? (
              <YAxis
                yAxisId="right"
                orientation="right"
                tickLine={false}
                axisLine={false}
                tickMargin={4}
                width={52}
                tickFormatter={(v: number) => combo?.formatLineAxis(v) ?? model.formatAxis(v)}
              />
            ) : null}
            <ChartTooltip
              cursor={{ fillOpacity: 0.35 }}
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
            {model.series
              .filter((s) => barKeySet.has(s.key))
              .map((s) => (
                <Bar
                  key={s.key}
                  yAxisId="left"
                  hide={hidden.has(s.key)}
                  dataKey={s.key}
                  name={s.key}
                  fill={paint.fill(s.key)}
                  fillOpacity={s.opacity}
                  filter={paint.filter}
                  radius={[radius, radius, 0, 0]}
                  maxBarSize={44}
                  onClick={(_: unknown, index: number) => {
                    const datum = model.data[index];
                    const selection = datum ? model.toSelection(datum, s.key) : null;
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
                            seriesKey: s.key,
                            anchor: { x: event.clientX, y: event.clientY },
                            trigger: "contextmenu",
                          });
                          if (!markEvent) return;
                          event.preventDefault();
                          event.stopPropagation();
                          onMarkContextMenu(markEvent);
                        }
                      : undefined
                  }
                  className={onSelect || onMarkContextMenu ? "cursor-pointer" : undefined}
                  {...reveal}
                />
              ))}
            {model.series
              .filter((s) => lineKeySet.has(s.key))
              .map((s) => (
                <Line
                  key={s.key}
                  yAxisId={dualAxis ? "right" : "left"}
                  hide={hidden.has(s.key)}
                  dataKey={s.key}
                  name={s.key}
                  type="monotone"
                  stroke={paint.stroke(s.key)}
                  strokeOpacity={s.opacity}
                  strokeWidth={2.25}
                  strokeDasharray={paint.strokeDasharray}
                  filter={paint.filter}
                  dot={{ r: 3, strokeWidth: 0 }}
                  activeDot={{ r: 5, strokeWidth: 0 }}
                  connectNulls={false}
                  {...reveal}
                />
              ))}
          </ComposedChart>
        </ChartContainer>
      </div>
    </ChartCard>
  );
}
