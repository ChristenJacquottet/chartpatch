import "server-only";
import { buildChartToolResult, type ConversationEvent } from "@chartpatch/agent";
import type { ScriptedTurn } from "@chartpatch/assistant-ui";
import type { AuthContext, FieldMap } from "@chartpatch/thoughtspot";
import {
  isThoughtSpotError,
  SessionBusyError,
  type ThoughtSpotAdapter,
} from "@chartpatch/thoughtspot/server";
import { buildChatScript } from "@/lib/chat-script";
import { currentMode, liveSetup } from "@/server/gateway";
import { type SessionStore, sessionStore } from "@/server/session-store";

type Payload = ConversationEvent extends infer E
  ? E extends ConversationEvent
    ? Omit<E, "schemaVersion" | "requestId" | "messageId" | "sequence">
    : never
  : never;

export interface LiveModel {
  /** Trusted, server-registered ThoughtSpot data source ids for this model key. */
  dataSourceIds: string[];
  /** Trusted field map applied to generated-answer CSV headers (SPEC.md §9.2). */
  fieldMap?: FieldMap;
  tenants: string[];
  scopes: string[];
}

export interface ConversationServiceOptions {
  mode: "fixture" | "thoughtspot";
  store?: SessionStore;
  live?: {
    adapter: ThoughtSpotAdapter;
    models: Record<string, LiveModel>;
    stopSupported: boolean;
  } | null;
  /** Fixture pacing; tests pass 0. */
  fixtureDelayMs?: number;
}

const active = new Map<string, AbortController>();

/**
 * Conversation gateway (SPEC.md §14, §15). The browser holds only an opaque application
 * conversation id; the server owns the mapping to the upstream conversation and authorizes
 * every call by subject and tenant. One active generation per conversation.
 */
export function createConversationService(options: ConversationServiceOptions) {
  const store = options.store ?? sessionStore();
  const delay = options.fixtureDelayMs ?? 150;

  function owned(id: string, ctx: AuthContext) {
    const c = store.getConversation(id);
    // A missing and a foreign conversation look the same: possession of an id is not authorization.
    if (!c || c.subjectId !== ctx.subjectId || c.tenantKey !== ctx.tenantKey) return null;
    return c;
  }

  return {
    async create(
      ctx: AuthContext,
      modelKey = "retail",
    ): Promise<{ status: number; body: unknown }> {
      let upstreamConversationId = "fixture";
      if (options.mode === "thoughtspot") {
        const model = options.live?.models[modelKey];
        if (!options.live)
          return {
            status: 503,
            body: {
              error: { code: "CONFIG_MISSING", message: "Live conversations are not configured." },
            },
          };
        if (!model)
          return {
            status: 404,
            body: { error: { code: "RESOURCE_NOT_FOUND", message: "Unknown model." } },
          };
        if (
          !model.tenants.includes(ctx.tenantKey) ||
          !model.scopes.includes(ctx.authorizationScopeKey)
        ) {
          return {
            status: 403,
            body: {
              error: { code: "ACCESS_DENIED", message: "You do not have access to this data." },
            },
          };
        }
        try {
          ({ conversationId: upstreamConversationId } =
            await options.live.adapter.startConversation(ctx, {
              dataSourceIds: model.dataSourceIds,
              settings: { enable_save_chat: false } as never,
            }));
        } catch (error) {
          const shape = isThoughtSpotError(error)
            ? error.toJSON()
            : { code: "INTERNAL_ERROR", message: "Something went wrong." };
          return { status: 502, body: { error: shape } };
        }
      }
      const id = crypto.randomUUID();
      store.putConversation({
        id,
        ...ctx,
        upstreamConversationId,
        answers: new Map(),
        model: modelKey,
      });
      return { status: 201, body: { conversationId: id } };
    },

    /** Returns a stream of SSE frames, or an HTTP error before streaming starts. */
    send(
      ctx: AuthContext,
      id: string,
      text: string,
      requestId: string,
      signal: AbortSignal,
    ): { status: number; body: unknown } | { stream: ReadableStream<Uint8Array> } {
      const conversation = owned(id, ctx);
      if (!conversation)
        return {
          status: 404,
          body: { error: { code: "RESOURCE_NOT_FOUND", message: "Conversation not found." } },
        };
      if (conversation.activeRequestId) {
        return {
          status: 409,
          body: {
            error: {
              code: "UPSTREAM_RATE_LIMITED",
              message: "An answer is already being generated. Stop it or wait.",
              retryable: true,
            },
          },
        };
      }
      const controller = new AbortController();
      signal.addEventListener("abort", () => controller.abort(), { once: true });
      conversation.activeRequestId = requestId;
      active.set(`${id}:${requestId}`, controller);
      const messageId = crypto.randomUUID();
      let sequence = 0;
      const encoder = new TextEncoder();

      const stream = new ReadableStream<Uint8Array>({
        start: async (sink) => {
          let terminal = false;
          const emit = (payload: Payload | ConversationEvent) => {
            if (terminal) return;
            const event = {
              ...payload,
              schemaVersion: "1",
              requestId,
              messageId,
              sequence: sequence++,
            } as ConversationEvent;
            if (event.type === "complete" || event.type === "error" || event.type === "cancelled")
              terminal = true;
            sink.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
          };
          try {
            if (options.mode === "fixture")
              await replayFixture(text, emit, controller.signal, delay);
            else
              await streamLive(
                ctx,
                conversation,
                text,
                requestId,
                messageId,
                emit,
                controller.signal,
              );
          } catch (error) {
            const shape = isThoughtSpotError(error) ? error.toJSON() : null;
            if (controller.signal.aborted) emit({ type: "cancelled", reason: "user" });
            else if (error instanceof SessionBusyError)
              emit({
                type: "error",
                code: "UPSTREAM_RATE_LIMITED",
                message: "An answer is already being generated.",
                retryable: true,
              });
            else
              emit({
                type: "error",
                code: (shape?.code as never) ?? "INTERNAL_ERROR",
                message: shape?.message ?? "Something went wrong.",
                retryable: shape?.retryable ?? true,
              });
          } finally {
            // Exactly one terminal event per request.
            if (!terminal)
              emit(
                controller.signal.aborted
                  ? { type: "cancelled", reason: "user" }
                  : {
                      type: "error",
                      code: "STREAM_INTERRUPTED",
                      message: "The response was interrupted before it finished.",
                      retryable: true,
                    },
              );
            conversation.activeRequestId = undefined;
            active.delete(`${id}:${requestId}`);
            sink.close();
          }
        },
        cancel: () => controller.abort(),
      });
      return { stream };
    },

    async stop(ctx: AuthContext, id: string, requestId: string) {
      const conversation = owned(id, ctx);
      if (!conversation) return { status: 404, body: { error: { code: "RESOURCE_NOT_FOUND" } } };
      active.get(`${id}:${requestId}`)?.abort();
      let upstream: "stop-requested" | "not-supported" | "local-only" = "local-only";
      if (options.mode === "thoughtspot" && options.live) {
        if (options.live.stopSupported) {
          await options.live.adapter
            .stopGeneration(ctx, conversation.upstreamConversationId)
            .catch(() => undefined);
          upstream = "stop-requested";
        } else upstream = "not-supported";
      }
      return { status: 202, body: { status: "stopping", upstream } };
    },
  };

  async function streamLive(
    ctx: AuthContext,
    conversation: NonNullable<ReturnType<typeof owned>>,
    text: string,
    requestId: string,
    messageId: string,
    emit: (p: Payload) => void,
    signal: AbortSignal,
  ) {
    const live = options.live!;
    const model = live.models[conversation.model ?? "retail"];
    const spotter = await live.adapter.streamConversation(
      ctx,
      conversation.upstreamConversationId,
      text,
      {
        requestId,
        messageId,
        signal,
      },
    );
    for await (const item of spotter) {
      if (item.kind === "event") {
        const {
          schemaVersion: _s,
          requestId: _r,
          messageId: _m,
          sequence: _q,
          ...payload
        } = item.event;
        emit(payload as Payload);
      } else if (item.kind === "answer-ref") {
        // Bind the reference to this subject's conversation before resolving it (SPEC.md §13.7).
        const key = `${item.ref.sessionId}:${item.ref.generationNumber}`;
        if (conversation.answers.has(key)) continue;
        conversation.answers.set(key, {
          sessionId: item.ref.sessionId,
          generationNumber: item.ref.generationNumber,
        });
        emit({ type: "status", status: "loading-data" });
        const { dataset } = await live.adapter.resolveGeneratedAnswer(ctx, item.ref, {
          signal,
          ...(model?.fieldMap ? { fieldMap: model.fieldMap } : {}),
          datasetId: `answer-${key}`.replace(/[^A-Za-z0-9_-]/g, "-"),
        });
        const result = buildChartToolResult(dataset, { resultId: key });
        if (result.status === "complete") emit({ type: "chart-ready", result });
        else if (result.status === "needs-mapping") emit({ type: "mapping-required", result });
      } else {
        emit({
          type: "text-delta",
          text: "\n\n(This answer has no data reference Chartpatch can resolve, so no chart is shown.)",
        });
      }
    }
  }
}

async function replayFixture(
  text: string,
  emit: (p: Payload) => void,
  signal: AbortSignal,
  delayMs: number,
) {
  const turn = buildChatScript().find((t) => matches(t, text));
  const steps = turn?.steps ?? [
    {
      event: { type: "text-delta", text: "This scripted demo only answers its starter questions." },
    },
    { event: { type: "complete" } },
  ];
  for (const step of steps) {
    await sleep(step.delayMs ?? delayMs, signal);
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    emit(step.event as Payload);
  }
}

function matches(turn: ScriptedTurn, text: string) {
  const m = turn.match;
  if (typeof m === "string") return m.trim().toLowerCase() === text.trim().toLowerCase();
  if (m instanceof RegExp) return m.test(text);
  return m(text);
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (ms <= 0 || signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });
}

let shared: ReturnType<typeof createConversationService> | undefined;
export function conversations() {
  const live = liveSetup();
  shared ??= createConversationService({
    mode: currentMode(),
    live: live
      ? {
          adapter: live.adapter,
          models: live.config.models ?? {},
          stopSupported: live.config.stopSupported === true,
        }
      : null,
  });
  return shared;
}
