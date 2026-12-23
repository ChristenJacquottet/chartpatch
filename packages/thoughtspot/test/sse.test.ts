import { describe, expect, it } from "vitest";
import { type SseEvent, SseParser } from "../src/server/conversations/sse.js";
import { fixtureText } from "./helpers.js";

const encoder = new TextEncoder();

function parseChunks(chunks: Uint8Array[]): SseEvent[] {
  const parser = new SseParser();
  const out: SseEvent[] = [];
  for (const c of chunks) out.push(...parser.push(c));
  out.push(...parser.end());
  return out;
}

function splitAt(bytes: Uint8Array, ...cuts: number[]): Uint8Array[] {
  const out: Uint8Array[] = [];
  let prev = 0;
  for (const cut of cuts) {
    out.push(bytes.slice(prev, cut));
    prev = cut;
  }
  out.push(bytes.slice(prev));
  return out;
}

describe("SseParser", () => {
  it("parses events separated by blank lines", () => {
    const events = parseChunks([encoder.encode("data: a\n\ndata: b\n\n")]);
    expect(events.map((e) => e.data)).toEqual(["a", "b"]);
  });

  it("joins multi-line data with newlines and keeps event and id fields", () => {
    const events = parseChunks([
      encoder.encode('event: x\nid: 7\ndata: {\ndata:  "a": 1\ndata: }\n\n'),
    ]);
    expect(events).toEqual([{ event: "x", id: "7", data: '{\n "a": 1\n}' }]);
  });

  it("ignores comments and counts them", () => {
    const parser = new SseParser();
    const events = [...parser.push(encoder.encode(": ping\n\n:\ndata: z\n\n")), ...parser.end()];
    expect(events.map((e) => e.data)).toEqual(["z"]);
    expect(parser.comments).toBe(2);
  });

  it("handles CRLF, LF, and CR line endings", () => {
    for (const nl of ["\r\n", "\n", "\r"]) {
      const events = parseChunks([encoder.encode(`data: a${nl}${nl}data: b${nl}${nl}`)]);
      expect(events.map((e) => e.data)).toEqual(["a", "b"]);
    }
  });

  it("handles a CRLF split across chunks without inventing a blank line", () => {
    const bytes = encoder.encode("data: a\r\ndata: b\r\n\r\n");
    const events = parseChunks(splitAt(bytes, 8)); // between \r and \n
    expect(events).toEqual([{ event: "message", data: "a\nb" }]);
  });

  it("handles a lone LF chunk after a CR and a split multibyte character", () => {
    const bytes = encoder.encode("data: a\r\ndata: é\r\n\r\n");
    // Chunks: "data: a\r" | "\n" | "data: " + first byte of "é" | rest.
    const events = parseChunks(splitAt(bytes, 8, 9, 16));
    expect(events).toEqual([{ event: "message", data: "a\né" }]);
  });

  it("reassembles UTF-8 sequences split across chunks", () => {
    const text = "data: Montréal — €12 😀\n\n";
    const bytes = encoder.encode(text);
    for (let i = 1; i < bytes.length; i++) {
      expect(parseChunks(splitAt(bytes, i))).toEqual([
        { event: "message", data: "Montréal — €12 😀" },
      ]);
    }
    expect(parseChunks([...bytes].map((b) => Uint8Array.of(b)))[0]!.data).toBe("Montréal — €12 😀");
  });

  it("strips a leading BOM, even when split", () => {
    const bytes = Uint8Array.of(0xef, 0xbb, 0xbf, ...encoder.encode("data: a\n\n"));
    expect(parseChunks(splitAt(bytes, 1, 2))).toEqual([{ event: "message", data: "a" }]);
  });

  it("dispatches a trailing buffered event at end of input", () => {
    expect(parseChunks([encoder.encode("data: a\n\ndata: tail")])).toEqual([
      { event: "message", data: "a" },
      { event: "message", data: "tail" },
    ]);
  });

  it("treats lines without blank separators as one multi-line event (docs example layout)", () => {
    const events = parseChunks([
      encoder.encode(fixtureText("conversations/docs-example-stream.txt")),
    ]);
    expect(events).toHaveLength(1);
    expect(events[0]!.data.split("\n")).toHaveLength(7);
  });

  it("ignores events with no data", () => {
    expect(parseChunks([encoder.encode("event: x\n\nretry: 10\n\n")])).toEqual([]);
  });
});
