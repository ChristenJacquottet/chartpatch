import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ICONS } from "@/lib/brand/art";
import { appIcon, brandFiles } from "@/lib/brand/svg";
import { items } from "../../../registry/items";

const root = resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8").replaceAll("\r\n", "\n");
const css = read("apps/web/app/brand.css");

/** Every custom property set by rules with exactly this selector. */
function tokens(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of css.split(`\n${selector} {`).slice(1))
    for (const m of part.slice(0, part.indexOf("}")).matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6});/g))
      out[m[1]!] = m[2]!;
  return out;
}
const light = {
  ...tokens("html"),
  ...tokens("html:not(:has([data-neutral]))"),
};
const dark = {
  ...light,
  ...tokens("html.dark,\nhtml .dark"),
  ...tokens("html.dark:not(:has([data-neutral])),\nhtml:not(:has([data-neutral])) .dark"),
};

function contrast(a: string, b: string) {
  const [hi, lo] = [a, b]
    .map((hex) => {
      const [r, g, bl] = [1, 3, 5].map((i) => {
        const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    })
    .sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("brand files", () => {
  it("match the art they are made from (run `pnpm brand:assets`)", () => {
    for (const [name, svg] of Object.entries(brandFiles()))
      expect(read(`docs/brand/${name}`) === svg, name).toBe(true);
    expect(read("apps/web/app/icon.svg") === appIcon(22), "app/icon.svg").toBe(true);
  });

  it("follow the one icon rule: solid ink with a single patch-colored piece", () => {
    for (const [name, shapes] of Object.entries(ICONS)) {
      const paints = shapes.flatMap((s) => [s.fill, s.stroke]).filter(Boolean);
      expect(new Set([...paints, "paper"]), name).toEqual(new Set(["ink", "patch", "paper"]));
      const accents = shapes.filter((s) => s.fill === "patch" || (!s.fill && s.stroke === "patch"));
      expect(accents.length, name).toBe(1);
    }
  });
});

describe.each([
  ["light", light],
  ["dark", dark],
])("%s brand colors", (_name, t) => {
  it.each(Array.from({ length: 12 }, (_, i) => `chart-${i + 1}`))("%s reaches 3:1", (token) => {
    expect(contrast(t[token]!, t.card!)).toBeGreaterThanOrEqual(3);
  });
  it.each([
    ["on-ground", "ground"],
    ["on-pop", "pop"],
    ["on-paper", "paper"],
    ["on-patch", "patch"],
    ["on-slab", "slab"],
    ["on-slab-soft", "slab"],
    ["stamp", "paper"],
    ["wall-mark", "wall"],
    ["foreground", "background"],
    ["muted-foreground", "background"],
    ["muted-foreground", "card"],
    ["muted-foreground", "muted"],
    ["primary-foreground", "primary"],
    ["secondary-foreground", "secondary"],
    ["accent-foreground", "accent"],
    ["destructive", "card"],
  ])("%s text on %s reaches 4.5:1", (text, surface) => {
    expect(contrast(t[text]!, t[surface]!)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("install messages", () => {
  const built: { items: { name: string; docs?: string; registryDependencies?: string[] }[] } =
    JSON.parse(read("registry.json"));
  const dependencies = (name: string, seen = new Set<string>()): Set<string> => {
    const item = built.items.find((i) => i.name === name);
    for (const ref of item?.registryDependencies ?? []) {
      // owner/repo/<item>#<tag>; a bare name is one of shadcn's own components.
      const dep = /\/([a-z-]+)#/.exec(ref)?.[1];
      if (dep && !seen.has(dep)) {
        seen.add(dep);
        dependencies(dep, seen);
      }
    }
    return seen;
  };

  // The CLI prints the messages of an item and all its dependencies, so the banner must live on
  // exactly one shared dependency to appear once.
  it("print one banner, then a line for each block", () => {
    const banners = items.filter((i) => i.docs?.includes("▃▅█"));
    expect(banners.map((i) => i.name)).toEqual(["chart-card"]);
    for (const block of items.filter((i) => i.type === "registry:block")) {
      expect(block.docs, block.name).toMatch(
        new RegExp(`^◗ ● ${block.name} copied to your repo\\n {4}\\S`),
      );
      expect(dependencies(block.name).has("chart-card"), block.name).toBe(true);
    }
  });
});
