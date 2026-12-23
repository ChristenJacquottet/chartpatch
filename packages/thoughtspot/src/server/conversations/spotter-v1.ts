import {
  type ConversationEvent,
  MESSAGE_MAX_LENGTH,
  TEXT_DELTA_MAX_LENGTH,
} from "@chartpatch/agent";
import { type ErrorCode, errorShape } from "@chartpatch/core";
import type { AnswerRef } from "../../types.js";
import {
  V1AnswerSchema,
  V1ErrorSchema,
  V1EventSchema,
  V1NotificationSchema,
  V1TextSchema,
} from "../upstream-schemas/conversation.js";

/*
 * Spotter stream protocol V1 (SPEC.md §14.4): each `data:` payload is a JSON array of event
 * objects. The docs also show single objects, so both are accepted. This parser handles V1
 * only; a V2 parser must be a separate module behind the same output contract.
 *
 * TERMINAL RULE (INFERRED, not documented): V1 has no end event. A clean end of stream after
 * `FINAL_RESPONSE_NOTIFICATION` with no `error` event is `complete`. An end of stream without
 * it is `STREAM_INTERRUPTED`. Exactly one terminal event is produced per request. Pin this
 * rule with captured fixtures before the live gate.
 */

/** Internal item for the gateway: a final, visible answer to resolve through the CSV export. */
export interface AnswerRefItem {
  kind: "answer-ref";
  ref: AnswerRef;
}

/** A final answer that cannot be resolved. The gateway shows it as unsupported; never guess. */
export interface AnswerUnresolvableItem {
  kind: "answer-unresolvable";
  reason: "missing-session" | "missing-generation-number";
  /** Untrusted display text. */
  title?: string;
}

export interface EventItem {
  kind: "event";
  event: ConversationEvent;
}

export type SpotterStreamItem = EventItem | AnswerRefItem | AnswerUnresolvableItem;

export interface StreamDiagnostics {
  /** Upstream events of kinds this parser does not handle, ignored. */
  unknownEvents: number;
  /** Upstream kinds seen in `unknownEvents` (names matching a safe pattern; others "other"). */
  unknownKinds: string[];
  /** Known event kinds whose fields did not match the documented shape, ignored. */
  malformedEvents: number;
  thinkingEvents: number;
  hiddenAnswers: number;
  /** Answers before FINAL_RESPONSE_NOTIFICATION: not final, not shown. */
  nonFinalAnswers: number;
  duplicateAnswers: number;
  comments: number;
}

export interface MapperOptions {
  requestId: string;
  messageId: string;
  conversationId: string;
  nextSequence: () => number;
}

export type StreamFailure =
  | { kind: "cancelled" }
  | { kind: "timeout" }
  | { kind: "too-large" }
  | { kind: "network" };

const SAFE_KIND = /^[A-Za-z0-9_-]{1,40}$/;

/** Maps parsed V1 payloads to Chartpatch items. Holds the per-request terminal state. */
export class SpotterV1Mapper {
  readonly diagnostics: StreamDiagnostics = {
    unknownEvents: 0,
    unknownKinds: [],
    malformedEvents: 0,
    thinkingEvents: 0,
    hiddenAnswers: 0,
    nonFinalAnswers: 0,
    duplicateAnswers: 0,
    comments: 0,
  };
  readonly #options: MapperOptions;
  #finalSeen = false;
  #interrupted = false;
  #terminated = false;
  #status: string | undefined;
  readonly #answers = new Set<string>();
  /** Visible text appended per upstream item id, to recognize a `text` recap of chunks. */
  readonly #textById = new Map<string, string>();

  constructor(options: MapperOptions) {
    this.#options = options;
  }

  /** True once a terminal event has been produced; stop reading. */
  get terminated(): boolean {
    return this.#terminated;
  }

  /** Map one SSE `data` payload. */
  payload(data: string): SpotterStreamItem[] {
    if (this.#terminated) return [];
    const values = parsePayload(data);
    if (values === undefined) {
      return this.#terminal(this.#error("UPSTREAM_SCHEMA_UNSUPPORTED"));
    }
    const out: SpotterStreamItem[] = [];
    for (const value of values) {
      out.push(...this.#event(value));
      if (this.#terminated) break;
    }
    return out;
  }

  /** End of input: produce the single terminal event. */
  finish(failure?: StreamFailure): SpotterStreamItem[] {
    if (this.#terminated) return [];
    if (this.#interrupted) return this.#terminal(this.#cancelled("request"));
    switch (failure?.kind) {
      case "cancelled":
        return this.#terminal(this.#cancelled("user"));
      case "timeout":
        return this.#terminal(this.#error("UPSTREAM_TIMEOUT"));
      case "too-large":
        return this.#terminal(this.#error("RESULT_TOO_LARGE"));
      case "network":
        return this.#terminal(this.#error("STREAM_INTERRUPTED"));
    }
    if (this.#finalSeen) return this.#terminal(this.#make({ type: "complete" }));
    return this.#terminal(this.#error("STREAM_INTERRUPTED"));
  }

  #event(value: unknown): SpotterStreamItem[] {
    const base = V1EventSchema.safeParse(value);
    if (!base.success) {
      this.diagnostics.malformedEvents++;
      return [];
    }
    const type = base.data.type;
    const out: SpotterStreamItem[] = [...this.#statusOnce("querying")];

    if (type.endsWith("-interrupt")) {
      this.#interrupted = true;
      return out;
    }
    switch (type) {
      case "ack":
      case "conv_title":
        return out;
      case "notification": {
        const n = V1NotificationSchema.safeParse(value);
        if (!n.success) {
          this.diagnostics.malformedEvents++;
          return out;
        }
        const code = n.data.code ?? "";
        if (code === "agent-interrupt" || code.endsWith("-interrupt")) {
          this.#interrupted = true;
        } else if (code === "approval_required") {
          // Never auto-approve an external tool (SPEC.md §14.4).
          out.push(
            ...this.#terminal(
              this.#error("CAPABILITY_UNAVAILABLE", {
                message:
                  "The answer needs approval to use an external tool, which Chartpatch does not support.",
                retryable: false,
              }),
            ),
          );
        } else if (code === "FINAL_RESPONSE_NOTIFICATION") {
          this.#finalSeen = true;
        } else if (n.data.metadata?.type === "thinking") {
          this.diagnostics.thinkingEvents++;
        }
        return out;
      }
      case "text-chunk":
      case "text":
        return [...out, ...this.#text(value)];
      case "answer":
        return [...out, ...this.#answer(value)];
      case "error": {
        const e = V1ErrorSchema.safeParse(value);
        const code = e.success ? e.data.code : undefined;
        out.push(...this.#terminal(this.#upstreamError(code)));
        return out;
      }
      default:
        this.diagnostics.unknownEvents++;
        {
          const kind = SAFE_KIND.test(type) ? type : "other";
          if (
            !this.diagnostics.unknownKinds.includes(kind) &&
            this.diagnostics.unknownKinds.length < 20
          ) {
            this.diagnostics.unknownKinds.push(kind);
          }
        }
        return out;
    }
  }

  #text(value: unknown): SpotterStreamItem[] {
    const t = V1TextSchema.safeParse(value);
    if (!t.success) {
      this.diagnostics.malformedEvents++;
      return [];
    }
    if (t.data.metadata?.type === "thinking") {
      this.diagnostics.thinkingEvents++;
      return [];
    }
    const { content, id } = t.data;
    if (content === "") return [];
    if (t.data.type === "text" && id !== undefined && this.#textById.get(id) === content) {
      // A complete block that repeats chunks already streamed under the same id.
      return [];
    }
    if (id !== undefined) {
      // Chunks with the same id are parts of one item: append, never dedupe by id.
      this.#textById.set(
        id,
        t.data.type === "text" ? content : (this.#textById.get(id) ?? "") + content,
      );
    }
    const out: SpotterStreamItem[] = [];
    for (let i = 0; i < content.length; i += TEXT_DELTA_MAX_LENGTH) {
      out.push(
        this.#make({ type: "text-delta", text: content.slice(i, i + TEXT_DELTA_MAX_LENGTH) }),
      );
    }
    return out;
  }

  #answer(value: unknown): SpotterStreamItem[] {
    const a = V1AnswerSchema.safeParse(value);
    if (!a.success) {
      this.diagnostics.malformedEvents++;
      return [];
    }
    const meta = a.data.metadata;
    if (meta?.type === "thinking") {
      this.diagnostics.thinkingEvents++;
      return [];
    }
    if (meta?.is_hidden === true) {
      this.diagnostics.hiddenAnswers++;
      return [];
    }
    if (!this.#finalSeen) {
      this.diagnostics.nonFinalAnswers++;
      return [];
    }
    const title = clipText(a.data.title ?? meta?.title);
    const sessionId = meta?.session_id;
    if (typeof sessionId !== "string" || sessionId === "" || sessionId.length > 256) {
      return [{ kind: "answer-unresolvable", reason: "missing-session", ...withTitle(title) }];
    }
    const gen = meta?.gen_no;
    if (typeof gen !== "number" || !Number.isSafeInteger(gen) || gen < 0) {
      return [
        { kind: "answer-unresolvable", reason: "missing-generation-number", ...withTitle(title) },
      ];
    }
    const key = `${sessionId}\u0000${gen}`;
    if (this.#answers.has(key)) {
      this.diagnostics.duplicateAnswers++;
      return [];
    }
    this.#answers.add(key);
    const sageQuery = clipText(meta?.sage_query);
    return [
      {
        kind: "answer-ref",
        ref: {
          conversationId: this.#options.conversationId,
          sessionId,
          generationNumber: gen,
          ...withTitle(title),
          ...(sageQuery !== undefined ? { sageQuery } : {}),
        },
      },
    ];
  }

  #statusOnce(status: "querying"): SpotterStreamItem[] {
    if (this.#status === status) return [];
    this.#status = status;
    return [this.#make({ type: "status", status })];
  }

  #upstreamError(code: string | undefined): EventItem {
    if (code === "RATE_LIMIT_EXCEEDED") return this.#error("UPSTREAM_RATE_LIMITED");
    if (code === "SESSION_EXPIRED" || code === "CONVERSATION_NOT_FOUND") {
      return this.#error("RESOURCE_NOT_FOUND", {
        message: "The conversation has expired. Start a new conversation.",
      });
    }
    return this.#error("INTERNAL_ERROR", {
      message: "The data source could not answer this question.",
      retryable: true,
    });
  }

  #error(code: ErrorCode, overrides: { message?: string; retryable?: boolean } = {}): EventItem {
    const shape = errorShape(code, overrides);
    return this.#make({
      type: "error",
      code: shape.code,
      message: shape.message.slice(0, MESSAGE_MAX_LENGTH),
      retryable: shape.retryable,
    });
  }

  #cancelled(reason: "user" | "request"): EventItem {
    return this.#make({ type: "cancelled", reason });
  }

  #terminal(item: EventItem): SpotterStreamItem[] {
    if (this.#terminated) return [];
    this.#terminated = true;
    return [item];
  }

  #make(payload: DistributiveOmit<ConversationEvent, CommonKeys>): EventItem {
    return {
      kind: "event",
      event: {
        schemaVersion: "1",
        requestId: this.#options.requestId,
        messageId: this.#options.messageId,
        sequence: this.#options.nextSequence(),
        ...payload,
      } as ConversationEvent,
    };
  }
}

type CommonKeys = "schemaVersion" | "requestId" | "messageId" | "sequence";
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * A payload is a JSON array of events or a single event object (the docs show both). If the
 * whole payload is not JSON, each line is tried on its own, because several `data:` lines
 * without a blank line between them arrive joined by "\n". Returns undefined if unparseable.
 */
export function parsePayload(data: string): unknown[] | undefined {
  const whole = tryJson(data);
  if (whole !== INVALID) return flatten(whole);
  const values: unknown[] = [];
  for (const line of data.split("\n")) {
    if (line.trim() === "") continue;
    const value = tryJson(line);
    if (value === INVALID) return undefined;
    const flat = flatten(value);
    if (flat === undefined) return undefined;
    values.push(...flat);
  }
  return values.length > 0 ? values : undefined;
}

const INVALID: unique symbol = Symbol("invalid");

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return INVALID;
  }
}

function flatten(value: unknown): unknown[] | undefined {
  if (Array.isArray(value)) return value;
  if (typeof value === "object" && value !== null) return [value];
  return undefined;
}

function clipText(text: string | undefined): string | undefined {
  if (typeof text !== "string" || text === "") return undefined;
  return text.length > 500 ? `${text.slice(0, 499)}…` : text;
}

function withTitle(title: string | undefined): { title?: string } {
  return title !== undefined ? { title } : {};
}
