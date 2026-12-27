import type { ColorToken, Palette } from "@chartpatch/core";
import type { EChartsThemeTokens } from "./types.js";

/**
 * Palette token orderings matching `@chartpatch/react`'s `PALETTE_ORDER`.
 * Indices are 1-based (`--chart-1` .. `--chart-12`).
 */
export const PALETTE_ORDER: Record<Palette, readonly number[]> = {
  default: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  categorical: [1, 3, 5, 2, 4, 6, 7, 9, 11, 8, 10, 12],
  sequential: [1, 6, 7, 8, 9, 10, 11, 12, 2, 3, 4, 5],
  diverging: [1, 2, 6, 7, 8, 9, 10, 11, 12, 3, 4, 5],
};

/**
 * Accessible hex fallback tokens for light mode (used in DOM-free Node SSR and before CSS read).
 * Hex strings work reliably across both Canvas 2D and ECharts SSR SVG.
 */
export const DEFAULT_LIGHT_THEME_TOKENS: EChartsThemeTokens = {
  chartColors: [
    "#5b3df0",
    "#0f9d8a",
    "#c97a16",
    "#d43d8a",
    "#d95b2b",
    "#3c25b0",
    "#6b52df",
    "#8570e8",
    "#9c8ff0",
    "#1c84a3",
    "#3a9b54",
    "#6d6687",
  ],
  background: "#ffffff",
  card: "#ffffff",
  foreground: "#171717",
  mutedForeground: "#666666",
  border: "#e5e5e5",
  popover: "#ffffff",
  popoverForeground: "#171717",
  fontFamily: "ui-sans-serif, system-ui, -apple-system, sans-serif",
  dark: false,
};

/** Accessible hex fallback tokens for dark mode. */
export const DEFAULT_DARK_THEME_TOKENS: EChartsThemeTokens = {
  chartColors: [
    "#8b7cff",
    "#4fd1b5",
    "#eab34d",
    "#f472b6",
    "#fb923c",
    "#6d5ce7",
    "#9c8eff",
    "#b8afff",
    "#d4ceff",
    "#5cc4e8",
    "#6ee799",
    "#a19cb8",
  ],
  background: "#141414",
  card: "#1f1f1f",
  foreground: "#fafafa",
  mutedForeground: "#a3a3a3",
  border: "#333333",
  popover: "#262626",
  popoverForeground: "#fafafa",
  fontFamily: "ui-sans-serif, system-ui, -apple-system, sans-serif",
  dark: true,
};

/** Merge partial theme tokens over the appropriate light or dark defaults. */
export function mergeThemeTokens(partial?: Partial<EChartsThemeTokens>): EChartsThemeTokens {
  const base = partial?.dark ? DEFAULT_DARK_THEME_TOKENS : DEFAULT_LIGHT_THEME_TOKENS;
  if (!partial) return base;
  const chartColors =
    partial.chartColors && partial.chartColors.length > 0
      ? base.chartColors.map((fallback, i) => partial.chartColors?.[i] || fallback)
      : base.chartColors;
  return {
    chartColors,
    background: partial.background || base.background,
    card: partial.card || base.card,
    foreground: partial.foreground || base.foreground,
    mutedForeground: partial.mutedForeground || base.mutedForeground,
    border: partial.border || base.border,
    popover: partial.popover || base.popover,
    popoverForeground: partial.popoverForeground || base.popoverForeground,
    fontFamily: partial.fontFamily || base.fontFamily,
    dark: partial.dark ?? base.dark,
  };
}

/** Resolve a `chart-N` token or palette index to a concrete color from `tokens`. */
export function selectPaletteColor(
  tokens: EChartsThemeTokens,
  palette: Palette,
  index: number,
  overrideToken?: ColorToken,
): string {
  if (overrideToken) {
    const n = Number(overrideToken.slice("chart-".length));
    if (Number.isInteger(n) && n >= 1 && n <= 12) {
      return tokens.chartColors[n - 1] ?? tokens.chartColors[0] ?? "#5b3df0";
    }
  }
  const order = PALETTE_ORDER[palette];
  const tokenNum = order[index % order.length] ?? 1;
  return tokens.chartColors[tokenNum - 1] ?? tokens.chartColors[0] ?? "#5b3df0";
}
