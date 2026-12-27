# Chartpatch Star-Blitz Merge Notes (`https://chartpatch.dev`)

Branch: `feat/star-blitz-dashboards-adapters-mcp`  
Decision record: [ADR 0010 — Star-Blitz expansion](decisions/0010-star-blitz-expansion.md)

This branch leaves root `README.md` and all files touched by `feat/growth-starter-and-benchmark` untouched so both branches merge cleanly into `main`.

## Summary of What Shipped

### 1. Universal Data & BI Adapters (`@chartpatch/core/adapters`)
- Exported from `@chartpatch/core/adapters` and re-exported from `@chartpatch/core`, with **zero new runtime dependencies**:
  - `fromRows(rows, options)` — Postgres (`pg`), Drizzle, Prisma, DuckDB, SQLite, Supabase, and REST JSON arrays. Conservative type/role inference keeps declared IDs (`id`, `*_id`, `*Id`, `primaryKey`) as dimensions, preserves `bigint` and >15-digit decimals as exact `decimal` strings, preserves ISO calendar dates (`YYYY-MM-DD`) without UTC shift, rejects non-finite numbers (`NaN`/`Infinity`), distinguishes `null` vs `0`, guards against prototype-polluting keys (`__proto__`, `constructor`, `prototype`), and validates via `validateDataset`.
  - `fromCubeResponse(resultSet, options)` — Cube / Cube.dev semantic layer normalization (`annotation.measures`, `dimensions`, `timeDimensions`, `aggType`, granularity, decimal-string measures, and `query.limit`/`total` partial detection).
  - `fromMetabaseDataset(payload, options)` — Metabase `/api/dataset` normalization (`cols`, `rows`, `base_type`/`effective_type`/`semantic_type`, `settings.currency`, `results_timezone`, and `rows_truncated`/`row_count` partial detection).
  - `fromColumnar(columns, options)` — Arrow / DuckDB / ClickHouse / Snowflake columnar normalization supporting arrays and TypedArrays with equal-length validation.
- Docs page: [`/docs/adapters`](../apps/web/content/docs/adapters.md).

### 2. Deterministic Server-Side Insights (`summarizeInsights` + `chart-insights`)
- `summarizeInsights(dataset, spec, options)` in `@chartpatch/core` returns a strict split contract:
  - `uiInsights`: browser-only, exact, locale-formatted takeaways (leader/trailer, complete additive nonnegative share & concentration, sorted temporal trends without null interpolation or invented baselines, funnel conversion/dropoff, waterfall net variance excluding subtotal/total rows, sample z-score outliers, and null/completeness disclosures).
  - `modelDescriptors`: closed enum of strictly row-free structural tags (`has-leader`, `trend-up`, `concentrated-top-share`, `has-outlier`, `has-nulls`, etc.) verified by planted-canary zero-row isolation tests across all 11 chart types.
- Copy-and-own shadcn registry primitive: `chart-insights` (`ChartInsightsStrip`).

### 3. Four High-Demand BI Chart Blocks
All four added to `ChartSpec` v1 (`@chartpatch/core`), `validateChart`, `lintChart`, `suggestCharts`, `@chartpatch/react` (`buildChartModel`, `useChartEditor`, `ChartRenderer` + subpath exports), `ChartView`, synthetic `fixtures/`, `/charts` gallery, and `registry/items.ts`:
1. **`combo-bar-line`** (`type: "combo"`) — Bars from a zero baseline paired with lines; refuses mixed-unit single axes, unlabeled dual axes (`barAxisLabel` & `lineAxisLabel` required), and deceptive dual axes on matching units.
2. **`funnel-conversion`** (`type: "funnel"`) — Complete, nonnegative, additive stage funnel with deterministic cumulative and step-to-step conversion rates and zero row mutation.
3. **`waterfall-variance`** (`type: "waterfall"`) — Opening, delta, subtotal, and total variance bridge with explicit `roleField` separation so totals never double-count and bridge math reconciles cleanly; refuses unmarked total rows.
4. **`heatmap-matrix`** (`type: "heatmap"`) — Accessible 2D SVG matrix (bounded 24×24 / 400 cells) with sequential and zero-anchored diverging ramps, keyboard arrow-key navigation, and exact-value table toggle.

### 4. Flagship AI + Dashboard Workbench (`analytics-workbench`)
- Split-view executive dashboard + inline zero-row AI chart assistant (`registry/chartpatch/analytics-workbench/`), showcased live at `/examples/workbench` and `/blocks`:
  - Click any card to focus it in the assistant; presentation edits and 10-step `ChartHistory` Undo run locally with **0 data refetches**.
  - Governed global Region filter triggers server queries (`POST /api/chartpatch/query`) and reconciles every card + deterministic `ChartInsightsStrip`.
  - Built-in **Prompt Inspector (`rows sent to model: 0`)** showing exact row-free schema + `currentSpec` + `modelDescriptors`.
  - Interactive **Try 5 Chart Crimes** sandbox running live `validateChart()` checks with one-click safe repairs.

### 5. Zero-Row MCP Apps Server (`@chartpatch/mcp`) & `https://chartpatch.dev` Cutover
- New v0.1 workspace package `@chartpatch/mcp@0.1.0-preview.1` (added to `V01_PACKAGES` in `scripts/release-scope.ts`) with **zero new external runtime dependencies** (only `@chartpatch/core`, `@chartpatch/agent`, and `zod`).
- Exposes MCP JSON-RPC 2.0 tools (`chart_propose`, `chart_suggest`, `chart_edit`, `chart_insights`) over stdio (`serveStdio`) and Streamable HTTP (`createHttpHandler`), returning strictly row-free summaries/descriptors (planted-canary verified) alongside self-contained, CSP-safe, strictly HTML-escaped `ui://chartpatch/chart/<resultId>` MCP Apps views.
- Docs page: [`/docs/mcp`](../apps/web/content/docs/mcp.md).
- Production domain references updated to **`https://chartpatch.dev`** across package homepages, docs, `docs/deployment.md`, `docs/compatibility.md`, `apps/web/lib/install.ts`, `apps/web/lib/docs.ts`, and deployment/origin tests while preserving `scripts/site-origin.mjs` (`resolveOrigin`) preview/local precedence.

---

## Ready-to-Paste `README.md` Bullets

Add these bullets to root `README.md` after merging both branches into `main`:

```markdown
- **14 copy-and-own chart blocks + 4 product blocks**: bars, grouped/stacked bars, lines, areas, donuts, scatters, KPIs, tables, **combo bar + line**, **conversion funnel**, **waterfall variance**, **heatmap matrix**, plus **Analytics Workbench**, Analytics Overview, Answer Card, and Analytics Chat.
- **Universal data & BI adapters (`@chartpatch/core/adapters`)**: connect Postgres (`pg`), Drizzle, Prisma, DuckDB, Arrow/columnar payloads, Cube, and Metabase to validated `ChartDataset`s in 3 lines with zero extra runtime dependencies (`fromRows`, `fromColumnar`, `fromCubeResponse`, `fromMetabaseDataset`).
- **Deterministic server-side insights (`summarizeInsights` + `chart-insights`)**: browser users get crisp, exact, locale-formatted callouts while LLMs receive strictly row-free structural tags (`modelDescriptors`).
- **Zero-row MCP Apps server (`@chartpatch/mcp`)**: expose `chart_propose`, `chart_suggest`, `chart_edit`, and `chart_insights` to Claude Desktop, Cursor, and VS Code with CSP-safe `ui://chartpatch/chart/<resultId>` views and zero rows sent to the model.
- **Production registry & docs**: `https://chartpatch.dev` (`npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json`).
```

---

## Domain Cutover Checklist (`https://chartpatch.dev`)

1. Point `chartpatch.dev` (apex or preferred primary host) in Vercel Project Settings -> Domains so `VERCEL_PROJECT_PRODUCTION_URL=chartpatch.dev` on production builds.
2. `scripts/site-origin.mjs` (`resolveOrigin`) precedence is unchanged:
   1. `CHARTPATCH_REGISTRY_ORIGIN`
   2. `VERCEL_ENV=production` -> `https://${VERCEL_PROJECT_PRODUCTION_URL}` (`https://chartpatch.dev`)
   3. `VERCEL_URL` (preview deployments keep their own URL)
   4. `RAILWAY_PUBLIC_DOMAIN`
   5. `http://localhost:3000`
3. After deploying to `https://chartpatch.dev`, verify `/r/bar-basic.json`, `/r/analytics-workbench.json`, `/llms.txt`, `/docs/adapters.md`, and `/docs/mcp.md` all reference `https://chartpatch.dev`.

---

## Verification Gate Evidence

All gates executed locally on Windows 11, Node 24.14.1, pnpm 10.28.0:

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | **PASS** — 371 files checked, 0 errors, 0 warnings |
| Typecheck | `pnpm typecheck` | **PASS** — all 9 workspace packages + scripts |
| Unit & contract tests | `pnpm test` | **PASS** — 574 passed across 40 test files (`core` 130, `react` 22, `agent` 24, `ai-sdk` 22, `assistant-ui` 37, `mcp` 9, `thoughtspot` 134, `web` 196) |
| Registry build & validate | `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm registry:build && pnpm registry:validate` | **PASS** — 27 registry items valid for `https://chartpatch.dev` |
| Deployment & scope tests | `pnpm test:deploy` | **PASS** — 36 passed (22 node tests + 14 tsx scope/registry tests) |
| Production site build | `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm build:site` | **PASS** — 101 static pages built |
| Release & secret check | `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:check` | **PASS** — 6 v0.1 packages at `0.1.0-preview.1`, 27 registry items for `https://chartpatch.dev`, licenses/EULA/notices/trademark clean, 64 client/public files scanned clean |
| Playwright Chromium E2E | `pnpm --filter @chartpatch/web test:e2e` | **PASS** — 101 passed (including light/dark `axe` and 375/768/1440 overflow checks on `/examples/workbench`, `/blocks`, `/charts`, all 4 new BI chart pages, `/docs/adapters`, `/docs/mcp`) |
| Vite consumer smoke test | `pnpm test:consumer --mode namespace --framework vite` | **PASS** — all 27 items installed via `@chartpatch` namespace from packed local tarballs into a fresh Vite 8 app, `tsc -b && vite build` clean, Chromium check passed with 0 browser errors |

---

## Clean Merge Plan with `feat/growth-starter-and-benchmark`

Zero overlapping edits were made to the protected sibling files:
- `apps/web/app/playground/studio.tsx`, `apps/web/lib/parse-tabular.ts`
- `packages/ai-sdk/examples/*`, `templates/nextjs-ai-sdk-starter/*`
- `skills/chartpatch/SKILL.md`, `apps/web/content/docs/ai-chat.md`
- `scripts/record-reels.ts`, `.release/launch-pack/*`
- Root `README.md`

Recommended merge order:
1. Merge `feat/growth-starter-and-benchmark` into `main` (squash-merge).
2. Rebase `feat/star-blitz-dashboards-adapters-mcp` onto `main` (only `apps/web/lib/docs.ts` `DOC_ORDER` or `docs/implementation-status.md` could need a trivial 2-line reconciliation if both appended entries).
3. Run `pnpm install`, `pnpm --filter @chartpatch/agent schemas`, `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm build:site`, `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:check`, and `pnpm --filter @chartpatch/web test:e2e`.
4. Paste the README bullets above into root `README.md` in a quick follow-up or final merge commit.
5. Publish `@chartpatch/*` (`0.1.0-preview.2` or next Changesets release) when ready so `@chartpatch/mcp` and the expanded `@chartpatch/core` / `@chartpatch/react` / `@chartpatch/agent` exports resolve from npm.
