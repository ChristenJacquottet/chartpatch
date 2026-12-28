import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkRequests } from "../../../packages/ai-sdk/examples/starter";
import { GET, POST } from "../app/api/ai-sdk-starter/route";
import {
  mergeTurns,
  privacyShield,
  type StarterState,
  splitJson,
  turnTitle,
} from "../app/examples/ai-sdk-starter/wire";
import { COOKIE, sessionCookieValue } from "../server/identity";

const origin = "http://localhost:3000";
function request(action: string, cookie = "", source = origin) {
  return new NextRequest(`${origin}/api/ai-sdk-starter?action=${action}`, {
    method: action ? "POST" : "GET",
    headers: { origin: source, cookie },
  });
}
const cookieOf = (response: Response) => response.headers.get("set-cookie")!.split(";")[0]!;
const read = async (response: Response): Promise<StarterState> => response.json();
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
    // Someone else's cookie never continues the thread: they get their own, with one turn in it.
    const taken = await read(await POST(request("bars", other)));
    expect(taken.turns).toHaveLength(1);
    expect(taken.turn?.trace.map((r) => r.tool)).toEqual(["query", "chart"]);
    const follow = await POST(request("bars", key));
    expect(follow.status).toBe(200);
    const body = await read(follow);
    expect(body.turn?.trace).toHaveLength(1);
    expect(body.viewer).not.toBe(taken.viewer);
  });

  it.each([
    ["bars", ["query", "proposed", "accepted"]],
    ["repeat", ["query", "proposed", "refused", "proposed", "refused", "fallback"]],
  ])("runs %s as the very first turn", async (action, kinds) => {
    const response = await POST(request(action));
    expect(response.status).toBe(200);
    const body = await read(response);
    expect(body.turn?.steps.map((s) => s.kind)).toEqual(kinds);
    expect(body.turn?.privacy).toMatchObject({ checked: true, cellsFound: 0 });
    expect(body.sessionNotice).toBeUndefined();
  });

  it("returns the whole conversation, continues it, and forgets it on reset", async () => {
    const first = await POST(request("donut"));
    const second = await POST(request("repeat", cookieOf(first)));
    const third = await POST(request("retry", cookieOf(second)));
    const key = cookieOf(third);
    const restored = await read(await GET(request("", key)));
    expect(restored.turns.map((t) => t.intent)).toEqual(["donut", "repeat", "repeat"]);
    expect(restored.turn).toEqual(restored.turns[2]);
    // One query for the thread: the follow-ups reuse its dataset.
    expect(restored.turns.map((t) => t.trace.length)).toEqual([3, 2, 2]);
    const reset = await POST(request("reset", key));
    expect((await read(reset)).turns).toEqual([]);
    expect(reset.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
    expect((await read(await GET(request("", key)))).turns).toEqual([]);
  });

  it("starts a new session with a notice when the old one is gone", async () => {
    const first = await POST(request("donut"));
    const stale = cookieOf(first);
    await POST(request("bars", stale));
    // The follow-up above replaced the session, so this cookie now names nothing.
    const lost = await POST(request("bars", stale));
    expect(lost.status).toBe(200);
    const body = await read(lost);
    expect(body.sessionNotice).toMatch(/no longer has the earlier session/);
    expect(body.turn?.sessionNotice).toBe(body.sessionNotice);
    expect(body.turns).toHaveLength(1);
    // The browser also drops an expired cookie; the page then says it was continuing.
    const expired = await read(await POST(request("bars&continues=1")));
    expect(expired.sessionNotice).toBe(body.sessionNotice);
  });

  it("keeps going past a full thread and keeps the finished turns", async () => {
    let key = "";
    let body: StarterState | undefined;
    for (let i = 0; i < 10 && !body?.sessionNotice; i++) {
      const response = await POST(request("repeat", key));
      expect(response.status).toBe(200);
      key = cookieOf(response);
      body = await read(response);
    }
    expect(body?.sessionNotice).toMatch(/was full/);
    expect(body?.turns.length).toBeGreaterThan(5);
    expect(body?.turn?.trace[0]?.tool).toBe("query");
  });

  it("takes a typed question only in live mode", async () => {
    expect((await POST(request("ask"))).status).toBe(400);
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

describe("starter wire helpers", () => {
  it("claims zero rows only for a fully checked turn with nothing found", async () => {
    const { turn } = await read(await POST(request("donut")));
    if (turn?.result.status !== "complete") throw new Error("Expected a chart.");
    const { dataset } = turn.result;
    expect(privacyShield(turn.privacy)).toEqual({
      tone: "clear",
      title: "0 data rows sent to the model",
      detail: "3 requests checked",
    });
    // Plant one real row value in the first request: the claim must go.
    const [query, ...rest] = turn.trace;
    const planted = [{ ...query!, prompt: [query!.prompt, "Kestrel Studio"] }, ...rest];
    const leak = privacyShield(checkRequests(planted, dataset));
    expect(leak).toMatchObject({ tone: "leak", title: "1 row value found in model requests" });
    const unchecked = [
      undefined,
      checkRequests(turn.trace),
      checkRequests([], dataset),
      { ...turn.privacy, checkedRequests: 2 },
    ];
    for (const check of unchecked) {
      expect(privacyShield(check).tone).toBe("unknown");
      expect(privacyShield(check).title).not.toMatch(/0 data rows/);
    }
  });

  it("names finished turns by what happened", async () => {
    const titles = [];
    for (const action of ["donut", "bars", "repeat"])
      titles.push(turnTitle((await read(await POST(request(action)))).turn!));
    expect(titles).toEqual([
      "Donut refused → bar chart",
      "Bar chart, first try",
      "Donut refused twice → exact table",
    ]);
  });

  it("keeps the turns on screen when the server lost them, but never another viewer's", async () => {
    const before = await read(await POST(request("donut")));
    const after = await read(await POST(request("bars&continues=1")));
    expect(mergeTurns(before, after).map((t) => t.intent)).toEqual(["donut", "bars"]);
    expect(mergeTurns(after, after)).toEqual(after.turns);
    expect(mergeTurns({ ...before, viewer: "someone-else" }, after)).toEqual(after.turns);
    expect(mergeTurns(undefined, after)).toEqual(after.turns);
  });

  it("cuts JSON around one value without changing a character", () => {
    const root = { prompt: [{ role: "user" }, { role: "user" }], tools: { a: [1, 2] } };
    const text = JSON.stringify(root, null, 2);
    const message = splitJson(root, ["prompt", 1]);
    expect(message.join("")).toBe(text);
    expect(message[1]).toBe('    {\n      "role": "user"\n    }\n');
    expect(message[2].startsWith("  ],")).toBe(true);
    const field = splitJson(root, ["tools", "a"]);
    expect(field.join("")).toBe(text);
    expect(field[1]).toBe('    "a": [\n      1,\n      2\n    ]\n');
    expect(splitJson(root, ["missing", "a"])).toEqual([text, "", ""]);
  });
});
