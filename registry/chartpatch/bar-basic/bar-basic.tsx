"use client";

import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import {
  buildMarkContextMenuEvent,
  type ChartMarkContextMenuEvent,
  type ChartReferenceLine,
  type ChartSelection,
  type MarkVisualState,
  useChartModel,
  usePrefersReducedMotion,
  useRevealOnce,
} from "@chartpatch/react";
import type * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  type LabelProps,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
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
export const BAR_BASIC_VARIANTS = ["default", "gradient", "dotted", "hatched", "glow"] as const;

export interface BarBasicProps {
  dataset: ChartDataset;
  /** A bar ChartSpec. It is validated against the dataset before anything is drawn. */
  spec: ChartSpec;
  size?: ChartCardSize;
  status?: ChartCardProps["status"];
  error?: ChartCardProps["error"];
  stale?: boolean;
  onRetry?: () => void;
  onSelect?: (selection: ChartSelection) => void;
  onMarkContextMenu?: (event: ChartMarkContextMenuEvent) => void;
  getMarkState?: (selection: ChartSelection) => MarkVisualState;
  referenceLines?: readonly ChartReferenceLine[];
  tooltipHint?: string;
  /**
   * Stacked bars only: write each value in the middle of its segment, in place of the labels that
   * `presentation.showLabels` puts outside. Zero and cramped segments stay blank. Default `false`.
   */
  showSegmentLabels?: boolean;
  actions?: React.ReactNode;
  locale?: string;
  className?: string;
}

/**
 * Categorical comparison from a zero baseline. Vertical or horizontal, one or several
 * measures. Validation, formatting, and colors come from `useChartModel`; the JSX below is
 * plain Recharts on the shadcn chart primitives, so you can edit it like any component.
 */
export function BarBasic({
  dataset,
  spec,
  size = "md",
  locale,
  onSelect,
  onMarkContextMenu,
  getMarkState,
  referenceLines,
  tooltipHint,
  showSegmentLabels = false,
  className,
  ...card
}: BarBasicProps) {
  const model = useChartModel(dataset, spec, locale ? { locale } : {});
  const reveal = useRevealOnce();
  const reducedMotion = usePrefersReducedMotion();

  const horizontal = model.spec?.type === "bar" && model.spec.orientation === "horizontal";
  const dense = model.data.length > 12 || size === "sm";
  const radius = dense ? 4 : 8;
  const stacked = model.spec?.type === "bar" && model.spec.stacking === "normal";
  const segmentLabels = stacked && showSegmentLabels;
  const outsideLabels = model.showLabels && !segmentLabels;
  const { hidden, toggle } = useHiddenSeries();
  const paint = useSeriesPaint(model.variant, model.series, horizontal ? "horizontal" : "vertical");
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
      skeleton="bar"
      description={model.spec?.description}
      locale={locale}
      className={className}
      {...card}
    >
      <ChartContainer config={model.config} className="aspect-auto h-full w-full tabular-nums">
        <BarChart
          accessibilityLayer
          data={model.data}
          layout={horizontal ? "vertical" : "horizontal"}
          margin={{
            top: outsideLabels ? 20 : 8,
            // Room for the last value tick so it never touches the card edge.
            right: outsideLabels && horizontal ? 48 : 20,
            left: 0,
            bottom: 0,
          }}
        >
          {paint.defs}
          {model.showGrid ? (
            <CartesianGrid
              vertical={horizontal}
              horizontal={!horizontal}
              strokeDasharray="3 3"
              strokeOpacity={0.6}
            />
          ) : null}
          {horizontal ? (
            <>
              <XAxis
                type="number"
                domain={[0, "auto"]}
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                tickCount={5}
                tickFormatter={(v: number) => model.formatAxis(v)}
              />
              <YAxis
                type="category"
                dataKey="category"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                width={dense ? 72 : 96}
                tick={(props) => <CategoryTick {...props} maxChars={14} />}
              />
            </>
          ) : (
            <>
              <XAxis
                dataKey="category"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                interval="preserveStartEnd"
                tick={(props) => <CategoryTick {...props} maxChars={12} />}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tickMargin={4}
                width={56}
                domain={[0, "auto"]}
                tickFormatter={(v: number) => model.formatAxis(v)}
              />
            </>
          )}
          {validReferenceLines.map((line, idx) => (
            <ReferenceLine
              key={line.id ?? `ref-${idx}-${line.value}`}
              {...(horizontal ? { x: line.value } : { y: line.value })}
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
            cursor={{ fillOpacity: 0.4 }}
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
          {model.series.map((s, i) => (
            <Bar
              key={s.key}
              hide={hidden.has(s.key)}
              dataKey={s.key}
              name={s.key}
              fill={paint.fill(s.key)}
              fillOpacity={s.opacity}
              filter={paint.filter}
              stackId={stacked ? "stack" : undefined}
              radius={barRadius(i, model.series.length, stacked, horizontal, radius)}
              maxBarSize={horizontal ? 36 : 56}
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
                      onMarkContextMenu(markEvent);
                    }
                  : undefined
              }
              className={onSelect || onMarkContextMenu ? "cursor-pointer" : undefined}
              {...reveal}
            >
              {getMarkState
                ? model.data.map((datum, index) => {
                    const selection = model.toSelection(datum, s.key);
                    const state = selection ? getMarkState(selection) : "default";
                    return (
                      <Cell
                        key={`${s.key}-${index}`}
                        fill={paint.fill(s.key)}
                        {...markCellProps(state, s.opacity, reducedMotion)}
                      />
                    );
                  })
                : null}
              {segmentLabels ? (
                <LabelList
                  dataKey={s.key}
                  position="center"
                  content={(label) => segmentLabel(label, model.formatAxis)}
                />
              ) : null}
              {outsideLabels ? (
                <LabelList
                  dataKey={s.key}
                  position={horizontal ? "right" : "top"}
                  offset={6}
                  className="fill-foreground text-[11px]"
                  formatter={(v: unknown) => model.formatAxis(v)}
                />
              ) : null}
            </Bar>
          ))}
        </BarChart>
      </ChartContainer>
    </ChartCard>
  );
}

function markCellProps(
  state: MarkVisualState,
  baseOpacity: number,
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
        fillOpacity: 0.35 * baseOpacity,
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
        fillOpacity: baseOpacity,
        stroke: "none",
        strokeWidth: 0,
        style: transition,
      };
  }
}

/** Rough width of one tabular 11px character, and the room a label needs around it. */
const LABEL_CHAR_WIDTH = 6.5;
const LABEL_PADDING = 2;
const LABEL_MIN_HEIGHT = 13;

/** A value centered in its segment; nothing when it is zero or its text would not fit. */
function segmentLabel(
  { x, y, width, height, value }: LabelProps,
  format: (value: unknown) => string,
): React.ReactElement | null {
  const [left, top, w, h] = [x, y, width, height].map(Number) as [number, number, number, number];
  const text = format(value);
  if (!Number(value)) return null;
  // Written so that a missing size (NaN) counts as no room.
  if (!(w >= text.length * LABEL_CHAR_WIDTH + LABEL_PADDING && h >= LABEL_MIN_HEIGHT)) return null;
  return (
    <text
      x={left + w / 2}
      y={top + h / 2}
      textAnchor="middle"
      dominantBaseline="central"
      // The outline in the card color keeps the text readable on every series color and pattern.
      className="pointer-events-none fill-foreground stroke-card text-[11px] [paint-order:stroke] [stroke-width:3px]"
    >
      {text}
    </text>
  );
}

/** Round only the outer end of a bar; in a stack, only the last segment. */
function barRadius(
  index: number,
  count: number,
  stacked: boolean,
  horizontal: boolean,
  r: number,
): [number, number, number, number] {
  const outer = !stacked || index === count - 1 ? r : 0;
  return horizontal ? [0, outer, outer, 0] : [outer, outer, 0, 0];
}
