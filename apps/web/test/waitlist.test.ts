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

/** Every email the route asked Resend to send, in order. */
const emails = () =>
  fetchMock.mock.calls
    .filter(([url]) => String(url).endsWith("/emails"))
    .map(([, init]) => ({
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    }));

const accepted = () => Promise.resolve(Response.json({ id: "synthetic" }));
const refused = () =>
  Promise.resolve(Response.json({ message: "ada@example.com" }, { status: 422 }));

beforeEach(async () => {
  configure({
    RESEND_API_KEY: "",
    RESEND_AUDIENCE_ID: "",
    WAITLIST_NOTIFY_EMAIL: "",
    WAITLIST_FROM_EMAIL: "",
    WAITLIST_REPLY_TO_EMAIL: "",
    NEXT_PUBLIC_FOUNDER_BOOKING_URL: "",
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
    ["interest", "sales"],
    ["interest", "Early access"],
    ["interest", "constructor"],
    ["interest", ["evals"]],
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
    expect(await response.json()).toEqual({ ok: true, mode: "resend", confirmationSent: false });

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
      subject: "[Chartpatch Cloud] Early access: Analytical Engines",
      html: expect.stringContaining("Line one<br>Line two"),
      text: expect.stringContaining("Company: Analytical Engines\nData stack: Not given"),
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
    for (const { body } of emails()) expect(body.from).toBe("Chartpatch <cloud@example.com>");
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
    expect(await response.json()).toEqual({ ok: true, mode: "resend", confirmationSent: false });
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

describe("the confirmation to the person", () => {
  const OWNER = "owner@example.com";
  const FROM = "Chartpatch <cloud@example.com>";
  const ada = { email: "ada@example.com" };
  const live = { RESEND_API_KEY: KEY, WAITLIST_NOTIFY_EMAIL: OWNER, WAITLIST_FROM_EMAIL: FROM };
  /** The emails that went to anyone but the owner. */
  const confirmations = () => emails().filter(({ body }) => body.to[0] !== OWNER);
  const confirmed = async (response: Promise<Response>) => {
    const settled = await response;
    expect(settled.status).toBe(200);
    return ((await settled.json()) as { confirmationSent: boolean }).confirmationSent;
  };

  it("goes out after the request is saved, and repeats nothing from the form", async () => {
    configure({ ...live, NEXT_PUBLIC_FOUNDER_BOOKING_URL: "https://cal.com/christen/chartpatch" });
    const typed = { company: "PWNED Inc", stack: "PWNED stack", note: "see https://evil.example" };
    expect(await confirmed(post({ ...ada, ...typed, interest: "connectors" }))).toBe(true);
    const [alert, confirmation] = emails();
    expect(alert!.body.to).toEqual([OWNER]);
    expect(alert!.body.subject).toBe("[Chartpatch Cloud] Managed connectors: PWNED Inc");
    expect(confirmation!.body).toEqual({
      from: FROM,
      to: ["ada@example.com"],
      reply_to: OWNER,
      subject: "You’re on the Chartpatch Cloud list",
      html: expect.stringContaining("You picked managed connectors."),
      text: expect.stringContaining("https://cal.com/christen/chartpatch"),
    });
    expect(JSON.stringify(confirmation!.body)).not.toMatch(/PWNED|evil\.example/);
  });

  it.each([
    ["founder-setup", "Let’s set up your first Chartpatch board"],
    ["privacy-proxy", "You’re on the Chartpatch Cloud list"],
    ["evals", "You’re on the Chartpatch Cloud list"],
    ["early-access", "You’re on the Chartpatch Cloud list"],
    ["", "You’re on the Chartpatch Cloud list"],
  ])("answers the interest %j with its own letter", async (interest, subject) => {
    configure(live);
    expect(await confirmed(post({ ...ada, interest }))).toBe(true);
    expect(confirmations().map(({ body }) => body.subject)).toEqual([subject]);
  });

  it.each([
    "",
    "onboarding@resend.dev",
    "Chartpatch <onboarding@resend.dev>",
    "Chartpatch <hi@RESEND.dev>",
    "Chartpatch <hi@mail.resend.dev>",
    "Chartpatch",
  ])("is not sent from %j", async (from) => {
    configure({ ...live, WAITLIST_FROM_EMAIL: from });
    expect(await confirmed(post(ada))).toBe(false);
    expect(confirmations()).toEqual([]);
    expect(emails()).toHaveLength(1);
  });

  it("is not sent when nothing was saved", async () => {
    configure({ ...live, RESEND_AUDIENCE_ID: "aud" });
    fetchMock.mockImplementation(refused);
    expect((await post(ada)).status).toBe(502);
    expect(confirmations()).toEqual([]);
  });

  it("is enough with an audience alone, and goes to the reply address when there is one", async () => {
    configure({
      ...live,
      WAITLIST_NOTIFY_EMAIL: "",
      RESEND_AUDIENCE_ID: "aud",
      WAITLIST_REPLY_TO_EMAIL: "hello@example.com",
    });
    expect(await confirmed(post(ada))).toBe(true);
    expect(emails().map(({ body }) => [body.to, body.reply_to])).toEqual([
      [["ada@example.com"], "hello@example.com"],
    ]);
  });

  it.each([
    ["refused", refused],
    ["lost", () => Promise.reject(new Error("offline"))],
  ])("does not fail the request when it is %s, and is not tried again", async (_label, fail) => {
    configure(live);
    fetchMock.mockImplementation((_url, init) =>
      String(init?.body).includes('"to":["ada@example.com"]') ? fail() : accepted(),
    );
    const response = await post(ada);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, mode: "resend", confirmationSent: false });
    expect(await confirmed(post(ada))).toBe(false);
    expect(confirmations()).toHaveLength(1);
  });

  it("reaches one mailbox once per half hour, whoever asks and however it is spelled", async () => {
    vi.useFakeTimers({ now: 0, toFake: ["Date"] });
    configure(live);
    const ask = (email: string, ip: string) =>
      confirmed(post({ email, interest: "evals" }, { "x-real-ip": ip }));
    // Two at once: only one of them may write.
    expect(
      (await Promise.all([ask("ada@gmail.com", "1"), ask("ada@gmail.com", "2")])).sort(),
    ).toEqual([false, true]);
    for (const [i, email] of [
      "ADA@gmail.com",
      "ada+1@gmail.com",
      "a.d.a@googlemail.com",
    ].entries()) {
      vi.setSystemTime((i + 1) * 9 * 60_000);
      expect(await ask(email, `3${i}`), email).toBe(false);
    }
    expect(confirmations()).toHaveLength(1);
    // The owner still hears about every request, and other people are not held up.
    expect(emails()).toHaveLength(6);
    expect(await ask("a.da@example.com", "4")).toBe(true);
    expect(await ask("ada@example.com", "5")).toBe(true);
    vi.setSystemTime(30 * 60_000);
    expect(await ask("ada@gmail.com", "6")).toBe(true);
  });

  it("gives every server the same key for the same mailbox, without the address in it", async () => {
    vi.useFakeTimers({ now: 0, toFake: ["Date"] });
    configure(live);
    await post(ada);
    // A second process, with an empty memory and its own salt.
    vi.resetModules();
    ({ POST } = await import("@/app/api/waitlist/route"));
    await post({ email: "Ada+x@example.com" });
    vi.setSystemTime(30 * 60_000);
    await post(ada);
    const keys = confirmations().map(({ headers }) => headers.get("idempotency-key")!);
    expect(keys[0]).toMatch(/^waitlist-[0-9a-f]{64}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    // The owner's copy has no such key: every request counts.
    expect(emails()[0]!.headers.get("idempotency-key")).toBeNull();
  });

  it("stops writing to new people when its memory is full, instead of forgetting someone", async () => {
    vi.useFakeTimers({ now: 0, toFake: ["Date"] });
    configure(live);
    for (let i = 0; i < 5000; i++)
      await post({ email: `p${i}@example.com` }, { "x-real-ip": String(i) });
    expect(await confirmed(post({ email: "late@example.com" }, { "x-real-ip": "late" }))).toBe(
      false,
    );
    expect(await confirmed(post({ email: "p0@example.com" }, { "x-real-ip": "again" }))).toBe(
      false,
    );
    vi.setSystemTime(30 * 60_000);
    expect(await confirmed(post({ email: "late@example.com" }, { "x-real-ip": "l2" }))).toBe(true);
  });
});
