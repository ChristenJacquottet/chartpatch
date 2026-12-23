"use client";

import { type AppendMessage, useExternalStoreRuntime } from "@assistant-ui/react";
import type { ChartEdit, CompleteChartToolResult } from "@chartpatch/agent";
import { ChartpatchError } from "@chartpatch/core";
import { useCallback, useMemo, useRef, useState } from "react";
import { toThreadMessage } from "./convert-message.js";
import {
  type AssistantChatMessage,
  applyEvent,
  applyLocalEdit,
  type ChatMessage,
  type ChatState,
  cancelRequest,
  failRequest,
  finishStream,
  isRunning as hasRunningRequest,
  initialChatState,
  latestCompleteResult,
  startRequest,
} from "./event-adapter.js";
import type { ChatTransport } from "./transport.js";

export type ChatMode = "fixture" | "live";

/** A follow-up answered locally as a presentation edit on an existing chart. */
export interface PresentationEditIntent {
  edit: ChartEdit;
  /** Short plain-text reply shown for the edit, for example "Showing it as bars." */
  note: string;
}

export interface ChartpatchRuntimeOptions {
  transport: ChatTransport;
  /** Shown to the user. Fixture mode must never call a live backend. */
  mode?: ChatMode;
  /**
   * Optional. Return an edit to answer `text` as a presentation change of the latest chart
   * (no request, no new rows), or null to send the text to the backend as a new question.
   */
  resolvePresentationEdit?: (
    text: string,
    latest: CompleteChartToolResult,
  ) => PresentationEditIntent | null | undefined;
  /** Request id factory. Defaults to `crypto.randomUUID()`. */
  createId?: () => string;
}

interface ActiveRequest {
  requestId: string;
  controller: AbortController;
  done: Promise<void>;
}

/**
 * Wire a ChatTransport and the event reducer into an assistant-ui external-store runtime.
 *
 * - One active generation per conversation. A new submit while one runs **stops the previous
 *   request first** (abort + `transport.stop`), then sends. The stopped answer stays visible,
 *   marked as stopped.
 * - Stop aborts the stream, calls `transport.stop`, and marks the answer cancelled. No
 *   success completion follows.
 * - Retry resends the last answered question as a new request (a new request id). POSTs are
 *   never retried automatically.
 * - History lives in memory only. Nothing is written to localStorage; a refresh resets it.
 */
export function useChartpatchRuntime(options: ChartpatchRuntimeOptions) {
  const { transport, mode = "live", resolvePresentationEdit, createId = defaultId } = options;
  const [state, setState] = useState<ChatState>(initialChatState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const active = useRef<ActiveRequest | null>(null);
  const conversationId = useRef<string | undefined>(undefined);

  const update = useCallback((fn: (s: ChatState) => ChatState) => {
    setState((s) => {
      const next = fn(s);
      stateRef.current = next;
      return next;
    });
  }, []);

  const stop = useCallback(async () => {
    const current = active.current;
    if (!current) return;
    current.controller.abort();
    update((s) => cancelRequest(s, current.requestId));
    const id = conversationId.current;
    if (id && transport.stop) {
      // Best effort. Upstream work may continue if the backend cannot stop it.
      await transport.stop(id, current.requestId).catch(() => {});
    }
    await current.done;
  }, [transport, update]);

  const run = useCallback(
    async (text: string) => {
      const requestId = createId();
      const controller = new AbortController();
      update((s) => startRequest(s, { requestId, text }));
      let resolveDone = () => {};
      const done = new Promise<void>((r) => {
        resolveDone = r;
      });
      active.current = { requestId, controller, done };
      try {
        const events = transport.send(
          {
            conversationId: conversationId.current,
            text,
            requestId,
            onConversationId: (id) => {
              conversationId.current = id;
            },
          },
          controller.signal,
        );
        for await (const event of events) {
          if (controller.signal.aborted) break;
          update((s) => applyEvent(s, event));
        }
        update((s) =>
          controller.signal.aborted ? cancelRequest(s, requestId) : finishStream(s, requestId),
        );
      } catch (error) {
        update((s) =>
          controller.signal.aborted
            ? cancelRequest(s, requestId)
            : failRequest(
                s,
                requestId,
                error instanceof ChartpatchError ? error.code : "STREAM_INTERRUPTED",
              ),
        );
      } finally {
        if (active.current?.requestId === requestId) active.current = null;
        resolveDone();
      }
    },
    [createId, transport, update],
  );

  const send = useCallback(
    async (input: string) => {
      const text = input.trim();
      if (!text) return;
      const latest = latestCompleteResult(stateRef.current);
      const intent = latest && resolvePresentationEdit?.(text, latest);
      if (latest && intent) {
        const outcome = applyLocalEdit(stateRef.current, {
          id: createId(),
          text,
          resultId: latest.resultId,
          edit: intent.edit,
          note: intent.note,
        });
        if (outcome.ok) {
          update(() => outcome.state);
          return;
        }
      }
      // One active generation: stop the previous request, then send.
      if (active.current) await stop();
      await run(text);
    },
    [createId, resolvePresentationEdit, run, stop, update],
  );

  const lastQuestion = useMemo(() => lastAnswered(state.messages), [state.messages]);

  const retry = useCallback(async () => {
    const prompt = lastAnswered(stateRef.current.messages)?.prompt;
    if (prompt) await send(prompt);
  }, [send]);

  const running = hasRunningRequest(state);

  const runtime = useExternalStoreRuntime<ChatMessage>({
    messages: state.messages,
    convertMessage: toThreadMessage,
    isRunning: running,
    onNew: async (message: AppendMessage) => {
      await send(textOf(message));
    },
    onCancel: stop,
    onReload: async () => {
      await retry();
    },
  });

  return {
    runtime,
    state,
    mode,
    isRunning: running,
    /** The latest answer that ended in an error or stop and can be asked again. */
    canRetry:
      !running &&
      lastQuestion !== undefined &&
      (lastQuestion.terminal?.type === "cancelled" ||
        (lastQuestion.terminal?.type === "error" && lastQuestion.terminal.retryable)),
    send,
    stop,
    retry,
  };
}

export type ChartpatchRuntime = ReturnType<typeof useChartpatchRuntime>;

function lastAnswered(messages: readonly ChatMessage[]): AssistantChatMessage | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role === "assistant" && !m.local) return m;
  }
  return undefined;
}

function textOf(message: AppendMessage): string {
  return message.content
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("\n")
    .trim();
}

function defaultId(): string {
  return globalThis.crypto.randomUUID();
}
