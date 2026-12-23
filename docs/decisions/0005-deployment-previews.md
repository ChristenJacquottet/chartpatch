# 0005 — Deployment previews

- **Status:** Accepted for fixture previews
- **Date:** 2026-11-10

Host the directory/docs on Vercel and prepare Railway for the single-process reference app. This follows SPEC.md §21.3 without adding a database or changing public packages. Vercel reuses the browser-side scripted transport for fixture chat; Railway retains the HTTP/SSE transport and in-memory session store. An optional chat-page redirect allows later testing against Railway without a cross-origin authentication proxy.

Build registry assets before Next.js and set generated dependency URLs and browser install instructions from one origin. Each Vercel preview defaults to its own deployment origin. Package publication and live ThoughtSpot validation remain separate blocked gates.

## Update, 2026-12-02: production uses the production domain

A Vercel production deployment also resolved its origin from `VERCEL_URL`. That is the per-deployment URL behind deployment protection, so the production registry pointed its `registryDependencies`, `llms.txt`, Markdown twins, and Open Graph links at a URL that redirects anonymous clients to a sign-in page. A production build now uses `VERCEL_PROJECT_PRODUCTION_URL`; previews keep their own deployment origin as decided above. The order is documented in [deployment.md](../deployment.md) and tested by `pnpm test:deploy`.
