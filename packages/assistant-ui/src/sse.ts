/** One dispatched Server-Sent Event. */
export interface SseMessage {
  event: string;
  data: string;
  id?: string;
}

/**
 * Incremental Server-Sent Events parser (WHATWG HTML §9.2). Feed it decoded text in chunks of
 * any size; it handles LF, CR, and CRLF line endings (including a CRLF split across chunks),
 * comments, multi-line `data`, and a trailing event flushed by `end()`.
 */
export class SseParser {
  #buffer = "";
  #pendingCr = false;
  #data: string[] = [];
  #event = "";
  #id: string | undefined;
  #hasData = false;

  /** Parse a chunk and return the events it completes. */
  push(chunk: string): SseMessage[] {
    const out: SseMessage[] = [];
    let text = chunk;
    if (this.#pendingCr) {
      // A CR ended the previous chunk; a leading LF belongs to the same line break.
      if (text.startsWith("\n")) text = text.slice(1);
      this.#pendingCr = false;
    }
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch !== "\n" && ch !== "\r") continue;
      this.#line(this.#buffer + text.slice(start, i), out);
      this.#buffer = "";
      if (ch === "\r") {
        if (i + 1 === text.length) this.#pendingCr = true;
        else if (text[i + 1] === "\n") i++;
      }
      start = i + 1;
    }
    this.#buffer += text.slice(start);
    return out;
  }

  /** End of stream: a final line without a terminator still counts; then dispatch. */
  end(): SseMessage[] {
    const out: SseMessage[] = [];
    if (this.#buffer.length > 0) this.#line(this.#buffer, out);
    this.#buffer = "";
    this.#dispatch(out);
    return out;
  }

  #line(line: string, out: SseMessage[]): void {
    if (line === "") {
      this.#dispatch(out);
      return;
    }
    if (line.startsWith(":")) return; // comment / keep-alive
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    switch (field) {
      case "data":
        this.#data.push(value);
        this.#hasData = true;
        break;
      case "event":
        this.#event = value;
        break;
      case "id":
        if (!value.includes("\0")) this.#id = value;
        break;
      default:
        break; // `retry` and unknown fields are ignored
    }
  }

  #dispatch(out: SseMessage[]): void {
    if (this.#hasData) {
      out.push({
        event: this.#event || "message",
        data: this.#data.join("\n"),
        ...(this.#id !== undefined ? { id: this.#id } : {}),
      });
    }
    this.#data = [];
    this.#hasData = false;
    this.#event = "";
  }
}

/** Decode a byte stream as UTF-8 (multi-byte characters may span chunks) and yield events. */
export async function* readSse(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<SseMessage> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  const parser = new SseParser();
  const onAbort = () => {
    reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    while (true) {
      if (signal?.aborted) return;
      const { done, value } = await reader.read();
      if (done) break;
      yield* parser.push(decoder.decode(value, { stream: true }));
    }
    if (signal?.aborted) return;
    yield* parser.push(decoder.decode());
    yield* parser.end();
  } finally {
    signal?.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}
