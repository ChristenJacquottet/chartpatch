import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DISCUSSIONS_URL } from "@/lib/site";

const ORIGIN = "https://chartpatch.dev";
const KEY = "re_test_key";
const fetchMock = vi.fn<typeof fetch>();
const logs = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
  vi.spyOn(console, name),
);

/** A fresh module each time, so the rate limit starts empty. */
let POST: (request: Request) => Promise<Response>;

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request(`${ORIGIN}/api/waitlist`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        "x-real-ip": "203.0.113.7",
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

function configure(env: Record<string, string>) {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

/** What the route sent to Resend, by path. */
const sent = () =>
  Object.fromEntries(
    fetchMock.mock.calls.map(([url, init]) => [
      String(url).replace("https://api.resend.com", ""),
      { headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) },
    ]),
  );

const accepted = () => Promise.resolve(Response.json({ id: "synthetic" }));
const refused = () =>
  Promise.resolve(Response.json({ message: "ada@example.com" }, { status: 422 }));

beforeEach(async () => {
  configure({
    RESEND_API_KEY: "",
    RESEND_AUDIENCE_ID: "",
    WAITLIST_NOTIFY_EMAIL: "",
    WAITLIST_FROM_EMAIL: "",
  });
  fetchMock.mockReset().mockImplementation(accepted);
  vi.stubGlobal("fetch", fetchMock);
  for (const log of logs) log.mockClear();
  vi.resetModules();
  ({ POST } = await import("@/app/api/waitlist/route"));
});

afterEach(() => {
  // No request, good or bad, may leave a trace in the logs.
  for (const log of logs) expect(log).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/waitlist without Resend", () => {
  it.each([
    ["no key", { WAITLIST_NOTIFY_EMAIL: "owner@example.com" }],
    ["a key but nowhere to save to", { RESEND_API_KEY: KEY }],
  ])("says nothing was saved: %s", async (_label, env) => {
    configure(env);
    const response = await post({ email: "ada@example.com" });
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      ok: false,
      configured: false,
      fallbackUrl: DISCUSSIONS_URL,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/waitlist input", () => {
  beforeEach(() => configure({ RESEND_API_KEY: KEY, WAITLIST_NOTIFY_EMAIL: "owner@example.com" }));
  afterEach(() => expect(fetchMock).not.toHaveBeenCalled());

  it.each([
    "",
    "ada",
    "ada@example",
    "ada@@example.com",
    "ada lovelace@example.com",
    "ada@example.com, eve@example.com",
    "Ada <ada@example.com>",
    "ada@example.com\nBcc: eve@example.com",
    `${"a".repeat(250)}@example.com`,
  ])("refuses the address %j", async (email) => {
    const response = await post({ email });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ ok: false, error: "invalid", field: "email" });
  });

  it.each([
    ["company", "x".repeat(121)],
    ["stack", 7],
    ["note", "x".repeat(1001)],
  ])("refuses a bad %s", async (field, value) => {
    const response = await post({ email: "ada@example.com", [field]: value });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ field });
  });

  it.each(["", "{", "[]", "null", '"ada@example.com"'])("refuses the body %j", async (body) => {
    expect((await post(body)).status).toBe(400);
  });

  it("refuses a body over 4 KB, with or without a declared length", async () => {
    const big = { email: "ada@example.com", padding: "x".repeat(5000) };
    expect((await post(big)).status).toBe(413);
    expect((await post(big, { "content-length": "10" })).status).toBe(413);
    expect((await post("{}", { "content-length": "999999" })).status).toBe(413);
  });

  it("refuses the honeypot without claiming anything was saved", async () => {
    const response = await post({ email: "ada@example.com", website: "https://spam.example" });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      ok: false,
      error: "rejected",
      fallbackUrl: DISCUSSIONS_URL,
    });
  });

  it("refuses requests from other sites", async () => {
    const body = { email: "ada@example.com" };
    expect((await post(body, { origin: "https://evil.example" })).status).toBe(403);
  });
});

describe("POST /api/waitlist with Resend", () => {
  it("adds the contact and emails the owner", async () => {
    configure({
      RESEND_API_KEY: KEY,
      RESEND_AUDIENCE_ID: "aud/1",
      WAITLIST_NOTIFY_EMAIL: "owner@example.com",
    });
    const response = await post({
      email: " ada@example.com ",
      company: "Analytical\r\nEngines",
      note: "Line one\r\nLine two",
      website: "",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ ok: true, mode: "resend" });

    const calls = sent();
    expect(Object.keys(calls).sort()).toEqual(["/audiences/aud%2F1/contacts", "/emails"]);
    expect(calls["/audiences/aud%2F1/contacts"]!.body).toEqual({
      email: "ada@example.com",
      unsubscribed: false,
    });
    const { headers, body } = calls["/emails"]!;
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(headers.get("user-agent")).toBeTruthy();
    expect(body).toEqual({
      from: "Chartpatch <onboarding@resend.dev>",
      to: ["owner@example.com"],
      reply_to: "ada@example.com",
      subject: "Chartpatch Cloud: new early access request",
      text: "Email: ada@example.com\nCompany: Analytical Engines\nStack: not given\n\nLine one\nLine two",
    });
  });

  it("calls only what is configured, from the configured sender", async () => {
    configure({
      RESEND_API_KEY: KEY,
      WAITLIST_NOTIFY_EMAIL: "owner@example.com",
      WAITLIST_FROM_EMAIL: "Chartpatch <cloud@example.com>",
    });
    expect((await post({ email: "ada@example.com" })).status).toBe(200);
    expect(Object.keys(sent())).toEqual(["/emails"]);
    expect(sent()["/emails"]!.body.from).toBe("Chartpatch <cloud@example.com>");
  });

  it.each([
    ["/emails", refused],
    ["/contacts", refused],
    ["/contacts", () => Promise.reject(new Error("offline"))],
  ])("still succeeds when only %s fails", async (path, fail) => {
    configure({
      RESEND_API_KEY: KEY,
      RESEND_AUDIENCE_ID: "aud",
      WAITLIST_NOTIFY_EMAIL: "owner@example.com",
    });
    fetchMock.mockImplementation((url) => (String(url).endsWith(path) ? fail() : accepted()));
    const response = await post({ email: "ada@example.com" });
    expect(await response.json()).toEqual({ ok: true, mode: "resend" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("admits it when every call fails, and repeats nothing Resend said", async () => {
    configure({
      RESEND_API_KEY: KEY,
      RESEND_AUDIENCE_ID: "aud",
      WAITLIST_NOTIFY_EMAIL: "owner@example.com",
    });
    fetchMock.mockImplementation(refused);
    const response = await post({ email: "ada@example.com" });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      ok: false,
      configured: true,
      fallbackUrl: DISCUSSIONS_URL,
    });
  });

  it("slows one client down in a sliding window, and nobody else", async () => {
    vi.useFakeTimers({ now: 0, toFake: ["Date"] });
    configure({ RESEND_API_KEY: KEY, WAITLIST_NOTIFY_EMAIL: "owner@example.com" });
    const send = (ip?: string) => post({ email: "ada@example.com" }, ip ? { "x-real-ip": ip } : {});
    for (let minute = 0; minute < 8; minute++) {
      vi.setSystemTime(minute * 60_000);
      expect((await send()).status).toBe(200);
    }
    // A typo costs nothing and is still answered.
    expect((await post({ email: "ada" })).status).toBe(422);
    const blocked = await send();
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("180");
    expect((await send("203.0.113.8")).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(9);
    // The first request leaves the window after ten minutes, which frees one place.
    vi.setSystemTime(10 * 60_000);
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(429);
  });
});
