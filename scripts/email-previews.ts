/**
 * Screenshots of the four Chartpatch Cloud emails (apps/web/lib/cloud-emails.ts), light, dark, and
 * at phone width, with made-up people. It sends nothing and opens no route on the site.
 *
 * Usage: pnpm emails:preview <folder>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { appIcon } from "../apps/web/lib/brand/svg.ts";
import {
  earlyAccessInviteEmail,
  founderLeadAlertEmail,
  founderSetupConfirmationEmail,
  waitlistWelcomeEmail,
} from "../apps/web/lib/cloud-emails.ts";

const folder = process.argv[2];
if (!folder) {
  console.error("Usage: pnpm emails:preview <folder>");
  process.exit(1);
}
const out = path.resolve(folder);
mkdirSync(out, { recursive: true });

const bookingUrl = "https://cal.com/christen-jacquottet/chartpatch";
const EMAILS = {
  "1-waitlist-welcome": waitlistWelcomeEmail({ interest: "privacy-proxy", bookingUrl }),
  "2-founder-setup": founderSetupConfirmationEmail({ bookingUrl }),
  "3-founder-lead-alert": founderLeadAlertEmail({
    receivedAt: new Date("2026-12-29T19:15:00Z"),
    entry: {
      email: "ada@example.com",
      company: "Example Analytics",
      stack: "Snowflake, Next.js, Vercel AI SDK",
      note: "We have 40 dashboards and nobody trusts them.\nTime zone: London. Mornings suit us best.",
      interest: "founder-setup",
    },
  }),
  "4-early-access-invite": earlyAccessInviteEmail({
    firstName: "Ada",
    inviteUrl: "https://chartpatch.dev/cloud?invite=sample",
    bookingUrl,
  }),
};
const VIEWS = [
  { suffix: "", width: 720, colorScheme: "light" },
  { suffix: "-dark", width: 720, colorScheme: "dark" },
  { suffix: "-phone", width: 375, colorScheme: "light" },
] as const;

const browser = await chromium.launch();
await Promise.all(
  VIEWS.map(async ({ suffix, width, colorScheme }) => {
    const page = await browser.newPage({
      viewport: { width, height: 600 },
      colorScheme,
      deviceScaleFactor: 2,
    });
    // The one picture in the emails, drawn from the same art, so this works offline.
    await page.route("**/apple-icon", (route) =>
      route.fulfill({ contentType: "image/svg+xml", body: appIcon(0) }),
    );
    for (const [name, { html }] of Object.entries(EMAILS)) {
      await page.setContent(html, { waitUntil: "load" });
      await page.screenshot({ path: path.join(out, `${name}${suffix}.png`), fullPage: true });
    }
  }),
);
await browser.close();
for (const [name, { subject, text }] of Object.entries(EMAILS))
  writeFileSync(path.join(out, `${name}.txt`), `Subject: ${subject}\n\n${text}`);
console.log(`Wrote ${Object.keys(EMAILS).length} emails to ${out}`);
