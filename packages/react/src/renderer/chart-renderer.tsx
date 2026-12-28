"use client";

import type { ChartDataset, Issue } from "@chartpatch/core";
import * as React from "react";
import { ResponsiveContainer } from "recharts";
import type {
  ChartMarkContextMenuEvent,
  ChartReferenceLine,
  ChartSelection,
  MarkVisualState,
} from "../compiler/model.js";
import { buildChartModel, type ChartModelOptions } from "../compiler/model.js";
import { BarPlot } from "./bar.js";
import { ComboPlot } from "./combo.js";
import { DonutPlot } from "./donut.js";
import { FunnelPlot } from "./funnel.js";
import { HeatmapPlot } from "./heatmap.js";
import { LinePlot } from "./line.js";
import { ScatterPlot } from "./scatter.js";
import { WaterfallPlot } from "./waterfall.js";

export interface ChartRendererProps extends ChartModelOptions {
  dataset: ChartDataset;
  /** Untrusted ChartSpec; validated against the dataset before anything renders. */
  spec: unknown;
  /** `system` follows the host's CSS; colors are always theme tokens (`--chart-N`). */
  theme?: "light" | "dark" | "system";
  className?: string;
  "aria-label"?: string;
  "aria-description"?: string;
  height?: number;
  onSelect?: (selection: ChartSelection) => void;
  onMarkContextMenu?: (event: ChartMarkContextMenuEvent) => void;
  getMarkState?: (selection: ChartSelection) => MarkVisualState;
  referenceLines?: readonly ChartReferenceLine[];
  tooltipHint?: string;
  /** Called when the spec does not validate; the exact-value table is shown instead. */
  onError?: (issues: Issue[]) => void;
}

/**
 * Convenience renderer: a validated ChartSpec rendered on Recharts with minimal styling.
 * Registry blocks are the primary, editable path; use this for quick embeds.
 */
export function ChartRenderer({
  dataset,
  spec,
  theme = "system",
  className,
  height = 320,
  onSelect,
  onMarkContextMenu,
  getMarkState,
  referenceLines,
  tooltipHint,
  onError,
  locale,
  timeZone,
  ...aria
}: ChartRendererProps) {
  // Keyed on the serialized spec, so an inline `spec={{…}}` literal does not rebuild the model
  // on every render.
  const specKey = JSON.stringify(spec);
  const model = React.useMemo(
    () =>
      buildChartModel(dataset, spec, {
        ...(locale ? { locale } : {}),
        ...(timeZone ? { timeZone } : {}),
      }),
    [dataset, specKey, locale, timeZone],
  );
  React.useEffect(() => {
    if (model.status === "invalid") onError?.(model.issues);
  }, [model, onError]);

  const plotHeight = model.height ?? height;
  const label = aria["aria-label"] ?? model.title;
  const description = aria["aria-description"] ?? model.description;
  const descId = React.useId();

  const plotInteractions = {
    dataset,
    onSelect,
    onMarkContextMenu,
    getMarkState,
    referenceLines,
    tooltipHint,
  };

  let body: React.ReactNode;
  if (model.status === "empty") {
    body = <p style={{ padding: 16 }}>No rows were returned.</p>;
  } else if (model.status === "invalid" || model.type === "table") {
    body = (
      <>
        {model.status === "invalid" ? <p role="alert">{model.issues[0]?.message}</p> : null}
        <SimpleTable model={model} />
      </>
    );
  } else if (model.type === "kpi") {
    body = (
      <div style={{ padding: 8 }}>
        <div style={{ fontSize: 36, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
          {model.kpi?.text}
        </div>
        <div style={{ opacity: 0.7 }}>
          {model.kpi?.label}
          {model.kpi?.qualifier ? ` · ${model.kpi.qualifier}` : ""}
        </div>
      </div>
    );
  } else if (model.type === "funnel") {
    body = (
      <div style={{ height: plotHeight, width: "100%" }}>
        <FunnelPlot model={model} {...plotInteractions} />
      </div>
    );
  } else if (model.type === "heatmap") {
    body = (
      <div style={{ height: plotHeight, width: "100%" }}>
        <HeatmapPlot model={model} {...plotInteractions} />
      </div>
    );
  } else {
    const Plot =
      model.type === "bar"
        ? BarPlot
        : model.type === "donut"
          ? DonutPlot
          : model.type === "scatter"
            ? ScatterPlot
            : model.type === "combo"
              ? ComboPlot
              : model.type === "waterfall"
                ? WaterfallPlot
                : LinePlot;
    body = (
      <div style={{ height: plotHeight, width: "100%" }}>
        <ResponsiveContainer
          width="100%"
          height="100%"
          initialDimension={{ width: 320, height: plotHeight }}
        >
          <Plot model={model} {...plotInteractions} />
        </ResponsiveContainer>
      </div>
    );
  }

  return (
    <figure
      className={className}
      data-theme={theme === "system" ? undefined : theme}
      aria-label={label}
      aria-describedby={descId}
      style={{ margin: 0 }}
    >
      <figcaption style={{ fontWeight: 600, marginBottom: 8 }}>{model.title}</figcaption>
      <p
        id={descId}
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clip: "rect(0 0 0 0)",
        }}
      >
        {description}
      </p>
      {body}
    </figure>
  );
}

function SimpleTable({ model }: { model: ReturnType<typeof buildChartModel> }) {
  return (
    <table
      style={{ width: "100%", borderCollapse: "collapse", fontVariantNumeric: "tabular-nums" }}
    >
      <caption
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clip: "rect(0 0 0 0)",
        }}
      >
        {model.title} data
      </caption>
      <thead>
        <tr>
          {model.table.columns.map((c) => (
            <th key={c.id} scope="col" style={{ textAlign: c.align, padding: "4px 8px" }}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {model.table.rows.map((r) => (
          <tr key={r.key}>
            {r.cells.map((cell, i) => (
              <td
                key={model.table.columns[i]?.id ?? i}
                style={{ textAlign: model.table.columns[i]?.align, padding: "4px 8px" }}
              >
                {cell.text}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
