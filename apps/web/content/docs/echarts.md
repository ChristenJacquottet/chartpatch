---
title: ECharts Canvas & SSR SVG
description: Opt-in high-density Canvas rendering and DOM-free server-side SVG with @chartpatch/echarts.
---

# ECharts Canvas & SSR SVG

`@chartpatch/echarts` is Chartpatch's opt-in Apache ECharts engine for high-density Canvas charts (50,000+ points) and DOM-free server-side SVG exports. It compiles the exact same validated `ChartSpec` contract used by the default Recharts blocks.

## When to use Recharts vs. `@chartpatch/echarts`

Keep the default Recharts registry blocks for standard dashboards and AI chat answers. Opt into `@chartpatch/echarts` when you exceed the SVG point budget, need interactive zoom/brush over dense series, or need headless SVG strings on the server.

| Dimension | Recharts blocks (v0.1 default) | `@chartpatch/echarts` (opt-in) |
| --- | --- | --- |
| **Ownership** | Copy-and-own shadcn JSX in your repo | Versioned engine package |
| **Bundle size** (gzip, React excluded) | ~119 KB (bar + line) to ~148 KB (wide) | ~184 KB (bar + line) to ~236 KB (wide), modular |
| **Point budget** | Up to 5,000 SVG points | 50,000+ Canvas points (default cap 250,000) |
| **Dense interaction** | Lightweight hover + keyboard layer | Canvas `large: true`, `dataZoom` slider/wheel, `brush` |
| **Server-side SVG** | Needs a browser DOM | DOM-free `renderChartToSvg` in pure Node.js |

## Same validated `ChartSpec` contract

`compileEChartsOption(dataset, spec, options)` runs `@chartpatch/core`'s `validateChart` before building any ECharts option. Models and callers still emit only `ChartSpec` JSON — never raw ECharts option objects, callback functions, or HTML strings.

- Invalid specs fail closed with structured `issues` and never throw into the render tree.
- Tooltip strings and titles are escaped (`escapeHtml` / `escapeTooltipText`) so untrusted labels can never inject markup.
- Set `highDensityMode={false}` to enforce `@chartpatch/core`'s strict 5,000-point limit on ECharts as well.

## Modular imports only

`@chartpatch/echarts` imports strictly from `echarts/core`, `echarts/charts`, `echarts/components`, and `echarts/renderers` (`CanvasRenderer` and `SVGRenderer`). It never imports the monolithic `echarts` barrel (~370 KB gzip).

## Client usage

Drop `<EChartsChart />` into a client component with your existing `ChartDataset` and `ChartSpec`:

```tsx
"use client";

import { EChartsChart, type ChartSelection, type EChartsRenderMetrics } from "@chartpatch/echarts";

export function TelemetryChart({ dataset, spec }) {
  const handleSelect = (selection: ChartSelection) => {
    console.log("Selected:", selection.fieldId, selection.value);
  };

  const handleMetrics = (metrics: EChartsRenderMetrics) => {
    console.log(
      `Rendered ${metrics.plottedPoints} points on ${metrics.renderer} in ${metrics.totalMs.toFixed(1)} ms`,
    );
  };

  return (
    <EChartsChart
      dataset={dataset}
      spec={spec}
      renderer="canvas"
      highDensityMode
      sampling="lttb"
      dataZoom
      onSelect={handleSelect}
      onRenderMetrics={handleMetrics}
    />
  );
}
```

Try the live 50,000-point stress test at `/examples/high-density`.

## Zero-remount CSS-variable theme bridge

Canvas elements cannot inherit CSS custom properties automatically. `useEChartsThemeTokens` reads your host shadcn / Chartpatch tokens (`--chart-1`…`--chart-12`, `--background`, `--card`, `--foreground`, `--muted-foreground`, `--border`, `--popover`, and `--popover-foreground`), resolves modern CSS Color 4 formats such as `oklch(...)` into Canvas-safe colors, and watches `.dark`, `style`, and `data-theme` changes via `MutationObserver`.

When the user switches between Light and Dark mode, `<EChartsChart />` updates the running ECharts instance in place via `setOption`:

- Zero `<canvas>` DOM remounts.
- Zero ECharts instance re-initializations (`instanceCount` stays `1`).
- Entrance animations stay disabled under `prefers-reduced-motion` and in high-density mode.

## High-density mode and honest sampling

Above 5,000 plotted points, `highDensityMode` enables ECharts `large: true` batching and (for line and area charts) Largest-Triangle-Three-Buckets (`sampling="lttb"`) visual downsampling so pan, zoom, and resize remain smooth at 50,000+ points.

Chartpatch never hides visual downsampling:

- `compileEChartsOption` returns a structured `sampling` disclosure (`SamplingDisclosure`) whenever LTTB downsampling or large-Canvas batching is active.
- `<EChartsChart showSamplingDisclosure />` (enabled by default) renders that disclosure visibly next to the plot.
- Set `sampling="none"` to plot every point without LTTB reduction, and always pair high-density views with a paginated exact-value table (50 rows per page, formatted with `@chartpatch/core`) so users and assistive technologies can inspect unrounded values.

## DOM-free server-side SVG

Import `renderChartToSvg` from `@chartpatch/echarts/ssr` to render standalone `<svg>` strings in Node.js API routes, Slack or chat unfurls, PDF pipelines, and Open Graph images — with no `jsdom` or headless browser:

```ts
import { renderChartToSvg } from "@chartpatch/echarts/ssr";

export async function GET() {
  const result = renderChartToSvg(dataset, spec, {
    width: 800,
    height: 400,
    theme: "dark",
  });

  if (!result.ok) {
    return Response.json({ issues: result.issues }, { status: 422 });
  }

  return new Response(result.svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "private, no-store",
    },
  });
}
```

Pass `theme: "light"`, `theme: "dark"`, or explicit resolved `EChartsThemeTokens` to match your application palette on the server.
