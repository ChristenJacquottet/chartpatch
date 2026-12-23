import { ConversationEventSchema, TERMINAL_EVENT_TYPES } from "@chartpatch/agent";
import { describe, expect, it } from "vitest";
import { createThoughtSpotAdapter } from "../src/server/adapter.js";
import type { SpotterStreamItem } from "../src/server/conversations/spotter-v1.js";
import { SessionBusyError, ThoughtSpotError } from "../src/server/errors.js";
import {
  alice,
  empty,
  fakeFetch,
  fixture,
  fixtureText,
  HOST,
  json,
  noSleep,
  type Responder,
  streamOf,
  tokenProvider,
} from "./helpers.js";

const encoder = new TextEncoder();
const DOCS_STREAM = encoder.encode(fixtureText("conversations/docs-example-stream.txt"));
const SYNTHETIC_STREAM = encoder.encode(fixtureText("conversations/v1-two-answers.sse"));
const IDS = { requestId: "req-1", messageId: "msg-1" };

function sse(chunks: (string | Uint8Array)[]): Response {
  return new Response(streamOf(chunks), {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

function setup(responder: Responder, extra: Record<string, unknown> = {}) {
  const { fetch, calls } = fakeFetch(responder);
  const adapter = createThoughtSpotAdapter({
    host: HOST,
    getToken: tokenProvider().getToken,
    fetch,
    sleep: noSleep,
    ...extra,
  });
  return { adapter, calls };
}

async function run(
  chunks: (string | Uint8Array)[],
  options: Record<string, unknown> = {},
): Promise<{ items: SpotterStreamItem[]; diagnostics: Record<string, unknown> }> {
  const { adapter } = setup(() => sse(chunks));
  const stream = await adapter.streamConversation(alice, "conv_1", "Sales 2025 vs 2024", {
    ...IDS,
    ...options,
  });
  const items: SpotterStreamItem[] = [];
  for await (const item of stream) items.push(item);
  assertOneTerminalLast(items);
  return { items, diagnostics: { ...stream.diagnostics } };
}

function assertOneTerminalLast(items: SpotterStreamItem[]) {
  const events = items.flatMap((i) => (i.kind === "event" ? [i.event] : []));
  const terminals = events.filter((e) => TERMINAL_EVENT_TYPES.has(e.type));
  expect(terminals).toHaveLength(1);
  expect(items.at(-1)).toMatchObject({ kind: "event", event: terminals[0] });
  events.forEach((e, i) => {
    expect(ConversationEventSchema.safeParse(e).success).toBe(true);
    if (i > 0) expect(e.sequence).toBeGreaterThan(events[i - 1]!.sequence);
  });
}

/** A compact, comparable view of the items. */
function summary(items: SpotterStreamItem[]): unknown[] {
  return items.map((i) => {
    if (i.kind === "answer-ref") return ["answer-ref", i.ref.sessionId, i.ref.generationNumber];
    if (i.kind === "answer-unresolvable") return ["answer-unresolvable", i.reason];
    const e = i.event;
    switch (e.type) {
      case "status":
        return ["status", e.status];
      case "text-delta":
        return ["text", e.text];
      case "error":
        return ["error", e.code];
      case "cancelled":
        return ["cancelled", e.reason];
      default:
        return [e.type];
    }
  });
}

function splitAt(bytes: Uint8Array, cut: number): Uint8Array[] {
  return [bytes.slice(0, cut), bytes.slice(cut)];
}

const line = (events: unknown) => `data: ${JSON.stringify(events)}\n\n`;
const FINAL = line([{ type: "notification", code: "FINAL_RESPONSE_NOTIFICATION" }]);
const answer = (session: string, gen?: number, extra: Record<string, unknown> = {}) =>
  line([
    {
      id: `a-${session}-${gen}`,
      type: "answer",
      title: "Revenue by region",
      metadata: { session_id: session, ...(gen !== undefined ? { gen_no: gen } : {}), ...extra },
    },
  ]);

describe("V1 stream: docs example (quoted from the public docs)", () => {
  const expected = [["status", "querying"], ["complete"]];

  it("maps the example to a status and a completion; the pre-final answer is not final", async () => {
    const { items, diagnostics } = await run([DOCS_STREAM]);
    expect(summary(items)).toEqual(expected);
    expect(diagnostics).toMatchObject({ nonFinalAnswers: 1, thinkingEvents: 2, unknownEvents: 0 });
  });

  it("reconstructs the same result when split at every byte boundary", async () => {
    for (let cut = 1; cut < DOCS_STREAM.length; cut++) {
      const { items } = await run(splitAt(DOCS_STREAM, cut));
      expect(summary(items)).toEqual(expected);
    }
  });

  it("reconstructs the same result one byte at a time, and with blank-line separators", async () => {
    const bytes = [...DOCS_STREAM].map((b) => Uint8Array.of(b));
    expect(summary((await run(bytes)).items)).toEqual(expected);
    const separated = fixtureText("conversations/docs-example-stream.txt").replaceAll("\n", "\n\n");
    expect(summary((await run([separated])).items)).toEqual(expected);
  });

  it("a final answer without gen_no is unresolvable, never guessed", async () => {
    const reordered = `${FINAL}${answer("431adcf9-1328-4d8c-81a1-0faa7fa37ba6")}`;
    const { items } = await run([reordered]);
    expect(summary(items)).toEqual([
      ["status", "querying"],
      ["answer-unresolvable", "missing-generation-number"],
      ["complete"],
    ]);
  });
});

describe("V1 stream: synthetic two-answer stream", () => {
  const expected = [
    ["status", "querying"],
    ["text", "Revenue in Montréal "],
    ["text", "rose 12 % — €."],
    ["answer-ref", "00000000-0000-4000-8000-0000000000a2", 3],
    ["answer-ref", "00000000-0000-4000-8000-0000000000a2", 4],
    ["complete"],
  ];

  it("excludes thinking and hidden output, appends same-id chunks, dedupes answers, keeps order", async () => {
    const { items, diagnostics } = await run([SYNTHETIC_STREAM]);
    expect(summary(items)).toEqual(expected);
    expect(diagnostics).toMatchObject({
      thinkingEvents: 3,
      hiddenAnswers: 1,
      duplicateAnswers: 1,
      unknownEvents: 1,
      unknownKinds: ["future_kind"],
      comments: 1,
    });
    const ref = items.find((i) => i.kind === "answer-ref");
    expect(ref).toMatchObject({
      ref: {
        conversationId: "conv_1",
        title: "Revenue by region",
        sageQuery: "[revenue] [region]",
      },
    });
    const visible = JSON.stringify(items);
    expect(visible).not.toContain("internal reasoning");
    expect(visible).not.toContain("Hidden");
    expect(visible).not.toContain("Draft");
  });

  it("reconstructs the same result when split at every byte boundary (UTF-8 and CRLF)", async () => {
    for (let cut = 1; cut < SYNTHETIC_STREAM.length; cut++) {
      const { items } = await run(splitAt(SYNTHETIC_STREAM, cut));
      expect(summary(items)).toEqual(expected);
    }
  });

  it("uses the caller's sequence allocator", async () => {
    let n = 100;
    const { items } = await run([SYNTHETIC_STREAM], { nextSequence: () => n++ });
    const first = items.find((i) => i.kind === "event");
    expect(first).toMatchObject({
      event: { sequence: 100, requestId: "req-1", messageId: "msg-1" },
    });
  });
});

describe("V1 stream: text", () => {
  it("appends chunks that share an id without deduplicating them", async () => {
    const chunk = (content: string) =>
      line([{ id: "same", type: "text-chunk", metadata: { format: "markdown" }, content }]);
    const { items } = await run([chunk("Sales "), chunk("Sales "), chunk("grew."), FINAL]);
    const text = items.flatMap((i) =>
      i.kind === "event" && i.event.type === "text-delta" ? [i.event.text] : [],
    );
    expect(text.join("")).toBe("Sales Sales grew.");
  });

  it("does not repeat a complete text block that recaps the same-id chunks", async () => {
    const { items } = await run([
      line([{ id: "t", type: "text-chunk", content: "Hello " }]),
      line([{ id: "t", type: "text-chunk", content: "world" }]),
      line([{ id: "t", type: "text", content: "Hello world" }]),
      line([{ id: "u", type: "text", content: "Second block" }]),
      FINAL,
    ]);
    expect(summary(items).filter((s) => (s as string[])[0] === "text")).toEqual([
      ["text", "Hello "],
      ["text", "world"],
      ["text", "Second block"],
    ]);
  });

  it("accepts a single JSON object per data line", async () => {
    const { items } = await run([
      `data: ${JSON.stringify({ id: "x", type: "text", content: "Hi" })}\n\n`,
      FINAL,
    ]);
    expect(summary(items)).toContainEqual(["text", "Hi"]);
  });
});

describe("V1 stream: terminal rule (inferred)", () => {
  it("a clean end after FINAL_RESPONSE_NOTIFICATION with no error is complete", async () => {
    expect(summary((await run([answer("s", 1), FINAL])).items).at(-1)).toEqual(["complete"]);
  });

  it("a clean end without FINAL_RESPONSE_NOTIFICATION is STREAM_INTERRUPTED", async () => {
    const { items } = await run([
      line([{ type: "ack" }]),
      line([{ type: "text", content: "Partial" }]),
    ]);
    expect(summary(items)).toEqual([
      ["status", "querying"],
      ["text", "Partial"],
      ["error", "STREAM_INTERRUPTED"],
    ]);
  });

  it("a disconnect is STREAM_INTERRUPTED even after FINAL_RESPONSE_NOTIFICATION", async () => {
    const { adapter } = setup(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode(FINAL));
              controller.error(new Error("socket reset"));
            },
          }),
          { status: 200 },
        ),
    );
    const items: SpotterStreamItem[] = [];
    for await (const i of await adapter.streamConversation(alice, "conv_1", "q", IDS))
      items.push(i);
    assertOneTerminalLast(items);
    expect(summary(items).at(-1)).toEqual(["error", "STREAM_INTERRUPTED"]);
  });

  it("an interrupt notification ends as cancelled after the stream closes", async () => {
    const { items } = await run([
      line([{ type: "text", content: "Partial" }]),
      line([{ type: "notification", code: "agent-interrupt", message: "Generation stopped" }]),
      FINAL,
    ]);
    expect(summary(items).at(-1)).toEqual(["cancelled", "request"]);
  });

  it("an event type ending in -interrupt also ends as cancelled", async () => {
    const { items } = await run([line([{ type: "agent-interrupt" }])]);
    expect(summary(items).at(-1)).toEqual(["cancelled", "request"]);
  });

  it("an error event ends the stream with a typed error and stops reading", async () => {
    const { items } = await run([
      line([{ type: "error", code: "RATE_LIMIT_EXCEEDED", message: "x", display_message: "y" }]),
      FINAL,
      answer("s", 1),
    ]);
    expect(summary(items)).toEqual([
      ["status", "querying"],
      ["error", "UPSTREAM_RATE_LIMITED"],
    ]);
    expect(JSON.stringify(items)).not.toContain("display_message");
  });

  it("approval_required is unsupported and never auto-approved", async () => {
    const { items } = await run([
      line([
        {
          type: "notification",
          code: "approval_required",
          metadata: { request_id: "r1", integration_name: "External", tool_name: "send_email" },
        },
      ]),
      FINAL,
    ]);
    expect(summary(items)).toEqual([
      ["status", "querying"],
      ["error", "CAPABILITY_UNAVAILABLE"],
    ]);
    expect(JSON.stringify(items)).not.toContain("send_email");
  });

  it("an unparseable payload is UPSTREAM_SCHEMA_UNSUPPORTED", async () => {
    const { items } = await run(["data: {not json\n\n", FINAL]);
    expect(summary(items)).toEqual([["error", "UPSTREAM_SCHEMA_UNSUPPORTED"]]);
  });

  it("an idle stream times out with UPSTREAM_TIMEOUT", async () => {
    const { adapter } = setup(
      () => new Response(new ReadableStream({ start() {} }), { status: 200 }),
    );
    const stream = await adapter.streamConversation(alice, "conv_1", "q", {
      ...IDS,
      idleTimeoutMs: 20,
    });
    const items: SpotterStreamItem[] = [];
    for await (const i of stream) items.push(i);
    expect(summary(items)).toEqual([["error", "UPSTREAM_TIMEOUT"]]);
  });

  it("a caller abort mid-stream ends as cancelled by the user", async () => {
    const controller = new AbortController();
    let cancelled = false;
    const { adapter } = setup(
      () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(encoder.encode(line([{ type: "ack" }])));
            },
            cancel() {
              cancelled = true;
            },
          }),
          { status: 200 },
        ),
    );
    const stream = await adapter.streamConversation(alice, "conv_1", "q", {
      ...IDS,
      signal: controller.signal,
    });
    const items: SpotterStreamItem[] = [];
    for await (const i of stream) {
      items.push(i);
      controller.abort();
    }
    assertOneTerminalLast(items);
    expect(summary(items).at(-1)).toEqual(["cancelled", "user"]);
    expect(cancelled).toBe(true);
  });

  it("a stream over the byte limit ends with RESULT_TOO_LARGE", async () => {
    const big = line([{ type: "text", content: "x".repeat(4000) }]);
    const { adapter } = setup(() => sse([big, big]), { maxResponseBytes: 5000 });
    const items: SpotterStreamItem[] = [];
    for await (const i of await adapter.streamConversation(alice, "conv_1", "q", IDS))
      items.push(i);
    expect(summary(items).at(-1)).toEqual(["error", "RESULT_TOO_LARGE"]);
  });

  it("stopping iteration early cancels the upstream body", async () => {
    let cancelled = false;
    const { adapter } = setup(
      () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(encoder.encode(line([{ type: "ack" }])));
            },
            cancel() {
              cancelled = true;
            },
          }),
          { status: 200 },
        ),
    );
    for await (const _ of await adapter.streamConversation(alice, "conv_1", "q", IDS)) break;
    expect(cancelled).toBe(true);
  });
});

describe("conversation requests", () => {
  it("startConversation sends a DATA_SOURCE context with enable_save_chat false", async () => {
    const { adapter, calls } = setup(() =>
      json({
        conversation_id: "wwHQ5j8O8dQC",
        conversation_identifier: "wwHQ5j8O8dQC",
        analyst_id: null,
      }),
    );
    const { conversationId } = await adapter.startConversation(alice, {
      dataSourceIds: ["model-guid"],
    });
    expect(conversationId).toBe("wwHQ5j8O8dQC");
    expect(calls[0]!.url).toBe(`${HOST}/api/rest/2.0/ai/agent/conversation/create`);
    expect(calls[0]!.body).toEqual({
      metadata_context: {
        type: "DATA_SOURCE",
        data_source_context: { data_source_identifier: "model-guid" },
      },
      conversation_settings: { enable_save_chat: false },
    });
  });

  it("startConversation supports several sources and the deprecated id field", async () => {
    const { adapter, calls } = setup(() => json({ conversation_id: "abc_DEF-1" }));
    const { conversationId } = await adapter.startConversation(alice, {
      dataSourceIds: ["a", "b"],
      settings: { enableReasoning: false },
    });
    expect(conversationId).toBe("abc_DEF-1");
    expect(calls[0]!.body).toMatchObject({
      metadata_context: { data_source_context: { data_source_identifiers: ["a", "b"] } },
      conversation_settings: { enable_save_chat: false, enable_reasoning: false },
    });
  });

  it("startConversation rejects a response without an id and is never retried", async () => {
    const missing = setup(() => json({ analyst_id: null }));
    await expect(
      missing.adapter.startConversation(alice, { dataSourceIds: ["a"] }),
    ).rejects.toMatchObject({
      code: "UPSTREAM_SCHEMA_UNSUPPORTED",
    });
    const limited = setup(() => json({}, 429, { "retry-after": "0" }));
    await expect(
      limited.adapter.startConversation(alice, { dataSourceIds: ["a"] }),
    ).rejects.toMatchObject({
      code: "UPSTREAM_RATE_LIMITED",
    });
    expect(limited.calls).toHaveLength(1);
  });

  it("streamConversation posts the message to the fixed send/stream route", async () => {
    const { adapter, calls } = setup(() => sse([FINAL]));
    const stream = await adapter.streamConversation(
      alice,
      "h2I_pTGaRQof",
      "Net sales of Jackets",
      IDS,
    );
    for await (const _ of stream) {
      // drain
    }
    expect(calls[0]!.url).toBe(
      `${HOST}/api/rest/2.0/ai/agent/conversation/h2I_pTGaRQof/send/stream`,
    );
    expect(calls[0]!.body).toEqual({ messages: ["Net sales of Jackets"] });
  });

  it("a 409 is a typed session-busy error, not retried", async () => {
    const { adapter, calls } = setup(() => json({}, 409));
    const error = await adapter.streamConversation(alice, "conv_1", "q", IDS).catch((e) => e);
    expect(error).toBeInstanceOf(SessionBusyError);
    expect(calls).toHaveLength(1);
  });

  it("rejects an empty question before any request", async () => {
    const { adapter, calls } = setup(() => sse([FINAL]));
    await expect(adapter.streamConversation(alice, "conv_1", "  ", IDS)).rejects.toBeInstanceOf(
      ThoughtSpotError,
    );
    expect(calls).toHaveLength(0);
  });

  it("stopGeneration treats 204 as stop requested", async () => {
    const { adapter, calls } = setup(() => empty(204));
    expect(await adapter.stopGeneration(alice, "conv_1")).toEqual({ status: "stop-requested" });
    expect(calls[0]!.url).toBe(`${HOST}/api/rest/2.0/ai/agent/conversation/conv_1/stop-response`);
    expect(calls[0]!.body).toBeUndefined();
  });

  it("stopGeneration maps the documented not-found body", async () => {
    const { adapter } = setup(() => json(fixture("errors/stop-conversation-not-found.json"), 404));
    await expect(adapter.stopGeneration(alice, "conv_1")).rejects.toMatchObject({
      code: "RESOURCE_NOT_FOUND",
      diagnostics: { upstreamCode: "CONVERSATION_NOT_FOUND" },
    });
  });

  it("maps the documented session-expired body", async () => {
    const { adapter } = setup(() => json(fixture("errors/send-session-expired.json"), 400));
    await expect(adapter.streamConversation(alice, "conv_1", "q", IDS)).rejects.toMatchObject({
      code: "RESOURCE_NOT_FOUND",
    });
  });
});
