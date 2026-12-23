import { type ConversationEvent, ConversationEventSchema } from "@chartpatch/agent";
import { ChartpatchError } from "@chartpatch/core";
import { readSse } from "./sse.js";

export interface ChatSendInput {
  /** Omit to start a new conversation; the transport reports the id it created. */
  conversationId?: string | undefined;
  text: string;
  requestId: string;
  /** Called once when the transport creates a conversation, so later sends can reuse it. */
  onConversationId?: ((conversationId: string) => void) | undefined;
}

/**
 * Moves one user message to an analytics backend and yields Chartpatch conversation events.
 * Implementations never retry a POST on their own (SPEC.md §15.3).
 */
export interface ChatTransport {
  send(input: ChatSendInput, signal: AbortSignal): AsyncIterable<ConversationEvent>;
  /** Ask the backend to stop a running request. */
  stop?(conversationId: string, requestId: string): Promise<void>;
}

export interface HttpTransportOptions {
  /** Base path of your authorized server routes. Same-origin by default. */
  baseUrl?: string;
  /** Override `fetch`, for example in tests. */
  fetch?: typeof fetch;
  /** Extra headers, for example a CSRF token. Never put secrets here. */
  headers?: Record<string, string>;
}

/**
 * Same-origin HTTP transport:
 * - `POST {baseUrl}/conversations` → `{ conversationId }` (only when none is known yet)
 * - `POST {baseUrl}/conversations/:id/messages` `{ text, requestId }` → `text/event-stream` whose
 *   `data:` lines are JSON ConversationEvents
 * - `POST {baseUrl}/conversations/:id/stop` `{ requestId }`
 *
 * Invalid events are dropped. A non-2xx response throws a `ChartpatchError` with a safe code.
 */
export function createHttpTransport(options: HttpTransportOptions = {}): ChatTransport {
  const base = (options.baseUrl ?? "/api/chartpatch").replace(/\/+$/, "");
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const headers = { "content-type": "application/json", ...(options.headers ?? {}) };

  const post = async (path: string, body: unknown, signal?: AbortSignal) => {
    const response = await doFetch(`${base}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      credentials: "same-origin",
      ...(signal ? { signal } : {}),
    });
    if (!response.ok) throw new ChartpatchError(codeForStatus(response.status));
    return response;
  };

  return {
    async *send(input, signal) {
      let conversationId = input.conversationId;
      if (!conversationId) {
        const created = (await (await post("/conversations", {}, signal)).json()) as {
          conversationId?: unknown;
        };
        if (typeof created.conversationId !== "string" || created.conversationId === "") {
          throw new ChartpatchError("UPSTREAM_SCHEMA_UNSUPPORTED");
        }
        conversationId = created.conversationId;
        input.onConversationId?.(conversationId);
      }
      const response = await post(
        `/conversations/${encodeURIComponent(conversationId)}/messages`,
        { text: input.text, requestId: input.requestId },
        signal,
      );
      if (!response.body) throw new ChartpatchError("STREAM_INTERRUPTED");
      for await (const message of readSse(response.body, signal)) {
        const event = parseEvent(message.data);
        if (event) yield event;
      }
    },
    async stop(conversationId, requestId) {
      await post(`/conversations/${encodeURIComponent(conversationId)}/stop`, { requestId });
    },
  };
}

/** Parse one SSE `data` payload as a ConversationEvent; anything else is dropped. */
export function parseEvent(data: string): ConversationEvent | undefined {
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return undefined;
  }
  const parsed = ConversationEventSchema.safeParse(json);
  return parsed.success ? parsed.data : undefined;
}

function codeForStatus(status: number) {
  if (status === 401) return "AUTH_REQUIRED" as const;
  if (status === 403) return "ACCESS_DENIED" as const;
  if (status === 404) return "RESOURCE_NOT_FOUND" as const;
  if (status === 429) return "UPSTREAM_RATE_LIMITED" as const;
  if (status === 504) return "UPSTREAM_TIMEOUT" as const;
  return "INTERNAL_ERROR" as const;
}
