# Merge notes — Tenant-Safe Caching & Toggleable BI/Liveboard Features

Branch: `feat/bi-cache-and-liveboard` (base commit `bd7d945`)
Date: 2026-12-26

## Summary of deliverables

This branch adds two private preview workspace packages, a standalone copy-and-own Liveboard block, a live interactive browser showcase at `/examples/liveboard`, Playwright E2E coverage, architecture/research docs, and copy-pasteable docs pages while staying strictly isolated from the three sibling parallel worktrees.

| Area | Path | Notes |
| --- | --- | --- |
| Tenant-safe dataset cache | `packages/cache/` (`@chartpatch/cache@0.1.0-preview.1`, `"private": true`) | Zero runtime deps; pure-TS SHA-256; mandatory scope keys (`buildScopedCacheKey`); Memory LRU, Cloudflare KV, Redis, and Upstash REST adapters; SWR + singleflight coalescing + tag/tenant invalidation + read-boundary validation + telemetry |
| Toggleable BI primitives | `packages/bi-kit/` (`@chartpatch/bi-kit@0.1.0-preview.1`, `"private": true`) | Depends only on `@chartpatch/core` + React peer dep; `BiFeatureFlags` / `<BiFeaturesProvider>` / `useBiFeatures`; `useDrillDown` + `<DrillBreadcrumb />`; `useLiveboard` + validated persistence + `<PinButton />`; `<CrossFilterProvider>` + `applyCrossFilters` + `<ActiveFilterBar />`; formula-safe CSV / exact JSON / Markdown exports; `filterUnderlyingRows` + `<UnderlyingDataDrawer />`; `<CacheFreshnessBadge />` + `evaluateReferenceLine` |
| Copy-and-own Liveboard block | `registry/chartpatch/bi-liveboard/bi-liveboard.tsx` | Standalone block following `registry/AGENTS.md` import rules (zero relative imports); ready to register in `registry/items.ts` at merge time |
| Live showcase route | `apps/web/app/examples/liveboard/` | Interactive `/examples/liveboard` route over synthetic North America (USD) and EMEA (EUR) fixture cubes with live 7-flag switchboard, tenant-safe cache telemetry bar, drill-down, cross-filtering, pinned Liveboard tab, underlying data drawer, exports, and goal lines |
| Browser E2E suite | `apps/web/e2e/liveboard.spec.ts` | 7 Chromium tests covering toggles, drill-down + breadcrumb rollback, cross-filtering + clear, pinning + reload persistence + resize/rename/unpin, underlying drawer + export + Escape, cache hits + 5× singleflight coalescing + tenant isolation, and light/dark axe + 375/768/1440 responsive overflow + zero iframes |
| Research, ADR, and docs | `docs/research/bi-feature-matrix.md`, `docs/decisions/0012-tenant-safe-cache-and-bi-kit.md`, `apps/web/content/docs/caching.md`, `apps/web/content/docs/bi-features.md` | Cross-platform BI feature & trap matrix, ADR 0012, and copy-pasteable guides |

## Non-overlap guardrail check

None of the protected shared files were modified: `packages/core/`, `packages/react/`, `packages/agent/`, `packages/ai-sdk/`, `packages/assistant-ui/`, `packages/mcp/`, `packages/echarts/`, `registry/items.ts`, existing `registry/chartpatch/*`, `README.md`, `scripts/release-scope.ts`, `apps/web/app/playground/`, `apps/web/lib/docs.ts`, or `templates/`.

Minimal workspace wiring edits made on this branch:
- `apps/web/package.json`: added `"@chartpatch/bi-kit": "workspace:0.1.0-preview.1"` and `"@chartpatch/cache": "workspace:0.1.0-preview.1"`
- `registry/package.json`: added `"@chartpatch/bi-kit": "workspace:0.1.0-preview.1"` and `"@chartpatch/cache": "workspace:0.1.0-preview.1"`
- `pnpm-lock.yaml`: workspace entries for the two new private packages (zero new external packages added)

## Verification gates run on this branch

All checks ran locally on Windows 11 after `pnpm install`:

| Gate | Command | Result |
| --- | --- | --- |
| Format & lint | `pnpm lint` | Passed (373 files checked, 0 errors, 0 warnings) |
| Typecheck | `pnpm typecheck` | Passed (16/16 Turbo tasks + `tsconfig.scripts.json`) |
| Cache unit tests | `pnpm --filter @chartpatch/cache test` | Passed (5 files, 37 tests) |
| BI kit unit + RTL + SSR tests | `pnpm --filter @chartpatch/bi-kit test` | Passed (9 files, 31 tests) |
| Full workspace tests | `pnpm test` | Passed (16/16 tasks, 550 total tests incl. web 196, cache 37, bi-kit 31) |
| Deploy & release-scope tests | `pnpm test:deploy` | Passed (36/36 tests) |
| Production site & registry build | `pnpm build:site` | Passed (7 packages built, 21 registry items valid, 81 static pages incl. `/examples/liveboard`) |
| Release hygiene & secret scan | `pnpm release:check` | Passed (5 v0.1 packages at `0.1.0-preview.1`, 21 items, licenses, EULA, notices, trademark wording, 57 client/public files secret-clean) |
| Playwright E2E (`/examples/liveboard`) | `CHARTPATCH_TEST_URL=http://localhost:3127 pnpm --filter @chartpatch/web exec playwright test liveboard.spec.ts --project=chromium` against production build | Passed (7/7 tests, incl. light/dark axe and 375/768/1440 px responsive checks, 0 iframes) |

## Merge steps into `main`

1. **Resolve workspace lockfile if merging alongside sibling branches:**
   - Merge `apps/web/package.json` and `registry/package.json` entries cleanly, then run `pnpm install` to regenerate `pnpm-lock.yaml`.
2. **Expose the two new docs pages in `apps/web/lib/docs.ts`:**
   - Add `{ slug: "caching", ... }` (pointing to `apps/web/content/docs/caching.md`) and `{ slug: "bi-features", ... }` (pointing to `apps/web/content/docs/bi-features.md`) so `/docs/caching`, `/docs/bi-features`, their `.md` twins, and `/llms.txt` include both guides.
3. **Link `/examples/liveboard` from navigation / examples:**
   - Optionally add a link to `/examples/liveboard` from the site header / Explore menu or `/examples/dashboard` and add `/examples/liveboard` to `apps/web/e2e/site.spec.ts` if desired.
4. **Register `bi-liveboard` in `registry/items.ts` (when `@chartpatch/cache` and `@chartpatch/bi-kit` are ready for public release):**
   - Note that `bi-liveboard.tsx` imports `@chartpatch/bi-kit` and `@chartpatch/cache`. Keep it unregistered in `registry/items.ts` while those two packages remain `"private": true` so `pnpm release:check` and `pnpm test:consumer` continue enforcing the v0.1 5-package scope (`decision 0006`).
   - When promoting `@chartpatch/cache` and `@chartpatch/bi-kit` for v0.2:
     - Remove `"private": true` from `packages/cache/package.json` and `packages/bi-kit/package.json`, add a Changeset, and update `scripts/release-scope.ts`.
     - Add the `bi-liveboard` entry to `registry/items.ts`:
       ```ts
       {
         name: "bi-liveboard",
         type: "registry:block",
         title: "BI Liveboard",
         description:
           "Interactive multi-chart Liveboard with toggleable drill-down, cross-filtering, pinning, underlying data drawer, safe exact exports, goal lines, and tenant-safe SWR cache telemetry.",
         categories: ["dashboard", "bi"],
         files: ["registry/chartpatch/bi-liveboard/bi-liveboard.tsx"],
       }
       ```
     - Run `pnpm registry:build && pnpm registry:validate && pnpm release:check && pnpm test:consumer`.
5. **Re-verify after merge:**
   - Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build:site`, `pnpm release:check`, and `pnpm --filter @chartpatch/web test:e2e`.
