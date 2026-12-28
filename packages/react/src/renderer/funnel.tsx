"use client";

import { buildMarkContextMenuEvent } from "../compiler/model.js";
import type { PlotProps } from "./common.js";

/** Tapered horizontal conversion funnel plot for `ChartRenderer`. */
export function FunnelPlot({ model, dataset, onSelect, onMarkContextMenu }: PlotProps) {
  const funnel = model.funnel;
  const stages = funnel?.stages ?? [];
  const showConversion = funnel?.showConversion ?? true;
  const maxVal = stages.reduce((m, s) => Math.max(m, s.value), 0);
  const colorByKey = new Map(model.series.map((s) => [s.key, s.color]));

  const emitContextMenu = (
    index: number,
    stageKey: string,
    anchor: { x: number; y: number },
    trigger: "contextmenu" | "keyboard",
    preventDefault: () => void,
  ) => {
    if (!onMarkContextMenu) return;
    const datum = model.data[index];
    if (!datum) return;
    const markEvent = dataset
      ? buildMarkContextMenuEvent({
          model,
          dataset,
          datum,
          index,
          seriesKey: stageKey,
          anchor,
          trigger,
        })
      : null;
    if (markEvent) {
      preventDefault();
      onMarkContextMenu(markEvent);
      return;
    }
    const sel = model.toSelection(datum, stageKey);
    if (!sel) return;
    preventDefault();
    onMarkContextMenu({
      selection: sel,
      displayLabel: datum.category,
      anchor,
      trigger,
    });
  };

  return (
    <ol
      aria-label={model.title}
      style={{
        listStyle: "none",
        margin: 0,
        padding: "4px 0",
        height: "100%",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: 6,
      }}
    >
      {stages.map((stage, i) => {
        const topPct = maxVal > 0 ? Math.max(8, (stage.value / maxVal) * 100) : 8;
        const nextVal = stages[i + 1]?.value ?? stage.value * 0.88;
        const botPct = maxVal > 0 ? Math.max(6, (nextVal / maxVal) * 100) : 6;
        const x1 = 50 - topPct / 2;
        const x2 = 50 + topPct / 2;
        const x3 = 50 + botPct / 2;
        const x4 = 50 - botPct / 2;
        const fill = colorByKey.get(stage.key) ?? "var(--chart-1)";
        const datum = model.data[i];

        return (
          <li key={stage.key} style={{ flex: 1, minHeight: 24, display: "flex" }}>
            <button
              type="button"
              onClick={() => {
                const sel = datum ? model.toSelection(datum, stage.key) : null;
                if (sel) onSelect?.(sel);
              }}
              onContextMenu={
                onMarkContextMenu
                  ? (e) =>
                      emitContextMenu(
                        i,
                        stage.key,
                        { x: e.clientX, y: e.clientY },
                        "contextmenu",
                        () => e.preventDefault(),
                      )
                  : undefined
              }
              onKeyDown={
                onMarkContextMenu
                  ? (e) => {
                      if ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu") {
                        const rect = e.currentTarget.getBoundingClientRect();
                        emitContextMenu(
                          i,
                          stage.key,
                          { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
                          "keyboard",
                          () => e.preventDefault(),
                        );
                      }
                    }
                  : undefined
              }
              aria-label={`${stage.stage}: ${stage.text}, ${stage.pctOfFirst.toFixed(1)}% of start${stage.pctOfPrev !== null ? `, ${stage.pctOfPrev.toFixed(1)}% from previous` : ""}`}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 10,
                background: "transparent",
                border: "none",
                padding: "2px 4px",
                color: "inherit",
                cursor: onSelect ? "pointer" : "default",
                textAlign: "left",
              }}
            >
              <span
                style={{
                  width: 112,
                  flexShrink: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  fontSize: 12,
                }}
                title={stage.stage}
              >
                {stage.stage}
              </span>
              <svg
                viewBox="0 0 100 24"
                preserveAspectRatio="none"
                aria-hidden="true"
                style={{ flex: 1, height: "100%", minHeight: 18 }}
              >
                <polygon
                  points={`${x1},1 ${x2},1 ${x3},23 ${x4},23`}
                  fill={fill}
                  fillOpacity={0.88}
                />
              </svg>
              <span
                style={{
                  flexShrink: 0,
                  fontSize: 12,
                  fontVariantNumeric: "tabular-nums",
                  display: "flex",
                  gap: 6,
                  alignItems: "center",
                }}
              >
                <strong style={{ fontWeight: 600 }}>{stage.text}</strong>
                {showConversion ? (
                  <span style={{ opacity: 0.72 }}>{stage.pctOfFirst.toFixed(1)}%</span>
                ) : null}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
