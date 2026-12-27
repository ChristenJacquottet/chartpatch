import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../app/api/ai-sdk-starter/route";
import { COOKIE, sessionCookieValue } from "../server/identity";

const origin = "http://localhost:3000";
function request(action: string, cookie = "", source = origin) {
  return new NextRequest(`${origin}/api/ai-sdk-starter?action=${action}`, {
    method: action ? "POST" : "GET",
    headers: { origin: source, cookie },
  });
}
afterEach(() => vi.unstubAllEnvs());
describe("starter route", () => {
  it("keeps synthetic histories server-side and bound to the session and identity", async () => {
    vi.stubEnv("CHARTPATCH_MODE", "fixture");
    const start = await POST(request("donut"));
    expect(start.status).toBe(200);
    const set = start.headers.get("set-cookie")!;
    expect(set).toMatch(/HttpOnly/i);
    const key = set.split(";")[0]!;
    expect(await (await GET(request("", key))).json()).toEqual(await start.json());
    const other = `${key}; ${COOKIE}=${sessionCookieValue("analyst-b")}`;
    expect(await (await GET(request("", other))).json()).not.toHaveProperty("turn");
    expect((await POST(request("bars", other))).status).toBe(409);
    expect((await POST(request("bars"))).status).toBe(409);
    const follow = await POST(request("bars", key));
    expect(follow.status).toBe(200);
    expect((await follow.json()).turn.trace).toHaveLength(1);
    expect((await POST(request("retry", key))).status).toBe(409);
  });
  it("rejects cross-origin and unknown actions and never falls back to demo auth in live data mode", async () => {
    expect((await POST(request("donut", "", "https://example.invalid"))).status).toBe(403);
    expect((await POST(request("arbitrary"))).status).toBe(400);
    vi.stubEnv("CHARTPATCH_MODE", "thoughtspot");
    expect((await POST(request("donut"))).status).toBe(401);
    expect((await GET(request(""))).status).toBe(401);
  });
  it("requires an explicit local token before allowing a live model", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("CHARTPATCH_STARTER_LIVE", "1");
    vi.stubEnv("CHARTPATCH_STARTER_TOKEN", "synthetic-local-token");
    expect((await POST(request("donut"))).status).toBe(403);
  });
});
