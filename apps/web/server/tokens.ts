import "server-only";
import type { AuthContext, GetToken } from "@chartpatch/thoughtspot";
import type { LiveConfig } from "@/server/live-config";

/**
 * Token providers (SPEC.md §13.5). Tokens are minted per authenticated subject; the username
 * comes from server configuration, never from the browser. Tokens are short-lived (300 s by
 * default upstream; there is no refresh token), so the provider re-mints them.
 *
 * - Local development: THOUGHTSPOT_DEV_TOKEN, refused in production.
 * - Trusted authentication: THOUGHTSPOT_TRUSTED_AUTH_SECRET with POST /api/rest/2.0/auth/token/full
 *   (fields `username`, `secret_key`, `validity_time_in_sec`, optional integer `org_id`, from the
 *   public docs; not yet verified against a tenant). The secret is equivalent to an admin login
 *   for token requests: keep it server-side only.
 */
export function createTokenProvider(config: LiveConfig, fetchImpl: typeof fetch = fetch): GetToken {
  const dev = process.env.THOUGHTSPOT_DEV_TOKEN;
  const secret = process.env.THOUGHTSPOT_TRUSTED_AUTH_SECRET;
  if (dev) {
    if (process.env.NODE_ENV === "production")
      throw new Error("THOUGHTSPOT_DEV_TOKEN is refused in production.");
    return async () => ({ token: dev, expiresAt: Date.now() + 5 * 60 * 1000 });
  }
  if (!secret) throw new Error("No token method configured (THOUGHTSPOT_TRUSTED_AUTH_SECRET).");
  return async (ctx: AuthContext) => {
    const subject = config.subjects[ctx.subjectId];
    if (!subject) throw new Error("This user has no ThoughtSpot mapping.");
    const response = await fetchImpl(`${config.host}/api/rest/2.0/auth/token/full`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent":
          "chartpatch/0.1.0-preview.0 (+https://github.com/christenjacquottet/chartpatch)",
      },
      body: JSON.stringify({
        username: subject.username,
        secret_key: secret,
        validity_time_in_sec: 300,
        ...(subject.orgId !== undefined ? { org_id: subject.orgId } : {}),
      }),
    });
    if (!response.ok) throw new Error(`Token request failed (${response.status}).`);
    const body = (await response.json()) as {
      token?: unknown;
      expiration_time_in_millis?: unknown;
    };
    if (typeof body.token !== "string") throw new Error("Token response had no token.");
    const expiresAt =
      typeof body.expiration_time_in_millis === "number"
        ? body.expiration_time_in_millis
        : Date.now() + 290_000;
    return { token: body.token, expiresAt };
  };
}
