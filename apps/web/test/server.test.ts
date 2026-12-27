import { afterEach, describe, expect, it } from "vitest";
import { GET as getHealth } from "../app/api/health/route";
import {
  COOKIE,
  isSameOrigin,
  resolveFixturePersona,
  resolveIdentity,
  sessionCookieValue,
} from "../server/identity";
import { MemorySessionStore } from "../server/session-store";

const req = (headers: Record<string, string>) =>
  new Request("http://localhost:3000/api/x", { headers });

describe("identity", () => {
  it("resolves a signed fixture persona and rejects tampering", () => {
    expect(
      resolveFixturePersona(req({ cookie: `${COOKIE}=${sessionCookieValue("analyst-b")}` }))
        .tenantKey,
    ).toBe("tenant-b");
    const forged = `${COOKIE}=analyst-b.${"x".repeat(43)}`;
    expect(resolveFixturePersona(req({ cookie: forged })).persona).toBe("analyst-all");
    expect(resolveFixturePersona(req({ cookie: `${COOKIE}=admin.abc` })).persona).toBe(
      "analyst-all",
    );
  });

  it("never uses personas or a default identity in live mode", async () => {
    const valid = req({ cookie: `${COOKIE}=${sessionCookieValue("analyst-all")}` });
    const live = { mode: "thoughtspot" as const };
    expect(await resolveIdentity(req({}), live)).toBeNull();
    expect(await resolveIdentity(valid, live)).toBeNull();
    // Only the configured resolver authenticates, and only well-formed contexts count.
    const ctx = { subjectId: "u1", tenantKey: "t1", authorizationScopeKey: "s1" };
    expect(await resolveIdentity(valid, { ...live, liveResolver: () => ctx })).toEqual(ctx);
    expect(
      await resolveIdentity(valid, { ...live, liveResolver: () => ({ ...ctx, tenantKey: "" }) }),
    ).toBeNull();
    expect((await resolveIdentity(req({}), { mode: "fixture" }))?.persona).toBe("analyst-all");
  });

  it("checks same origin for mutations", () => {
    expect(isSameOrigin(req({ origin: "http://localhost:3000" }))).toBe(true);
    expect(isSameOrigin(req({ origin: "https://evil.test" }))).toBe(false);
    expect(isSameOrigin(req({}))).toBe(false);
  });
});

describe("MemorySessionStore", () => {
  const conv = (id: string) => ({
    id,
    subjectId: "s",
    tenantKey: "t",
    authorizationScopeKey: "a",
    upstreamConversationId: "u",
    answers: new Map(),
  });

  it("expires idle sessions after the TTL", () => {
    let now = 0;
    const store = new MemorySessionStore(100, 30 * 60 * 1000, () => now);
    store.putConversation(conv("a"));
    now += 29 * 60 * 1000;
    expect(store.getConversation("a")).toBeDefined();
    now += 31 * 60 * 1000;
    expect(store.getConversation("a")).toBeUndefined();
  });

  it("keeps at most the configured number of sessions, evicting least recently used", () => {
    const store = new MemorySessionStore(2);
    store.putConversation(conv("a"));
    store.putConversation(conv("b"));
    store.getConversation("a");
    store.putConversation(conv("c"));
    expect(store.getConversation("b")).toBeUndefined();
    expect(store.size()).toBe(2);
  });
});

describe("GET /api/health", () => {
  const originalVercelSha = process.env.VERCEL_GIT_COMMIT_SHA;
  const originalChartpatchSha = process.env.CHARTPATCH_BUILD_SHA;

  afterEach(() => {
    if (originalVercelSha === undefined) delete process.env.VERCEL_GIT_COMMIT_SHA;
    else process.env.VERCEL_GIT_COMMIT_SHA = originalVercelSha;
    if (originalChartpatchSha === undefined) delete process.env.CHARTPATCH_BUILD_SHA;
    else process.env.CHARTPATCH_BUILD_SHA = originalChartpatchSha;
  });

  it("returns buildSha from VERCEL_GIT_COMMIT_SHA when set", async () => {
    process.env.VERCEL_GIT_COMMIT_SHA = "  1111111111111111111111111111111111111111  ";
    process.env.CHARTPATCH_BUILD_SHA = "2222222222222222222222222222222222222222";
    const res = getHealth();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      status: "ok",
      mode: "fixture",
      buildSha: "1111111111111111111111111111111111111111",
    });
  });

  it("falls back to CHARTPATCH_BUILD_SHA when VERCEL_GIT_COMMIT_SHA is unset or blank", async () => {
    process.env.VERCEL_GIT_COMMIT_SHA = "   ";
    process.env.CHARTPATCH_BUILD_SHA = " 2222222222222222222222222222222222222222 ";
    const res = getHealth();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      status: "ok",
      mode: "fixture",
      buildSha: "2222222222222222222222222222222222222222",
    });
  });

  it("returns null buildSha when neither build SHA env var is set", async () => {
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    delete process.env.CHARTPATCH_BUILD_SHA;
    const res = getHealth();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      status: "ok",
      mode: "fixture",
      buildSha: null,
    });
  });
});
