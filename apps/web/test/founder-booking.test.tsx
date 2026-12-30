import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CloudWaitlistForm } from "@/components/cloud-waitlist-form";
import { CalendarFrame, FounderBookingEmbed } from "@/components/founder-booking-embed";
import { calEmbedUrl, calLink, calThemeMessage } from "@/lib/cal-embed";
import { INTERESTS } from "@/lib/cloud-interest";
import { founderCalLink } from "@/lib/site";

const CAL = "https://cal.com/christen/chartpatch";
afterEach(() => vi.unstubAllEnvs());

describe("Cal.com links", () => {
  it.each([
    [CAL, "christen/chartpatch"],
    [`${CAL}/?duration=20`, "christen/chartpatch"],
    ["https://acme.cal.com/christen/setup", "christen/setup"],
    ["https://cal.com/team/chartpatch/setup", "team/chartpatch/setup"],
    ["https://cal.com/christen", null],
    ["https://notcal.com/christen/chartpatch", null],
    ["https://cal.com.evil.example/christen/chartpatch", null],
    ["http://cal.com/christen/chartpatch", null],
    ["https://cal.example/founder/call", null],
    ["nonsense", null],
  ])("%s → %s", (url, link) => {
    expect(calLink(url)).toBe(link);
    expect(calEmbedUrl(url, "dark") !== null).toBe(link !== null);
    vi.stubEnv("NEXT_PUBLIC_FOUNDER_BOOKING_URL", url);
    expect(founderCalLink()).toBe(link);
  });

  it("asks for the theme and the month view, and keeps what the link already says", () => {
    expect(calEmbedUrl(CAL, "dark")).toBe(`${CAL}?theme=dark&layout=month_view`);
    expect(calEmbedUrl(CAL, "light")).toBe(`${CAL}?theme=light&layout=month_view`);
    expect(calEmbedUrl(`${CAL}?duration=20&theme=light`, "dark")).toBe(
      `${CAL}?duration=20&theme=dark&layout=month_view`,
    );
  });

  it("sends the site's own colors for both themes", () => {
    const css = readFileSync(resolve(__dirname, "../app/brand.css"), "utf8");
    const { arg } = calThemeMessage("dark");
    expect(arg.theme).toBe("dark");
    expect(arg.cssVarsPerTheme.light!["cal-brand"]).toBe("#6a4df5");
    expect(arg.cssVarsPerTheme.dark!["cal-brand"]).toBe("#c9f26b");
    for (const color of Object.values(arg.cssVarsPerTheme).flatMap((vars) => Object.values(vars)))
      expect(css, color).toContain(color);
  });
});

describe("FounderBookingEmbed", () => {
  it("waits for a click before anything comes from Cal.com", () => {
    const html = renderToStaticMarkup(<FounderBookingEmbed url={CAL} />);
    expect(html).toContain("Load booking calendar");
    expect(html).toContain("20-min founder setup call with Christen");
    expect(html).toMatch(/Your schema\..*One dashboard you would like to replace\./s);
    // The only trace of Cal.com is a link, which loads nothing.
    expect(html).not.toMatch(/<iframe|<script|<link|<img|src=/);
    expect(html.match(/https:\/\/[^"]*/g)).toEqual([CAL]);
    expect(html).toMatch(/rel="noopener noreferrer"[^>]*>Open on Cal\.com/);
  });

  it.each(["light", "dark"] as const)("frames the calendar in %s", (theme) => {
    const src = calEmbedUrl(CAL, theme)!;
    const html = renderToStaticMarkup(<CalendarFrame src={src} theme={theme} />);
    expect(html).toContain(`src="${CAL}?theme=${theme}&amp;layout=month_view"`);
    expect(html).toContain('title="Book a call with Christen on Cal.com"');
    expect(html).toMatch(/sandbox="[^"]*allow-scripts/);
    expect(html).not.toContain("allow-top-navigation");
  });

  it("links out when the booking page is not on Cal.com", () => {
    const url = "https://calendar.example/christen";
    const html = renderToStaticMarkup(<FounderBookingEmbed url={url} />);
    expect(html).toContain(`href="${url}"`);
    expect(html).toContain("Pick a time");
    expect(html).not.toMatch(/Load booking calendar|<iframe|Open on Cal\.com/);
  });

  it("points to the form when there is no booking page", () => {
    const html = renderToStaticMarkup(<FounderBookingEmbed url={null} />);
    expect(html).toContain("Online booking is not open yet.");
    expect(html).toContain('href="#waitlist"');
    expect(html).not.toMatch(/<button|<iframe|https:/);
  });
});

describe("CloudWaitlistForm", () => {
  it("offers every interest once, with early access picked", () => {
    const html = renderToStaticMarkup(<CloudWaitlistForm />);
    const radios = html.match(/<input[^>]*type="radio"[^>]*>/g)!;
    expect(radios.map((radio) => /value="([^"]*)"/.exec(radio)?.[1])).toEqual(
      INTERESTS.map(({ id }) => id),
    );
    expect(radios.filter((radio) => radio.includes("checked"))).toHaveLength(1);
    expect(radios[0]).toContain("checked");
    expect(html).toMatch(/<legend[^>]*>What are you most interested in\?/);
  });
});
