"use client";

import type { ToolCallMessagePartComponent, ToolCallMessagePartProps } from "@assistant-ui/react";
import {
  type ChartToolError,
  type ChartToolResult,
  ChartToolResultSchema,
  type CompleteChartToolResult,
  type NeedsMappingChartToolResult,
} from "@chartpatch/agent";
import { errorShape } from "@chartpatch/core";
import { type ReactNode, useMemo } from "react";
import { CHART_TOOL_NAME } from "./convert-message.js";

/** What a chart tool part shows, derived from an assistant-ui tool-call part. */
export type ChartToolPartView =
  | { state: "input"; toolCallId: string; revision: number }
  | {
      state: "output";
      toolCallId: string;
      revision: number;
      result: CompleteChartToolResult | NeedsMappingChartToolResult;
    }
  | { state: "error"; toolCallId: string; revision: number; error: ChartToolError };

/** Renders one chart tool part. Supplied by the consumer, for example with an Answer card. */
export type RenderChartToolPart = (view: ChartToolPartView) => ReactNode;

/**
 * Classify a tool part. The result is validated with `ChartToolResultSchema` because tool
 * output can come from any runtime; anything invalid becomes a safe `DATA_INVALID` error.
 */
export function toChartToolPartView(
  part: Pick<ToolCallMessagePartProps, "toolCallId" | "args" | "result" | "isError">,
): ChartToolPartView {
  const revision = typeof part.args?.revision === "number" ? part.args.revision : 0;
  const base = { toolCallId: part.toolCallId, revision };
  if (part.result === undefined && !part.isError) return { state: "input", ...base };
  const parsed = ChartToolResultSchema.safeParse(part.result);
  if (part.isError || !parsed.success) {
    const fallback = errorShape(part.isError ? "INTERNAL_ERROR" : "DATA_INVALID");
    const error: ChartToolError =
      parsed.success && parsed.data.status === "error"
        ? parsed.data.error
        : { code: fallback.code, message: fallback.message, retryable: fallback.retryable };
    return { state: "error", ...base, error };
  }
  const result: ChartToolResult = parsed.data;
  if (result.status === "error") return { state: "error", ...base, error: result.error };
  return { state: "output", ...base, result };
}

/** Tool-call component that classifies the part and calls `render`. */
export function ChartToolPart({
  render,
  ...part
}: ToolCallMessagePartProps & { render: RenderChartToolPart }) {
  const { toolCallId, args, result, isError } = part;
  const view = useMemo(
    () => toChartToolPartView({ toolCallId, args, result, isError }),
    [toolCallId, args, result, isError],
  );
  return <>{render(view)}</>;
}

/**
 * `tools` config for `<MessagePrimitive.Parts components={{ tools: … }}>`, the current inline
 * tool-render API. Renders Chartpatch chart parts with `render`.
 */
export function chartToolComponents(
  render: RenderChartToolPart,
  toolName: string = CHART_TOOL_NAME,
): { by_name: Record<string, ToolCallMessagePartComponent> } {
  const Component: ToolCallMessagePartComponent = (props) => (
    <ChartToolPart {...props} render={render} />
  );
  Component.displayName = "ChartToolPart";
  return { by_name: { [toolName]: Component } };
}
