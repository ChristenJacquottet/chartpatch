import type { ConversationEvent } from "@chartpatch/agent";
import type { ChatSendInput, ChatTransport } from "./transport.js";

type Payload<T> = T extends unknown
  ? Omit<T, "schemaVersion" | "requestId" | "messageId" | "sequence">
  : never;

/** A conversation event without the envelope fields; the scripted transport fills them in. */
export type ScriptedEventPayload = Payload<ConversationEvent>;

export interface ScriptedStep {
  event: ScriptedEventPayload;
  /** Wait before this event, in milliseconds. Defaults to the transport's `delayMs`. */
  delayMs?: number;
}

export interface ScriptedTurn {
  /** Which user text this turn answers: exact text (case-insensitive), a pattern, or a test. */
  match: string | RegExp | ((text: string) => boolean);
  /**
   * The events to replay. Leave out a terminal event to simulate a dropped connection: the
   * stream then ends without `complete`, `error`, or `cancelled`.
   */
  steps: readonly ScriptedStep[];
}

export interface ScriptedTransportOptions {
  turns: readonly ScriptedTurn[];
  /** Steps for text that matches no turn. Defaults to a short "not in this demo" answer. */
  fallback?: readonly ScriptedStep[];
  /** Default delay between events. */
  delayMs?: number;
}

/**
 * A deterministic fixture transport for demos and tests. It replays scripted events with
 * small delays, stops promptly when the signal aborts, and never touches the network.
 */
export function createScriptedTransport(options: ScriptedTransportOptions): ChatTransport & {
  /** Requests that `stop` was called for, in order. */
  readonly stopped: readonly string[];
} {
  const delay = options.delayMs ?? 250;
  const stopped: string[] = [];
  let conversations = 0;
  const fallback: readonly ScriptedStep[] = options.fallback ?? [
    { event: { type: "status", status: "querying" } },
    {
      event: {
        type: "text-delta",
        text: "This scripted demo only answers its starter prompts. Try one of those.",
      },
    },
    { event: { type: "complete" } },
  ];

  return {
    stopped,
    async *send(input: ChatSendInput, signal: AbortSignal) {
      if (!input.conversationId) input.onConversationId?.(`scripted-${++conversations}`);
      const turn = options.turns.find((t) => matches(t.match, input.text));
      const steps = turn ? turn.steps : fallback;
      let sequence = 0;
      for (const step of steps) {
        await sleep(step.delayMs ?? delay, signal);
        if (signal.aborted) return;
        yield {
          ...step.event,
          schemaVersion: "1",
          requestId: input.requestId,
          messageId: `message-${input.requestId}`,
          sequence: sequence++,
        } as ConversationEvent;
      }
    },
    async stop(_conversationId: string, requestId: string) {
      stopped.push(requestId);
    },
  };
}

function matches(match: ScriptedTurn["match"], text: string): boolean {
  const normalized = text.trim();
  if (typeof match === "string") return match.trim().toLowerCase() === normalized.toLowerCase();
  if (match instanceof RegExp) return match.test(normalized);
  return match(normalized);
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted || ms <= 0) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
  });
}
