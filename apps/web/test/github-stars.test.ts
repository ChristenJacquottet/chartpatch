import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BODY, PATCH, PATCH_STITCH, STRAP } from "@/lib/brand/art";
import { ON_DARK, ON_LIGHT } from "@/lib/brand/svg";
import {
  fetchGitHubStarCount,
  formatStarCta,
  getGitHubStarCount,
  STAR_COUNT_THRESHOLD,
} from "@/lib/github-stars";

/** What the module asked Next.js to cache, when it was imported. */
const cached = vi.hoisted(() => [] as unknown[][]);
vi.mock("next/cache", () => ({
  unstable_cache: (...args: [() => unknown]) => {
    cached.push(args);
    return args[0];
  },
}));

const respond = (body: string, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(body, { status }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("formatStarCta", () => {
  const ask = { label: "★ Star on GitHub", name: "Star on GitHub" };

  it.each([null, 0, 2, 99, Number.NaN])("asks for a star when the count is %s", (count) => {
    expect(formatStarCta(count)).toEqual(ask);
  });

  it.each([
    [100, "100"],
    [999, "999"],
    [1000, "1k"],
    [1250, "1.2k"],
    [1299, "1.2k"],
    [12_345, "12.3k"],
  ])("shows %i stars as ★ %s", (count, stars) => {
    expect(formatStarCta(count)).toEqual({ label: `★ ${stars}`, name: `${stars} stars on GitHub` });
  });

  it("starts counting at 100, or at another threshold", () => {
    expect(STAR_COUNT_THRESHOLD).toBe(100);
    expect(formatStarCta(100, 101)).toEqual(ask);
    expect(formatStarCta(5, 5).label).toBe("★ 5");
  });
});

describe("the star count from GitHub", () => {
  it("comes from the public repository endpoint, with a time limit", async () => {
    const fetch = respond('{"stargazers_count":1250}');
    vi.stubGlobal("fetch", fetch);
    await expect(getGitHubStarCount()).resolves.toBe(1250);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url).toLowerCase()).toBe(
      "https://api.github.com/repos/christenjacquottet/chartpatch",
    );
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("is cached for an hour, a missing answer included", () => {
    expect(cached).toEqual([[fetchGitHubStarCount, ["github-stars"], { revalidate: 3600 }]]);
  });

  it.each([
    ["rate-limited", respond('{"message":"API rate limit exceeded"}', 403)],
    ["down", respond("Unicorn!", 503)],
    ["not sending JSON", respond("<html>")],
    ["sending null", respond("null")],
    ["sending no count", respond("{}")],
    ["sending a count that is not a number", respond('{"stargazers_count":"1250"}')],
    ["sending a negative count", respond('{"stargazers_count":-1}')],
    ["unreachable", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch failed"))],
    [
      "too slow",
      vi.fn<typeof fetch>().mockRejectedValue(new DOMException("Timed out", "TimeoutError")),
    ],
  ])("is null when GitHub is %s", async (_problem, fetch) => {
    vi.stubGlobal("fetch", fetch);
    await expect(getGitHubStarCount()).resolves.toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe.each([
  ["star-cta.svg", ON_LIGHT, ["#dcd3ff"]],
  ["star-cta-on-dark.svg", ON_DARK, ["#261c58", "#a996ff"]],
])("README banner %s", (file, paints, surfaces) => {
  const svg = readFileSync(resolve(__dirname, "../../../docs/brand", file), "utf8");

  it("draws Patch from the shared artwork in brand colors", () => {
    for (const d of [BODY, STRAP, PATCH, PATCH_STITCH]) expect(svg).toContain(`d="${d}"`);
    const allowed = [...Object.values(paints), ...surfaces];
    for (const color of svg.match(/#[0-9a-f]{3,8}\b/gi) ?? []) expect(allowed).toContain(color);
  });

  it("needs no font, script, or other file, which GitHub would block", () => {
    expect(svg).not.toMatch(/<(text|style|script|image|use|foreignObject)\b|href=|url\(/);
  });
});
