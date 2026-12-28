import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const registry = resolve(import.meta.dirname, "../../../../../registry");
const block = readFileSync(resolve(registry, "chartpatch/patchboard/patchboard.tsx"), "utf8");
const site = ["page.tsx", "patchboard-demo.tsx", "ask-panel.tsx"].map((file) =>
  readFileSync(resolve(import.meta.dirname, file), "utf8"),
);

describe("the Patchboard block's source", () => {
  it("stays neutral: no mascot, brand color, or brand font", () => {
    expect(block).not.toMatch(/\bPatch\b/);
    expect(block).not.toMatch(/lilac|font-display|bg-ground|components\/brand/i);
  });

  it("uses theme tokens only", () => {
    for (const source of [block, ...site]) {
      expect(source).not.toMatch(/#[0-9a-f]{3,8}\b(?=["'\s;\]])/i);
      expect(source).not.toMatch(/\b(?:rgb|hsl|oklch)a?\(/);
    }
  });

  it("names no other product and embeds nothing", () => {
    for (const source of [block, ...site]) {
      expect(source).not.toMatch(/liveboard|thoughtspot|<iframe/i);
    }
  });

  it("can be copied: every import is a package or a registry alias", () => {
    const from = [...block.matchAll(/from "([^"]+)"/g)].map((match) => match[1]);
    expect(from.filter((path) => path?.startsWith("."))).toEqual([]);
    expect(new Set(from.filter((path) => path?.startsWith("@/")))).toEqual(
      new Set([
        "@/components/chartpatch/chart-card/chart-states",
        "@/components/chartpatch/chart-view/chart-view",
        "@/components/ui/button",
        "@/lib/utils",
      ]),
    );
  });

  it("leaves the network to its host, and the Ask panel does not use it at all", () => {
    expect(block).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon/);
    expect(site.join("\n")).not.toMatch(/\bfetch\(|useChat|sendBeacon/);
  });

  it("is not offered as an install, because it is not in the registry manifest", () => {
    expect(readFileSync(resolve(registry, "../registry.json"), "utf8")).not.toMatch(/patchboard/i);
    expect(site.join("\n")).not.toContain("shadcn add");
    expect(existsSync(resolve(registry, "chartpatch/bi-liveboard"))).toBe(false);
  });
});
