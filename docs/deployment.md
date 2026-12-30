# Deployment previews

The directory, docs, playground, sample dashboard, and generated registry are one Next.js app (`apps/web`). These preview deployments use synthetic fixture data; they do not establish live ThoughtSpot compatibility or publish npm packages.

## Vercel

Import the repository with Root Directory `apps/web`, framework Next.js, Node 22.x, and source files outside the root directory enabled. The app's `vercel.json` installs the pinned pnpm workspace and runs `pnpm build:site` from the repository root. Keep the repository's pnpm 10.28.0 pin.

`build:site` builds workspace dependencies, generates and validates `/r/*.json`, then builds Next.js. It sets the public install origin and registry dependency origin together (`scripts/site-origin.mjs`), in this order:

1. an explicit `CHARTPATCH_REGISTRY_ORIGIN`;
2. on a Vercel production deployment (`VERCEL_ENV=production`), `https://${VERCEL_PROJECT_PRODUCTION_URL}`;
3. `https://${VERCEL_URL}`, the deployment's own URL, which is what a preview uses;
4. `https://${RAILWAY_PUBLIC_DOMAIN}`;
5. localhost, for local development.

Step 2 exists because `VERCEL_URL` is the immutable per-deployment URL, and deployment protection answers anonymous requests to it with a sign-in redirect. A production build that used it shipped registry items whose `registryDependencies` the shadcn CLI could not fetch, and put the same URL in `llms.txt`, the Markdown twins, and Open Graph links. Vercel sets `VERCEL_PROJECT_PRODUCTION_URL` on previews too, so `VERCEL_ENV` decides.

`CHARTPATCH_SITE_URL` can override the metadata origin. The build also passes the site origin as `NEXT_PUBLIC_CHARTPATCH_SITE_URL`, which Next.js inlines, so a route rendered per request (such as `/examples/chat`) resolves the same origin at run time (`apps/web/lib/site-url.ts`). Avoid setting localhost overrides on hosted deployments.

Set `CHARTPATCH_MODE=fixture` (also the default). On Vercel, the chat page uses the existing browser-side scripted transport: no server conversation state or upstream service is needed. This tests the fixture UI, not HTTP/SSE backend integration. Stateful conversation API routes are not supported across Vercel instances.

The waitlist and the booking calendar on `/cloud` need their own variables: see [cloud-setup.md](cloud-setup.md).

Optionally set `CHARTPATCH_DEMO_ORIGIN` to the Railway service origin to redirect `/examples/chat` there. Leave it unset until that service is healthy. Vercel previews retain account authentication by default; reviewers need project access or an explicitly created share link.

## Railway (prepared, not provisioned)

Create a separate preview project and deploy this PR branch from `ChristenJacquottet/chartpatch`. Use the repository root and committed `railway.json`/Dockerfile. Keep exactly one replica, no autoscaling, and healthcheck `/api/health` on port 3000. The image starts the standalone Next.js server on `0.0.0.0` and respects Railway's `PORT`.

Set `CHARTPATCH_MODE=fixture`. Generate a public domain, then rebuild so `RAILWAY_PUBLIC_DOMAIN` is available as a Docker build argument; alternatively set explicit `CHARTPATCH_REGISTRY_ORIGIN` and `CHARTPATCH_SITE_URL` before building. Both origins are build-time configuration. Changes require a rebuild.

Railway uses the HTTP/SSE chat gateway and its bounded in-memory session store. Conversations reset on restart/deploy. Before live use, implement the live identity resolver, configure server-only tenant resources/auth, and pass the blocked live acceptance gates. Horizontal scaling also requires shared state and distributed cancellation/locking.

## Review and rollback

Run `pnpm test:deploy`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build:site`. To check a production build locally, set the three Vercel variables and confirm that no generated file names another origin:

```sh
VERCEL_ENV=production VERCEL_PROJECT_PRODUCTION_URL=chartpatch.dev VERCEL_URL=chartpatch-preview-123.vercel.app pnpm build:site
CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:check
```

`release:check` fails if the built registry items point their dependencies at more than one origin, or at an origin other than `CHARTPATCH_REGISTRY_ORIGIN` when that is set. Run `pnpm --filter @chartpatch/web test:e2e` for the default local HTTP demo. For a hosted fixture smoke check:

```sh
CHARTPATCH_TEST_URL=https://your-preview.example pnpm --filter @chartpatch/web exec playwright test deployment.spec.ts --project=chromium
```

For protected previews, supply authorized browser access or test through a temporary authenticated share URL; do not disable deployment protection just to run a test. Check `/charts`, a chart detail/install panel, `/docs`, `/playground`, `/examples/chat`, `/api/health`, and `/r/bar-basic.json`. Public block installation remains blocked until matching `@chartpatch/*` versions are published to npm. Use the existing packed-artifact consumer tests before publishing.

Keep this PR unmerged until reviewed. Roll back by selecting the previous deployment on the relevant platform; no database migration is involved. Publishing packages and immutable versioned registry releases remains a separate release operation.
