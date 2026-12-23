import type { ColorToken, Palette } from "@chartpatch/core";

/**
 * Palettes are orderings of the host theme's `--chart-N` tokens; they never introduce raw
 * colors. Sequential and diverging palettes rely on the Chartpatch theme defining tokens
 * 6–12 as ramps; with a stock shadcn theme the first five tokens still apply.
 */
export const PALETTE_ORDER: Record<Palette, readonly number[]> = {
  default: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  categorical: [1, 3, 5, 2, 4, 6, 7, 9, 11, 8, 10, 12],
  sequential: [1, 6, 7, 8, 9, 10, 11, 12, 2, 3, 4, 5],
  diverging: [1, 2, 6, 7, 8, 9, 10, 11, 12, 3, 4, 5],
};

export function tokenColor(token: ColorToken | number): string {
  const n = typeof token === "number" ? token : Number(token.slice("chart-".length));
  return `var(--chart-${n})`;
}

export function paletteColor(palette: Palette, index: number): string {
  const order = PALETTE_ORDER[palette];
  return tokenColor(order[index % order.length] ?? 1);
}
