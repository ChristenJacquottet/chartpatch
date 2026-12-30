import { describe, expect, it } from "vitest";
import { bar, isInk, wholeLetters, withheld } from "@/app/_home/dither";

/** The share of pixels that are ink in one 8×8 tile. */
function inked(dark: number) {
  let n = 0;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) n += Number(isInk(dark, x, y));
  return n / 64;
}

describe("the model's side in dither", () => {
  it("turns darkness into that share of ink pixels", () => {
    expect(inked(0)).toBe(0);
    expect(inked(0.25)).toBe(0.25);
    expect(inked(0.5)).toBe(0.5);
    expect(inked(1)).toBe(1);
  });

  it("draws a bar exactly as long as its share", () => {
    const half = bar(40, 0.5);
    expect(half(0)).toBeGreaterThan(0.9);
    expect(half(19)).toBeGreaterThan(0.3);
    expect(half(20)).toBe(0);
  });

  it("covers withheld text with whole letters, well filled, and moves the noise", () => {
    expect([29, 30, 34, 35].map(wholeLetters)).toEqual([29, 29, 29, 35]);
    const [now, later] = [withheld(10, 0), withheld(10, 1)];
    const cells = Array.from({ length: 290 }, (_, i) => [i % 29, Math.floor(i / 29)] as const);
    const shades = cells.filter(([x]) => x % 6 < 5).map(([x, y]) => now(x, y));
    expect(Math.min(...shades)).toBeGreaterThan(0.35);
    expect(shades.reduce((a, b) => a + b) / shades.length).toBeGreaterThan(0.6);
    expect(cells.filter(([x]) => x % 6 === 5).every(([x, y]) => now(x, y) === 0)).toBe(true);
    expect(cells.some(([x, y]) => isInk(now(x, y), x, y) !== isInk(later(x, y), x, y))).toBe(true);
  });
});
