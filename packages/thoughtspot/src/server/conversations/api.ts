import { IdSchema } from "@chartpatch/core";
import type { AuthContext, ConversationSettings } from "../../types.js";
import { ThoughtSpotError } from "../errors.js";
import { CONVERSATION_ID_PATTERN } from "../transport/routes.js";
import { readChunk, type Transport } from "../transport/transport.js";
import { ConversationCreateResponseSchema } from "../upstream-schemas/conversation.js";
import { parseUpstream } from "../upstream-schemas/data.js";
import {
  type SpotterStreamItem,
  SpotterV1Mapper,
  type StreamDiagnostics,
  type StreamFailure,
} from "./spotter-v1.js";
import { SseParser } from "./sse.js";

export const MAX_DATA_SOURCES = 10;
export const MAX_MESSAGE_LENGTH = 10_000;
/** SPEC.md §15.3 defaults. */
export const DEFAULT_IDLE_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_GENERATION_MS = 180_000;

export interface StartConversationInput {
  /** Trusted, server-registered data source identifiers. */
  dataSourceIds: string[];
  settings?: ConversationSettings;
  signal?: AbortSignal;
}

/**
 * `POST /ai/agent/conversation/create` with a `DATA_SOURCE` context. `enable_save_chat`
 * defaults to false so Chartpatch conversations stay out of saved chat history. Never retried.
 */
export async function startConversation(
  transport: Transport,
  context: AuthContext,
  input: StartConversationInput,
): Promise<{ conversationId: string }> {
  const ids = input.dataSourceIds;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > MAX_DATA_SOURCES ||
    !ids.every((id) => typeof id === "string" && /^\S{1,256}$/.test(id))
  ) {
    throw new ThoughtSpotError(
      "CONFIG_MISSING",
      { endpoint: "conversation-create", reason: "data-sources-invalid" },
      { message: "The conversation needs between 1 and 10 configured data sources." },
    );
  }
  const s = input.settings ?? {};
  const body = {
    metadata_context: {
      type: "DATA_SOURCE",
      data_source_context:
        ids.length === 1 ? { data_source_identifier: ids[0] } : { data_source_identifiers: ids },
    },
    conversation_settings: {
      enable_save_chat: s.enableSaveChat ?? false,
      ...(s.enableReasoning !== undefined ? { enable_reasoning: s.enableReasoning } : {}),
      ...(s.enableNaturalLanguageAnswerGeneration !== undefined
        ? { enable_natural_language_answer_generation: s.enableNaturalLanguageAnswerGeneration }
        : {}),
      ...(s.enableContextualChangeAnalysis !== undefined
        ? { enable_contextual_change_analysis: s.enableContextualChangeAnalysis }
        : {}),
    },
  };
  const { status, json } = await transport.requestJson(context, {
    route: "conversation-create",
    body,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  const parsed = parseUpstream(ConversationCreateResponseSchema, json, "conversation-create");
  const conversationId = parsed.conversation_identifier ?? parsed.conversation_id;
  if (conversationId === undefined || !CONVERSATION_ID_PATTERN.test(conversationId)) {
    throw new ThoughtSpotError("UPSTREAM_SCHEMA_UNSUPPORTED", {
      endpoint: "conversation-create",
      status,
      reason: "conversation-id-missing",
    });
  }
  return { conversationId };
}

export interface StreamConversationOptions {
  /** Chartpatch request id and message id carried on every event. */
  requestId: string;
  messageId: string;
  signal?: AbortSignal;
  /** Allocates event sequence numbers. Default: a counter from 0. */
  nextSequence?: () => number;
  idleTimeoutMs?: number;
  maxGenerationMs?: number;
}

export interface SpotterStream extends AsyncIterable<SpotterStreamItem> {
  /** Counts of ignored or unrecognized upstream events. Server-side only. */
  readonly diagnostics: StreamDiagnostics;
}

/**
 * `POST /ai/agent/conversation/{id}/send/stream` (V1 protocol). Never retried: a failed
 * stream is never replayed, because that would submit the question again.
 *
 * Errors before the stream starts (auth, 403, 404, 409 session busy) reject the returned
 * promise, so a gateway can still choose an HTTP status. After that, the iterable never
 * throws: it ends with exactly one terminal event (`complete`, `error`, or `cancelled`).
 */
export async function streamConversation(
  transport: Transport,
  context: AuthContext,
  conversationId: string,
  message: string,
  options: StreamConversationOptions,
): Promise<SpotterStream> {
  if (typeof message !== "string" || message.trim() === "" || message.length > MAX_MESSAGE_LENGTH) {
    throw new ThoughtSpotError(
      "DATA_INVALID",
      { endpoint: "conversation-stream", reason: "message-invalid" },
      { message: `Ask a question of 1 to ${MAX_MESSAGE_LENGTH} characters.` },
    );
  }
  if (
    !IdSchema.safeParse(options.requestId).success ||
    !IdSchema.safeParse(options.messageId).success
  ) {
    throw new ThoughtSpotError(
      "INTERNAL_ERROR",
      { endpoint: "conversation-stream", reason: "request-id-invalid" },
      { message: "A valid request id and message id are required.", retryable: false },
    );
  }
  let counter = 0;
  const mapper = new SpotterV1Mapper({
    requestId: options.requestId,
    messageId: options.messageId,
    conversationId,
    nextSequence: options.nextSequence ?? (() => counter++),
  });

  const response = await transport.openStream(context, {
    route: "conversation-stream",
    conversationId,
    body: { messages: [message] },
    ...(options.signal ? { signal: options.signal } : {}),
  });

  const idleMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const maxMs = options.maxGenerationMs ?? DEFAULT_MAX_GENERATION_MS;
  const maxBytes = transport.maxResponseBytes;
  const external = options.signal;

  async function* run(): AsyncGenerator<SpotterStreamItem> {
    const parser = new SseParser();
    let timedOut = false;
    const timeout = () => {
      timedOut = true;
      response.abort();
    };
    let idle = setTimeout(timeout, idleMs);
    const total = setTimeout(timeout, maxMs);
    const reader = response.body?.getReader();
    let failure: StreamFailure | undefined;
    let bytes = 0;
    try {
      if (!reader) {
        failure = { kind: "network" };
      } else {
        for (;;) {
          let result: ReadableStreamReadResult<Uint8Array>;
          try {
            result = await readChunk(reader, response.signal);
          } catch {
            failure = external?.aborted
              ? { kind: "cancelled" }
              : timedOut
                ? { kind: "timeout" }
                : { kind: "network" };
            break;
          }
          if (result.done) break;
          bytes += result.value.byteLength;
          if (bytes > maxBytes) {
            failure = { kind: "too-large" };
            break;
          }
          clearTimeout(idle);
          idle = setTimeout(timeout, idleMs);
          for (const event of parser.push(result.value)) {
            yield* mapper.payload(event.data);
            if (mapper.terminated) return;
          }
        }
        if (!failure) {
          for (const event of parser.end()) {
            yield* mapper.payload(event.data);
            if (mapper.terminated) return;
          }
        }
      }
      mapper.diagnostics.comments = parser.comments;
      yield* mapper.finish(failure);
    } finally {
      clearTimeout(idle);
      clearTimeout(total);
      mapper.diagnostics.comments = parser.comments;
      // Stop reading upstream when the consumer stops early or a terminal event arrived.
      if (reader) {
        await reader.cancel().catch(() => {});
      }
      response.release();
    }
  }

  const iterable = run();
  return {
    diagnostics: mapper.diagnostics,
    [Symbol.asyncIterator]: () => iterable,
  };
}

/**
 * `POST /ai/agent/conversation/{id}/stop-response` (26.6.0.cl+). A 204 means "stop
 * requested"; keep reading the stream until it ends, then emit `cancelled`. Never retried.
 */
export async function stopGeneration(
  transport: Transport,
  context: AuthContext,
  conversationId: string,
  options: { signal?: AbortSignal } = {},
): Promise<{ status: "stop-requested" }> {
  await transport.request(context, {
    route: "conversation-stop",
    conversationId,
    ...(options.signal ? { signal: options.signal } : {}),
  });
  return { status: "stop-requested" };
}
