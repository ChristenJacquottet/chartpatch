import { describe, expect, it } from "vitest";
import { readSse, type SseMessage, SseParser } from "../src/sse.js";

function parseAll(chunks: string[]): SseMessage[] {
  const p = new SseParser();
  return [...chunks.flatMap((c) => p.push(c)), ...p.end()];
}

function streamOf(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const out: SseMessage[] = [];
  for await (const m of readSse(stream)) out.push(m);
  return out;
}

const SAMPLE =
  ': keep-alive\r\ndata: {"a":1}\r\n\r\nevent: note\ndata: line one\ndata: line two\n\nid: 7\rdata: x\r\r';

const EXPECTED: SseMessage[] = [
  { event: "message", data: '{"a":1}' },
  { event: "note", data: "line one\nline two" },
  { event: "message", data: "x", id: "7" },
];

describe("SseParser", () => {
  it("parses comments, CRLF, CR, LF, events, ids, and multi-line data", () => {
    expect(parseAll([SAMPLE])).toEqual(EXPECTED);
  });

  it("reconstructs the same events when split at every character boundary", () => {
    for (let i = 0; i <= SAMPLE.length; i++) {
      expect(parseAll([SAMPLE.slice(0, i), SAMPLE.slice(i)]), `split at ${i}`).toEqual(EXPECTED);
    }
    expect(parseAll([...SAMPLE])).toEqual(EXPECTED);
  });

  it("flushes a trailing event without a blank line at end of stream", () => {
    expect(parseAll(["data: tail"])).toEqual([{ event: "message", data: "tail" }]);
  });

  it("ignores fields without data and strips only one leading space", () => {
    expect(parseAll(["event: x\n\ndata:  two spaces\n\n"])).toEqual([
      { event: "message", data: " two spaces" },
    ]);
  });
});

describe("readSse", () => {
  it("decodes UTF-8 split across byte chunks at every boundary", async () => {
    const bytes = new TextEncoder().encode('data: {"label":"Zürich — 東京 📈"}\n\n');
    for (let i = 0; i <= bytes.length; i++) {
      const out = await collect(streamOf([bytes.slice(0, i), bytes.slice(i)]));
      expect(out, `split at ${i}`).toEqual([
        { event: "message", data: '{"label":"Zürich — 東京 📈"}' },
      ]);
    }
  });

  it("stops reading when the signal aborts", async () => {
    const controller = new AbortController();
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode("data: one\n\n"));
      },
    });
    const out: string[] = [];
    for await (const m of readSse(stream, controller.signal)) {
      out.push(m.data);
      controller.abort();
    }
    expect(out).toEqual(["one"]);
  });
});
