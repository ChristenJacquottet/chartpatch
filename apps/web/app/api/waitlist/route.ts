import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import {
  type Email,
  founderLeadAlertEmail,
  founderSetupConfirmationEmail,
  type WaitlistEntry,
  waitlistWelcomeEmail,
} from "@/lib/cloud-emails";
import { DEFAULT_INTEREST, type Interest, isInterest } from "@/lib/cloud-interest";
import { DISCUSSIONS_URL, founderBookingUrl } from "@/lib/site";
import { isSameOrigin } from "@/server/identity";

/**
 * `POST /api/waitlist`: Chartpatch Cloud early access, through Resend's REST API.
 *
 * Set these in Vercel (Project → Settings → Environment Variables), then redeploy. The steps are
 * in docs/cloud-setup.md:
 *
 * - `RESEND_API_KEY`          required.
 * - `WAITLIST_NOTIFY_EMAIL`   where each request is emailed, with everything the person wrote.
 * - `RESEND_AUDIENCE_ID`      adds the address to a Resend audience. It stores the address only,
 *                             so set `WAITLIST_NOTIFY_EMAIL` too if you want the other answers.
 * - `WAITLIST_FROM_EMAIL`     optional sender on a domain verified in Resend. The default is
 *                             Resend's test sender, which only delivers to the account's own
 *                             address, so without this nobody gets a confirmation.
 * - `WAITLIST_REPLY_TO_EMAIL` optional: where replies to a confirmation go. The default is
 *                             `WAITLIST_NOTIFY_EMAIL`.
 *
 * The key and at least one destination are needed. Without them nothing could be saved, so the
 * route answers 503 and the form points to GitHub Discussions instead of claiming success.
 *
 * Anyone can type anyone's address here, so a confirmation is one fixed letter per interest. It
 * repeats nothing from the form, and one mailbox gets at most one per half hour.
 *
 * Nothing about a request is logged, and nothing is sent to analytics.
 */
export const dynamic = "force-dynamic";

const RESEND = "https://api.resend.com";
const DEFAULT_FROM = "Chartpatch <onboarding@resend.dev>";
const TIMEOUT_MS = 8000;

const MAX_BYTES = 4096;
const LIMITS = { email: 254, company: 120, stack: 160, note: 1000 } as const;
type Field = keyof typeof LIMITS;

const WINDOW_MS = 10 * 60_000;
const MAX_REQUESTS = 8;
const MAX_CLIENTS = 5000;

/** One plain address: no spaces, commas, or angle brackets that could smuggle in a second one. */
const EMAIL =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/i;

const reply = (body: unknown, status: number, headers?: Record<string, string>) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store", ...headers } });

/* ---------- Rate limit ---------- */

// Per process and in memory: it slows a script down, and forgets everything on restart. Clients
// are kept as salted hashes, so the map never holds an IP address.
const salt = randomBytes(16);
const seen = new Map<string, number[]>();

/** Seconds until this client may try again, or 0 when it may go ahead now. */
function throttle(request: Request, now: number): number {
  const address =
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";
  const client = createHash("sha256").update(salt).update(address).digest("base64url");
  const recent = (seen.get(client) ?? []).filter((at) => now - at < WINDOW_MS);
  const wait = recent.length >= MAX_REQUESTS ? Math.ceil((recent[0]! + WINDOW_MS - now) / 1000) : 0;
  if (!wait) recent.push(now);
  // Insertion order is age, so the first key is the client that has been quiet the longest.
  seen.delete(client);
  seen.set(client, recent);
  if (seen.size > MAX_CLIENTS) seen.delete(seen.keys().next().value!);
  return wait;
}

/* ---------- One confirmation per mailbox ---------- */

const COOLDOWN_MS = 30 * 60_000;
const MAX_MAILBOXES = 5000;
/** When each mailbox was last written to, by salted hash. Oldest first. */
const written = new Map<string, number>();

/** The mailbox behind an address, so `ada+1@` and Gmail's `a.da@` do not count as new people. */
function mailbox(email: string): string {
  const [name = "", domain = ""] = email.toLowerCase().split("@");
  const base = name.split("+")[0] || name;
  return /^(gmail|googlemail)\.com$/.test(domain)
    ? `${base.replaceAll(".", "")}@gmail.com`
    : `${base}@${domain}`;
}

/**
 * True once per mailbox and half hour. It claims the mailbox before anything is sent, so two
 * requests at once cannot both write, and a failed send is not tried again. When the list is full
 * the answer is no: forgetting someone early would let a script write to them again.
 */
function claimMailbox(box: string, now: number): boolean {
  for (const [key, at] of written) {
    if (now - at < COOLDOWN_MS) break;
    written.delete(key);
  }
  const key = createHash("sha256").update(salt).update(box).digest("base64url");
  if (written.has(key) || written.size >= MAX_MAILBOXES) return false;
  written.set(key, now);
  return true;
}

/* ---------- Input ---------- */

/** The body as text, or null as soon as it passes the cap, whatever Content-Length says. */
async function readCapped(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/** Control characters become spaces; only the note keeps its line breaks. */
const clean = (value: string, field: Field) =>
  value
    .replace(/\r\n?/g, "\n")
    .replace(field === "note" ? /[^\P{Cc}\n]/gu : /\p{Cc}/gu, " ")
    .trim();

/** The cleaned entry, or the name of the first field that is wrong. */
function parse(body: Record<string, unknown>): WaitlistEntry | Field | "interest" {
  const interest = body.interest || DEFAULT_INTEREST;
  if (!isInterest(interest)) return "interest";
  const entry: WaitlistEntry = { email: "", company: "", stack: "", note: "", interest };
  for (const field of Object.keys(LIMITS) as Field[]) {
    const value = body[field] ?? "";
    if (typeof value !== "string") return field;
    entry[field] = clean(value, field);
    if (entry[field].length > LIMITS[field]) return field;
  }
  return EMAIL.test(entry.email) ? entry : "email";
}

/* ---------- Resend ---------- */

/** True when Resend accepted the call. Never throws, and never repeats what Resend answered. */
async function resend(
  path: string,
  key: string,
  body: unknown,
  headers?: Record<string, string>,
): Promise<boolean> {
  try {
    const response = await fetch(`${RESEND}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        // Resend refuses requests without one.
        "user-agent": "chartpatch-waitlist/1.0",
        ...headers,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** `WAITLIST_FROM_EMAIL`, unless it is missing or on Resend's test domain, which only reaches us. */
function ownSender(): string | null {
  const from = process.env.WAITLIST_FROM_EMAIL?.trim() ?? "";
  const address = (/<([^<>]*)>$/.exec(from)?.[1] ?? from).trim();
  return EMAIL.test(address) && !/[@.]resend\.dev$/i.test(address) ? from : null;
}

const confirmation = (interest: Interest): Email => {
  const bookingUrl = founderBookingUrl();
  return interest === "founder-setup"
    ? founderSetupConfirmationEmail({ bookingUrl })
    : waitlistWelcomeEmail({ interest, bookingUrl });
};

/** Tells the person they are on the list. True only when Resend accepted the email. */
async function confirm(entry: WaitlistEntry, key: string, now: number): Promise<boolean> {
  const from = ownSender();
  const box = mailbox(entry.email);
  if (!from || !claimMailbox(box, now)) return false;
  const replyTo =
    process.env.WAITLIST_REPLY_TO_EMAIL?.trim() || process.env.WAITLIST_NOTIFY_EMAIL?.trim();
  // The list above lives in one process, and Vercel runs several. Resend remembers this key for a
  // day, so the same mailbox and half hour is one email from all of them together.
  const once = createHmac("sha256", key)
    .update(`${box} ${Math.floor(now / COOLDOWN_MS)}`)
    .digest("hex");
  return resend(
    "/emails",
    key,
    {
      from,
      to: [entry.email],
      ...(replyTo ? { reply_to: replyTo } : {}),
      ...confirmation(entry.interest),
    },
    { "idempotency-key": `waitlist-${once}` },
  );
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return reply({ ok: false, error: "forbidden" }, 403);

  const text = await readCapped(request).catch(() => "");
  if (text === null) return reply({ ok: false, error: "too-large" }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return reply({ ok: false, error: "invalid" }, 400);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return reply({ ok: false, error: "invalid" }, 400);
  const input = body as Record<string, unknown>;

  // A field people never see. The answer does not say why, but it does say nothing was saved:
  // a browser may have filled it in for a real person.
  if (input.website)
    return reply({ ok: false, error: "rejected", fallbackUrl: DISCUSSIONS_URL }, 422);

  const entry = parse(input);
  if (typeof entry === "string") return reply({ ok: false, error: "invalid", field: entry }, 422);

  const key = process.env.RESEND_API_KEY?.trim();
  const audience = process.env.RESEND_AUDIENCE_ID?.trim();
  const notify = process.env.WAITLIST_NOTIFY_EMAIL?.trim();
  if (!key || !(audience || notify))
    return reply({ ok: false, configured: false, fallbackUrl: DISCUSSIONS_URL }, 503);

  // Only requests that reach Resend count, so a typo never uses up someone's tries.
  const now = Date.now();
  const wait = throttle(request, now);
  if (wait) return reply({ ok: false, error: "slow-down" }, 429, { "retry-after": String(wait) });

  const saved = await Promise.all([
    ...(audience
      ? [
          resend(`/audiences/${encodeURIComponent(audience)}/contacts`, key, {
            email: entry.email,
            unsubscribed: false,
          }),
        ]
      : []),
    ...(notify
      ? [
          resend("/emails", key, {
            from: process.env.WAITLIST_FROM_EMAIL?.trim() || DEFAULT_FROM,
            to: [notify],
            reply_to: entry.email,
            ...founderLeadAlertEmail({ entry, receivedAt: new Date(now) }),
          }),
        ]
      : []),
  ]);
  // One of the two is enough to reach the person. With neither, nothing was saved, so say so.
  if (!saved.includes(true))
    return reply({ ok: false, configured: true, fallbackUrl: DISCUSSIONS_URL }, 502);
  // Only now is "you're on the list" true. The request is saved whatever happens to this email.
  const confirmationSent = await confirm(entry, key, now);
  return reply({ ok: true, mode: "resend", confirmationSent }, 200);
}
