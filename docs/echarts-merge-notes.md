# `@chartpatch/echarts` Merge Notes

Branch: `feat/echarts-canvas-engine` (built cleanly alongside parallel branches with zero edits to shared core packages, registry, `README.md`, `scripts/release-scope.ts`, `apps/web/app/playground/`, or `apps/web/lib/docs.ts`).

## Post-merge wiring (3 exact lines)

After merging all parallel branches into `main`, link `/docs/echarts` and `/examples/high-density` into the docs navigation, Explore menu, and README:

1. **Register `/docs/echarts` in `apps/web/lib/docs.ts`** — add `"echarts"` to `DOC_ORDER` (and optionally `OPTIONAL_DOCS`):
   ```ts
   export const DOC_ORDER = [..., "troubleshooting", "echarts", "thoughtspot"];
   export const OPTIONAL_DOCS: readonly string[] = ["echarts", "thoughtspot"];
   ```
2. **Add `/examples/high-density` to `DESTINATIONS` in `apps/web/lib/site.ts`**:
   ```ts
   { href: "/examples/high-density", label: "High-density", blurb: "50,000-point ECharts Canvas demo", icon: "line" },
   ```
3. **Mention `@chartpatch/echarts` in `README.md`** under optional engines / roadmap:
   ```md
   - **High-density Canvas & SSR SVG (opt-in v0.2):** `@chartpatch/echarts` compiles validated `ChartSpec` objects for 50,000+ Canvas points (`/examples/high-density`) and DOM-free Node.js SVG exports (`/docs/echarts`).
   ```

> **Note for v0.2 publication:** `packages/echarts/package.json` is intentionally `"private": true` at coordinated version `0.1.0-preview.1` so v0.1's 5-package `release:check` scope remains green. Before removing `"private": true` in v0.2, add Apache ECharts (`Apache-2.0`) and ZRender (`BSD-3-Clause`) attribution lines to root `NOTICE` and include `@chartpatch/echarts` in `scripts/release-scope.ts`.

## Gate verification results (2026-12-26, Windows 11, Node 24)

| Gate | Command | Result |
| --- | --- | --- |
| Lint & format | `pnpm lint` | **Pass** — 352 files checked, 0 errors, 0 warnings |
| Typecheck | `pnpm typecheck` | **Pass** — 14/14 Turbo package tasks + `tsconfig.scripts.json` |
| `@chartpatch/echarts` tests | `pnpm --filter @chartpatch/echarts test` | **Pass** — 38/38 tests (`compiler.test.ts` 17, `ssr.test.ts` 5 in pure Node env, `react.test.tsx` 16) |
| Full workspace tests | `pnpm test` | **Pass** — 520/520 tests (core 54, react 15, agent 24, ai-sdk 22, assistant-ui 37, thoughtspot 134, echarts 38, web 196) |
| Production site & registry build | `pnpm build:site` | **Pass** — 21 registry items valid; 81 Next.js routes built including `/examples/high-density` |
| Release hygiene & secrets | `pnpm release:check` | **Pass** — 5 v0.1 packages at `0.1.0-preview.1`, 21 registry items, permissive licenses (`Apache-2.0`, `BSD-3-Clause`, `0BSD`), EULA, notices, trademark wording, and secret scan clean across 59 client/public files |
| Playwright E2E (`/examples/high-density`) | `CHARTPATCH_TEST_URL=http://localhost:3247 pnpm --filter @chartpatch/web exec playwright test high-density.spec.ts --project=chromium` | **Pass** — 5/5 tests in 4.7s: 50,000-point Canvas render with zero console/page errors, row-count / chart-type / Canvas↔SVG switching, zero-remount Light/Dark `<canvas>` DOM identity check (`instanceCount === 1`), paginated exact-value table (50 rows/page), zero horizontal overflow at 375/768/1440px, and zero axe violations in light & dark mode |

## Benchmarks recorded in Vitest (`packages/echarts/test/compiler.test.ts`)

- 50,000-point `line` compile (validation + lint + LTTB + `dataZoom`): **52 ms** (budget `< 150 ms`)
- 50,000-point `area` compile (`gradient`, exact): **47 ms** (budget `< 150 ms`)
- 50,000-point `scatter` compile (3 color clusters + labels + `large: true`): **9 ms** (budget `< 150 ms`)
