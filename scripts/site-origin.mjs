/**
 * The public origin of the site being built, and the environment `pnpm build:site` hands to the
 * registry build and to Next.js. The generated registry (`registryDependencies`), the browser
 * install instructions, llms.txt, the Markdown twins, and Open Graph links all use this origin.
 *
 * On Vercel, `VERCEL_URL` is the immutable per-deployment URL. It sits behind deployment
 * protection, so an anonymous `shadcn add` gets a sign-in redirect from it. A production build
 * therefore uses the project's production domain, and only previews use their own deployment
 * URL. `VERCEL_PROJECT_PRODUCTION_URL` is set on previews too, which is why `VERCEL_ENV` decides.
 */
const trim = (url) => url.replace(/\/+$/, "");

export function resolveOrigin(env = process.env) {
  if (env.CHARTPATCH_REGISTRY_ORIGIN) return trim(env.CHARTPATCH_REGISTRY_ORIGIN);
  if (env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL)
    return trim(`https://${env.VERCEL_PROJECT_PRODUCTION_URL}`);
  if (env.VERCEL_URL) return trim(`https://${env.VERCEL_URL}`);
  if (env.RAILWAY_PUBLIC_DOMAIN) return trim(`https://${env.RAILWAY_PUBLIC_DOMAIN}`);
  return "http://localhost:3000";
}

/**
 * Next.js inlines `NEXT_PUBLIC_*` at build time. Routes rendered per request (for example
 * `/examples/chat`) do not see the build's `CHARTPATCH_SITE_URL`, so the site origin is also
 * passed as `NEXT_PUBLIC_CHARTPATCH_SITE_URL`.
 */
export function buildEnv(env = process.env) {
  const origin = resolveOrigin(env);
  const site = trim(env.CHARTPATCH_SITE_URL || origin);
  return {
    ...env,
    CHARTPATCH_REGISTRY_ORIGIN: origin,
    NEXT_PUBLIC_CHARTPATCH_REGISTRY_ORIGIN: origin,
    CHARTPATCH_SITE_URL: site,
    NEXT_PUBLIC_CHARTPATCH_SITE_URL: site,
  };
}
