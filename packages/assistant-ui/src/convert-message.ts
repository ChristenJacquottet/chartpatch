import type { ThreadMessageLike } from "@assistant-ui/react";
import type {
  AssistantChatMessage,
  ChatMessage,
  ChatTerminal,
  StatusPhase,
} from "./event-adapter.js";

/** Tool name used for Chartpatch chart parts in assistant-ui messages. */
export const CHART_TOOL_NAME = "chartpatch_chart";

/** Chartpatch state carried on each assistant message as `metadata.custom.chartpatch`. */
export interface ChartpatchMessageMeta {
  requestId: string;
  status: StatusPhase | null;
  terminal: ChatTerminal | null;
  local: boolean;
}

/** Arguments of a chart tool part. The result id is stable; the revision changes on update. */
export interface ChartToolPartArgs {
  [key: string]: string | number;
  resultId: string;
  revision: number;
}

/**
 * The one place Chartpatch messages become assistant-ui `ThreadMessageLike`s (SPEC.md §14.5).
 * Text stays a text part; every chart result becomes a `tool-call` part named
 * `CHART_TOOL_NAME` whose `result` is the ChartToolResult. A chart that is expected but not
 * ready yet is a tool part without a result (the input state).
 */
export function toThreadMessage(message: ChatMessage): ThreadMessageLike {
  if (message.role === "user") {
    return { role: "user", id: message.id, content: [{ type: "text", text: message.text }] };
  }
  const parts: Exclude<ThreadMessageLike["content"], string>[number][] = [];
  if (message.text) parts.push({ type: "text", text: message.text });
  for (const r of message.results) {
    parts.push({
      type: "tool-call",
      toolCallId: r.resultId,
      toolName: CHART_TOOL_NAME,
      args: { resultId: r.resultId, revision: r.revision } satisfies ChartToolPartArgs,
      result: r.result,
    });
  }
  if (message.pendingChart) {
    parts.push({
      type: "tool-call",
      toolCallId: `pending-${message.requestId}`,
      toolName: CHART_TOOL_NAME,
      args: { resultId: `pending-${message.requestId}`, revision: 0 } satisfies ChartToolPartArgs,
    });
  }
  const meta: ChartpatchMessageMeta = {
    requestId: message.requestId,
    status: message.status,
    terminal: message.terminal,
    local: message.local === true,
  };
  return {
    role: "assistant",
    id: message.id,
    content: parts,
    status: messageStatus(message),
    metadata: { custom: { chartpatch: meta } },
  };
}

function messageStatus(message: AssistantChatMessage): ThreadMessageLike["status"] {
  const t = message.terminal;
  if (!t) return { type: "running" };
  if (t.type === "complete") return { type: "complete", reason: "stop" };
  if (t.type === "cancelled") return { type: "incomplete", reason: "cancelled" };
  return { type: "incomplete", reason: "error", error: { code: t.code, message: t.message } };
}

/** Read the Chartpatch metadata back from an assistant-ui message's `metadata.custom`. */
export function readMessageMeta(custom: unknown): ChartpatchMessageMeta | undefined {
  if (!custom || typeof custom !== "object") return undefined;
  const meta = (custom as { chartpatch?: unknown }).chartpatch;
  return meta && typeof meta === "object" ? (meta as ChartpatchMessageMeta) : undefined;
}
