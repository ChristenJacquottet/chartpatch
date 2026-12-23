"use client";

import type { CompleteChartToolResult } from "@chartpatch/agent";
import type { PresentationEditIntent } from "@chartpatch/assistant-ui";
import type { ChartSpec } from "@chartpatch/core";
import { chartTypeOptions } from "@chartpatch/react";

/**
 * Client-side recognition of presentation edits in the chat demo ("show it as bars"). It is a
 * demo regex, not language understanding; a match edits the latest card without any request.
 */
/**
 * "Show it as bars" is a presentation edit on the latest card: a `replaceSpec` for the same
 * dataset, validated by `applyChartEdit` before it applies. No request, no new rows.
 */
export function resolveChatEdit(
  text: string,
  latest: CompleteChartToolResult,
): PresentationEditIntent | null {
  const match = /\b(?:as|to|into)\s+(?:a\s+)?(bars?|bar chart|lines?|line chart|table)\b/i.exec(
    text,
  );
  if (!match?.[1]) return null;
  const word = match[1].toLowerCase();
  const type = word.startsWith("bar") ? "bar" : word.startsWith("line") ? "line" : "table";
  const spec = replacementSpec(latest, type);
  if (!spec) return null;
  const label = type === "bar" ? "bars" : type === "line" ? "a line" : "a table";
  return {
    edit: { op: "replaceSpec", value: spec },
    note: `Showing the same data as ${label}. This is a presentation change, so no new query ran.`,
  };
}

function replacementSpec(
  latest: CompleteChartToolResult,
  type: "bar" | "line" | "table",
): ChartSpec | null {
  const current = latest.spec;
  // Monthly bars from a time series: same fields, months as categories in time order.
  if (type === "bar" && (current.type === "line" || current.type === "area")) {
    const { x, measures, series, type: _t, connectNulls: _c, ...rest } = current;
    return {
      ...rest,
      type: "bar",
      category: x,
      measures,
      ...(series ? { series } : {}),
      orientation: "vertical",
      stacking: "none",
    };
  }
  return chartTypeOptions(latest.dataset, current).find((o) => o.type === type)?.spec ?? null;
}
