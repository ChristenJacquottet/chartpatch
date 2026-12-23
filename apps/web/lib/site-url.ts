export interface SiteEnv {
  CHARTPATCH_SITE_URL?: string | undefined;
  NEXT_PUBLIC_CHARTPATCH_SITE_URL?: string | undefined;
  VERCEL_ENV?: string | undefined;
  VERCEL_PROJECT_PRODUCTION_URL?: string | undefined;
  VERCEL_URL?: string | undefined;
  RAILWAY_PUBLIC_DOMAIN?: string | undefined;
}

/**
 * The site's public origin when one is configured, else `undefined`.
 *
 * Order: an explicit `CHARTPATCH_SITE_URL`; the value `pnpm build:site` inlined at build time;
 * then the host's own variables. On Vercel a production deployment uses the project's production
 * domain, because `VERCEL_URL` is the per-deployment URL behind deployment protection.
 */
export function resolveSiteUrl(env: SiteEnv): string | undefined {
  const url =
    env.CHARTPATCH_SITE_URL ||
    env.NEXT_PUBLIC_CHARTPATCH_SITE_URL ||
    (env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined) ||
    (env.VERCEL_URL ? `https://${env.VERCEL_URL}` : undefined) ||
    (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : undefined);
  return url ? url.replace(/\/+$/, "") : undefined;
}

/**
 * Reads each variable by its full name: Next.js only inlines a literal
 * `process.env.NEXT_PUBLIC_*` reference, which is what a route rendered per request relies on.
 */
export const siteUrl = (): string | undefined =>
  resolveSiteUrl({
    CHARTPATCH_SITE_URL: process.env.CHARTPATCH_SITE_URL,
    NEXT_PUBLIC_CHARTPATCH_SITE_URL: process.env.NEXT_PUBLIC_CHARTPATCH_SITE_URL,
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
    VERCEL_URL: process.env.VERCEL_URL,
    RAILWAY_PUBLIC_DOMAIN: process.env.RAILWAY_PUBLIC_DOMAIN,
  });
