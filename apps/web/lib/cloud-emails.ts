/**
 * The Chartpatch Cloud emails: a subject, HTML, and plain text each, with no dependencies.
 *
 * A template describes its content as blocks of plain strings, and both versions are written from
 * those blocks. No template writes HTML itself, so everything is escaped in one place, and the
 * plain text always says the same as the HTML.
 *
 * Email clients are not browsers. The layout is tables with inline styles, the button is a colored
 * cell, and nothing depends on the `<style>` block, which only adds dark mode where it is supported.
 *
 * Three templates go to people whose address nobody has verified. They take no free text from the
 * form, so the form cannot be used to send someone else a message.
 */
import { DEFAULT_INTEREST, type Interest, interestLabel } from "./cloud-interest.ts";
import { PRODUCTION_ORIGIN } from "./install.ts";

export interface Email {
  subject: string;
  html: string;
  text: string;
}

/** What someone sent with the form on /cloud. Only `founderLeadAlertEmail` may see all of it. */
export interface WaitlistEntry {
  email: string;
  company: string;
  stack: string;
  note: string;
  interest: Interest;
}

type OptionalUrl = string | null | undefined;

/** Values from app/brand.css; test/cloud-emails.test.ts fails when the two differ. */
export const EMAIL_COLORS = {
  light: {
    ground: "#dcd3ff",
    head: "#241a4a",
    card: "#ffffff",
    ink: "#241a4a",
    soft: "#5d5484",
    line: "#ddd5f5",
    box: "#f3efff",
    edge: "#241a4a",
  },
  dark: {
    ground: "#140e2c",
    head: "#0d0820",
    card: "#261c58",
    ink: "#f1ecff",
    soft: "#b5abdb",
    line: "#42357f",
    box: "#2f2468",
    edge: "#54459a",
  },
  lime: "#c9f26b",
  onLime: "#241a4a",
  onHead: "#ffffff",
} as const;

const DOCS_URL = `${PRODUCTION_ORIGIN}/docs`;
const PATCHBOARD_URL = `${PRODUCTION_ORIGIN}/examples/patchboard`;
const BOOK_URL = `${PRODUCTION_ORIGIN}/cloud#book`;
/** The site's home-screen icon: Patch as a PNG, because mail clients do not draw SVG. */
const PATCH_URL = `${PRODUCTION_ORIGIN}/apple-icon`;

/* ---------- Untrusted input ---------- */

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => ENTITIES[character]!);

/** One line with no control or invisible characters, cut at `max` characters. Safe in a header. */
export function singleLine(value: string, max: number): string {
  const line = value
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const characters = [...line];
  return characters.length > max
    ? `${characters
        .slice(0, max - 1)
        .join("")
        .trimEnd()}…`
    : line;
}

/** The address when it is a full `https:` URL without a user name or password, else null. */
export function safeHttpsUrl(raw: OptionalUrl): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/** `encodeURIComponent` on the name, so an address with `?` or `&` cannot add headers. */
function mailto(address: string, subject: string): string {
  const at = address.lastIndexOf("@");
  const to = `${encodeURIComponent(address.slice(0, at))}@${encodeURIComponent(address.slice(at + 1))}`;
  return `mailto:${to}?subject=${encodeURIComponent(subject)}`;
}

/* ---------- Blocks ---------- */

/** Plain strings only. `url` comes from this file, `safeHttpsUrl`, or `mailto`. */
type Block =
  | { is: "text"; text: string; soft?: boolean }
  | { is: "list"; items: string[] }
  | { is: "links"; items: { label: string; url: string; hint: string }[] }
  | { is: "facts"; rows: [label: string, value: string][] }
  | { is: "quote"; label: string; text: string }
  | { is: "button"; label: string; url: string };

interface Letter {
  subject: string;
  /** The line an inbox shows after the subject. */
  preview: string;
  badge: string;
  title: string;
  blocks: Block[];
  footer: string;
}

const FONT =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,'Apple Color Emoji',sans-serif";
const { light, dark, lime, onLime, onHead } = EMAIL_COLORS;
const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const BODY_TEXT = `font-family:${FONT};font-size:16px;line-height:25px;color:${light.ink};`;
const WRAP = "word-break:break-word;overflow-wrap:anywhere;";

const lines = (text: string) => escapeHtml(text).replace(/\n/g, "<br>");

function blockHtml(block: Block): string {
  switch (block.is) {
    case "text":
      return `<p class="${block.soft ? "cp-soft" : "cp-ink"}" style="margin:0 0 18px;${BODY_TEXT}${block.soft ? `font-size:14px;line-height:21px;color:${light.soft};` : ""}${WRAP}">${lines(block.text)}</p>`;
    case "list":
      return `<table ${TABLE} width="100%" style="margin:0 0 18px;">${block.items
        .map(
          (item) =>
            `<tr><td width="22" valign="top" style="padding:8px 0 0;"><table ${TABLE}><tr><td class="cp-dot" width="10" height="10" bgcolor="${light.ink}" style="width:10px;height:10px;font-size:0;line-height:0;background:${light.ink};border-radius:3px;">&nbsp;</td></tr></table></td><td class="cp-ink" style="padding:0 0 8px;${BODY_TEXT}">${lines(item)}</td></tr>`,
        )
        .join("")}</table>`;
    case "links":
      return `<table ${TABLE} width="100%" style="margin:0 0 22px;">${block.items
        .map(
          ({ label, url, hint }) =>
            `<tr><td class="cp-row" style="padding:12px 0;border-top:1px solid ${light.line};${BODY_TEXT}"><a class="cp-link" href="${escapeHtml(url)}" style="color:${light.ink};font-weight:700;text-decoration:underline;">${escapeHtml(label)}</a><br><span class="cp-soft" style="font-size:14px;line-height:21px;color:${light.soft};">${escapeHtml(hint)}</span></td></tr>`,
        )
        .join("")}</table>`;
    case "facts":
      return `<table ${TABLE} width="100%" style="margin:0 0 20px;">${block.rows
        .map(
          ([label, value]) =>
            `<tr><td class="cp-row cp-soft" width="112" valign="top" style="padding:11px 12px 11px 0;border-top:1px solid ${light.line};font-family:${FONT};font-size:14px;line-height:23px;color:${light.soft};">${escapeHtml(label)}</td><td class="cp-row cp-ink" valign="top" style="padding:11px 0;border-top:1px solid ${light.line};${BODY_TEXT}line-height:23px;font-weight:600;${WRAP}">${lines(value)}</td></tr>`,
        )
        .join("")}</table>`;
    case "quote":
      return `<table ${TABLE} width="100%" style="margin:0 0 24px;"><tr><td class="cp-box" bgcolor="${light.box}" style="padding:16px 18px;background:${light.box};border-radius:12px;"><p class="cp-soft" style="margin:0 0 4px;font-family:${FONT};font-size:14px;line-height:21px;color:${light.soft};">${escapeHtml(block.label)}</p><p class="cp-ink" style="margin:0;${BODY_TEXT}${WRAP}">${lines(block.text)}</p></td></tr></table>`;
    case "button":
      // Outlook ignores padding on links, so there the cell itself has it (`mso-padding-alt`).
      return `<table ${TABLE} style="margin:4px 0 24px;"><tr><td align="center" bgcolor="${lime}" style="background:${lime};border:2px solid ${onLime};border-radius:12px;mso-padding-alt:13px 22px;"><a href="${escapeHtml(block.url)}" style="display:inline-block;padding:13px 22px;font-family:${FONT};font-size:16px;line-height:22px;font-weight:800;color:${onLime};text-decoration:none;${WRAP}">${escapeHtml(block.label)}</a></td></tr></table>`;
  }
}

function blockText(block: Block): string {
  switch (block.is) {
    case "text":
      return block.text;
    case "list":
      return block.items.map((item) => `- ${item}`).join("\n");
    case "links":
      return block.items.map(({ label, url, hint }) => `${label}: ${url}\n${hint}`).join("\n\n");
    case "facts":
      return block.rows.map(([label, value]) => `${label}: ${value}`).join("\n");
    case "quote":
      // Indented, so a line in the note cannot pass for one of the fields above it.
      return `${block.label}:\n${block.text.replace(/^/gm, "  ")}`;
    case "button":
      return block.url.startsWith("mailto:")
        ? `${block.label}: answer this email.`
        : `${block.label}: ${block.url}`;
  }
}

/** Dark mode for clients that read a style block. `[data-ogsc]` is how Outlook.com asks for it. */
const DARK_RULES = [
  [".cp-ground", `background:${dark.ground}`],
  [".cp-head", `background:${dark.head}`],
  [".cp-card", `background:${dark.card}`],
  [".cp-frame", `border-color:${dark.edge}`],
  [".cp-box", `background:${dark.box}`],
  [".cp-dot", `background:${lime}`],
  [".cp-ink", `color:${dark.ink}`],
  [".cp-link", `color:${lime}`],
  [".cp-soft", `color:${dark.soft}`],
  [".cp-row", `border-color:${dark.line}`],
] as const;

const STYLE = `:root{color-scheme:light dark;supported-color-schemes:light dark;}
body{margin:0;padding:0;-webkit-text-size-adjust:100%;}
@media (max-width:480px){.cp-pad{padding-left:20px!important;padding-right:20px!important;}.cp-title{font-size:26px!important;line-height:31px!important;}}
@media (prefers-color-scheme:dark){${DARK_RULES.map(([name, rule]) => `${name}{${rule}!important;}`).join("")}}
${DARK_RULES.map(([name, rule]) => `[data-ogsc] ${name}{${rule}!important;}`).join("")}`;

function write({ subject, preview, badge, title, blocks, footer }: Letter): Email {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(subject)}</title>
<style>
${STYLE}
</style>
</head>
<body class="cp-ground" style="margin:0;padding:0;background:${light.ground};">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escapeHtml(preview)}</div>
<table ${TABLE} width="100%" class="cp-ground" bgcolor="${light.ground}" style="background:${light.ground};">
<tr><td align="center" style="padding:28px 12px 36px;">
<!--[if mso]><table ${TABLE} width="600" align="center"><tr><td><![endif]-->
<table ${TABLE} width="100%" class="cp-frame" style="max-width:600px;border:2px solid ${light.edge};border-radius:18px;border-collapse:separate;overflow:hidden;">
<tr><td class="cp-head cp-pad" bgcolor="${light.head}" style="padding:22px 32px 26px;background:${light.head};border-bottom:6px solid ${lime};border-radius:16px 16px 0 0;">
<table ${TABLE} width="100%"><tr>
<td width="44" valign="middle"><img src="${PATCH_URL}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border:0;border-radius:11px;"></td>
<td valign="middle" style="padding:0 12px;font-family:${FONT};font-size:20px;line-height:24px;font-weight:800;letter-spacing:-0.4px;color:${onHead};">chartpatch</td>
<td align="right" valign="middle"><table ${TABLE}><tr><td style="padding:4px 11px;border:1px solid ${lime};border-radius:999px;font-family:${FONT};font-size:13px;line-height:18px;font-weight:700;color:${lime};">${escapeHtml(badge)}</td></tr></table></td>
</tr></table>
<h1 class="cp-title" style="margin:24px 0 0;font-family:${FONT};font-size:32px;line-height:38px;font-weight:800;letter-spacing:-0.8px;color:${onHead};${WRAP}">${escapeHtml(title)}</h1>
</td></tr>
<tr><td class="cp-card cp-pad" bgcolor="${light.card}" style="padding:28px 32px 10px;background:${light.card};">
${blocks.map(blockHtml).join("\n")}
</td></tr>
<tr><td class="cp-card cp-pad" bgcolor="${light.card}" style="padding:0 32px 26px;background:${light.card};border-radius:0 0 16px 16px;">
<p class="cp-soft cp-row" style="margin:0;padding:16px 0 0;border-top:1px solid ${light.line};font-family:${FONT};font-size:13px;line-height:20px;color:${light.soft};">${lines(footer)}</p>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>
`;
  return {
    subject,
    html,
    text: `${[title, ...blocks.map(blockText), `--\n${footer}`].join("\n\n")}\n`,
  };
}

const text = (value: string): Block => ({ is: "text", text: value });
const REMOVAL = "Reply to this email anytime to be removed, and nothing else will be sent.";

const BRING = [
  "Your schema. Table and column names are enough, so leave the rows at home.",
  "One dashboard you would like to replace.",
];

/* ---------- Templates ---------- */

export type WaitlistInterest = Exclude<Interest, "founder-setup">;

/** What is open source today and what is not matches "Where it stands" on /cloud. */
const PICKED: Record<WaitlistInterest, string> = {
  "early-access":
    "You asked for early access to Chartpatch Cloud. We will write when there is something ready for you to try.",
  "privacy-proxy":
    "You picked the privacy proxy and vault. The token vault is open source today, and we will write when the hosted proxy is ready to try.",
  evals:
    "You picked chart crime evals. The validator and an offline eval suite are open source today, and we will write when the production reports are ready to try.",
  connectors:
    "You picked managed connectors. The adapters are open source today, and we will write when the hosted ones are ready to try.",
};

/** To someone who joined the waitlist. */
export function waitlistWelcomeEmail({
  interest,
  bookingUrl,
}: {
  interest: WaitlistInterest;
  bookingUrl?: OptionalUrl;
}): Email {
  const booking = safeHttpsUrl(bookingUrl);
  return write({
    subject: "You’re on the Chartpatch Cloud list",
    preview: "The charts are MIT, so you can start today.",
    badge: "Cloud",
    title: "You’re on the list.",
    blocks: [
      text(Object.hasOwn(PICKED, interest) ? PICKED[interest] : PICKED[DEFAULT_INTEREST]),
      text("You don’t have to wait for us. The charts are MIT and stay free:"),
      {
        is: "links",
        items: [
          { label: "Read the docs", url: DOCS_URL, hint: "Copy your first chart into your repo." },
          {
            label: "Try Patchboard",
            url: PATCHBOARD_URL,
            hint: "Right-click any mark on a live board, with sample data.",
          },
        ],
      },
      text("Would you rather talk it through?"),
      // Without a booking page, /cloud#book explains how to ask for a call.
      booking
        ? { is: "button", label: "Book a 20-min call with Christen", url: booking }
        : { is: "button", label: "Ask for a call with Christen", url: BOOK_URL },
    ],
    footer: `You got this because this address was entered at chartpatch.dev/cloud. ${REMOVAL}`,
  });
}

/** To someone who asked for founder setup. */
export function founderSetupConfirmationEmail({
  bookingUrl,
}: {
  bookingUrl?: OptionalUrl;
} = {}): Email {
  const booking = safeHttpsUrl(bookingUrl);
  return write({
    subject: "Let’s set up your first Chartpatch board",
    preview: "Twenty minutes, your schema, and one dashboard to replace.",
    badge: "Founder setup",
    title: "Let’s set up your first board.",
    blocks: [
      text("Hi, Christen here. I build Chartpatch. Thank you for asking about founder setup."),
      text(
        booking
          ? "Pick a 20-minute slot that suits you, and bring two things:"
          : "Reply to this email with two things and your time zone, and I will suggest a few times for a 20-minute call:",
      ),
      { is: "list", items: BRING },
      text(
        "We will pick a privacy mode, work out the data connection, and plan the first board in your app.",
      ),
      booking
        ? { is: "button", label: "Pick a 20-min slot", url: booking }
        : { is: "button", label: "See how the call works", url: BOOK_URL },
      ...(booking
        ? [text("No slot that fits? Reply with the same two things and your time zone.")]
        : []),
      text("Christen\nFounder, Chartpatch"),
    ],
    footer: `You got this because this address was entered at chartpatch.dev/cloud. ${REMOVAL}`,
  });
}

const RECEIVED = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/** To the owner only: the one template that shows what people typed. */
export function founderLeadAlertEmail({
  entry,
  receivedAt,
}: {
  entry: WaitlistEntry;
  receivedAt: Date;
}): Email {
  const track = interestLabel(entry.interest);
  const address = singleLine(entry.email, 254);
  const company = singleLine(entry.company, 120);
  const who = company || address;
  return write({
    subject: singleLine(`[Chartpatch Cloud] ${track}: ${who}`, 120),
    preview: singleLine(entry.note || entry.stack || "No note.", 120),
    badge: track,
    title: singleLine(who, 80),
    blocks: [
      {
        is: "facts",
        rows: [
          ["Track", track],
          ["Work email", address],
          ["Company", company || "Not given"],
          ["Data stack", singleLine(entry.stack, 160) || "Not given"],
          ["Received", `${RECEIVED.format(receivedAt)} UTC`],
        ],
      },
      { is: "quote", label: "Note", text: entry.note.trim() || "No note." },
      {
        is: "button",
        label: `Reply to ${singleLine(address, 60)}`,
        url: mailto(address, "Your Chartpatch Cloud request"),
      },
    ],
    footer: "Sent by the form at chartpatch.dev/cloud. Reply goes straight to the person above.",
  });
}

/**
 * To someone whose turn it is. Nothing sends this yet: it is ready for the first beta group.
 * Throws when `inviteUrl` is not a full `https:` address, because the invite would be useless.
 */
export function earlyAccessInviteEmail({
  firstName,
  inviteUrl,
  docsUrl,
  bookingUrl,
}: {
  firstName?: string | null | undefined;
  inviteUrl: string;
  docsUrl?: OptionalUrl;
  bookingUrl?: OptionalUrl;
}): Email {
  const invite = safeHttpsUrl(inviteUrl);
  if (!invite) throw new TypeError("inviteUrl must be a full https: address");
  const booking = safeHttpsUrl(bookingUrl);
  const name = singleLine(firstName ?? "", 40);
  return write({
    subject: "Your Chartpatch Cloud spot is ready",
    preview: "Your invite is inside.",
    badge: "Early access",
    title: "Your spot is ready.",
    blocks: [
      text(name ? `Hi ${name},` : "Hi,"),
      text(
        "You asked for early access to Chartpatch Cloud, and it is your turn. The invite is yours alone, so please do not forward it.",
      ),
      { is: "button", label: "Open your invite", url: invite },
      {
        is: "text",
        soft: true,
        text: `If the button does not work, open this address:\n${invite}`,
      },
      {
        is: "links",
        items: [
          {
            label: "Read the docs",
            url: safeHttpsUrl(docsUrl) ?? DOCS_URL,
            hint: "Blocks, data contracts, and privacy modes.",
          },
          ...(booking
            ? [
                {
                  label: "Book 20 minutes with Christen",
                  url: booking,
                  hint: "Bring your schema and one dashboard you would like to replace.",
                },
              ]
            : []),
        ],
      },
      text("Christen\nFounder, Chartpatch"),
    ],
    footer: `You got this because you joined the list at chartpatch.dev/cloud. ${REMOVAL}`,
  });
}
