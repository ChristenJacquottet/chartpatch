/**
 * Cal.com in an iframe, without Cal.com's script on our page.
 *
 * The frame shows the ordinary booking page, not its `/embed` twin: that one stays invisible until
 * Cal.com's own loader greets it. The `theme` parameter gives it the right mode from the start.
 * Once the page speaks up, `calThemeMessage` adds our colors, in the format Cal.com's embed API
 * uses (`cssVarsPerTheme`). If Cal.com ever ignores that message, people still get a working
 * calendar in Cal.com's own colors.
 */
export type CalTheme = "light" | "dark";

/** `user/event` for a Cal.com event link, or null for any other address. */
export function calLink(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.port || !/(^|\.)cal\.com$/.test(url.hostname)) return null;
    return /^\/((?:team\/)?[\w.+-]+\/[\w.+-]+)\/?$/.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** The address the frame opens, or null when the link is not a Cal.com event. */
export function calEmbedUrl(raw: string, theme: CalTheme): string | null {
  if (!calLink(raw)) return null;
  const url = new URL(raw);
  url.searchParams.set("theme", theme);
  url.searchParams.set("layout", "month_view");
  return url.href;
}

/** Values from app/brand.css, which a frame on another site cannot read. */
const COLORS: Record<CalTheme, Record<string, string>> = {
  light: {
    "cal-brand": "#6a4df5",
    "cal-brand-emphasis": "#241a4a",
    "cal-brand-text": "#ffffff",
    "cal-bg": "#ffffff",
    "cal-bg-muted": "#ffffff",
    "cal-bg-subtle": "#f3efff",
    "cal-bg-emphasis": "#e6deff",
    "cal-text": "#241a4a",
    "cal-text-emphasis": "#241a4a",
    "cal-text-subtle": "#5d5484",
    "cal-text-muted": "#5d5484",
    "cal-border": "#cfc5ee",
    "cal-border-subtle": "#ddd5f5",
    "cal-border-booker": "#ddd5f5",
    // The page around the calendar.
    sidebar: "#ffffff",
  },
  dark: {
    "cal-brand": "#c9f26b",
    "cal-brand-emphasis": "#d3f089",
    "cal-brand-text": "#1a1238",
    "cal-bg": "#261c58",
    "cal-bg-muted": "#261c58",
    "cal-bg-subtle": "#2f2468",
    "cal-bg-emphasis": "#3e317e",
    "cal-text": "#f1ecff",
    "cal-text-emphasis": "#f1ecff",
    "cal-text-subtle": "#b5abdb",
    "cal-text-muted": "#b5abdb",
    "cal-border": "#54459a",
    "cal-border-subtle": "#42357f",
    "cal-border-booker": "#42357f",
    sidebar: "#261c58",
  },
};

/** Switches the mode and the colors of an open calendar, without reloading it. */
export const calThemeMessage = (theme: CalTheme) => ({
  originator: "CAL",
  method: "ui",
  arg: { theme, cssVarsPerTheme: COLORS },
});
