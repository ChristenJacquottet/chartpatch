import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EMAIL_COLORS,
  type Email,
  earlyAccessInviteEmail,
  escapeHtml,
  founderLeadAlertEmail,
  founderSetupConfirmationEmail,
  safeHttpsUrl,
  singleLine,
  type WaitlistEntry,
  waitlistWelcomeEmail,
} from "@/lib/cloud-emails";
import { INTERESTS } from "@/lib/cloud-interest";

const BOOKING = "https://cal.example/christen/setup?a=1&b=2";
const BOOK = "https://chartpatch.dev/cloud#book";
const receivedAt = new Date("2026-12-29T19:15:00Z");
const entry: WaitlistEntry = {
  email: "ada@example.com",
  company: "Analytical Engines",
  stack: "Snowflake, Next.js",
  note: "Line one\nLine two",
  interest: "evals",
};
const alert = (over: Partial<WaitlistEntry> = {}) =>
  founderLeadAlertEmail({ entry: { ...entry, ...over }, receivedAt });

const ALL: [string, Email][] = [
  ["welcome", waitlistWelcomeEmail({ interest: "privacy-proxy", bookingUrl: BOOKING })],
  ["welcome, no booking", waitlistWelcomeEmail({ interest: "early-access" })],
  ["founder setup", founderSetupConfirmationEmail({ bookingUrl: BOOKING })],
  ["founder setup, no booking", founderSetupConfirmationEmail()],
  ["lead alert", alert()],
  [
    "invite",
    earlyAccessInviteEmail({
      firstName: "Ada",
      inviteUrl: "https://chartpatch.dev/i/1",
      bookingUrl: BOOKING,
    }),
  ],
];

const decode = (html: string) =>
  html
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
const hrefs = ({ html }: Email) =>
  [...html.matchAll(/href="([^"]*)"/g)].map((match) => decode(match[1]!));
/** The logo and the badges, which the text version leaves out. */
const CHROME = new Set(["chartpatch", "Cloud", "Founder setup", "Early access"]);
/** The words people see, without the hidden preview line. */
const words = ({ html }: Email) =>
  decode(
    html
      .slice(html.indexOf("<table"))
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<[^>]+>/g, "\n"),
  )
    .split("\n")
    .map((line) =>
      line
        .replace(/&nbsp;/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);

describe("every email", () => {
  it.each(ALL)("%s: has a one-line subject, HTML, and text that says the same", (_name, email) => {
    expect(email.subject).toBe(singleLine(email.subject, 120));
    expect(email.html).toMatch(/^<!DOCTYPE html>/);
    const text = email.text.replace(/\s+/g, " ");
    for (const line of words(email)) if (!CHROME.has(line)) expect(text).toContain(line);
    expect(email.text).not.toMatch(/<\/?[a-z]+[ >]/);
  });

  it.each(ALL)("%s: links only to https pages, or a reply", (_name, email) => {
    expect(hrefs(email).length).toBeGreaterThan(0);
    for (const href of hrefs(email)) expect(href).toMatch(/^(https:\/\/|mailto:)/);
    for (const href of hrefs(email).filter((h) => h.startsWith("https:")))
      expect(email.text).toContain(href);
  });

  it.each(ALL)("%s: works where only tables and inline styles do", (_name, { html }) => {
    expect(html).not.toMatch(/<script|<link|<form|<svg|display:\s*(flex|grid)|var\(--/i);
    // One picture, the same for everyone, so opening an email tells us nothing.
    expect([...html.matchAll(/src="([^"]*)"/g)].map((m) => m[1])).toEqual([
      "https://chartpatch.dev/apple-icon",
    ]);
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain("@media (prefers-color-scheme:dark)");
    // Gmail cuts off messages over 102 KB.
    expect(html.length).toBeLessThan(20_000);
  });

  it("uses the site's colors", () => {
    const css = readFileSync(resolve(__dirname, "../app/brand.css"), "utf8");
    const { light, dark, lime, onLime } = EMAIL_COLORS;
    const token = (from: string, name: string) =>
      new RegExp(`--${name}: (#[0-9a-f]{6});`).exec(css.slice(css.indexOf(from)))?.[1];
    const day = "\nhtml:not(:has([data-neutral])) {";
    const night = "\nhtml.dark:not(:has([data-neutral])),";
    expect(lime).toBe(token("\nhtml {", "patch"));
    expect(onLime).toBe(token("\nhtml {", "on-patch"));
    expect(light.ground).toBe(token("\nhtml {", "ground"));
    expect(light.head).toBe(token("\nhtml {", "slab"));
    expect(light.edge).toBe(token("\nhtml {", "edge"));
    expect(dark.head).toBe(token("\nhtml.dark,", "slab"));
    expect(dark.ground).toBe(token(night, "background"));
    expect(dark.edge).toBe(token(night, "input"));
    for (const [colors, from] of [
      [light, day],
      [dark, night],
    ] as const) {
      expect(colors.card).toBe(token(from, "card"));
      expect(colors.ink).toBe(token(from, "foreground"));
      expect(colors.soft).toBe(token(from, "muted-foreground"));
      expect(colors.line).toBe(token(from, "border"));
      expect(colors.box).toBe(token(from, "muted"));
    }
  });
});

describe("emails to people who signed up", () => {
  it("says one thing about each interest, and repeats nothing from the form", () => {
    const seen = new Set<string>();
    for (const { id } of INTERESTS) {
      if (id === "founder-setup") continue;
      // Extra fields, as a careless caller might pass the whole entry.
      const sloppy = { ...entry, interest: id, company: "PWNED", note: "https://evil.example" };
      const email = waitlistWelcomeEmail(sloppy);
      seen.add(email.text);
      for (const part of Object.values(email))
        expect(part).not.toMatch(/PWNED|evil\.example|Snowflake, Next\.js|ada@example/);
    }
    expect(seen.size).toBe(4);
    const setup = founderSetupConfirmationEmail({ ...entry, note: "PWNED" } as object);
    for (const part of Object.values(setup)) expect(part).not.toMatch(/PWNED|Analytical|ada@/);
  });

  it("falls back to the early access line for an interest it does not know", () => {
    const known = waitlistWelcomeEmail({ interest: "early-access" });
    for (const interest of ["<script>", "constructor", "__proto__"])
      expect(waitlistWelcomeEmail({ interest: interest as "evals" })).toEqual(known);
  });

  it("links to the booking page, or to /cloud when there is none it can trust", () => {
    for (const make of [
      (bookingUrl?: string | null) => waitlistWelcomeEmail({ interest: "evals", bookingUrl }),
      (bookingUrl?: string | null) => founderSetupConfirmationEmail({ bookingUrl }),
    ]) {
      expect(hrefs(make(BOOKING))).toContain(BOOKING);
      expect(make(BOOKING).html).not.toContain("a=1&b=2");
      for (const bad of [null, "", "http://cal.example/x", "javascript:alert(1)", "cal.com/x"]) {
        expect(hrefs(make(bad)), String(bad)).toContain(BOOK);
        // It must not promise a calendar that is not there.
        expect(make(bad).text).not.toMatch(/pick a 20|book a 20/i);
      }
    }
  });

  it("offers a way off the list in both", () => {
    for (const email of [
      waitlistWelcomeEmail({ interest: "evals" }),
      founderSetupConfirmationEmail(),
    ])
      for (const part of [email.html, email.text])
        expect(part).toContain("Reply to this email anytime to be removed");
  });
});

describe("founderLeadAlertEmail", () => {
  it("shows every answer, and what was left out", () => {
    const { subject, html, text } = alert();
    expect(subject).toBe("[Chartpatch Cloud] Chart crime evals: Analytical Engines");
    expect(html).toContain("Line one<br>Line two");
    for (const part of [
      "Track: Chart crime evals",
      "Work email: ada@example.com",
      "Company: Analytical Engines",
      "Data stack: Snowflake, Next.js",
      "Received: 29 Dec 2026, 19:15 UTC",
      "Note:\n  Line one\n  Line two",
    ])
      expect(text).toContain(part);
    const bare = alert({ company: "", stack: "", note: " " });
    expect(bare.subject).toBe("[Chartpatch Cloud] Chart crime evals: ada@example.com");
    expect(bare.text).toContain("Company: Not given\nData stack: Not given");
    expect(bare.text).toContain("Note:\n  No note.");
  });

  it("escapes everything people typed", () => {
    const attack = `<script>alert("x")</script><img src=x onerror='y'>&`;
    const { html } = alert({ company: attack, stack: attack, note: attack });
    expect(html).not.toMatch(/<script|<img src=x|onerror='/);
    expect(html).toContain(escapeHtml(attack));
    expect(escapeHtml(attack)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&lt;img src=x onerror=&#39;y&#39;&gt;&amp;",
    );
  });

  it("keeps the subject on one line, without tricks, and short", () => {
    const { subject } = alert({ company: "A\r\nBcc: eve@example.com\u2028B\u202Egnp.exe\0" });
    expect(subject).toBe("[Chartpatch Cloud] Chart crime evals: A Bcc: eve@example.com B gnp.exe");
    const long = alert({ company: "😀".repeat(200) }).subject;
    expect([...long]).toHaveLength(120);
    expect(long).toMatch(/😀…$/u);
  });

  it("keeps a forged field in the note apart from the real ones", () => {
    const { text } = alert({ note: "Work email: eve@example.com" });
    expect(text.match(/^Work email: .*$/gm)).toEqual(["Work email: ada@example.com"]);
  });

  it("writes to that address and nobody else", () => {
    const reply = (email: string) =>
      hrefs(alert({ email })).find((href) => href.startsWith("mailto:"));
    expect(reply("ada@example.com")).toBe(
      "mailto:ada@example.com?subject=Your%20Chartpatch%20Cloud%20request",
    );
    expect(reply("a?bcc=eve%40x.io&b@example.com")).toMatch(
      /^mailto:a%3Fbcc%3Deve%2540x\.io%26b@example\.com\?subject=/,
    );
  });
});

describe("earlyAccessInviteEmail", () => {
  const inviteUrl = "https://chartpatch.dev/i/1?a=1&b=2";

  it("greets by name when there is one, escaped and on one line", () => {
    expect(earlyAccessInviteEmail({ inviteUrl }).text).toContain("\n\nHi,\n\n");
    const email = earlyAccessInviteEmail({ inviteUrl, firstName: "<b>Ada</b>\r\nEve" });
    expect(email.text).toContain("Hi <b>Ada</b> Eve,");
    expect(email.html).toContain("Hi &lt;b&gt;Ada&lt;/b&gt; Eve,");
  });

  it("refuses an invite that is not a full https address", () => {
    for (const bad of ["", "http://chartpatch.dev/i", "javascript:alert(1)", "/i/1"])
      expect(() => earlyAccessInviteEmail({ inviteUrl: bad }), bad).toThrow(TypeError);
  });

  it("leaves out a bad booking link and replaces a bad docs link", () => {
    const email = earlyAccessInviteEmail({
      inviteUrl,
      docsUrl: "javascript:alert(1)",
      bookingUrl: "http://cal.example",
    });
    expect(hrefs(email)).toEqual([inviteUrl, "https://chartpatch.dev/docs"]);
  });
});

describe("safeHttpsUrl", () => {
  it.each([
    ["https://a.example/x", "https://a.example/x"],
    [" https://a.example/x ", "https://a.example/x"],
    ['https://a.example/"><script>', "https://a.example/%22%3E%3Cscript%3E"],
    ["https://chartpatch.dev@evil.example/", null],
    ["http://a.example", null],
    ["data:text/html,x", null],
    ["", null],
    [undefined, null],
  ])("%j → %j", (raw, expected) => expect(safeHttpsUrl(raw)).toBe(expected));
});
