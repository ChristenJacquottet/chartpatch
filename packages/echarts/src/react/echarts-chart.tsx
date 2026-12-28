"use client";

import { type ChartDataset, formatValue } from "@chartpatch/core";
import type { EChartsCoreOption } from "echarts/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { compileEChartsOption } from "../compiler/index.js";
import { mergeThemeTokens, useEChartsThemeTokens, usePrefersReducedMotion } from "../theme.js";
import type {
  CompileEChartsResult,
  EChartsChartProps,
  EChartsRenderer,
  EChartsSelectionEventParams,
  EChartsThemeTokens,
} from "../types.js";
import { type EChartsType, initEChartsInstance } from "./echarts-runtime.js";

interface AppliedContentSignature {
  dataset: ChartDataset;
  specKey: string;
  renderer: EChartsRenderer;
  dataZoom: boolean;
}

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeSerialize(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return String(value);
  }
}

function measureContainer(el: HTMLElement): { width: number; height: number } {
  const rect = el.getBoundingClientRect();
  const width = rect.width > 0 ? rect.width : el.clientWidth;
  const height = rect.height > 0 ? rect.height : el.clientHeight;
  return { width, height };
}

function toSelectionParams(params: unknown): EChartsSelectionEventParams {
  if (!isRecord(params)) {
    return {};
  }
  return {
    ...(typeof params.seriesIndex === "number" ? { seriesIndex: params.seriesIndex } : {}),
    ...(typeof params.dataIndex === "number" ? { dataIndex: params.dataIndex } : {}),
    ...(typeof params.name === "string" ? { name: params.name } : {}),
  };
}

interface RawContextMenuMouseEvent {
  preventDefault?: () => void;
  clientX?: number;
  clientY?: number;
}

function extractRawMouseEvent(params: unknown): RawContextMenuMouseEvent | null {
  if (!isRecord(params) || !isRecord(params.event)) {
    return null;
  }
  const inner = params.event.event;
  if (typeof inner !== "object" || inner === null) {
    return null;
  }
  return inner as RawContextMenuMouseEvent;
}

function extractNumericMeasureValue(params: unknown): number | null | undefined {
  if (!isRecord(params)) {
    return undefined;
  }
  const raw = params.value;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  if (Array.isArray(raw) && raw.length >= 2) {
    const y = raw[1];
    if (typeof y === "number" && Number.isFinite(y)) {
      return y;
    }
  }
  if (raw === null) {
    return null;
  }
  return undefined;
}

function preserveDataZoomWindow(chart: EChartsType, option: EChartsCoreOption): EChartsCoreOption {
  const nextZoom = (option as Record<string, unknown>).dataZoom;
  if (!nextZoom) {
    return option;
  }

  let currentOption: unknown;
  try {
    currentOption = typeof chart.getOption === "function" ? chart.getOption() : undefined;
  } catch {
    return option;
  }
  if (!isRecord(currentOption)) {
    return option;
  }

  const currentZoomRaw = currentOption.dataZoom;
  const currentZooms: Record<string, unknown>[] = Array.isArray(currentZoomRaw)
    ? currentZoomRaw.filter(isRecord)
    : isRecord(currentZoomRaw)
      ? [currentZoomRaw]
      : [];
  if (currentZooms.length === 0) {
    return option;
  }

  const mergeEntry = (entry: unknown, index: number): unknown => {
    if (!isRecord(entry)) {
      return entry;
    }
    const prev = currentZooms[index] ?? currentZooms[0];
    if (!prev) {
      return entry;
    }
    const patched: Record<string, unknown> = { ...entry };
    if (typeof prev.start === "number" && Number.isFinite(prev.start)) {
      patched.start = prev.start;
    }
    if (typeof prev.end === "number" && Number.isFinite(prev.end)) {
      patched.end = prev.end;
    }
    return patched;
  };

  const patchedZoom = Array.isArray(nextZoom) ? nextZoom.map(mergeEntry) : mergeEntry(nextZoom, 0);

  return {
    ...option,
    dataZoom: patchedZoom,
  };
}

function mergeResolvedTokens(
  documentTokens: EChartsThemeTokens,
  overrides?: Partial<EChartsThemeTokens>,
): EChartsThemeTokens {
  if (!overrides) {
    return documentTokens;
  }
  const base =
    overrides.dark !== undefined && overrides.dark !== documentTokens.dark
      ? mergeThemeTokens(overrides)
      : documentTokens;
  const chartColors =
    overrides.chartColors && overrides.chartColors.length > 0
      ? base.chartColors.map((fallback, index) => overrides.chartColors?.[index] || fallback)
      : base.chartColors;
  return {
    chartColors,
    background: overrides.background || base.background,
    card: overrides.card || base.card,
    foreground: overrides.foreground || base.foreground,
    mutedForeground: overrides.mutedForeground || base.mutedForeground,
    border: overrides.border || base.border,
    popover: overrides.popover || base.popover,
    popoverForeground: overrides.popoverForeground || base.popoverForeground,
    fontFamily: overrides.fontFamily || base.fontFamily,
    dark: overrides.dark ?? base.dark,
  };
}

/**
 * Interactive Apache ECharts Canvas/SVG renderer for Chartpatch specs.
 *
 * - Guards initialization with `ResizeObserver` so ECharts never mounts on a 0×0 container.
 * - Bridges host CSS custom properties into ECharts in place via `setOption` without
 *   disposing or remounting the instance on light/dark toggles.
 * - Preserves active `dataZoom` window percentages across theme switches.
 */
export function EChartsChart({
  dataset,
  spec,
  renderer = "canvas",
  highDensityMode = true,
  sampling,
  height,
  dataZoom,
  brush,
  themeTokens,
  formatOptions,
  onSelect,
  onMarkContextMenu,
  onRenderMetrics,
  showSamplingDisclosure = true,
  className,
}: EChartsChartProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const plotRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<EChartsType | null>(null);

  const instanceCountRef = useRef(0);
  const [instanceCount, setInstanceCount] = useState(0);

  const sizeReadyRef = useRef(false);
  const lastSizeRef = useRef<{ width: number; height: number } | null>(null);
  const [isSizeReady, setIsSizeReady] = useState(false);

  const lastAppliedContentRef = useRef<AppliedContentSignature | null>(null);

  const documentTokens = useEChartsThemeTokens(wrapperRef);
  const reducedMotion = usePrefersReducedMotion();

  const resolvedTokens = useMemo(
    () => mergeResolvedTokens(documentTokens, themeTokens),
    [documentTokens, themeTokens],
  );

  const specKey = useMemo(() => safeSerialize(spec), [spec]);
  const locale = formatOptions?.locale;
  const timeZone = formatOptions?.timeZone;

  const { compiled, compileMs } = useMemo(() => {
    const start = nowMs();
    const result = compileEChartsOption(dataset, spec, resolvedTokens, {
      ...(locale !== undefined ? { locale } : {}),
      ...(timeZone !== undefined ? { timeZone } : {}),
      highDensityMode,
      ...(sampling !== undefined ? { sampling } : {}),
      renderer,
      animation: reducedMotion ? false : undefined,
      ...(dataZoom !== undefined ? { dataZoom } : {}),
      ...(brush !== undefined ? { brush } : {}),
    });
    const elapsed = Math.max(0, nowMs() - start);
    return { compiled: result, compileMs: elapsed };
  }, [
    dataset,
    spec,
    resolvedTokens,
    locale,
    timeZone,
    highDensityMode,
    sampling,
    renderer,
    reducedMotion,
    dataZoom,
    brush,
  ]);

  const isChartReady = compiled.ok && compiled.status === "ready" && compiled.spec.type !== "table";
  const resolvedHeight =
    height ?? (compiled.ok ? compiled.spec.presentation?.height : undefined) ?? 360;

  const compiledRef = useRef<CompileEChartsResult>(compiled);
  compiledRef.current = compiled;

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const onMarkContextMenuRef = useRef(onMarkContextMenu);
  onMarkContextMenuRef.current = onMarkContextMenu;

  const datasetRef = useRef(dataset);
  datasetRef.current = dataset;

  const formatOptionsRef = useRef(formatOptions);
  formatOptionsRef.current = formatOptions;

  const onRenderMetricsRef = useRef(onRenderMetrics);
  onRenderMetricsRef.current = onRenderMetrics;

  // Observe container dimensions and guard against 0x0 initialization.
  useEffect(() => {
    if (!isChartReady) {
      sizeReadyRef.current = false;
      lastSizeRef.current = null;
      setIsSizeReady(false);
      return;
    }

    const el = plotRef.current;
    if (!el) {
      return;
    }

    const handleSize = (width: number, heightPx: number) => {
      if (width <= 0 || heightPx <= 0) {
        return;
      }
      const prev = lastSizeRef.current;
      if (!sizeReadyRef.current) {
        sizeReadyRef.current = true;
        lastSizeRef.current = { width, height: heightPx };
        setIsSizeReady(true);
        return;
      }
      if (!prev || prev.width !== width || prev.height !== heightPx) {
        lastSizeRef.current = { width, height: heightPx };
        chartRef.current?.resize();
      }
    };

    const initial = measureContainer(el);
    if (initial.width > 0 && initial.height > 0) {
      handleSize(initial.width, initial.height);
    }

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver((entries) => {
        let width = 0;
        let heightPx = 0;
        for (const entry of entries) {
          const w = entry.contentRect?.width ?? 0;
          const h = entry.contentRect?.height ?? 0;
          if (w > 0 && h > 0) {
            width = w;
            heightPx = h;
          }
        }
        if (width <= 0 || heightPx <= 0) {
          const measured = measureContainer(el);
          width = measured.width;
          heightPx = measured.height;
        }
        handleSize(width, heightPx);
      });
      observer.observe(el);
      return () => {
        observer.disconnect();
      };
    }

    if (typeof window !== "undefined") {
      const onWindowResize = () => {
        const measured = measureContainer(el);
        handleSize(measured.width, measured.height);
      };
      window.addEventListener("resize", onWindowResize);
      return () => {
        window.removeEventListener("resize", onWindowResize);
      };
    }

    return undefined;
  }, [isChartReady]);

  // Instance lifecycle: create/dispose ONLY when readiness, non-zero size, or renderer changes.
  useEffect(() => {
    if (!isChartReady || !isSizeReady) {
      return;
    }

    const el = plotRef.current;
    if (!el) {
      return;
    }

    const chart = initEChartsInstance(el, renderer);
    chartRef.current = chart;
    instanceCountRef.current += 1;
    setInstanceCount(instanceCountRef.current);

    const handleClick = (params: unknown) => {
      const current = compiledRef.current;
      if (!current.ok) {
        return;
      }
      const selection = current.resolveSelection(toSelectionParams(params));
      if (selection) {
        onSelectRef.current?.(selection);
      }
    };
    const handleContextMenu = (params: unknown) => {
      if (!onMarkContextMenuRef.current) {
        return;
      }
      const current = compiledRef.current;
      if (!current.ok) {
        return;
      }
      const selection = current.resolveSelection(toSelectionParams(params));
      if (!selection) {
        return;
      }
      const rawEvent = extractRawMouseEvent(params);
      if (typeof rawEvent?.preventDefault === "function") {
        rawEvent.preventDefault();
      }
      const seriesIdx =
        isRecord(params) && typeof params.seriesIndex === "number" ? params.seriesIndex : -1;
      const seriesMeta = seriesIdx >= 0 ? current.series[seriesIdx] : undefined;
      const measureFieldId = seriesMeta?.fieldId;
      const measureValue = extractNumericMeasureValue(params);
      const measureField = measureFieldId
        ? datasetRef.current.fields.find((f) => f.id === measureFieldId)
        : undefined;
      const formattedValue =
        measureField && measureValue !== undefined && measureValue !== null
          ? formatValue(measureField, measureValue, formatOptionsRef.current)
          : undefined;
      const displayLabel =
        isRecord(params) && typeof params.name === "string" && params.name.length > 0
          ? params.name
          : selection.value === null
            ? "Null"
            : String(selection.value);

      onMarkContextMenuRef.current({
        selection,
        displayLabel,
        ...(measureFieldId !== undefined ? { measureFieldId } : {}),
        ...(measureValue !== undefined ? { measureValue } : {}),
        ...(formattedValue !== undefined ? { formattedValue } : {}),
        anchor: {
          x: typeof rawEvent?.clientX === "number" ? rawEvent.clientX : 0,
          y: typeof rawEvent?.clientY === "number" ? rawEvent.clientY : 0,
        },
        trigger: "contextmenu",
      });
    };
    chart.on("click", handleClick);
    chart.on("contextmenu", handleContextMenu);

    return () => {
      chart.off("click", handleClick);
      chart.off("contextmenu", handleContextMenu);
      chart.dispose();
      if (chartRef.current === chart) {
        chartRef.current = null;
      }
      lastAppliedContentRef.current = null;
    };
  }, [isChartReady, isSizeReady, renderer]);

  // Apply compiled ECharts options in place (theme switches, data updates, zoom preservation).
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !isChartReady || !isSizeReady || !compiled.ok) {
      return;
    }

    const prev = lastAppliedContentRef.current;
    const isSameChartData =
      prev !== null &&
      prev.dataset === dataset &&
      prev.specKey === specKey &&
      prev.renderer === renderer &&
      prev.dataZoom === Boolean(dataZoom);

    const optionToApply =
      isSameChartData && dataZoom
        ? preserveDataZoomWindow(chart, compiled.option)
        : compiled.option;

    const renderStart = nowMs();
    chart.setOption(optionToApply, { notMerge: true, lazyUpdate: false });
    const renderMs = Math.max(0, nowMs() - renderStart);

    lastAppliedContentRef.current = {
      dataset,
      specKey,
      renderer,
      dataZoom: Boolean(dataZoom),
    };

    onRenderMetricsRef.current?.({
      compileMs,
      renderMs,
      totalMs: compileMs + renderMs,
      plottedPoints: compiled.plottedPoints,
      renderer,
      instanceCount: instanceCountRef.current,
      samplingActive: compiled.sampling.active,
    });
  }, [compiled, compileMs, dataset, specKey, dataZoom, isChartReady, isSizeReady, renderer]);

  const wrapperClassName = className ? `w-full ${className}` : "w-full";

  if (!compiled.ok) {
    return (
      <div
        ref={wrapperRef}
        data-instance-count={instanceCount}
        data-renderer={renderer}
        className={wrapperClassName}
      >
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-foreground"
        >
          <p className="font-medium">{compiled.title || "Invalid chart specification"}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            {compiled.issues.map((issue, index) => (
              <li key={`${issue.code}-${index}`}>{issue.message}</li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  if (compiled.status === "empty") {
    return (
      <div
        ref={wrapperRef}
        data-instance-count={instanceCount}
        data-renderer={renderer}
        className={wrapperClassName}
      >
        <div
          role="status"
          className="flex items-center justify-center rounded-lg border border-border p-4 text-center text-sm text-muted-foreground"
          style={{ minHeight: Math.min(resolvedHeight, 160) }}
        >
          {compiled.description}
        </div>
      </div>
    );
  }

  if (compiled.spec.type === "table") {
    return (
      <div
        ref={wrapperRef}
        data-instance-count={instanceCount}
        data-renderer={renderer}
        className={wrapperClassName}
      >
        <div
          role="status"
          className="flex items-center justify-center rounded-lg border border-border p-4 text-center text-sm text-muted-foreground"
          style={{ minHeight: Math.min(resolvedHeight, 160) }}
        >
          {compiled.description}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={wrapperRef}
      data-instance-count={instanceCount}
      data-renderer={renderer}
      className={wrapperClassName}
    >
      <figure aria-label={compiled.title} className="relative m-0 w-full">
        <p className="sr-only">{compiled.description}</p>
        <div ref={plotRef} className="w-full" style={{ height: resolvedHeight }} />
        {compiled.sampling.active && showSamplingDisclosure ? (
          <p
            data-testid="sampling-disclosure"
            data-sampling-disclosure="true"
            role="note"
            className="mt-2 text-xs text-muted-foreground"
          >
            {compiled.sampling.message}
          </p>
        ) : null}
      </figure>
    </div>
  );
}
