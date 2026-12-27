import { BarChart, LineChart, PieChart, ScatterChart } from "echarts/charts";
import {
  AriaComponent,
  BrushComponent,
  DataZoomComponent,
  GraphicComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  ToolboxComponent,
  TooltipComponent,
} from "echarts/components";
import { type EChartsType, init, use } from "echarts/core";
import { CanvasRenderer, SVGRenderer } from "echarts/renderers";
import type { EChartsRenderer } from "../types.js";

let registered = false;

/**
 * Register the modular Apache ECharts chart types, components, and renderers
 * required by Chartpatch. Safe to call repeatedly (idempotent).
 */
export function ensureEChartsRegistered(): void {
  if (registered) {
    return;
  }
  use([
    BarChart,
    LineChart,
    PieChart,
    ScatterChart,
    GridComponent,
    TooltipComponent,
    LegendComponent,
    TitleComponent,
    DataZoomComponent,
    BrushComponent,
    ToolboxComponent,
    GraphicComponent,
    AriaComponent,
    CanvasRenderer,
    SVGRenderer,
  ]);
  registered = true;
}

/** Initialize a modular ECharts instance bound to `el` with the chosen renderer. */
export function initEChartsInstance(el: HTMLElement, renderer: EChartsRenderer): EChartsType {
  ensureEChartsRegistered();
  return init(el, undefined, { renderer });
}

export type { EChartsType };
