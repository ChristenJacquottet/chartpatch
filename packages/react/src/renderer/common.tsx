import type { ChartDataset } from "@chartpatch/core";
import type {
  ChartMarkContextMenuEvent,
  ChartModel,
  ChartReferenceLine,
  ChartSelection,
  MarkVisualState,
  SeriesModel,
} from "../compiler/model.js";

export interface PlotProps {
  model: ChartModel;
  dataset?: ChartDataset | undefined;
  onSelect?: ((selection: ChartSelection) => void) | undefined;
  onMarkContextMenu?: ((event: ChartMarkContextMenuEvent) => void) | undefined;
  getMarkState?: ((selection: ChartSelection) => MarkVisualState) | undefined;
  referenceLines?: readonly ChartReferenceLine[] | undefined;
  tooltipHint?: string | undefined;
}

export const axisTick = { fill: "var(--muted-foreground, currentColor)", fontSize: 12 } as const;

/** Tooltip rendered as escaped React text: indicator, label, exact formatted value. */
export function TooltipBody({
  model,
  label,
  items,
  tooltipHint,
}: {
  model: ChartModel;
  label?: string;
  items: { key: string; value: unknown }[];
  tooltipHint?: string | undefined;
}) {
  return (
    <div
      style={{
        background: "var(--popover, Canvas)",
        color: "var(--popover-foreground, CanvasText)",
        border: "1px solid var(--border, GrayText)",
        borderRadius: 8,
        padding: "6px 8px",
        fontSize: 12,
        minWidth: 140,
      }}
    >
      {label ? <div style={{ fontWeight: 600, marginBottom: 4 }}>{label}</div> : null}
      {items.map((item) => {
        const s = model.series.find((x) => x.key === item.key);
        return (
          <div key={item.key} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span
              aria-hidden="true"
              style={{ width: 8, height: 8, borderRadius: 2, background: s?.color }}
            />
            <span style={{ opacity: 0.75 }}>{s?.label ?? item.key}</span>
            <span
              style={{ marginLeft: "auto", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}
            >
              {model.formatValue(item.key, item.value)}
            </span>
          </div>
        );
      })}
      {tooltipHint ? (
        <div
          style={{
            marginTop: 6,
            paddingTop: 4,
            borderTop: "1px solid var(--border, GrayText)",
            color: "var(--muted-foreground, currentColor)",
            fontSize: 11,
          }}
        >
          {tooltipHint}
        </div>
      ) : null}
    </div>
  );
}

export function seriesColor(s: SeriesModel) {
  return s.color;
}
