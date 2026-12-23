import { ChartpatchError } from "@chartpatch/core";
import { describe, expect, it, vi } from "vitest";
import { createScriptedTransport } from "../src/scripted-transport.js";
import { createHttpTransport, parseEvent } from "../src/transport.js";
import { chartResult, ev } from "./helpers.js";

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        for (const chunk of chunks) c.enqueue(encoder.encode(chunk));
        c.close();
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  );
}

async function drain<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

describe("createHttpTransport", () => {
  it("creates a conversation, posts the message, and yields valid events", async () => {
    const body = [
      ev("r1", 0, { type: "status", status: "querying" }),
      ev("r1", 1, { type: "text-delta", text: "Hi" }),
      ev("r1", 2, { type: "complete" }),
    ]
      .map((e) => `data: ${JSON.stringify(e)}\n\n`)
      .join("");
    // Split mid-line to exercise the incremental parser, and add junk the parser must drop.
    const chunks = [body.slice(0, 37), `${body.slice(37)}data: not json\n\ndata: {"type":"x"}\n\n`];
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      url.endsWith("/conversations")
        ? Response.json({ conversationId: "c 1" })
        : sseResponse(chunks),
    );
    const transport = createHttpTransport({ baseUrl: "/api/x/", fetch: fetchMock as typeof fetch });
    const onConversationId = vi.fn();
    const events = await drain(
      transport.send(
        { text: "Hello", requestId: "r1", onConversationId },
        new AbortController().signal,
      ),
    );
    expect(events.map((e) => e.type)).toEqual(["status", "text-delta", "complete"]);
    expect(onConversationId).toHaveBeenCalledWith("c 1");
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      "/api/x/conversations",
      "/api/x/conversations/c%201/messages",
    ]);
    const init = fetchMock.mock.calls[1]?.[1];
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ text: "Hello", requestId: "r1" });
  });

  it("reuses a known conversation id and posts stop", async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      url.endsWith("/stop") ? new Response(null, { status: 204 }) : sseResponse([]),
    );
    const transport = createHttpTransport({ fetch: fetchMock as typeof fetch });
    await drain(
      transport.send(
        { conversationId: "c1", text: "x", requestId: "r2" },
        new AbortController().signal,
      ),
    );
    await transport.stop?.("c1", "r2");
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      "/api/chartpatch/conversations/c1/messages",
      "/api/chartpatch/conversations/c1/stop",
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({ requestId: "r2" });
  });

  it("maps HTTP failures to safe codes and never retries", async () => {
    const fetchMock = vi.fn(async () => new Response("secret upstream body", { status: 403 }));
    const transport = createHttpTransport({ fetch: fetchMock as typeof fetch });
    const error = await drain(
      transport.send(
        { conversationId: "c", text: "x", requestId: "r" },
        new AbortController().signal,
      ),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ChartpatchError);
    expect((error as ChartpatchError).code).toBe("ACCESS_DENIED");
    expect((error as Error).message).not.toContain("secret");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("parseEvent", () => {
  it("accepts valid events and rejects anything else", () => {
    expect(parseEvent(JSON.stringify(ev("r", 0, { type: "complete" })))?.type).toBe("complete");
    expect(parseEvent("{")).toBeUndefined();
    expect(parseEvent(JSON.stringify({ type: "complete" }))).toBeUndefined();
  });
});

describe("createScriptedTransport", () => {
  const transport = createScriptedTransport({
    delayMs: 1,
    turns: [
      {
        match: "chart please",
        steps: [
          { event: { type: "status", status: "loading-data" } },
          { event: { type: "chart-ready", result: chartResult("a") } },
          { event: { type: "complete" } },
        ],
      },
    ],
  });

  it("replays a matching turn with envelopes and increasing sequences", async () => {
    const events = await drain(
      transport.send({ text: "  Chart please ", requestId: "r9" }, new AbortController().signal),
    );
    expect(events.map((e) => [e.type, e.sequence, e.requestId])).toEqual([
      ["status", 0, "r9"],
      ["chart-ready", 1, "r9"],
      ["complete", 2, "r9"],
    ]);
  });

  it("answers unknown prompts with the fallback", async () => {
    const events = await drain(
      transport.send({ text: "something else", requestId: "r" }, new AbortController().signal),
    );
    expect(events.at(-1)?.type).toBe("complete");
  });

  it("stops yielding once the signal aborts", async () => {
    const controller = new AbortController();
    const seen: string[] = [];
    for await (const e of transport.send(
      { text: "chart please", requestId: "r" },
      controller.signal,
    )) {
      seen.push(e.type);
      controller.abort();
    }
    expect(seen).toEqual(["status"]);
  });
});
