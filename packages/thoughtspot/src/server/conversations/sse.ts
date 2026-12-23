/**
 * Incremental Server-Sent Events parser (WHATWG HTML "event stream interpretation").
 * Handles arbitrary chunk boundaries, UTF-8 sequences split across chunks (TextDecoder
 * stream mode), CRLF / LF / CR line endings (including a CR at the end of one chunk and an
 * LF at the start of the next), comments, multi-line `data`, and a leading BOM.
 *
 * One deliberate difference from the standard: `end()` dispatches a trailing event that has
 * data but no final blank line (SPEC.md §14.4, "a trailing buffered event").
 */
export interface SseEvent {
  /** `event:` field, or "message". */
  event: string;
  /** `data:` lines joined with "\n". */
  data: string;
  id?: string;
}

export class SseParser {
  readonly #decoder = new TextDecoder("utf-8");
  #buffer = "";
  #pendingCr = false;
  #started = false;
  #data: string[] = [];
  #event = "";
  #id: string | undefined;
  #hasData = false;
  /** Comment lines seen (keep-alives). */
  comments = 0;

  push(chunk: Uint8Array): SseEvent[] {
    return this.#consume(this.#decoder.decode(chunk, { stream: true }), false);
  }

  end(): SseEvent[] {
    const events = this.#consume(this.#decoder.decode(), true);
    const trailing = this.#dispatch();
    if (trailing) events.push(trailing);
    return events;
  }

  #consume(text: string, final: boolean): SseEvent[] {
    if (!this.#started && text.length > 0) {
      this.#started = true;
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    }
    if (text.length === 0) return final ? this.#consumeFinal() : [];
    if (this.#pendingCr && text.startsWith("\n")) text = text.slice(1);
    this.#pendingCr = false;
    this.#buffer += text;

    const events: SseEvent[] = [];
    let start = 0;
    for (let i = 0; i < this.#buffer.length; i++) {
      const ch = this.#buffer[i];
      if (ch !== "\n" && ch !== "\r") continue;
      const line = this.#buffer.slice(start, i);
      if (ch === "\r") {
        if (i + 1 < this.#buffer.length) {
          if (this.#buffer[i + 1] === "\n") i++;
        } else {
          // CR at the end of this chunk: an LF may start the next one.
          this.#pendingCr = true;
        }
      }
      start = i + 1;
      const event = this.#line(line);
      if (event) events.push(event);
    }
    this.#buffer = this.#buffer.slice(start);
    if (final) events.push(...this.#consumeFinal());
    return events;
  }

  /** At end of input, an unterminated last line still counts as a line. */
  #consumeFinal(): SseEvent[] {
    if (this.#buffer.length === 0) return [];
    const event = this.#line(this.#buffer);
    this.#buffer = "";
    return event ? [event] : [];
  }

  #line(line: string): SseEvent | undefined {
    if (line === "") return this.#dispatch();
    if (line.startsWith(":")) {
      this.comments++;
      return undefined;
    }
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
        if (!value.includes("\u0000")) this.#id = value;
        break;
      default:
        // `retry` and unknown fields are ignored.
        break;
    }
    return undefined;
  }

  #dispatch(): SseEvent | undefined {
    const hasData = this.#hasData;
    const event: SseEvent = {
      event: this.#event || "message",
      data: this.#data.join("\n"),
      ...(this.#id !== undefined ? { id: this.#id } : {}),
    };
    this.#data = [];
    this.#event = "";
    this.#hasData = false;
    return hasData ? event : undefined;
  }
}
