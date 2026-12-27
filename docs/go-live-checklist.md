# Go-live checklist (`chartpatch.dev`)

Production go-live guide for deploying the Chartpatch reference app and registry to `https://chartpatch.dev` using `.github/workflows/deploy-production.yml`.

Continuous production deploys to `https://chartpatch.dev` are handled by Vercel's native GitHub integration on pushes to `main`. Verified release deploys via `.github/workflows/deploy-production.yml` are manual (`workflow_dispatch`) and run **strictly on `refs/heads/main`** (triggering `workflow_dispatch` on any other branch fails immediately). When dispatched from `main`, the workflow:

1. Verifies the target and secrets (`target=auto` uses **Vercel only** and fails loudly if Vercel secrets are unset; it never falls back to Cloudflare Workers).
2. Enforces the mandatory release gate (with no bypass flag):
   - Git tag `v<version>` (matching `registry/package.json`) exists and points to `main` `HEAD`.
   - All six public v0.1 packages (`@chartpatch/agent`, `@chartpatch/ai-sdk`, `@chartpatch/assistant-ui`, `@chartpatch/core`, `@chartpatch/mcp`, `@chartpatch/react`) exist on npm at that exact version.
3. Builds and validates the registry for `https://chartpatch.dev` and runs `pnpm release:check`.
4. Deploys to Vercel (`chartpatch.dev`) and smoke-checks live `/api/health` (`status: "ok"` and `buildSha === github.sha`), `/r/bar-basic.json` (`meta.version` and `https://chartpatch.dev` dependency URLs), and `/llms.txt`.

---

## Pre-deploy release gate (required before deploying `main`)

Before dispatching a verified release deploy from `main`:

1. Publish all six public v0.1 packages to npm at the exact version in `registry/package.json`:
   - `@chartpatch/agent`
   - `@chartpatch/ai-sdk`
   - `@chartpatch/assistant-ui`
   - `@chartpatch/core`
   - `@chartpatch/mcp`
   - `@chartpatch/react`
2. Tag `main` `HEAD` with `v<version>` and push the tag:

```sh
VERSION="$(node -p "JSON.parse(require('node:fs').readFileSync('registry/package.json', 'utf8')).version")"
git tag "v${VERSION}"
git push origin "v${VERSION}"
```

There is intentionally no workflow bypass for npm package readiness or git tag verification.

---

## Path A: Vercel (`chartpatch.dev`) — Production-ready now

`apps/web` runs Next.js `16.4.5` with `apps/web/vercel.json` and is ready for production on Vercel today with zero dependency changes.

### 1. Bind `chartpatch.dev` and production environment variables

In the Vercel project (**Root Directory:** `apps/web`, **Framework:** Next.js, **Node:** 22.x, **Include files outside the root directory:** enabled):

1. Open **Settings → Domains** and add `chartpatch.dev` as the production domain. Point your registrar DNS records (`A` / `CNAME`) as Vercel instructs. Once active, Vercel sets `VERCEL_PROJECT_PRODUCTION_URL=chartpatch.dev` automatically.
2. Open **Settings → Environment Variables** (Production scope) and set:
   - `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev`
   - `CHARTPATCH_MODE=fixture`
3. Keep **Automatically expose System Environment Variables** enabled (Vercel's default) so `VERCEL_GIT_COMMIT_SHA` is exposed at runtime and `/api/health` returns `buildSha` for `smoke-check`.

### 2. Add GitHub Actions secrets and deploy

Run `npx --yes vercel@latest link` locally (or read the IDs from Vercel project settings) to get your org and project IDs, then set the three repository secrets:

```sh
gh secret set VERCEL_TOKEN
gh secret set VERCEL_ORG_ID
gh secret set VERCEL_PROJECT_ID
```

Trigger a verified release deploy from `main` after publishing npm packages and pushing tag `v<version>` (`target=auto` uses Vercel only):

```sh
gh workflow run deploy-production.yml --ref main -f target=vercel
```

---

## Path B: Cloudflare Workers / OpenNext — Deferred

> **Deferred until Next.js `>= 16.5.2` + Linux CI verification:** `apps/web` currently pins Next.js `16.4.5`, whereas `@opennextjs/cloudflare` requires `next >= 16.5.2` and a committed `apps/web/open-next.config.ts`. `.github/workflows/deploy-production.yml` **never** auto-falls back to Cloudflare Workers when Vercel secrets are missing, and explicit `target=cloudflare` fails preflight immediately until both prerequisites exist.

To unblock Cloudflare Workers in a future release:

1. Upgrade `apps/web/package.json` `dependencies.next` to `>= 16.5.2`.
2. Add and verify `apps/web/open-next.config.ts` on Linux CI with `pnpm --filter @chartpatch/web exec npx --yes @opennextjs/cloudflare build` (note: OpenNext warns against Windows builds).
3. Verify `apps/web/wrangler.jsonc` (`"routes": [{ "pattern": "chartpatch.dev", "custom_domain": true }]`) on a preview worker and confirm `/api/health` reports `buildSha` from `CHARTPATCH_BUILD_SHA`.
4. Configure `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit + Zone → Workers Routes / DNS: Edit) and `CLOUDFLARE_ACCOUNT_ID`, then explicitly dispatch from `main`:

```sh
gh workflow run deploy-production.yml --ref main -f target=cloudflare
```

---

## Post-deploy 30-second verification

The `smoke-check` job in `.github/workflows/deploy-production.yml` runs these assertions automatically after deploy. To verify from your terminal:

```sh
EXPECTED_SHA="$(git rev-parse HEAD)"
EXPECTED_VERSION="$(node -p "JSON.parse(require('node:fs').readFileSync('registry/package.json', 'utf8')).version")"

# 1. Health endpoint returns HTTP 200, status "ok", and buildSha matching the deployed commit SHA
curl -fsS https://chartpatch.dev/api/health | EXPECTED_SHA="${EXPECTED_SHA}" node -e '
  const health = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  if (health.status !== "ok") throw new Error("unexpected status: " + JSON.stringify(health));
  if (health.buildSha !== process.env.EXPECTED_SHA) {
    throw new Error(`stale buildSha: ${health.buildSha} !== ${process.env.EXPECTED_SHA}`);
  }
  console.log("OK /api/health ->", health);
'

# 2. Registry item returns HTTP 200, meta.version matches registry/package.json,
#    every dependency URL points to chartpatch.dev, and zero vercel.app or localhost references appear
curl -fsS https://chartpatch.dev/r/bar-basic.json | EXPECTED_VERSION="${EXPECTED_VERSION}" node -e '
  const raw = require("node:fs").readFileSync(0, "utf8");
  if (/vercel\.app|localhost/i.test(raw)) throw new Error("found vercel.app or localhost");
  const item = JSON.parse(raw);
  if (item.meta?.version !== process.env.EXPECTED_VERSION) {
    throw new Error(`unexpected meta.version: ${item.meta?.version} !== ${process.env.EXPECTED_VERSION}`);
  }
  const urls = (item.registryDependencies ?? []).filter((d) => /^https?:\/\//.test(d));
  if (!urls.length || urls.some((u) => new URL(u).origin !== "https://chartpatch.dev")) {
    throw new Error("unexpected registryDependencies: " + JSON.stringify(urls));
  }
  console.log("OK /r/bar-basic.json ->", item.meta.version, urls);
'

# 3. llms.txt returns HTTP 200 and uses https://chartpatch.dev
curl -fsS https://chartpatch.dev/llms.txt | head -n 10
```

### Clean `shadcn` install smoke check

In a temporary consumer app with `components.json` (once matching `@chartpatch/*` versions are published to npm):

```sh
npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json
```

Before publishing `@chartpatch/*` to npm, run the packed-artifact consumer test from this repo instead: `pnpm test:consumer --mode url`.

---

## GitHub public repo quick checklist

- [ ] **Enable Discussions:** Settings → General → Features → Discussions (for Q&A, chart requests, and community showcase).
- [ ] **Open `good first issue`s:** Seed 3–5 scoped starter issues (for example: a new chart variant, formatter edge case, or doc example) linked to `AGENTS.md` and `.agents/skills/add-registry-item/SKILL.md`.
- [ ] **Verify repo metadata & social preview:** Set the repo homepage URL to `https://chartpatch.dev`, add topics (`charts`, `recharts`, `shadcn`, `react`, `ai-sdk`), and confirm Settings → General → Social preview and `https://chartpatch.dev` Open Graph tags render cleanly.
