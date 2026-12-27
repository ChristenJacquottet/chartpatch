import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getLlmsTxt } from "@/app/llms.txt/route";
import {
  captureEvent,
  capturePageview,
  DEFAULT_POSTHOG_HOST,
  resolvePostHogHost,
  sanitizePageUrl,
  sanitizeReferringDomain,
} from "@/lib/analytics";
import { DOC_ORDER, getDoc, markdownFor, OPTIONAL_DOCS } from "@/lib/docs";

interface BrowserStubOptions {
  href?: string;
  referrer?: string;
  doNotTrack?: string | null;
  windowDoNotTrack?: string;
  globalPrivacyControl?: boolean;
  sendBeacon?: ((url: string, data?: BodyInit | null) => boolean) | undefined;
  fetch?: typeof fetch;
}

function stubBrowser(options: BrowserStubOptions = {}) {
  const href = options.href ?? "https://chartpatch.dev/docs";
  const parsed = new URL(href);
  const sendBeaconMock = "sendBeacon" in options ? options.sendBeacon : vi.fn(() => true);
  const fetchMock =
    options.fetch ??
    (vi.fn(() => Promise.resolve(new Response(null, { status: 200 }))) as unknown as typeof fetch);

  const storageTrap = new Proxy(
    {},
    {
      get(_target, prop) {
        throw new Error(`Storage must never be accessed: ${String(prop)}`);
      },
      set(_target, prop) {
        throw new Error(`Storage must never be written: ${String(prop)}`);
      },
    },
  );

  const doc = {
    referrer: options.referrer ?? "",
  };
  Object.defineProperty(doc, "cookie", {
    get() {
      throw new Error("document.cookie must never be read");
    },
    set() {
      throw new Error("document.cookie must never be written");
    },
  });

  const nav: Record<string, unknown> = {
    doNotTrack: options.doNotTrack ?? null,
    globalPrivacyControl: options.globalPrivacyControl ?? false,
  };
  if (sendBeaconMock !== undefined) {
    nav.sendBeacon = sendBeaconMock;
  }

  const win: Record<string, unknown> = {
    location: {
      href: parsed.href,
      origin: parsed.origin,
      pathname: parsed.pathname,
      hostname: parsed.hostname,
    },
  };
  if (options.windowDoNotTrack !== undefined) {
    win.doNotTrack = options.windowDoNotTrack;
  }

  vi.stubGlobal("window", win);
  vi.stubGlobal("navigator", nav);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("localStorage", storageTrap);
  vi.stubGlobal("sessionStorage", storageTrap);
  vi.stubGlobal("fetch", fetchMock);

  return {
    sendBeacon: sendBeaconMock as ReturnType<typeof vi.fn> | undefined,
    fetch: fetchMock as unknown as ReturnType<typeof vi.fn>,
  };
}

function walkSourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name === ".next") continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name)) {
      results.push(full);
    }
  }
  return results;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "");
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("cookieless PostHog analytics", () => {
  it("is a complete no-op when NEXT_PUBLIC_POSTHOG_KEY is unset or blank", () => {
    const { sendBeacon, fetch } = stubBrowser();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});

    expect(capturePageview()).toBe(false);
    expect(captureEvent("github_clicked", { location: "header" })).toBe(false);

    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "   ");
    expect(capturePageview()).toBe(false);
    expect(
      captureEvent("install_command_copied", { item: "bar-basic", surface: "home-hero" }),
    ).toBe(false);

    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleLog).not.toHaveBeenCalled();
  });

  it("validates NEXT_PUBLIC_POSTHOG_HOST strictly to https://", () => {
    expect(resolvePostHogHost()).toBe(DEFAULT_POSTHOG_HOST);
    expect(resolvePostHogHost("   ")).toBe(DEFAULT_POSTHOG_HOST);
    expect(resolvePostHogHost(" https://eu.i.posthog.com/// ")).toBe("https://eu.i.posthog.com");
    expect(resolvePostHogHost("https://chartpatch.dev/ingest/")).toBe(
      "https://chartpatch.dev/ingest",
    );

    expect(resolvePostHogHost("http://us.i.posthog.com")).toBeNull();
    expect(resolvePostHogHost("javascript:alert(1)")).toBeNull();
    expect(resolvePostHogHost("https://user:pass@us.i.posthog.com")).toBeNull();
    expect(resolvePostHogHost("not a url")).toBeNull();

    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test_key");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "http://insecure.example.com");
    const { sendBeacon, fetch } = stubBrowser();
    expect(capturePageview()).toBe(false);
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["navigator.doNotTrack = '1'", { doNotTrack: "1" }],
    ["navigator.doNotTrack = 'yes'", { doNotTrack: "yes" }],
    ["window.doNotTrack = '1'", { windowDoNotTrack: "1" }],
    ["navigator.globalPrivacyControl = true", { globalPrivacyControl: true }],
  ])("honors privacy signal %s and emits zero requests", (_label, browserOpts) => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test_key");
    const { sendBeacon, fetch } = stubBrowser(browserOpts);

    expect(capturePageview()).toBe(false);
    expect(captureEvent("video_played", { videoId: "launch-hero-16x9" })).toBe(false);
    expect(captureEvent("workbench_crime_triggered", { crimeId: "partial-donut" })).toBe(false);
    expect(sendBeacon).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("strips ?spec=..., arbitrary query strings, and #s=... hashes while keeping UTM/ref params", () => {
    const canarySpec = "CANARY_SECRET_ROW_999999";
    const canaryHash = "CANARY_PASTED_CSV_SALARY_420000";
    const url =
      `https://chartpatch.dev/playground?spec=${canarySpec}&token=abc123&theme=dark` +
      `&utm_source=hn&utm_medium=social&utm_campaign=launch&utm_content=hero&utm_term=charts&ref=frontpage` +
      `#s=${canaryHash}`;

    const sanitized = sanitizePageUrl(url);
    expect(sanitized).toEqual({
      pathname: "/playground",
      currentUrl:
        "https://chartpatch.dev/playground?utm_source=hn&utm_medium=social&utm_campaign=launch&utm_content=hero&utm_term=charts&ref=frontpage",
      campaign: {
        utm_source: "hn",
        utm_medium: "social",
        utm_campaign: "launch",
        utm_content: "hero",
        utm_term: "charts",
        ref: "frontpage",
      },
    });
    expect(JSON.stringify(sanitized)).not.toContain(canarySpec);
    expect(JSON.stringify(sanitized)).not.toContain(canaryHash);
    expect(JSON.stringify(sanitized)).not.toContain("token");
    expect(JSON.stringify(sanitized)).not.toContain("theme");
  });

  it("reduces referrers to external hostname only", () => {
    expect(
      sanitizeReferringDomain(
        "https://news.ycombinator.com/item?id=123456&secret=xyz#comment",
        "chartpatch.dev",
      ),
    ).toBe("news.ycombinator.com");
    expect(
      sanitizeReferringDomain("https://chartpatch.dev/docs/mcp", "chartpatch.dev"),
    ).toBeUndefined();
    expect(sanitizeReferringDomain("", "chartpatch.dev")).toBeUndefined();
    expect(sanitizeReferringDomain("javascript:alert(1)", "chartpatch.dev")).toBeUndefined();
  });

  it("sends $process_person_profile: false, touches no cookies/storage, and scrubs sensitive URLs", () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test_key_123");
    const canary = "CANARY_PRIVATE_SPEC_DATA_88123";
    const { sendBeacon, fetch } = stubBrowser({
      href: `https://chartpatch.dev/playground?spec=${canary}&utm_source=github#s=${canary}`,
      referrer: `https://github.com/private-org/private-repo?token=${canary}`,
    });

    // stubBrowser installs throwing traps on document.cookie, localStorage, and sessionStorage:
    // any access would immediately throw and fail this test.
    expect(capturePageview()).toBe(true);
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();

    const [endpoint, rawBody] = sendBeacon!.mock.calls[0] as [string, string];
    expect(endpoint).toBe("https://us.i.posthog.com/capture/");
    expect(rawBody).not.toContain(canary);
    expect(rawBody).not.toContain("private-org");
    expect(rawBody).not.toContain("private-repo");

    const parsed = JSON.parse(rawBody) as {
      api_key: string;
      event: string;
      distinct_id: string;
      properties: Record<string, unknown>;
      timestamp: string;
    };

    expect(parsed.api_key).toBe("phc_test_key_123");
    expect(parsed.event).toBe("$pageview");
    expect(parsed.distinct_id).toMatch(/^anon_/);
    expect(parsed.properties).toEqual({
      $pathname: "/playground",
      $current_url: "https://chartpatch.dev/playground?utm_source=github",
      $referring_domain: "github.com",
      utm_source: "github",
      $process_person_profile: false,
    });
    expect(Number.isNaN(Date.parse(parsed.timestamp))).toBe(false);
  });

  it("generates a fresh ephemeral in-memory distinct_id across page reloads", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test_key_123");
    const first = stubBrowser();
    vi.resetModules();
    const modA = await import("@/lib/analytics");
    expect(modA.captureEvent("github_clicked", { location: "header" })).toBe(true);
    expect(modA.captureEvent("github_clicked", { location: "footer" })).toBe(true);

    const idA1 = (
      JSON.parse(first.sendBeacon!.mock.calls[0]![1] as string) as { distinct_id: string }
    ).distinct_id;
    const idA2 = (
      JSON.parse(first.sendBeacon!.mock.calls[1]![1] as string) as { distinct_id: string }
    ).distinct_id;
    expect(idA1).toBe(idA2);

    // Simulating a page reload resets module memory without reading storage/cookies.
    const second = stubBrowser();
    vi.resetModules();
    const modB = await import("@/lib/analytics");
    expect(modB.captureEvent("github_clicked", { location: "header" })).toBe(true);
    const idB = (
      JSON.parse(second.sendBeacon!.mock.calls[0]![1] as string) as { distinct_id: string }
    ).distinct_id;
    expect(idB).not.toBe(idA1);
  });

  it("falls back to fetch(..., { keepalive: true, credentials: 'omit' }) when sendBeacon is absent or returns false", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test_key_123");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://eu.i.posthog.com/");

    const { fetch: fetch1 } = stubBrowser({ sendBeacon: undefined });
    expect(
      captureEvent("install_command_copied", { item: "bar-basic", surface: "home-hero" }),
    ).toBe(true);
    expect(fetch1).toHaveBeenCalledTimes(1);
    const [url1, init1] = fetch1.mock.calls[0] as [string, RequestInit];
    expect(url1).toBe("https://eu.i.posthog.com/capture/");
    expect(init1.method).toBe("POST");
    expect(init1.keepalive).toBe(true);
    expect(init1.credentials).toBe("omit");
    expect(init1.headers).toEqual({ "content-type": "text/plain" });
    const body1 = JSON.parse(String(init1.body)) as {
      event: string;
      properties: Record<string, unknown>;
    };
    expect(body1.event).toBe("install_command_copied");
    expect(body1.properties).toEqual({
      item: "bar-basic",
      surface: "home-hero",
      $process_person_profile: false,
    });

    // When sendBeacon returns false, also falls back to fetch and swallows rejected promises quietly.
    const rejectedFetch = vi.fn(() =>
      Promise.reject(new Error("offline")),
    ) as unknown as typeof fetch;
    const { sendBeacon: falseBeacon } = stubBrowser({
      sendBeacon: vi.fn(() => false),
      fetch: rejectedFetch,
    });
    expect(captureEvent("video_downloaded", { videoId: "launch-hero-16x9" })).toBe(true);
    expect(falseBeacon).toHaveBeenCalledTimes(1);
    expect(rejectedFetch).toHaveBeenCalledTimes(1);
    await Promise.resolve();
  });

  it("supports all five minimal high-signal custom events with $process_person_profile: false", () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test_key_123");
    const { sendBeacon } = stubBrowser();

    captureEvent("install_command_copied", { item: "analytics-workbench", surface: "blocks" });
    captureEvent("video_played", { videoId: "five-chart-crimes-1x1" });
    captureEvent("video_downloaded", { videoId: "five-chart-crimes-1x1" });
    captureEvent("workbench_crime_triggered", { crimeId: "stack-averages" });
    captureEvent("github_clicked", { location: "footer" });

    expect(sendBeacon).toHaveBeenCalledTimes(5);
    const payloads = sendBeacon!.mock.calls.map(
      (call) =>
        JSON.parse(String(call[1])) as { event: string; properties: Record<string, unknown> },
    );

    expect(payloads.map((p) => p.event)).toEqual([
      "install_command_copied",
      "video_played",
      "video_downloaded",
      "workbench_crime_triggered",
      "github_clicked",
    ]);
    for (const p of payloads) {
      expect(p.properties.$process_person_profile).toBe(false);
    }
  });
});

describe("zero-telemetry package & registry boundary", () => {
  const repoRoot = path.resolve(import.meta.dirname, "../../..");

  it("never references PostHog or apps/web analytics in packages/ or registry/", () => {
    const dirs = [path.join(repoRoot, "packages"), path.join(repoRoot, "registry")];
    const files = dirs.flatMap((dir) => walkSourceFiles(dir));
    expect(files.length).toBeGreaterThan(20);

    for (const file of files) {
      const content = readFileSync(file, "utf8");
      expect(content, path.relative(repoRoot, file)).not.toMatch(
        /posthog|NEXT_PUBLIC_POSTHOG|@\/lib\/analytics/i,
      );
    }
  });

  it("wires /docs/privacy into DOC_ORDER, Markdown twins, and /llms.txt with full event disclosure", async () => {
    expect(DOC_ORDER).toContain("privacy");
    expect(OPTIONAL_DOCS).not.toContain("privacy");

    const doc = getDoc("privacy");
    expect(doc).not.toBeNull();
    expect(doc?.title).toBe("Privacy");
    expect(markdownFor("/docs/privacy")).toBe(doc?.body);

    for (const token of [
      "$process_person_profile: false",
      "$pageview",
      "install_command_copied",
      "video_played",
      "video_downloaded",
      "workbench_crime_triggered",
      "github_clicked",
      "apps/web/lib/analytics.ts",
    ]) {
      expect(doc?.body, token).toContain(token);
    }

    const llms = await getLlmsTxt().text();
    const docsSection = llms.slice(llms.indexOf("## Docs"), llms.indexOf("## Optional"));
    expect(docsSection).toContain("/docs/privacy.md");
  });
});
