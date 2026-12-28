"use client";

import { ChartContextMenu, type ChartContextMenuItem } from "@chartpatch/bi-kit";
import {
  type ChartDataset,
  type ChartRow,
  createFieldFormatter,
  formatValue,
} from "@chartpatch/core";
import {
  type ChartMarkContextMenuEvent,
  type ChartSelection,
  EChartsChart,
  type EChartsRenderer,
  type EChartsRenderMetrics,
  type EChartsSamplingStrategy,
} from "@chartpatch/echarts";
import {
  ChevronDown,
  Columns2,
  Copy,
  Eye,
  LineChart,
  MoreHorizontal,
  Table2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cue } from "@/lib/brand/cue";
import { cn } from "@/lib/utils";
import {
  getHighDensityScatterDataset,
  getHighDensitySeriesDataset,
  getHighDensitySpec,
  type HighDensityChartType,
  type HighDensityRowCount,
  ROW_COUNT_OPTIONS,
  SVG_COMPARE_CAP,
} from "./dataset";

type DisplayMode = "chart" | "table";

interface PointContextState {
  anchor: { x: number; y: number };
  selection: ChartSelection;
  displayLabel: string;
  formattedValue?: string;
  restoreFocusTo?: HTMLElement | null;
}

const PAGE_SIZE = 50;
const FORMAT_OPTIONS = { locale: "en-US", timeZone: "UTC" } as const;
const INT_FORMATTER = new Intl.NumberFormat("en-US");

const CHART_TYPES: readonly { id: HighDensityChartType; label: string }[] = [
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
  { id: "scatter", label: "Scatter" },
];

const RENDERERS: readonly { id: EChartsRenderer; label: string }[] = [
  { id: "canvas", label: "Canvas" },
  { id: "svg", label: "SVG" },
];

const SAMPLING_OPTIONS: readonly { id: EChartsSamplingStrategy; label: string }[] = [
  { id: "lttb", label: "LTTB" },
  { id: "none", label: "Exact" },
];

function formatInt(value: number): string {
  return INT_FORMATTER.format(value);
}

function sameMetrics(a: EChartsRenderMetrics | null, b: EChartsRenderMetrics): boolean {
  return (
    a !== null &&
    a.compileMs === b.compileMs &&
    a.renderMs === b.renderMs &&
    a.totalMs === b.totalMs &&
    a.plottedPoints === b.plottedPoints &&
    a.renderer === b.renderer &&
    a.instanceCount === b.instanceCount &&
    a.samplingActive === b.samplingActive
  );
}

function findMatchingRow(
  dataset: ChartDataset,
  selection: ChartSelection,
): { row: ChartRow; index: number } | null {
  const { fieldId, value, seriesFieldId, seriesValue } = selection;
  for (let i = 0; i < dataset.rows.length; i++) {
    const row = dataset.rows[i]!;
    if (!Object.is(row[fieldId], value)) continue;
    if (seriesFieldId && seriesValue !== undefined && !Object.is(row[seriesFieldId], seriesValue)) {
      continue;
    }
    return { row, index: i };
  }
  return null;
}

export function HighDensityDemo() {
  const [rowCount, setRowCount] = useState<HighDensityRowCount>(50000);
  const [renderer, setRenderer] = useState<EChartsRenderer>("canvas");
  const [chartType, setChartType] = useState<HighDensityChartType>("line");
  const [sampling, setSampling] = useState<EChartsSamplingStrategy>("lttb");
  const [dataZoom, setDataZoom] = useState<boolean>(true);
  const [view, setView] = useState<DisplayMode>("chart");
  const [compareSvg, setCompareSvg] = useState<boolean>(false);
  const [moreOpen, setMoreOpen] = useState<boolean>(false);
  const [page, setPage] = useState<number>(0);

  const [metrics, setMetrics] = useState<EChartsRenderMetrics | null>(null);
  const [compareCanvasMetrics, setCompareCanvasMetrics] = useState<EChartsRenderMetrics | null>(
    null,
  );
  const [compareSvgMetrics, setCompareSvgMetrics] = useState<EChartsRenderMetrics | null>(null);

  const [selection, setSelection] = useState<ChartSelection | null>(null);
  const [contextMenu, setContextMenu] = useState<PointContextState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [plotHeight, setPlotHeight] = useState<number>(460);
  const moreContainerRef = useRef<HTMLDivElement | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const morePopoverId = useId();

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  // Size plot cleanly to the viewport without measuring DOM children (zero overlap, zero remounts).
  useEffect(() => {
    const syncHeight = () => {
      const next =
        window.innerWidth >= 1024 ? Math.max(460, Math.round(window.innerHeight - 310)) : 360;
      setPlotHeight((prev) => (Math.abs(prev - next) >= 4 ? next : prev));
    };
    syncHeight();
    window.addEventListener("resize", syncHeight);
    return () => window.removeEventListener("resize", syncHeight);
  }, []);

  // Dismiss More popover on Escape or outside pointerdown, restoring focus cleanly.
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMoreOpen(false);
      moreButtonRef.current?.focus();
    };
    const onOutside = (event: Event) => {
      if (!moreContainerRef.current?.contains(event.target as Node)) {
        setMoreOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onOutside);
    };
  }, [moreOpen]);

  const dataset = useMemo(
    () =>
      chartType === "scatter"
        ? getHighDensityScatterDataset(rowCount)
        : getHighDensitySeriesDataset(rowCount),
    [chartType, rowCount],
  );

  const spec = useMemo(() => getHighDensitySpec(chartType, rowCount), [chartType, rowCount]);

  // In SVG comparison mode, cap scatter (and exact un-sampled SVG) at 5,000 points to keep vector DOM fast.
  const svgCompareCapped =
    rowCount > SVG_COMPARE_CAP && (chartType === "scatter" || sampling === "none");
  const svgCompareCount: HighDensityRowCount = svgCompareCapped ? SVG_COMPARE_CAP : rowCount;

  const svgCompareDataset = useMemo(
    () =>
      !compareSvg
        ? dataset
        : svgCompareCount === rowCount
          ? dataset
          : chartType === "scatter"
            ? getHighDensityScatterDataset(svgCompareCount)
            : getHighDensitySeriesDataset(svgCompareCount),
    [compareSvg, dataset, svgCompareCount, rowCount, chartType],
  );

  const svgCompareSpec = useMemo(
    () =>
      !compareSvg || svgCompareCount === rowCount
        ? spec
        : getHighDensitySpec(chartType, svgCompareCount),
    [compareSvg, svgCompareCount, rowCount, spec, chartType],
  );

  const fieldFormatters = useMemo(
    () => dataset.fields.map((field) => createFieldFormatter(field, FORMAT_OPTIONS)),
    [dataset],
  );

  const handleRenderMetrics = useCallback((next: EChartsRenderMetrics) => {
    setMetrics((prev) => (sameMetrics(prev, next) ? prev : next));
  }, []);

  const handleCompareCanvasMetrics = useCallback((next: EChartsRenderMetrics) => {
    setCompareCanvasMetrics((prev) => (sameMetrics(prev, next) ? prev : next));
  }, []);

  const handleCompareSvgMetrics = useCallback((next: EChartsRenderMetrics) => {
    setCompareSvgMetrics((prev) => (sameMetrics(prev, next) ? prev : next));
  }, []);

  const handleSelect = useCallback((next: ChartSelection) => {
    setSelection(next);
  }, []);

  const handleMarkContextMenu = useCallback((event: ChartMarkContextMenuEvent) => {
    setContextMenu({
      anchor: event.anchor,
      selection: event.selection,
      displayLabel: event.displayLabel,
      ...(event.formattedValue !== undefined ? { formattedValue: event.formattedValue } : {}),
    });
  }, []);

  const handleRowCountChange = (next: HighDensityRowCount) => {
    setRowCount(next);
    setPage(0);
    setSelection(null);
    setContextMenu(null);
  };

  const handleChartTypeChange = (next: HighDensityChartType) => {
    setChartType(next);
    setPage(0);
    setSelection(null);
    setContextMenu(null);
  };

  const handleRendererSelect = (next: EChartsRenderer) => {
    setCompareSvg(false);
    setRenderer(next);
    setContextMenu(null);
  };

  const inspectedMatch = useMemo(
    () => (selection ? findMatchingRow(dataset, selection) : null),
    [dataset, selection],
  );

  const inspectedFields = useMemo(() => {
    if (!inspectedMatch) return null;
    return dataset.fields.map((field, idx) => ({
      id: field.id,
      label: field.label,
      value: fieldFormatters[idx]!(inspectedMatch.row[field.id]),
    }));
  }, [dataset.fields, fieldFormatters, inspectedMatch]);

  const contextMenuHeader = useMemo(() => {
    if (!contextMenu) return undefined;
    const primaryField = dataset.fields.find((f) => f.id === contextMenu.selection.fieldId);
    const title = primaryField
      ? formatValue(primaryField, contextMenu.selection.value, FORMAT_OPTIONS)
      : contextMenu.displayLabel;
    const match = findMatchingRow(dataset, contextMenu.selection);
    const parts: string[] = [];
    if (contextMenu.selection.seriesFieldId && contextMenu.selection.seriesValue !== undefined) {
      parts.push(String(contextMenu.selection.seriesValue));
    }
    if (contextMenu.formattedValue) {
      parts.push(contextMenu.formattedValue);
    } else if (match) {
      const measure = dataset.fields.find((f) => f.role === "measure");
      if (measure) {
        parts.push(formatValue(measure, match.row[measure.id], FORMAT_OPTIONS));
      }
    }
    return {
      title,
      ...(parts.length > 0 ? { subtitle: parts.join(" · ") } : {}),
    };
  }, [contextMenu, dataset]);

  const contextMenuItems = useMemo<ChartContextMenuItem[]>(() => {
    if (!contextMenu) return [];
    const targetSelection = contextMenu.selection;
    const copyText = contextMenuHeader?.subtitle
      ? `${contextMenuHeader.title}: ${contextMenuHeader.subtitle}`
      : (contextMenuHeader?.title ?? String(targetSelection.value ?? ""));

    return [
      {
        id: "inspect-point",
        label: "Inspect point",
        icon: <Eye className="size-4" aria-hidden="true" />,
        onSelect: () => {
          setSelection(targetSelection);
        },
      },
      {
        id: "copy-value",
        label: "Copy value",
        icon: <Copy className="size-4" aria-hidden="true" />,
        onSelect: () => {
          if (typeof navigator !== "undefined" && navigator.clipboard) {
            void navigator.clipboard
              .writeText(copyText)
              .then(() => {
                cue("wink");
                showToast("Copied point value.");
              })
              .catch(() => {
                showToast("Could not copy value.");
              });
          }
        },
      },
      { type: "divider", id: "div-clear" },
      {
        id: "clear-selection",
        label: "Clear selection",
        icon: <X className="size-4" aria-hidden="true" />,
        disabled: selection === null,
        disabledReason: selection === null ? "No point selected" : undefined,
        onSelect: () => {
          setSelection(null);
        },
      },
    ];
  }, [contextMenu, contextMenuHeader, selection, showToast]);

  const openTableRowMenu = (row: ChartRow, trigger: HTMLButtonElement) => {
    const primaryField = dataset.fields[0]!;
    const measureField = dataset.fields.find((f) => f.role === "measure");
    const rect = trigger.getBoundingClientRect();
    const sel: ChartSelection = {
      fieldId: primaryField.id,
      value: row[primaryField.id] ?? null,
      ...(chartType === "scatter" && row.region !== undefined
        ? { seriesFieldId: "region", seriesValue: row.region }
        : {}),
    };
    setContextMenu({
      anchor: { x: rect.left, y: rect.bottom + 4 },
      selection: sel,
      displayLabel: formatValue(primaryField, row[primaryField.id], FORMAT_OPTIONS),
      ...(measureField
        ? { formattedValue: formatValue(measureField, row[measureField.id], FORMAT_OPTIONS) }
        : {}),
      restoreFocusTo: trigger,
    });
  };

  const totalRows = dataset.rows.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  const clampedPage = Math.min(page, totalPages - 1);
  const startIndex = clampedPage * PAGE_SIZE;
  const endIndex = Math.min(totalRows, startIndex + PAGE_SIZE);
  const pageRows = useMemo(
    () => (view === "table" ? dataset.rows.slice(startIndex, endIndex) : []),
    [dataset.rows, endIndex, startIndex, view],
  );

  const displayedPoints =
    view === "table" ? totalRows : (metrics?.plottedPoints ?? dataset.rows.length);
  const activeRenderer = metrics?.renderer ?? renderer;
  const sliderIndex = Math.max(0, ROW_COUNT_OPTIONS.indexOf(rowCount));
  const showSvgScatterAdvisory =
    !compareSvg &&
    view === "chart" &&
    renderer === "svg" &&
    chartType === "scatter" &&
    rowCount === 50000;

  const samplingNote =
    rowCount <= 5000
      ? null
      : chartType === "scatter"
        ? "large canvas"
        : sampling === "lttb"
          ? "LTTB"
          : "exact";

  const activeMoreLabel =
    chartType !== "line"
      ? `More · ${CHART_TYPES.find((t) => t.id === chartType)?.label}`
      : sampling === "none" || !dataZoom
        ? "More · custom"
        : "More";

  return (
    <div className="flex flex-col gap-3">
      {/* Sleek 48px toolbar: 2 primary controls (Points + Renderer) + Compare + More popover */}
      <section
        aria-label="Chart controls"
        className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl border bg-card px-2.5 py-1.5 text-card-foreground sm:min-h-12 sm:px-3"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <div className="flex items-center gap-2">
            <label
              htmlFor="points-slider"
              className="sr-only text-xs font-medium whitespace-nowrap text-muted-foreground sm:not-sr-only"
            >
              Points
            </label>
            <input
              id="points-slider"
              type="range"
              min={0}
              max={ROW_COUNT_OPTIONS.length - 1}
              step={1}
              value={sliderIndex}
              aria-label="Points slider"
              aria-valuetext={`${formatInt(rowCount)} points`}
              onChange={(e) => {
                const next = ROW_COUNT_OPTIONS[Number(e.target.value)];
                if (next) handleRowCountChange(next);
              }}
              className="hidden h-2 w-20 cursor-pointer accent-primary md:block"
            />
            <fieldset
              aria-label="Row count"
              className="m-0 inline-flex items-center rounded-lg border bg-muted/50 p-0.5"
            >
              {ROW_COUNT_OPTIONS.map((count) => {
                const active = rowCount === count;
                return (
                  <button
                    key={count}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleRowCountChange(count)}
                    className={cn(
                      "min-h-8 cursor-pointer rounded-md px-2 font-mono text-xs font-medium tabular-nums transition-colors sm:px-2.5",
                      active
                        ? "bg-secondary text-secondary-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {formatInt(count)}
                  </button>
                );
              })}
            </fieldset>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden text-xs font-medium text-muted-foreground sm:inline">
              Renderer
            </span>
            <fieldset
              aria-label="Rendering backend"
              className="m-0 inline-flex items-center rounded-lg border bg-muted/50 p-0.5"
            >
              {RENDERERS.map((option) => {
                const active = !compareSvg && renderer === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleRendererSelect(option.id)}
                    className={cn(
                      "min-h-8 cursor-pointer rounded-md px-2 text-xs font-medium transition-colors sm:px-2.5",
                      active
                        ? "bg-secondary text-secondary-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </fieldset>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <Button
            type="button"
            size="sm"
            variant={compareSvg ? "default" : "outline"}
            aria-pressed={compareSvg}
            onClick={() => {
              setView("chart");
              setCompareSvg((prev) => !prev);
              setContextMenu(null);
            }}
            className="h-8 gap-1.5 px-2.5 text-xs"
          >
            <Columns2 className="size-3.5" aria-hidden="true" />
            <span>Compare with SVG</span>
          </Button>

          <div ref={moreContainerRef} className="relative">
            <Button
              ref={moreButtonRef}
              type="button"
              size="sm"
              variant={moreOpen ? "secondary" : "outline"}
              aria-expanded={moreOpen}
              aria-controls={morePopoverId}
              aria-haspopup="dialog"
              onClick={() => setMoreOpen((prev) => !prev)}
              className="h-8 gap-1 px-2.5 text-xs"
            >
              <span>{activeMoreLabel}</span>
              <ChevronDown className="size-3.5" aria-hidden="true" />
            </Button>

            {moreOpen ? (
              <div
                id={morePopoverId}
                role="dialog"
                aria-label="More chart options"
                className="animate-in fade-in-0 zoom-in-98 absolute right-0 top-full z-30 mt-1.5 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-xl border bg-popover p-3.5 text-popover-foreground shadow-lg duration-120 motion-reduce:animate-none"
              >
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Chart type</span>
                  <fieldset
                    aria-label="Chart type"
                    className="m-0 flex flex-wrap gap-1.5 border-0 p-0"
                  >
                    {CHART_TYPES.map((option) => {
                      const active = chartType === option.id;
                      return (
                        <Button
                          key={option.id}
                          type="button"
                          size="sm"
                          variant={active ? "default" : "outline"}
                          aria-pressed={active}
                          onClick={() => handleChartTypeChange(option.id)}
                          className="h-8 text-xs"
                        >
                          {option.label}
                        </Button>
                      );
                    })}
                  </fieldset>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Sampling</span>
                  <fieldset
                    aria-label="Visual sampling"
                    className="m-0 flex flex-wrap gap-1.5 border-0 p-0"
                  >
                    {SAMPLING_OPTIONS.map((option) => {
                      const active = sampling === option.id;
                      const disabled = chartType === "scatter";
                      return (
                        <Button
                          key={option.id}
                          type="button"
                          size="sm"
                          variant={active && !disabled ? "default" : "outline"}
                          aria-pressed={!disabled && active}
                          disabled={disabled}
                          title={
                            disabled
                              ? "LTTB sampling applies to Line and Area charts; Scatter uses Canvas batching."
                              : undefined
                          }
                          onClick={() => setSampling(option.id)}
                          className="h-8 text-xs"
                        >
                          {option.label}
                        </Button>
                      );
                    })}
                  </fieldset>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Zoom</span>
                  <fieldset aria-label="Zoom controls" className="m-0 border-0 p-0">
                    <Button
                      type="button"
                      size="sm"
                      variant={dataZoom ? "default" : "outline"}
                      aria-pressed={dataZoom}
                      onClick={() => setDataZoom((prev) => !prev)}
                      className="h-8 text-xs"
                    >
                      {dataZoom ? "DataZoom On" : "DataZoom Off"}
                    </Button>
                  </fieldset>
                </div>

                <div className="flex flex-col gap-1.5 border-t pt-2.5">
                  <span className="text-xs font-medium text-muted-foreground">Display mode</span>
                  <fieldset
                    aria-label="Display mode"
                    className="m-0 flex flex-wrap gap-1.5 border-0 p-0"
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant={view === "chart" ? "default" : "outline"}
                      aria-pressed={view === "chart"}
                      onClick={() => {
                        setView("chart");
                        setMoreOpen(false);
                      }}
                      className="h-8 text-xs"
                    >
                      Chart
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={view === "table" ? "default" : "outline"}
                      aria-pressed={view === "table"}
                      onClick={() => {
                        setView("table");
                        setMoreOpen(false);
                      }}
                      className="h-8 text-xs"
                    >
                      Exact-value table
                    </Button>
                  </fieldset>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {showSvgScatterAdvisory ? (
        <div
          role="note"
          data-testid="svg-scatter-advisory"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted px-4 py-2.5 text-xs text-foreground"
        >
          <p className="min-w-0 flex-1">
            Canvas is strongly recommended for 50,000 scatter points because vector DOM nodes scale
            one-to-one with points in SVG.
          </p>
          <Button
            type="button"
            variant="default"
            size="xs"
            onClick={() => handleRendererSelect("canvas")}
          >
            Switch to Canvas
          </Button>
        </div>
      ) : null}

      {/* Single-border plot card (Rule 3: one border per tile, telemetry over plot) */}
      <section
        data-testid="high-density-card"
        className="flex min-w-0 flex-col rounded-xl border bg-card text-card-foreground"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 className="text-base leading-snug font-semibold">{spec.title}</h2>
              <span className="text-xs text-muted-foreground">Sample data</span>
            </div>

            {!compareSvg ? (
              <p
                data-testid="telemetry-line"
                className="mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono text-xs text-muted-foreground tabular-nums"
              >
                <span>
                  <strong data-testid="metric-points" className="font-semibold text-foreground">
                    {formatInt(displayedPoints)}
                  </strong>{" "}
                  points
                </span>
                <span aria-hidden="true">·</span>
                <span data-testid="metric-renderer">
                  {activeRenderer === "canvas" ? "canvas" : "svg"}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  drawn in{" "}
                  <strong data-testid="metric-render-ms" className="font-semibold text-foreground">
                    {metrics ? `${metrics.totalMs.toFixed(1)} ms` : "—"}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong data-testid="metric-instances" className="font-semibold text-foreground">
                    {metrics ? String(metrics.instanceCount) : "—"}
                  </strong>{" "}
                  mount
                </span>
                {samplingNote ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{samplingNote}</span>
                  </>
                ) : null}
              </p>
            ) : (
              <p
                data-testid="telemetry-line"
                className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums"
              >
                Side-by-side comparison · Canvas vs SVG · Right-click any mark for actions
              </p>
            )}
          </div>

          <Button
            type="button"
            size="sm"
            variant={view === "table" ? "secondary" : "outline"}
            aria-pressed={view === "table"}
            onClick={() => setView((prev) => (prev === "chart" ? "table" : "chart"))}
            className="h-8 shrink-0 gap-1.5 px-2.5 text-xs max-md:h-9"
          >
            {view === "table" ? (
              <>
                <LineChart className="size-3.5" aria-hidden="true" />
                <span>Chart</span>
              </>
            ) : (
              <>
                <Table2 className="size-3.5" aria-hidden="true" />
                <span>Exact table</span>
              </>
            )}
          </Button>
        </div>

        {inspectedFields && inspectedMatch ? (
          <div
            data-testid="selected-point"
            className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2 text-xs text-foreground"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span className="font-medium text-muted-foreground">
                Row #{formatInt(inspectedMatch.index + 1)}
              </span>
              {inspectedFields.map((f) => (
                <span key={f.id}>
                  <span className="text-muted-foreground">{f.label}:</span>{" "}
                  <strong className="font-mono font-medium">{f.value}</strong>
                </span>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              {view === "chart" ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setPage(Math.floor(inspectedMatch.index / PAGE_SIZE));
                    setView("table");
                  }}
                >
                  Open row in table
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label="Clear selected point"
                onClick={() => setSelection(null)}
              >
                Clear
              </Button>
            </div>
          </div>
        ) : null}

        <div className="p-3 sm:p-4">
          {view === "chart" && !compareSvg ? (
            <div data-testid="echarts-stage" className="min-h-[380px] w-full lg:min-h-[460px]">
              <EChartsChart
                dataset={dataset}
                spec={spec}
                renderer={renderer}
                highDensityMode={true}
                sampling={sampling}
                height={plotHeight}
                dataZoom={dataZoom}
                formatOptions={FORMAT_OPTIONS}
                onSelect={handleSelect}
                onMarkContextMenu={handleMarkContextMenu}
                onRenderMetrics={handleRenderMetrics}
                showSamplingDisclosure={true}
              />
            </div>
          ) : view === "chart" && compareSvg ? (
            <div data-testid="svg-compare-grid" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div
                data-testid="compare-canvas-pane"
                className="flex min-w-0 flex-col gap-2 rounded-lg border bg-background/40 p-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold">Canvas</span>
                  <span
                    data-testid="compare-canvas-metrics"
                    className="font-mono text-xs text-muted-foreground tabular-nums"
                  >
                    {formatInt(compareCanvasMetrics?.plottedPoints ?? rowCount)} points · canvas ·
                    drawn in{" "}
                    <strong className="font-semibold text-foreground">
                      {compareCanvasMetrics ? `${compareCanvasMetrics.totalMs.toFixed(1)} ms` : "—"}
                    </strong>
                  </span>
                </div>
                <EChartsChart
                  dataset={dataset}
                  spec={spec}
                  renderer="canvas"
                  highDensityMode={true}
                  sampling={sampling}
                  height={400}
                  dataZoom={dataZoom}
                  formatOptions={FORMAT_OPTIONS}
                  onSelect={handleSelect}
                  onMarkContextMenu={handleMarkContextMenu}
                  onRenderMetrics={handleCompareCanvasMetrics}
                  showSamplingDisclosure={true}
                />
              </div>

              <div
                data-testid="compare-svg-pane"
                className="flex min-w-0 flex-col gap-2 rounded-lg border bg-background/40 p-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold">SVG</span>
                  <span
                    data-testid="compare-svg-metrics"
                    className="font-mono text-xs text-muted-foreground tabular-nums"
                  >
                    {formatInt(compareSvgMetrics?.plottedPoints ?? svgCompareCount)} points · svg ·
                    drawn in{" "}
                    <strong className="font-semibold text-foreground">
                      {compareSvgMetrics ? `${compareSvgMetrics.totalMs.toFixed(1)} ms` : "—"}
                    </strong>
                  </span>
                </div>
                {svgCompareCapped ? (
                  <p
                    role="note"
                    data-testid="svg-compare-cap-disclosure"
                    className="rounded-md border bg-muted/60 px-2.5 py-1.5 text-xs text-muted-foreground"
                  >
                    SVG capped at {formatInt(SVG_COMPARE_CAP)} of {formatInt(rowCount)} points so
                    vector DOM nodes stay responsive. Canvas plots all {formatInt(rowCount)}.
                  </p>
                ) : null}
                <EChartsChart
                  dataset={svgCompareDataset}
                  spec={svgCompareSpec}
                  renderer="svg"
                  highDensityMode={true}
                  sampling={sampling}
                  height={400}
                  dataZoom={dataZoom}
                  formatOptions={FORMAT_OPTIONS}
                  onSelect={handleSelect}
                  onMarkContextMenu={handleMarkContextMenu}
                  onRenderMetrics={handleCompareSvgMetrics}
                  showSamplingDisclosure={true}
                />
              </div>
            </div>
          ) : (
            <div data-testid="exact-table-view" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <p data-testid="table-summary" className="text-muted-foreground tabular-nums">
                  Showing rows {formatInt(startIndex + 1)}–{formatInt(endIndex)} of{" "}
                  {formatInt(totalRows)}
                </p>
                <nav
                  aria-label="Table pagination"
                  className="flex flex-wrap items-center gap-1.5 text-xs"
                >
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={clampedPage === 0}
                    onClick={() => setPage(0)}
                  >
                    First
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={clampedPage === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Previous
                  </Button>
                  <span className="px-2 text-muted-foreground tabular-nums">
                    Page {formatInt(clampedPage + 1)} of {formatInt(totalPages)}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={clampedPage >= totalPages - 1}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  >
                    Next
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={clampedPage >= totalPages - 1}
                    onClick={() => setPage(totalPages - 1)}
                  >
                    Last
                  </Button>
                </nav>
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableCaption className="sr-only">
                    Exact unrounded values for {spec.title} ({formatInt(totalRows)} synthetic rows).
                  </TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-16 text-right tabular-nums">#</TableHead>
                      {dataset.fields.map((field) => {
                        const numeric = field.type === "number" || field.type === "decimal";
                        return (
                          <TableHead
                            key={field.id}
                            className={numeric ? "text-right tabular-nums" : undefined}
                          >
                            {field.label}
                          </TableHead>
                        );
                      })}
                      <TableHead className="w-12 text-right">
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageRows.map((row, rowOffset) => {
                      const rowNumber = startIndex + rowOffset + 1;
                      return (
                        <TableRow key={rowNumber}>
                          <TableCell className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                            {formatInt(rowNumber)}
                          </TableCell>
                          {dataset.fields.map((field, colIndex) => {
                            const numeric = field.type === "number" || field.type === "decimal";
                            const formatter = fieldFormatters[colIndex]!;
                            return (
                              <TableCell
                                key={field.id}
                                className={
                                  numeric
                                    ? "text-right font-mono tabular-nums"
                                    : "font-mono text-xs"
                                }
                              >
                                {formatter(row[field.id])}
                              </TableCell>
                            );
                          })}
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label={`Row ${rowNumber} actions`}
                              onClick={(e) => openTableRowMenu(row, e.currentTarget)}
                            >
                              <MoreHorizontal className="size-3.5" aria-hidden="true" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-xs text-muted-foreground">
          <span>Click or right-click any plotted mark to inspect or copy · Seed 20261226</span>
          <span>
            {view === "chart"
              ? "Switch to Exact table for unrounded rows."
              : "Exact unrounded values (50 rows per page)."}
          </span>
        </div>
      </section>

      <ChartContextMenu
        open={contextMenu !== null}
        anchor={contextMenu?.anchor ?? { x: 0, y: 0 }}
        header={contextMenuHeader}
        items={contextMenuItems}
        restoreFocusTo={contextMenu?.restoreFocusTo ?? null}
        onClose={() => setContextMenu(null)}
      />

      <div role="status" aria-live="polite" className="sr-only">
        {toast ?? ""}
      </div>
      {toast ? (
        <div
          aria-hidden="true"
          className="fixed right-4 bottom-4 z-50 rounded-lg border bg-popover px-3 py-2 text-xs font-medium text-popover-foreground shadow-md"
        >
          {toast}
        </div>
      ) : null}
    </div>
  );
}
