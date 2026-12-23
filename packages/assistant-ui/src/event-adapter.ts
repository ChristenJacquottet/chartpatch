import {
  type CompleteChartToolResult,
  type ConversationEvent,
  ConversationEventSchema,
  type NeedsMappingChartToolResult,
  type STATUS_PHASES,
} from "@chartpatch/agent";
import { applyChartEdit, type ErrorCode, errorShape, type Issue } from "@chartpatch/core";

export type StatusPhase = (typeof STATUS_PHASES)[number];

/** Short, human status labels. Never raw reasoning, tool arguments, or backend detail. */
export const STATUS_LABELS: Record<StatusPhase, string> = {
  connecting: "Connecting",
  querying: "Asking the data source",
  "loading-data": "Loading chart data",
  rendering: "Preparing the chart",
};

/** One chart answer inside an assistant message, keyed by its stable `resultId`. */
export interface ChatResult {
  resultId: string;
  result: CompleteChartToolResult | NeedsMappingChartToolResult;
  /**
   * Increases whenever the result or its spec changes (a repeated `chart-ready` or a local
   * presentation edit), so a renderer can reset its own presentation state.
   */
  revision: number;
}

export type ChatTerminal =
  | { type: "complete" }
  | { type: "error"; code: ErrorCode; message: string; retryable: boolean }
  | { type: "cancelled"; reason?: "user" | "request" | undefined };

export interface UserChatMessage {
  role: "user";
  id: string;
  text: string;
}

export interface AssistantChatMessage {
  role: "assistant";
  id: string;
  requestId: string;
  /** The user text this request answered, for Retry. */
  prompt: string;
  /** Latest progress phase while running; null before the first status and after the end. */
  status: StatusPhase | null;
  /** Narrative text accumulated from `text-delta` events. Plain text, never HTML. */
  text: string;
  /** Chart answers in first-arrival order. */
  results: ChatResult[];
  /** True while a chart result is expected but not yet ready (shows the skeleton). */
  pendingChart: boolean;
  /** Exactly one terminal state ends a request; null while it runs. */
  terminal: ChatTerminal | null;
  /** Highest accepted `sequence`; -1 before the first event. */
  lastSequence: number;
  /** Set for answers produced locally (for example a presentation edit) without a request. */
  local?: boolean;
}

export type ChatMessage = UserChatMessage | AssistantChatMessage;

export interface ChatState {
  messages: readonly ChatMessage[];
}

export const initialChatState: ChatState = { messages: [] };

/** Begin a request: append the user's message and an empty, running assistant message. */
export function startRequest(
  state: ChatState,
  input: { requestId: string; text: string },
): ChatState {
  const user: UserChatMessage = { role: "user", id: `user-${input.requestId}`, text: input.text };
  const assistant: AssistantChatMessage = {
    role: "assistant",
    id: `assistant-${input.requestId}`,
    requestId: input.requestId,
    prompt: input.text,
    status: null,
    text: "",
    results: [],
    pendingChart: false,
    terminal: null,
    lastSequence: -1,
  };
  return { messages: [...state.messages, user, assistant] };
}

/**
 * Fold one untrusted event into the state. The event is validated with the agent schema;
 * invalid or unknown events, events for an unknown request, events after the terminal one,
 * and out-of-order or duplicate sequences are ignored (the same state object is returned).
 */
export function applyEvent(state: ChatState, input: unknown): ChatState {
  const parsed = ConversationEventSchema.safeParse(input);
  if (!parsed.success) return state;
  const event = parsed.data;
  return updateRequest(state, event.requestId, (m) => {
    if (m.terminal || event.sequence <= m.lastSequence) return m;
    return reduce({ ...m, lastSequence: event.sequence }, event);
  });
}

function reduce(m: AssistantChatMessage, event: ConversationEvent): AssistantChatMessage {
  switch (event.type) {
    case "status":
      return {
        ...m,
        status: event.status,
        pendingChart:
          m.pendingChart || event.status === "loading-data" || event.status === "rendering",
      };
    case "text-delta":
      return { ...m, text: m.text + event.text };
    case "chart-ready":
    case "mapping-required":
      return { ...m, results: upsertResult(m.results, event.result), pendingChart: false };
    case "complete":
      return end(m, { type: "complete" });
    case "error":
      return end(m, {
        type: "error",
        code: event.code,
        message: event.message,
        retryable: event.retryable,
      });
    case "cancelled":
      return end(m, { type: "cancelled", reason: event.reason });
    default:
      return m;
  }
}

function upsertResult(results: ChatResult[], result: ChatResult["result"]): ChatResult[] {
  const index = results.findIndex((r) => r.resultId === result.resultId);
  if (index === -1) return [...results, { resultId: result.resultId, result, revision: 0 }];
  const prev = results[index] as ChatResult;
  const next = results.slice();
  next[index] = { resultId: prev.resultId, result, revision: prev.revision + 1 };
  return next;
}

function end(m: AssistantChatMessage, terminal: ChatTerminal): AssistantChatMessage {
  return { ...m, terminal, status: null, pendingChart: false };
}

/**
 * The stream for a request ended. Without a terminal event this is an interrupted stream,
 * never a completed answer: keep the text and charts and mark `STREAM_INTERRUPTED`.
 */
export function finishStream(state: ChatState, requestId: string): ChatState {
  return updateRequest(state, requestId, (m) =>
    m.terminal ? m : end(m, safeError("STREAM_INTERRUPTED")),
  );
}

/** The user stopped the request locally. No success completion follows. */
export function cancelRequest(state: ChatState, requestId: string): ChatState {
  return updateRequest(state, requestId, (m) =>
    m.terminal ? m : end(m, { type: "cancelled", reason: "user" }),
  );
}

/** A transport failure before or during the stream, mapped to a safe error. */
export function failRequest(state: ChatState, requestId: string, code: ErrorCode): ChatState {
  return updateRequest(state, requestId, (m) => (m.terminal ? m : end(m, safeError(code))));
}

function safeError(code: ErrorCode): ChatTerminal {
  const shape = errorShape(code);
  return { type: "error", code: shape.code, message: shape.message, retryable: shape.retryable };
}

/**
 * Answer a follow-up locally as a presentation edit on an existing chart: the user's message
 * and a short, completed assistant note are appended and the chart's spec is replaced in
 * place. Rows never change, and nothing is sent to the backend.
 */
export function applyLocalEdit(
  state: ChatState,
  input: { id: string; text: string; resultId: string; edit: unknown; note: string },
): { state: ChatState; ok: true } | { state: ChatState; ok: false; issues: Issue[] } {
  let issues: Issue[] = [];
  let applied = false;
  const messages = state.messages.map((m) => {
    if (m.role !== "assistant") return m;
    const index = m.results.findIndex((r) => r.resultId === input.resultId);
    const entry = m.results[index];
    if (entry?.result.status !== "complete") return m;
    const next = applyChartEdit(entry.result.dataset, entry.result.spec, input.edit);
    if (!next.ok) {
      issues = next.issues;
      return m;
    }
    applied = true;
    const results = m.results.slice();
    results[index] = {
      resultId: entry.resultId,
      result: { ...entry.result, spec: next.value },
      revision: entry.revision + 1,
    };
    return { ...m, results };
  });
  if (!applied) return { state, ok: false, issues };
  const note: AssistantChatMessage = {
    role: "assistant",
    id: `assistant-${input.id}`,
    requestId: input.id,
    prompt: input.text,
    status: null,
    text: input.note,
    results: [],
    pendingChart: false,
    terminal: { type: "complete" },
    lastSequence: -1,
    local: true,
  };
  return {
    state: {
      messages: [...messages, { role: "user", id: `user-${input.id}`, text: input.text }, note],
    },
    ok: true,
  };
}

/** The most recent complete chart result in the conversation, if any. */
export function latestCompleteResult(state: ChatState): CompleteChartToolResult | undefined {
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (m?.role !== "assistant") continue;
    for (let j = m.results.length - 1; j >= 0; j--) {
      const r = m.results[j]?.result;
      if (r?.status === "complete") return r;
    }
  }
  return undefined;
}

export function isRunning(state: ChatState): boolean {
  return state.messages.some((m) => m.role === "assistant" && m.terminal === null);
}

function updateRequest(
  state: ChatState,
  requestId: string,
  fn: (m: AssistantChatMessage) => AssistantChatMessage,
): ChatState {
  let changed = false;
  const messages = state.messages.map((m) => {
    if (m.role !== "assistant" || m.requestId !== requestId || m.local) return m;
    const next = fn(m);
    if (next !== m) changed = true;
    return next;
  });
  return changed ? { messages } : state;
}
