import { assertValidPrincipal } from "./principal.js";
import {
  type ChartpatchMcpServer,
  JSONRPC_ERROR_CODES,
  LOCAL_STDIO_PRINCIPAL,
  type McpPrincipal,
} from "./types.js";

/** Minimal readable stream shape compatible with `process.stdin` and Node `PassThrough`. */
export interface StdioInput {
  on(event: "data", listener: (chunk: string | Uint8Array) => void): unknown;
  on(event: "end", listener: () => void): unknown;
  on(event: "error", listener: (err: Error) => void): unknown;
  off?(event: "data", listener: (chunk: string | Uint8Array) => void): unknown;
  off?(event: "end", listener: () => void): unknown;
  off?(event: "error", listener: (err: Error) => void): unknown;
  removeListener?(event: "data", listener: (chunk: string | Uint8Array) => void): unknown;
  removeListener?(event: "end", listener: () => void): unknown;
  removeListener?(event: "error", listener: (err: Error) => void): unknown;
  setEncoding?(encoding: "utf8"): unknown;
}

/** Minimal writable stream shape compatible with `process.stdout` and Node `PassThrough`. */
export interface StdioOutput {
  write(chunk: string): unknown;
}

export interface StdioStreams {
  input?: StdioInput;
  output?: StdioOutput;
  /** Optional principal for this local stdio session. Defaults to `LOCAL_STDIO_PRINCIPAL`. */
  principal?: McpPrincipal;
}

export interface StdioHandle {
  /** Detach stream listeners and stop reading. */
  close(): void;
  /** Resolves once the input stream ends (or `close()` is called) and all pending lines finish. */
  readonly done: Promise<void>;
}

const decoder = new TextDecoder("utf-8");

/**
 * Serve a Chartpatch MCP server over newline-delimited JSON-RPC stdio transport.
 * Defaults to `process.stdin`, `process.stdout`, and `LOCAL_STDIO_PRINCIPAL`;
 * pass custom streams (e.g. `PassThrough`) or a custom `principal` in tests or wrappers.
 */
export function serveStdio(server: ChartpatchMcpServer, streams: StdioStreams = {}): StdioHandle {
  const input: StdioInput = streams.input ?? process.stdin;
  const output: StdioOutput = streams.output ?? process.stdout;
  const principal: McpPrincipal =
    streams.principal !== undefined
      ? assertValidPrincipal(streams.principal, "stdio principal")
      : LOCAL_STDIO_PRINCIPAL;

  let buffer = "";
  let closed = false;
  let queue: Promise<void> = Promise.resolve();
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const enqueueLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line) return;
    queue = queue.then(async () => {
      if (closed) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        output.write(
          `${JSON.stringify({
            jsonrpc: "2.0",
            id: null,
            error: {
              code: JSONRPC_ERROR_CODES.PARSE_ERROR,
              message: "Parse error: invalid JSON.",
            },
          })}\n`,
        );
        return;
      }

      if (Array.isArray(parsed)) {
        if (parsed.length === 0) {
          output.write(
            `${JSON.stringify({
              jsonrpc: "2.0",
              id: null,
              error: {
                code: JSONRPC_ERROR_CODES.INVALID_REQUEST,
                message: "Empty JSON-RPC batch is not allowed.",
              },
            })}\n`,
          );
          return;
        }
        const responses = [];
        for (const item of parsed) {
          const res = await server.handleMessage(item, { principal });
          if (res !== null) responses.push(res);
        }
        if (responses.length > 0) {
          output.write(`${JSON.stringify(responses)}\n`);
        }
        return;
      }

      const response = await server.handleMessage(parsed, { principal });
      if (response !== null) {
        output.write(`${JSON.stringify(response)}\n`);
      }
    });
  };

  const onData = (chunk: string | Uint8Array) => {
    if (closed) return;
    buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    let idx = buffer.indexOf("\n");
    while (idx !== -1) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      enqueueLine(line);
      idx = buffer.indexOf("\n");
    }
  };

  const finish = () => {
    if (buffer.trim()) {
      const trailing = buffer;
      buffer = "";
      enqueueLine(trailing);
    }
    void queue.finally(() => {
      cleanup();
      resolveDone();
    });
  };

  const onEnd = () => finish();
  const onError = () => finish();

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (input.off) {
      input.off("data", onData);
      input.off("end", onEnd);
      input.off("error", onError);
    } else if (input.removeListener) {
      input.removeListener("data", onData);
      input.removeListener("end", onEnd);
      input.removeListener("error", onError);
    }
  };

  input.setEncoding?.("utf8");
  input.on("data", onData);
  input.on("end", onEnd);
  input.on("error", onError);

  return {
    close() {
      cleanup();
      void queue.finally(() => resolveDone());
    },
    done,
  };
}
