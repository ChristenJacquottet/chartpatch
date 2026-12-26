import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Palette contrast (SPEC.md §10.4): every chart token must reach 3:1 against the card surface
 * (WCAG 1.4.11 non-text contrast); muted text must reach 4.5:1 against background and card.
 */
const neutral = readFileSync(resolve(__dirname, "../app/globals.css"), "utf8");
/** The site's colors, shipped as `chartpatch-lilac`. */
const lilac = readFileSync(resolve(__dirname, "../app/brand.css"), "utf8");

function block(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]),
  );
}

/** oklch(L C H [/ a]) → linear sRGB, per the CSS Color 4 reference matrices. */
function oklchToLinearRgb(value: string): [number, number, number] {
  const m = /oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(value);
  if (!m) throw new Error(`Not an oklch color: ${value}`);
  const L = Number(m[1]);
  const C = Number(m[2]);
  const h = (Number(m[3]) * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return [
    clamp(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s),
    clamp(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s),
    clamp(-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s),
  ];
}

function hexToLinearRgb(value: string): [number, number, number] {
  const channel = (i: number) => {
    const v = Number.parseInt(value.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

function luminance(value: string) {
  const [r, g, b] = value.startsWith("#") ? hexToLinearRgb(value) : oklchToLinearRgb(value);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe.each([
  ["light", block(neutral, ":root")],
  ["dark", block(neutral, ".dark")],
  ["Lilac light", block(lilac, "html:not(:has([data-neutral]))")],
  ["Lilac dark", block(lilac, "html:not(:has([data-neutral])) .dark")],
])("%s palette", (_name, tokens) => {
  it.each(Array.from({ length: 12 }, (_, i) => `chart-${i + 1}`))(
    "%s reaches 3:1 on the card surface",
    (token) => {
      expect(contrast(tokens[token]!, tokens.card!)).toBeGreaterThanOrEqual(3);
    },
  );
  it("muted text reaches 4.5:1", () => {
    expect(contrast(tokens["muted-foreground"]!, tokens.background!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tokens["muted-foreground"]!, tokens.card!)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(["card", "popover", "primary", "secondary", "accent"])(
    "text on %s reaches 4.5:1",
    (surface) => {
      expect(contrast(tokens[`${surface}-foreground`]!, tokens[surface]!)).toBeGreaterThanOrEqual(
        4.5,
      );
    },
  );
});
