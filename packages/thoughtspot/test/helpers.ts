import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AuthContext } from "../src/types.js";

export const fixturesDir = fileURLToPath(
  new URL("../../../fixtures/thoughtspot/", import.meta.url),
);
export const packageRoot = fileURLToPath(new URL("../", import.meta.url));

export function fixture(path: string): unknown {
  return JSON.parse(readFileSync(`${fixturesDir}${path}`, "utf8"));
}

export function fixtureText(path: string): string {
  return readFileSync(`${fixturesDir}${path}`, "utf8");
}

export const HOST = "https://tenant.example.test";

export const alice: AuthContext = {
  subjectId: "user-alice",
  tenantKey: "tenant-a",
  authorizationScopeKey: "scope-default",
};
export const bob: AuthContext = {
  subjectId: "user-bob",
  tenantKey: "tenant-a",
  authorizationScopeKey: "scope-default",
};

export interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  redirect: RequestRedirect | undefined;
  signal: AbortSignal | undefined;
}

export type Responder = (call: RecordedCall, index: number) => Response | Promise<Response>;

/** A fake fetch that records every call. No network. */
export function fakeFetch(responder: Responder) {
  const calls: RecordedCall[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const raw = init?.body;
    const call: RecordedCall = {
      url: String(input),
      method: init?.method ?? "GET",
      headers,
      body: typeof raw === "string" ? JSON.parse(raw) : undefined,
      redirect: init?.redirect,
      signal: init?.signal ?? undefined,
    };
    calls.push(call);
    if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
    return responder(call, calls.length - 1);
  }) as typeof fetch;
  return { fetch: fn, calls };
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

export function empty(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers });
}

/** A fetch that only settles when its signal aborts. */
export function hangingFetch() {
  const calls: RecordedCall[] = [];
  const fn = ((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: undefined,
      redirect: init?.redirect,
      signal: init?.signal ?? undefined,
    });
    return new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () =>
        reject(new DOMException("aborted", "AbortError")),
      );
    });
  }) as typeof fetch;
  return { fetch: fn, calls };
}

/** Token provider that counts mints and issues distinct tokens per identity. */
export function tokenProvider(ttlMs = 300_000, now = () => Date.now()) {
  const minted: { context: AuthContext; token: string }[] = [];
  const getToken = async (context: AuthContext) => {
    const token = `tok-${context.tenantKey}-${context.subjectId}-${minted.length + 1}-SECRETVALUE`;
    minted.push({ context, token });
    return { token, expiresAt: now() + ttlMs };
  };
  return { getToken, minted };
}

/** Byte stream from string chunks (each chunk is encoded separately). */
export function streamOf(chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(typeof c === "string" ? encoder.encode(c) : c);
      controller.close();
    },
  });
}

export const noSleep = async () => {};
