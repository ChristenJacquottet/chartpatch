import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { resolveLiveIdentity } from "./live-identity";

/**
 * Server-side identity for the reference app (SPEC.md §13.5). Consumer apps plug in their own
 * identity system; Chartpatch never trusts a browser-supplied user, tenant, or host.
 *
 * The demo uses three synthetic personas carried in an HMAC-signed, HttpOnly cookie. They exist
 * to prove isolation (A07) in fixture mode only; they are not an authentication system and are
 * never honored in live mode.
 */
export interface AuthContext {
  subjectId: string;
  tenantKey: string;
  /** Server-derived; never accepted from the browser. */
  authorizationScopeKey: string;
}

export const PERSONAS = {
  "analyst-east": {
    subjectId: "analyst-east",
    tenantKey: "tenant-a",
    authorizationScopeKey: "retail:east",
    label: "East analyst (tenant A)",
  },
  "analyst-all": {
    subjectId: "analyst-all",
    tenantKey: "tenant-a",
    authorizationScopeKey: "retail:all",
    label: "All-regions analyst (tenant A)",
  },
  "analyst-b": {
    subjectId: "analyst-b",
    tenantKey: "tenant-b",
    authorizationScopeKey: "retail:all",
    label: "Analyst (tenant B)",
  },
} as const;
export type PersonaId = keyof typeof PERSONAS;
export const DEFAULT_PERSONA: PersonaId = "analyst-all";
export const COOKIE = "cp_session";

const secret = (() => {
  const configured = process.env.CHARTPATCH_SESSION_SECRET;
  if (configured && configured.length >= 32) return configured;
  if (process.env.NODE_ENV === "production" && process.env.CHARTPATCH_MODE === "thoughtspot") {
    throw new Error("CHARTPATCH_SESSION_SECRET (≥ 32 chars) is required in live mode.");
  }
  // Fixture demo: an ephemeral per-process key. Sessions reset on restart, which is acceptable.
  return randomBytes(32).toString("hex");
})();

function sign(value: string) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function sessionCookieValue(persona: PersonaId) {
  return `${persona}.${sign(persona)}`;
}

export type Identity = AuthContext & {
  /** Set only in fixture mode, where the caller is a synthetic demo persona. */
  persona?: PersonaId;
};

/**
 * Live-mode identity hook: authenticate the request with your own session system and return the
 * server-derived subject, tenant, and authorization scope, or null when the caller is not signed
 * in. Wire it in `server/live-identity.ts`. The reference app ships no implementation that
 * authenticates anyone.
 */
export type LiveIdentityResolver = (
  request: Request,
) => AuthContext | null | Promise<AuthContext | null>;

export interface ResolveIdentityOptions {
  mode?: "fixture" | "thoughtspot";
  /** Overrides the configured live resolver (tests). */
  liveResolver?: LiveIdentityResolver;
}

/**
 * Resolve the caller on the server (SPEC.md §13.5). Returns null when nobody is authenticated;
 * callers answer 401 AUTH_REQUIRED.
 *
 * - Fixture mode: the synthetic persona from the signed cookie, defaulting to analyst-all so the
 *   public demo works without a sign-in. The data is synthetic.
 * - Live mode: only the live resolver decides. Persona cookies are ignored and there is no
 *   default, so an anonymous request can never borrow a configured ThoughtSpot user.
 */
export async function resolveIdentity(
  request: Request,
  options: ResolveIdentityOptions = {},
): Promise<Identity | null> {
  const mode =
    options.mode ?? (process.env.CHARTPATCH_MODE === "thoughtspot" ? "thoughtspot" : "fixture");
  if (mode === "fixture") return resolveFixturePersona(request);
  const resolver = options.liveResolver ?? resolveLiveIdentity;
  const ctx = await resolver(request);
  return isAuthContext(ctx)
    ? {
        subjectId: ctx.subjectId,
        tenantKey: ctx.tenantKey,
        authorizationScopeKey: ctx.authorizationScopeKey,
      }
    : null;
}

/** Fixture mode only: the demo persona from the signed cookie, or the default persona. */
export function resolveFixturePersona(request: Request): Identity & { persona: PersonaId } {
  const raw = parseCookies(request.headers.get("cookie") ?? "")[COOKIE];
  const persona = verify(raw) ?? DEFAULT_PERSONA;
  const p = PERSONAS[persona];
  return {
    persona,
    subjectId: p.subjectId,
    tenantKey: p.tenantKey,
    authorizationScopeKey: p.authorizationScopeKey,
  };
}

function isAuthContext(value: unknown): value is AuthContext {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return ["subjectId", "tenantKey", "authorizationScopeKey"].every(
    (k) => typeof v[k] === "string" && (v[k] as string).length > 0,
  );
}

/** The 401 every protected route returns when `resolveIdentity` yields null. */
export function authRequired(correlationId?: string): Response {
  return Response.json(
    { error: { code: "AUTH_REQUIRED", message: "Sign in to continue.", retryable: false } },
    {
      status: 401,
      headers: {
        "cache-control": "private, no-store",
        ...(correlationId ? { "x-correlation-id": correlationId } : {}),
      },
    },
  );
}

function verify(raw: string | undefined): PersonaId | null {
  if (!raw) return null;
  const dot = raw.lastIndexOf(".");
  const persona = raw.slice(0, dot);
  const mac = Buffer.from(raw.slice(dot + 1));
  const expected = Buffer.from(sign(persona));
  if (mac.length !== expected.length || !timingSafeEqual(mac, expected)) return null;
  return Object.hasOwn(PERSONAS, persona) ? (persona as PersonaId) : null;
}

function parseCookies(header: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** Same-origin check for cookie-authenticated mutations (CSRF defense, SPEC.md §17.1). */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}
