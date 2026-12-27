// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ConversationEvent } from "@chartpatch/agent";
import type { AuthContext } from "@chartpatch/thoughtspot";
import { describe, expect, it, vi } from "vitest";
import { createConversationService } from "../server/conversations";
import { MemorySessionStore } from "../server/session-store";

const A: AuthContext = {
  subjectId: "analyst-all",
  tenantKey: "tenant-a",
  authorizationScopeKey: "retail:all",
};
const B: AuthContext = {
  subjectId: "analyst-b",
  tenantKey: "tenant-b",
  authorizationScopeKey: "retail:all",
};

async function collect(stream: ReadableStream<Uint8Array>): Promise<ConversationEvent[]> {
  const text = await new Response(stream).text();
  return text
    .split("\n\n")
    .filter((f) => f.startsWith("data: "))
    .map((f) => JSON.parse(f.slice(6)) as ConversationEvent);
}

function send(
  svc: ReturnType<typeof createConversationService>,
  ctx: AuthContext,
  id: string,
  text: string,
  signal = new AbortController().signal,
) {
  const r = svc.send(ctx, id, text, `req-${Math.random().toString(36).slice(2)}`, signal);
  if (!("stream" in r)) throw new Error(`HTTP ${r.status}`);
  return collect(r.stream);
}

describe("conversation service, fixture mode", () => {
  it("replays the scripted answer with one terminal event and monotonic sequence", async () => {
    const svc = createConversationService({
      mode: "fixture",
      store: new MemorySessionStore(),
      fixtureDelayMs: 0,
    });
    const { body } = await svc.create(A);
    const id = (body as { conversationId: string }).conversationId;
    const events = await send(svc, A, id, "Show monthly revenue for the last 12 months");
    expect(events.map((e) => e.sequence)).toEqual(events.map((_, i) => i));
    expect(events.filter((e) => ["complete", "error", "cancelled"].includes(e.type))).toHaveLength(
      1,
    );
    expect(events.some((e) => e.type === "chart-ready")).toBe(true);
    expect(events.at(-1)?.type).toBe("complete");
  }, 15_000);

  it("hides conversations from other subjects and tenants", async () => {
    const svc = createConversationService({
      mode: "fixture",
      store: new MemorySessionStore(),
      fixtureDelayMs: 0,
    });
    const id = ((await svc.create(A)).body as { conversationId: string }).conversationId;
    const r = svc.send(B, id, "hello", "r1", new AbortController().signal);
    expect("status" in r && r.status).toBe(404);
    expect((await svc.stop(B, id, "r1")).status).toBe(404);
  });

  it("allows one active generation and stops into a cancelled terminal", async () => {
    const svc = createConversationService({
      mode: "fixture",
      store: new MemorySessionStore(),
      fixtureDelayMs: 10,
    });
    const id = ((await svc.create(A)).body as { conversationId: string }).conversationId;
    // Use the deliberately slow scripted turn (>6s total) and stop deterministically after the
    // first SSE frame arrives so parallel CI load can never race stop() against completion.
    const first = svc.send(
      A,
      id,
      "Break down revenue by region and channel",
      "r1",
      new AbortController().signal,
    );
    if (!("stream" in first)) throw new Error("expected a stream");
    const busy = svc.send(A, id, "again", "r2", new AbortController().signal);
    expect("status" in busy && busy.status).toBe(409);

    const reader = first.stream.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const initial = await reader.read();
    if (!initial.done && initial.value) text += decoder.decode(initial.value, { stream: true });
    await svc.stop(A, id, "r1");
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      if (next.value) text += decoder.decode(next.value, { stream: true });
    }
    text += decoder.decode();

    const events = text
      .split("\n\n")
      .filter((f) => f.startsWith("data: "))
      .map((f) => JSON.parse(f.slice(6)) as ConversationEvent);
    expect(events.at(-1)?.type).toBe("cancelled");
    expect(events.some((e) => e.type === "complete")).toBe(false);
  });
});

describe("conversation service, live mode with a fake adapter", () => {
  const dataset = JSON.parse(
    readFileSync(
      path.resolve(import.meta.dirname, "../../../fixtures/datasets/retail-monthly-revenue.json"),
      "utf8",
    ),
  );

  function fakeAdapter(items: unknown[]) {
    return {
      startConversation: vi.fn(async () => ({ conversationId: "upstream-1" })),
      streamConversation: vi.fn(async () => ({
        diagnostics: { unknownEvents: 0 },
        async *[Symbol.asyncIterator]() {
          for (const i of items) yield i;
        },
      })),
      resolveGeneratedAnswer: vi.fn(async () => ({ dataset, warnings: [], preferTable: false })),
      stopGeneration: vi.fn(async () => ({ status: "stop-requested" as const })),
    };
  }
  const ev = (type: string, extra: object = {}) => ({
    kind: "event",
    event: { schemaVersion: "1", requestId: "x", messageId: "y", sequence: 99, type, ...extra },
  });
  const models = {
    retail: { dataSourceIds: ["ds-1"], tenants: ["tenant-a"], scopes: ["retail:all"] },
  };

  it("resolves an answer reference into a chart before completing, once per session and generation", async () => {
    const adapter = fakeAdapter([
      ev("status", { status: "querying" }),
      ev("text-delta", { text: "Revenue rose." }),
      {
        kind: "answer-ref",
        ref: { conversationId: "upstream-1", sessionId: "s-1", generationNumber: 2 },
      },
      {
        kind: "answer-ref",
        ref: { conversationId: "upstream-1", sessionId: "s-1", generationNumber: 2 },
      },
      ev("complete"),
    ]);
    const svc = createConversationService({
      mode: "thoughtspot",
      store: new MemorySessionStore(),
      live: { adapter: adapter as never, models, stopSupported: true },
    });
    const id = ((await svc.create(A)).body as { conversationId: string }).conversationId;
    expect(adapter.startConversation).toHaveBeenCalledWith(
      A,
      expect.objectContaining({ dataSourceIds: ["ds-1"] }),
    );
    const events = await send(svc, A, id, "Monthly revenue");
    expect(events.map((e) => e.type)).toEqual([
      "status",
      "text-delta",
      "status",
      "chart-ready",
      "complete",
    ]);
    expect(adapter.resolveGeneratedAnswer).toHaveBeenCalledTimes(1);
    expect(events.map((e) => e.sequence)).toEqual([0, 1, 2, 3, 4]);
  });

  it("reports a dropped upstream stream as interrupted, never complete", async () => {
    const adapter = fakeAdapter([ev("text-delta", { text: "partial" })]);
    const svc = createConversationService({
      mode: "thoughtspot",
      store: new MemorySessionStore(),
      live: { adapter: adapter as never, models, stopSupported: false },
    });
    const id = ((await svc.create(A)).body as { conversationId: string }).conversationId;
    const events = await send(svc, A, id, "Monthly revenue");
    expect(events.at(-1)).toMatchObject({ type: "error", code: "STREAM_INTERRUPTED" });
  });

  it("refuses models outside the caller's tenant", async () => {
    const svc = createConversationService({
      mode: "thoughtspot",
      store: new MemorySessionStore(),
      live: { adapter: fakeAdapter([]) as never, models, stopSupported: false },
    });
    expect((await svc.create(B)).status).toBe(403);
  });
});
