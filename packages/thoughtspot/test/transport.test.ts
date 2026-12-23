import { describe, expect, it } from "vitest";
import { SessionBusyError, ThoughtSpotError } from "../src/server/errors.js";
import { createTransport, DEFAULT_USER_AGENT } from "../src/server/transport/transport.js";
import {
  alice,
  bob,
  empty,
  fakeFetch,
  HOST,
  hangingFetch,
  json,
  noSleep,
  tokenProvider,
} from "./helpers.js";

async function catchError(promise: Promise<unknown>): Promise<ThoughtSpotError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ThoughtSpotError);
    return error as ThoughtSpotError;
  }
  throw new Error("expected a rejection");
}

function expectNoSecrets(error: ThoughtSpotError, secrets: string[]) {
  const surfaces = [
    error.message,
    String(error),
    error.stack ?? "",
    JSON.stringify(error),
    JSON.stringify(error.diagnostics),
    JSON.stringify(error.toJSON()),
  ];
  for (const s of surfaces) {
    for (const secret of secrets) expect(s).not.toContain(secret);
    expect(s).not.toContain("SECRETVALUE");
    expect(s).not.toContain(HOST);
  }
  expect(error.cause).toBeUndefined();
}

describe("host configuration", () => {
  it.each([
    "http://tenant.example.test",
    "https://user:pw@tenant.example.test",
    "https://tenant.example.test/api",
    "https://tenant.example.test/?x=1",
    "not a url",
  ])("rejects %s", (host) => {
    expect(() => createTransport({ host, getToken: tokenProvider().getToken })).toThrow(
      ThoughtSpotError,
    );
  });

  it("accepts a bare https origin with or without a trailing slash", () => {
    expect(() =>
      createTransport({ host: `${HOST}/`, getToken: tokenProvider().getToken, fetch }),
    ).not.toThrow();
  });
});

describe("requests", () => {
  it("builds fixed routes on the configured host with the required headers", async () => {
    const { fetch, calls } = fakeFetch(() => json({ ok: true }));
    const t = createTransport({ host: HOST, getToken: tokenProvider().getToken, fetch });
    await t.requestJson(alice, { route: "answer-data", body: { metadata_identifier: "a" } });
    const call = calls[0]!;
    expect(call.url).toBe(`${HOST}/api/rest/2.0/metadata/answer/data`);
    expect(call.method).toBe("POST");
    expect(call.redirect).toBe("manual");
    expect(call.headers.authorization).toMatch(/^Bearer tok-tenant-a-user-alice-1-/);
    expect(call.headers.accept).toBe("application/json");
    expect(call.headers["content-type"]).toBe("application/json");
    expect(call.headers["user-agent"]).toBe(DEFAULT_USER_AGENT);
    expect(DEFAULT_USER_AGENT).toBe(
      "chartpatch/0.1.0-preview.1 (+https://github.com/christenjacquottet/chartpatch)",
    );
  });

  it("encodes the conversation id into the fixed template and rejects unsafe ids", async () => {
    const { fetch, calls } = fakeFetch(() => empty(204));
    const t = createTransport({ host: HOST, getToken: tokenProvider().getToken, fetch });
    await t.request(alice, { route: "conversation-stop", conversationId: "h2I_pTGaRQof" });
    expect(calls[0]!.url).toBe(
      `${HOST}/api/rest/2.0/ai/agent/conversation/h2I_pTGaRQof/stop-response`,
    );
    for (const bad of ["../system", "a/b", "x?y", "", "https://evil.test"]) {
      const error = await catchError(
        t.request(alice, { route: "conversation-stop", conversationId: bad }),
      );
      expect(error.code).toBe("RESOURCE_NOT_FOUND");
    }
    expect(calls).toHaveLength(1);
  });

  it("refuses redirects, including a followed redirect to another host", async () => {
    const { fetch } = fakeFetch(() => empty(302, { location: "https://evil.test/" }));
    const t = createTransport({ host: HOST, getToken: tokenProvider().getToken, fetch });
    const error = await catchError(t.request(alice, { route: "system" }));
    expect(error.code).toBe("INTERNAL_ERROR");
    expect(error.diagnostics).toEqual({
      endpoint: "system",
      status: 302,
      reason: "redirect-refused",
    });

    const followed = fakeFetch(() => {
      const r = json({});
      Object.defineProperty(r, "url", { value: "https://evil.test/api/rest/2.0/system" });
      return r;
    });
    const t2 = createTransport({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch: followed.fetch,
    });
    expect((await catchError(t2.request(alice, { route: "system" }))).diagnostics.reason).toBe(
      "redirect-refused",
    );
  });

  it("enforces the byte limit while streaming and via content-length", async () => {
    const big = "x".repeat(2048);
    const { fetch } = fakeFetch(() => new Response(big, { status: 200 }));
    const t = createTransport({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch,
      maxResponseBytes: 1024,
    });
    expect((await catchError(t.request(alice, { route: "system" }))).code).toBe("RESULT_TOO_LARGE");
    const declared = fakeFetch(
      () => new Response("{}", { status: 200, headers: { "content-length": "999999" } }),
    );
    const t2 = createTransport({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch: declared.fetch,
      maxResponseBytes: 1024,
    });
    expect((await catchError(t2.request(alice, { route: "system" }))).code).toBe(
      "RESULT_TOO_LARGE",
    );
  });

  it("maps invalid JSON to UPSTREAM_SCHEMA_UNSUPPORTED", async () => {
    const { fetch } = fakeFetch(() => new Response("<html>", { status: 200 }));
    const t = createTransport({ host: HOST, getToken: tokenProvider().getToken, fetch });
    const error = await catchError(t.requestJson(alice, { route: "system" }));
    expect(error.code).toBe("UPSTREAM_SCHEMA_UNSUPPORTED");
  });
});

describe("authentication", () => {
  it("re-mints once under the same identity on 401, then succeeds", async () => {
    const tokens = tokenProvider();
    const { fetch, calls } = fakeFetch((_, i) => (i === 0 ? json({}, 401) : json({ ok: 1 })));
    const t = createTransport({ host: HOST, getToken: tokens.getToken, fetch });
    await t.requestJson(alice, { route: "answer-data", body: {} });
    expect(calls).toHaveLength(2);
    expect(tokens.minted).toHaveLength(2);
    expect(tokens.minted.every((m) => m.context.subjectId === "user-alice")).toBe(true);
    expect(calls[0]!.headers.authorization).not.toBe(calls[1]!.headers.authorization);
  });

  it("refreshes at most once: a second 401 is AUTH_REQUIRED", async () => {
    const tokens = tokenProvider();
    const { fetch, calls } = fakeFetch(() => json({}, 401));
    const t = createTransport({ host: HOST, getToken: tokens.getToken, fetch });
    const error = await catchError(t.request(alice, { route: "answer-data", body: {} }));
    expect(error.code).toBe("AUTH_REQUIRED");
    expect(calls).toHaveLength(2);
    expect(tokens.minted).toHaveLength(2);
    expectNoSecrets(
      error,
      tokens.minted.map((m) => m.token),
    );
  });

  it("never resends a stateful request on 401", async () => {
    const tokens = tokenProvider();
    const { fetch, calls } = fakeFetch(() => json({}, 401));
    const t = createTransport({ host: HOST, getToken: tokens.getToken, fetch });
    const error = await catchError(
      t.request(alice, { route: "conversation-create", body: { metadata_context: {} } }),
    );
    expect(error.code).toBe("AUTH_REQUIRED");
    expect(calls).toHaveLength(1);
  });

  it("403 is ACCESS_DENIED with no retry and no new token", async () => {
    const tokens = tokenProvider();
    const { fetch, calls } = fakeFetch(() => json({ error: { message: "nope" } }, 403));
    const t = createTransport({ host: HOST, getToken: tokens.getToken, fetch });
    const error = await catchError(t.request(alice, { route: "answer-data", body: {} }));
    expect(error.code).toBe("ACCESS_DENIED");
    expect(error.diagnostics).toEqual({ endpoint: "answer-data", status: 403 });
    expect(calls).toHaveLength(1);
    expect(tokens.minted).toHaveLength(1);
    expectNoSecrets(
      error,
      tokens.minted.map((m) => m.token),
    );
  });

  it("404 is RESOURCE_NOT_FOUND", async () => {
    const { fetch } = fakeFetch(() => json({}, 404));
    const t = createTransport({ host: HOST, getToken: tokenProvider().getToken, fetch });
    expect((await catchError(t.request(alice, { route: "answer-data", body: {} }))).code).toBe(
      "RESOURCE_NOT_FOUND",
    );
  });

  it("caches tokens per tenant, subject, and scope, never across identities", async () => {
    const tokens = tokenProvider();
    const { fetch, calls } = fakeFetch(() => json({}));
    const t = createTransport({ host: HOST, getToken: tokens.getToken, fetch });
    await t.request(alice, { route: "system" });
    await t.request(alice, { route: "system" });
    await t.request(bob, { route: "system" });
    await t.request({ ...alice, tenantKey: "tenant-b" }, { route: "system" });
    await t.request({ ...alice, authorizationScopeKey: "scope-narrow" }, { route: "system" });
    expect(tokens.minted).toHaveLength(4);
    const auth = calls.map((c) => c.headers.authorization);
    expect(auth[0]).toBe(auth[1]);
    expect(new Set(auth).size).toBe(4);
    expect(auth[2]).toContain("user-bob");
    expect(auth[3]).toContain("tenant-b");
  });

  it("re-mints an expired token", async () => {
    let clock = 1_000_000;
    const tokens = tokenProvider(60_000, () => clock);
    const { fetch } = fakeFetch(() => json({}));
    const t = createTransport({ host: HOST, getToken: tokens.getToken, fetch, now: () => clock });
    await t.request(alice, { route: "system" });
    clock += 40_000; // inside the 30 s expiry skew
    await t.request(alice, { route: "system" });
    expect(tokens.minted).toHaveLength(2);
  });

  it("rejects an incomplete identity and a failing token provider without leaking", async () => {
    const { fetch, calls } = fakeFetch(() => json({}));
    const t = createTransport({
      host: HOST,
      fetch,
      getToken: async () => {
        throw new Error("secret_key=SECRETVALUE rejected");
      },
    });
    const bad = await catchError(
      t.request({ subjectId: "", tenantKey: "t", authorizationScopeKey: "s" }, { route: "system" }),
    );
    expect(bad.code).toBe("AUTH_REQUIRED");
    const failing = await catchError(t.request(alice, { route: "system" }));
    expect(failing.code).toBe("AUTH_REQUIRED");
    expectNoSecrets(failing, []);
    expect(calls).toHaveLength(0);
  });
});

describe("retries", () => {
  it("honors Retry-After on 429 for read-only routes, at most twice", async () => {
    const delays: number[] = [];
    const { fetch, calls } = fakeFetch(() => json({}, 429, { "retry-after": "2" }));
    const t = createTransport({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch,
      random: () => 0.5,
      maxJitterMs: 100,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    const error = await catchError(t.request(alice, { route: "answer-data", body: {} }));
    expect(error.code).toBe("UPSTREAM_RATE_LIMITED");
    expect(calls).toHaveLength(3);
    expect(delays).toEqual([2050, 2050]);
  });

  it("succeeds after a 429 and keeps the same identity", async () => {
    const { fetch, calls } = fakeFetch((_, i) => (i === 0 ? json({}, 429) : json({ ok: 1 })));
    const t = createTransport({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch,
      sleep: noSleep,
    });
    await t.request(alice, { route: "report-answer", body: {} });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.headers.authorization).toBe(calls[1]!.headers.authorization);
  });

  it("does not wait for a Retry-After beyond the request budget", async () => {
    const { fetch, calls } = fakeFetch(() => json({}, 429, { "retry-after": "120" }));
    const t = createTransport({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch,
      sleep: noSleep,
      requestTimeoutMs: 30_000,
    });
    expect((await catchError(t.request(alice, { route: "answer-data", body: {} }))).code).toBe(
      "UPSTREAM_RATE_LIMITED",
    );
    expect(calls).toHaveLength(1);
  });

  it("never retries conversation create or send on 429 or 5xx", async () => {
    for (const status of [429, 503]) {
      for (const route of ["conversation-create", "conversation-stream"] as const) {
        const { fetch, calls } = fakeFetch(() => json({}, status));
        const t = createTransport({
          host: HOST,
          getToken: tokenProvider().getToken,
          fetch,
          sleep: noSleep,
        });
        await catchError(
          t.request(alice, { route, conversationId: "abc", body: { messages: ["q"] } }),
        );
        expect(calls).toHaveLength(1);
      }
    }
  });

  it("maps 409 on a conversation route to SessionBusyError", async () => {
    const { fetch } = fakeFetch(() => json({}, 409));
    const t = createTransport({ host: HOST, getToken: tokenProvider().getToken, fetch });
    const error = await catchError(
      t.request(alice, { route: "conversation-stream", conversationId: "abc", body: {} }),
    );
    expect(error).toBeInstanceOf(SessionBusyError);
    expect(error.code).toBe("UPSTREAM_RATE_LIMITED");
    expect(error.diagnostics.reason).toBe("session-busy");
  });

  it("recognizes documented error bodies by allowlisted code only", async () => {
    const { fetch } = fakeFetch(() =>
      json({ error_code: "CONVERSATION_NOT_FOUND", message: "secret detail" }, 400),
    );
    const t = createTransport({ host: HOST, getToken: tokenProvider().getToken, fetch });
    const error = await catchError(
      t.request(alice, { route: "conversation-stop", conversationId: "abc" }),
    );
    expect(error.code).toBe("RESOURCE_NOT_FOUND");
    expect(error.diagnostics.upstreamCode).toBe("CONVERSATION_NOT_FOUND");
    expect(JSON.stringify(error)).not.toContain("secret detail");
  });
});

describe("timeouts and cancellation", () => {
  it("maps the request timeout to UPSTREAM_TIMEOUT", async () => {
    const { fetch } = hangingFetch();
    const t = createTransport({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch,
      requestTimeoutMs: 20,
    });
    const error = await catchError(t.request(alice, { route: "answer-data", body: {} }));
    expect(error.code).toBe("UPSTREAM_TIMEOUT");
    expect(error.retryable).toBe(true);
  });

  it("times out while reading a slow body", async () => {
    const { fetch } = fakeFetch(
      () => new Response(new ReadableStream({ start() {} }), { status: 200 }),
    );
    const t = createTransport({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch,
      requestTimeoutMs: 20,
    });
    expect((await catchError(t.request(alice, { route: "system" }))).code).toBe("UPSTREAM_TIMEOUT");
  });

  it("maps a caller abort to CANCELLED and aborts the upstream fetch", async () => {
    const { fetch, calls } = hangingFetch();
    const t = createTransport({ host: HOST, getToken: tokenProvider().getToken, fetch });
    const controller = new AbortController();
    const pending = t.request(alice, { route: "answer-data", body: {}, signal: controller.signal });
    await new Promise((r) => setTimeout(r, 5));
    controller.abort();
    expect((await catchError(pending)).code).toBe("CANCELLED");
    expect(calls[0]!.signal?.aborted).toBe(true);
  });

  it("does not call upstream when already cancelled", async () => {
    const { fetch, calls } = fakeFetch(() => json({}));
    const t = createTransport({ host: HOST, getToken: tokenProvider().getToken, fetch });
    const error = await catchError(
      t.request(alice, { route: "system", signal: AbortSignal.abort() }),
    );
    expect(error.code).toBe("CANCELLED");
    expect(calls).toHaveLength(0);
  });

  it("cancels a retry wait", async () => {
    const controller = new AbortController();
    const { fetch } = fakeFetch(() => {
      controller.abort();
      return json({}, 429, { "retry-after": "1" });
    });
    const t = createTransport({ host: HOST, getToken: tokenProvider().getToken, fetch });
    const error = await catchError(
      t.request(alice, { route: "answer-data", body: {}, signal: controller.signal }),
    );
    expect(error.code).toBe("CANCELLED");
  });
});
