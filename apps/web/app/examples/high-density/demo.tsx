"use client";

import { createFieldFormatter, formatValue } from "@chartpatch/core";
import {
  type ChartSelection,
  EChartsChart,
  type EChartsRenderer,
  type EChartsRenderMetrics,
  type EChartsSamplingStrategy,
} from "@chartpatch/echarts";
import { Moon, Sun } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  getHighDensityScatterDataset,
  getHighDensitySeriesDataset,
  getHighDensitySpec,
  type HighDensityChartType,
  type HighDensityRowCount,
  ROW_COUNT_OPTIONS,
} from "./dataset";

type DisplayMode = "chart" | "table";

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

function toggleDocumentTheme(): void {
  const dark = document.documentElement.classList.toggle("dark");
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  try {
    localStorage.setItem("theme", dark ? "dark" : "light");
  } catch {}
}

export function HighDensityDemo() {
  const [rowCount, setRowCount] = useState<HighDensityRowCount>(50000);
  const [renderer, setRenderer] = useState<EChartsRenderer>("canvas");
  const [chartType, setChartType] = useState<HighDensityChartType>("line");
  const [sampling, setSampling] = useState<EChartsSamplingStrategy>("lttb");
  const [dataZoom, setDataZoom] = useState<boolean>(true);
  const [view, setView] = useState<DisplayMode>("chart");
  const [page, setPage] = useState<number>(0);
  const [metrics, setMetrics] = useState<EChartsRenderMetrics | null>(null);
  const [selection, setSelection] = useState<ChartSelection | null>(null);

  const dataset = useMemo(
    () =>
      chartType === "scatter"
        ? getHighDensityScatterDataset(rowCount)
        : getHighDensitySeriesDataset(rowCount),
    [chartType, rowCount],
  );

  const spec = useMemo(() => getHighDensitySpec(chartType, rowCount), [chartType, rowCount]);

  const fieldFormatters = useMemo(
    () => dataset.fields.map((field) => createFieldFormatter(field, FORMAT_OPTIONS)),
    [dataset],
  );

  const handleRenderMetrics = useCallback((next: EChartsRenderMetrics) => {
    setMetrics((prev) => {
      if (
        prev &&
        prev.compileMs === next.compileMs &&
        prev.renderMs === next.renderMs &&
        prev.totalMs === next.totalMs &&
        prev.plottedPoints === next.plottedPoints &&
        prev.renderer === next.renderer &&
        prev.instanceCount === next.instanceCount &&
        prev.samplingActive === next.samplingActive
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const handleSelect = useCallback((next: ChartSelection) => {
    setSelection(next);
  }, []);

  const handleRowCountChange = (next: HighDensityRowCount) => {
    setRowCount(next);
    setPage(0);
    setSelection(null);
  };

  const handleChartTypeChange = (next: HighDensityChartType) => {
    setChartType(next);
    setPage(0);
    setSelection(null);
  };

  const selectedSummary = useMemo(() => {
    if (!selection) return null;
    const primaryField = dataset.fields.find((f) => f.id === selection.fieldId);
    const primaryLabel = primaryField?.label ?? selection.fieldId;
    const primaryValue = primaryField
      ? formatValue(primaryField, selection.value, FORMAT_OPTIONS)
      : String(selection.value ?? "—");

    if (selection.seriesFieldId && selection.seriesValue !== undefined) {
      const seriesField = dataset.fields.find((f) => f.id === selection.seriesFieldId);
      const seriesLabel = seriesField?.label ?? selection.seriesFieldId;
      const seriesValue = seriesField
        ? formatValue(seriesField, selection.seriesValue, FORMAT_OPTIONS)
        : String(selection.seriesValue ?? "—");
      return `${primaryLabel}: ${primaryValue} · ${seriesLabel}: ${seriesValue}`;
    }

    return `${primaryLabel}: ${primaryValue}`;
  }, [dataset.fields, selection]);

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
  const showSvgScatterAdvisory =
    view === "chart" && renderer === "svg" && chartType === "scatter" && rowCount === 50000;

  const densityBadgeLabel =
    rowCount <= 5000
      ? "Direct plot"
      : chartType === "scatter"
        ? "Large Canvas batching"
        : sampling === "lttb"
          ? "LTTB visual sampling"
          : "Exact plotted points";

  return (
    <div className="flex flex-col gap-5">
      <section
        aria-label="Chart controls"
        className="rounded-xl border bg-card p-4 text-card-foreground shadow-sm"
      >
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Rows</span>
            <fieldset aria-label="Row count" className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
              {ROW_COUNT_OPTIONS.map((count) => {
                const active = rowCount === count;
                return (
                  <Button
                    key={count}
                    type="button"
                    size="sm"
                    variant={active ? "default" : "outline"}
                    aria-pressed={active}
                    onClick={() => handleRowCountChange(count)}
                  >
                    {formatInt(count)}
                  </Button>
                );
              })}
            </fieldset>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Renderer</span>
            <fieldset
              aria-label="Rendering backend"
              className="m-0 flex flex-wrap gap-1.5 border-0 p-0"
            >
              {RENDERERS.map((option) => {
                const active = renderer === option.id;
                return (
                  <Button
                    key={option.id}
                    type="button"
                    size="sm"
                    variant={active ? "default" : "outline"}
                    aria-pressed={active}
                    onClick={() => setRenderer(option.id)}
                  >
                    {option.label}
                  </Button>
                );
              })}
            </fieldset>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Chart type</span>
            <fieldset aria-label="Chart type" className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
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
                  >
                    {option.label}
                  </Button>
                );
              })}
            </fieldset>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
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
                  >
                    {option.label}
                  </Button>
                );
              })}
            </fieldset>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Zoom</span>
            <fieldset
              aria-label="Zoom controls"
              className="m-0 flex flex-wrap gap-1.5 border-0 p-0"
            >
              <Button
                type="button"
                size="sm"
                variant={dataZoom ? "default" : "outline"}
                aria-pressed={dataZoom}
                onClick={() => setDataZoom((prev) => !prev)}
              >
                {dataZoom ? "DataZoom On" : "DataZoom Off"}
              </Button>
            </fieldset>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Theme</span>
            <fieldset aria-label="Color theme" className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
              <Button type="button" size="sm" variant="outline" onClick={toggleDocumentTheme}>
                <Sun className="hidden size-4 dark:block" aria-hidden="true" />
                <Moon className="size-4 dark:hidden" aria-hidden="true" />
                <span>Light / Dark</span>
              </Button>
            </fieldset>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">View</span>
            <fieldset aria-label="Display mode" className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
              <Button
                type="button"
                size="sm"
                variant={view === "chart" ? "default" : "outline"}
                aria-pressed={view === "chart"}
                onClick={() => setView("chart")}
              >
                Chart
              </Button>
              <Button
                type="button"
                size="sm"
                variant={view === "table" ? "default" : "outline"}
                aria-pressed={view === "table"}
                onClick={() => setView("table")}
              >
                Exact-value table
              </Button>
            </fieldset>
          </div>
        </div>
      </section>

      <section
        aria-label="Render telemetry"
        data-testid="telemetry-strip"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <div className="rounded-xl border bg-card p-3.5 text-card-foreground shadow-sm">
          <div className="text-xs font-medium text-muted-foreground">Plotted points</div>
          <div
            data-testid="metric-points"
            className="mt-1 font-mono text-xl font-semibold tabular-nums"
          >
            {formatInt(displayedPoints)}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {formatInt(totalRows)} dataset rows
          </div>
        </div>

        <div className="rounded-xl border bg-card p-3.5 text-card-foreground shadow-sm">
          <div className="text-xs font-medium text-muted-foreground">Client render</div>
          <div
            data-testid="metric-render-ms"
            className="mt-1 font-mono text-xl font-semibold tabular-nums"
          >
            {metrics ? `${metrics.totalMs.toFixed(1)} ms` : "—"}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">
            {metrics
              ? `compile ${metrics.compileMs.toFixed(1)} ms · draw ${metrics.renderMs.toFixed(1)} ms`
              : "Awaiting draw"}
          </div>
        </div>

        <div className="rounded-xl border bg-card p-3.5 text-card-foreground shadow-sm">
          <div className="text-xs font-medium text-muted-foreground">Renderer</div>
          <div data-testid="metric-renderer" className="mt-1 font-mono text-xl font-semibold">
            {activeRenderer === "canvas" ? "Canvas" : "SVG"}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            {activeRenderer === "canvas" ? "2D hardware canvas" : "Vector DOM surface"}
          </div>
        </div>

        <div className="rounded-xl border bg-card p-3.5 text-card-foreground shadow-sm">
          <div className="text-xs font-medium text-muted-foreground">Instance mounts</div>
          <div
            data-testid="metric-instances"
            className="mt-1 font-mono text-xl font-semibold tabular-nums"
          >
            {metrics ? String(metrics.instanceCount) : "—"}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">Stays 1 on Light / Dark switch</div>
        </div>
      </section>

      {selectedSummary ? (
        <div
          data-testid="selected-point"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted px-3.5 py-2 text-sm text-foreground"
        >
          <span className="min-w-0">
            <span className="font-medium">Selected point:</span> {selectedSummary}
          </span>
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
      ) : null}

      {showSvgScatterAdvisory ? (
        <div
          role="note"
          data-testid="svg-scatter-advisory"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted px-4 py-3 text-sm text-foreground"
        >
          <p className="min-w-0 flex-1">
            Canvas is strongly recommended for 50,000 scatter points because large vector DOM paths
            add browser layout overhead in SVG.
          </p>
          <Button type="button" variant="default" size="sm" onClick={() => setRenderer("canvas")}>
            Switch to Canvas
          </Button>
        </div>
      ) : null}

      <Card data-testid="high-density-card">
        <CardHeader className="gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <CardTitle>
                <h2 className="text-lg leading-snug font-semibold">{spec.title}</h2>
              </CardTitle>
              <CardDescription>{spec.description}</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">Synthetic fixture</Badge>
              <Badge variant="outline">{renderer === "canvas" ? "Canvas" : "SVG"}</Badge>
              <Badge variant="outline">{densityBadgeLabel}</Badge>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {view === "chart" ? (
            <div data-testid="echarts-stage" className="w-full">
              <EChartsChart
                dataset={dataset}
                spec={spec}
                renderer={renderer}
                highDensityMode={true}
                sampling={sampling}
                height={420}
                dataZoom={dataZoom}
                formatOptions={FORMAT_OPTIONS}
                onSelect={handleSelect}
                onRenderMetrics={handleRenderMetrics}
                showSamplingDisclosure={true}
              />
            </div>
          ) : (
            <div data-testid="exact-table-view" className="flex flex-col gap-4">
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
                      <TableHead className="w-20 text-right tabular-nums">#</TableHead>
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
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </CardContent>

        <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-xs text-muted-foreground">
          <span>
            Source: {dataset.source.resourceLabel ?? "Synthetic fixture"} · Deterministic seed
            20261226
          </span>
          <span>
            {view === "chart"
              ? "Every unrounded row is available in Exact-value table."
              : "Exact unrounded values formatted via @chartpatch/core (50 rows per page)."}
          </span>
        </CardFooter>
      </Card>
    </div>
  );
}
