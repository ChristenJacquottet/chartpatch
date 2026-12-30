# Implementation status

Update this file at the end of every phase or meaningful slice (SPEC.md §24). Record only gates that actually ran and passed; a gate skipped for missing credentials is **blocked**, not passed.

_Last updated: 2026-12-30_

## Home page: full-height hero and the privacy dial — 2026-12-30

Branch `feat/hero-dial-concepts`. The owner picked this design, "Patch is the door", from four concepts.

- **Hero:** fills the screen under the header, with Patch and the table on its bottom edge. Nothing of the next section shows.
- **`#how`:** the user's table goes in on the left, smooth, and what the model gets comes out on the right, dithered. The dial is on Patch's chest: drag it, tap it, or use its three radio buttons. It replaces the draggable divider and opens on Zero-Row, the default.
- **Data (`apps/web/app/_home/story.ts`):** every value on the model's side is what `@chartpatch/agent` returns for the synthetic rows on the left.
- **`scripts/record-reels.ts`:** the first reel dragged the old divider. It turns the dial now. Reels recorded before this show the old section.

Gates run locally on Windows 11:

| Command | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm check:secrets` | Passed |
| `pnpm test` | 1,245 passed, 490 of them in `web` |
| `pnpm --filter @chartpatch/web build` | Passed |
| `playwright test --project=chromium` against that build | 191 passed, 1 skipped (the calendar test needs a booking URL). `deployment.spec.ts` passed in a second run, because it needs a registry built with a public `CHARTPATCH_REGISTRY_ORIGIN` |
| `pnpm exec tsx scripts/record-reels.ts <port> 1` | Recorded and encoded |
| `pnpm test:deploy` | One failure, in the `cmd.exe` quoting test of `windows-shell.test.mjs`, which this branch does not touch |

Checked in Chromium only, not in Safari, Firefox, or on a real phone.

## Cloud emails and founder booking — 2026-12-29

Branch `feat/cloud-branded-emails-and-cal-embed`. Setup steps are in [`docs/cloud-setup.md`](cloud-setup.md).

- **Emails (`apps/web/lib/cloud-emails.ts`):** welcome, founder setup, lead alert, and early access invite, each as HTML and plain text, with no new dependency. Nothing sends the invite yet.
- **`POST /api/waitlist`:** takes an `interest` from a closed list. It confirms to the person only from a verified sender, only after the request is saved, and at most once per mailbox and half hour.
- **`/cloud`:** an interest picker in the form, and a `#book` section that shows the Cal.com calendar in the site's theme. The calendar loads by itself, lazily (2026-12-30; before that it waited for a click).

Gates run locally on Windows 11:

| Command | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm check:secrets` | Passed |
| `pnpm test` | One timeout in `@chartpatch/react` (`ssr.test.tsx`, 5 s) with all suites running at once. That suite passed when run alone, as did the suites turbo stopped: 1,237 tests in total, 482 of them in `web` |
| `pnpm --filter @chartpatch/web build` | Passed with and without `NEXT_PUBLIC_FOUNDER_BOOKING_URL` |
| `playwright test e2e/site.spec.ts`, default build, 2026-12-30 | 75 passed, 1 skipped (the calendar test needs a booking URL) |
| The same suite on a build with a booking URL, Cal.com replaced by a stand-in, 2026-12-30 | 75 passed, 1 skipped (the test for a build without one) |

The calendar was also checked by hand against the founder's own Cal.com event, in light, dark, and at 375 px. In that check, axe reported contrast and label problems inside Cal.com's own page, which we cannot fix, and two unlabeled `main` landmarks, ours and theirs.

**Blocked:** no email was sent through Resend, because there is no key or verified domain here. The emails were checked in Chromium only, not in Gmail, Outlook, or Apple Mail.

## Launch video post and social kit — 2026-12-28

- **Blog post:** `/blog/watch-patch-catch-chart-crimes` shows the four launch films as platform cards (product demo, X, Shorts and Reels, LinkedIn) at their true ratios, next to three tiles that state what Chartpatch does. Each card copies its post, shares or copies a link, and downloads the MP4. The players have their own controls, and starting one pauses the others. The copy is shorter.
- **Launch kit:** [`docs/launch/SCREEN_STUDIO_AND_SOCIAL_KIT.md`](launch/SCREEN_STUDIO_AND_SOCIAL_KIT.md) has a shot list for a 58-second film and a 15-second hook, corner stills of Patch, captions, and drafts for Hacker News, X and LinkedIn. Nothing is recorded or posted.

Gates run on this branch:

- `pnpm lint`, `pnpm typecheck` and `pnpm check:secrets` passed. `pnpm test` passed 1,024 tests across the workspace.
- `pnpm build:site` passed. All 179 Chromium tests passed against that production build with eight workers.
- `pnpm benchmark` and `pnpm eval:recovery` (13 tests) passed. Both use scripted models, so no real model was measured.
- `npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json` added 10 files to an empty project from the live registry. That project was not built.
- Playback, captions and full screen were checked by hand in desktop Chrome only. Safari, Firefox and phones were not checked.

## Wave 1 interface upgrades (#32, #33, #34, #35) — 2026-12-28

- **Navigation (#32):** a compact 56 px `PageHeader`, an Examples menu in the header, and an `/examples` index. The chart type picker names combo, funnel, waterfall and heatmap charts.
- **Chart marks (#33):** right-click events on marks (from the keyboard too on funnel and heatmap), selected, dimmed and excluded states on bars and donuts, drawn reference lines on basic bar, line and area charts, a `ChartContextMenu`, drilling into any dimension, and exclude filters. `usePatchboard` is the main name and the `Liveboard` names stay as aliases. Every new prop is optional.
- **AI SDK starter (#34):** the conversation on one side and the exact model requests on the other. The privacy badge comes from a scan of every request in the turn.
- **Chat (#35):** `AnalyticsChat` can fill its container with a scrolling thread and a pinned composer (`layout="contained"`). `inline` stays the default.

CI passed on each pull request before its merge and on `main` at `95642c9`, which holds all four: lint, types, unit tests, builds, registry validation, `release:check`, Chromium end-to-end tests, visual baselines and the consumer install. The local commands and test counts are in each pull request. The starter's live mode was checked against a fake local provider only, not a real model.

## Liveboard keyboard drill navigation — 2026-12-28

Escape moves up one drill level in Liveboard. An open drawer gets the first Escape.
Other `useDrillDown` consumers can opt in with `escapeToStepBack: true`.

- `pnpm --filter @chartpatch/bi-kit test` passed 40 tests and `pnpm --filter @chartpatch/web test` passed 283.
- `pnpm lint`, `pnpm typecheck` and `pnpm test` passed, with 903 tests across the workspace.
- `pnpm build:site` built the site and validated all 27 registry items. `pnpm release:check` passed.
- `pnpm test:e2e` passed all 145 Chromium tests against the production build on loopback with two workers.

## Duration formatting in core — 2026-12-27

Duration fields now display elapsed seconds as days, hours, minutes and seconds. Exact labels
preserve decimal digits. Compact axis ticks use one unit.

- `pnpm --filter @chartpatch/core test` passed 158 tests. `pnpm lint`, `pnpm typecheck`,
  `pnpm test`, `pnpm build`, `pnpm registry:build`, `pnpm registry:validate` and `pnpm release:check` passed.
- `pnpm test:e2e` passed all 136 Chromium tests on the final run. The AI SDK starter theme test
  timed out on an earlier run and on the unchanged base (`3417986`).

## Launch videos with Patch's voice, lip-sync, effects, and music — 2026-12-27

Branch `ChristenJacquottet/gtm-opus-patch-videos`. The four launch videos and their players on the blog now have sound:

- **Script (`scripts/render-patch-videos.ts`, `patch-cast.ts`, `patch-sound.ts`, `patch-mouth.ts`, `patch-mix.ts`):** Patch speaks in a voice made for it with ElevenLabs, its mouth follows the character timestamps and loudness of each recording, effects land on the frame that shows them, and an instrumental ducks under the voice. Sounds are cached in `.release/gtm-pack/audio-cache/` (ignored by git). A sound that is not in the cache needs `ELEVENLABS_API_KEY`.
- **Site:** the players are no longer muted and have WebVTT captions, generated with the videos (`apps/web/public/videos/captions/`). `test/seo.test.ts` checks each stated file size and that captions fit the video.

Gates run locally on Windows 11 with `CHARTPATCH_REGISTRY_ORIGIN` unset:

| Command | Result |
| --- | --- |
| `pnpm exec tsx scripts/render-patch-videos.ts <1–4> --publish` | 4 MP4s: H.264 High, yuv420p, BT.709 matrix, primaries, and transfer, 30 fps; AAC stereo, 48 kHz, 192 kbps. 20.0, 19.2, 29.4, and 20.1 s. −14.1 to −14.0 LUFS, true peak −2.2 to −1.8 dBTP. No text outside the safe areas |
| `pnpm lint` | Passed (508 files, 0 errors, 0 warnings) |
| `pnpm typecheck` | Passed (19 tasks) |
| `pnpm --filter @chartpatch/web test` | Passed: 269 tests across 18 files |
| `pnpm build:site`, then `pnpm check:secrets` | Passed: 73 client and public files scanned clean |
| `playwright test seo-blog.spec.ts` against the production build | Passed: 11 tests |

Not run for this change: the other packages' unit tests, the full Playwright suite, and the consumer smoke test. Nobody has listened to the films yet: speech was checked by transcribing the finished mixes, and levels by measurement.

## Cache adapter typing, promise-chain hygiene, & atomic LRU swap (`v0.1.0-preview.2`) — 2026-12-26

Branch `feat/chartpatch-dev-launch`. Resolved the final 3 items in `@chartpatch/cache`:

- **Mandatory atomic Redis `eval()` + mode-specific client types (`adapters/redis.ts`):** Removed the non-atomic `GET`+`SET` generation fallback, required `client.eval()` at runtime (failing fast with `CacheValidationError`), routed generation `set`/`compareAndSwapGeneration`/`advanceGeneration` strictly through Lua `EVAL`, and split `RedisClientLike` into `IoredisClientLike`, `NodeRedisClientLike`, and `UpstashRedisClientLike` with strict `eval` signatures.
- **Zero `unhandledRejection` serializer tails (`adapters/kv.ts`, `adapters/upstash.ts`, `cache.ts`):** Replaced detached `void next.finally(...)` chains with `tail = run.then(cleanup, cleanup)` while returning `run` directly so caught write failures never emit Node `unhandledRejection` events.
- **Pre-eviction size check & atomic `commitBypassSwap` (`memory-lru.ts`, `store.ts`, `cache.ts`):** Checked `sizeBytes > maxBytes` before removing any existing entry and added atomic `commitBypassSwap` on `MemoryLruStore` so oversized bypasses never lose prior good entries and concurrent bypasses under `maxEntries: 1` always leave a valid cached hit.

Gates run locally on Windows 11, Node 24.14.1, pnpm 10.28.0 with `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev`:

| Command | Result |
| --- | --- |
| `pnpm --filter @chartpatch/cache test` | Passed: 60 tests across 5 files (incl. strict Redis mode typing & missing-`eval` rejection, `unhandledRejection` listener checks across KV/Redis/Upstash/fallback, oversized bypass preservation, and concurrent bypass under `maxEntries: 1`) |
| `pnpm lint` | Passed (492 files, 0 errors, 0 warnings) |
| `pnpm typecheck` | Passed (all 12 workspace packages + `tsconfig.scripts.json`) |
| `pnpm test` (`turbo run test --force`) | Passed: 813 tests across 65 files in 11 workspaces (`core` 141, `react` 24, `agent` 25, `ai-sdk` 45, `assistant-ui` 37, `mcp` 18, `echarts` 38, `cache` 60, `bi-kit` 38, `thoughtspot` 134, `web` 253) |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:check` | Passed: 6 v0.1 packages at `0.1.0-preview.2`, 27 registry items for `https://chartpatch.dev`, 72 client/public files scanned clean |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:manifest` | Verified on clean committed HEAD on Windows (6 v0.1 packages + 28 registry files) |

## Cache concurrency & tag-cardinality hardening (`v0.1.0-preview.2`) — 2026-12-26

Branch `feat/chartpatch-dev-launch`. Resolved the final 4 concurrency and tag-cardinality items in `@chartpatch/cache`:

- **Staged bypass + atomic conditional generation CAS (`store.ts`, `memory-lru.ts`, `adapters/{kv,redis,upstash}.ts`, `cache.ts`):** Added `compareAndSwapGeneration` and monotonic `advanceGeneration` (synchronous atomic on Memory LRU, atomic Lua `EVAL` on Redis/Upstash, serialized non-regressing guards on KV and raw `set()`), staging bypass payloads first under a globally unique candidate generation key and publishing the generation only conditional on the starting generation still matching.
- **Post-`GET` generation re-verification (`cache.ts`):** Re-reads and verifies all generation counters immediately after asynchronous payload `store.get()` returns, discarding any payload whose generation moved during `GET` and retrying cleanly or falling through to a fresh miss.
- **Preserve previous good entry on failed bypass (`cache.ts`):** Defers cleanup of the superseded physical entry until BOTH staged payload write AND atomic generation publish succeed; cleans up unpublished orphans on failure while leaving the prior entry intact.
- **Bounded tag-set cardinality (`cache.ts`, `adapters/{redis,upstash}.ts`):** Passes tags into `store.delete(key, tags)` and executes `SREM` on obsolete physical keys on delete/supersede/expiration so 100 consecutive bypasses keep tag membership bounded to 1 live entry instead of 101.

Gates run locally on Windows 11, Node 24.14.1, pnpm 10.28.0 with `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev`:

| Command | Result |
| --- | --- |
| `pnpm --filter @chartpatch/cache test` | Passed: 55 tests across 5 files (incl. delayed metadata-write, delayed payload-GET, failed-bypass-write, and 100-bypass Redis/Upstash tag-cardinality regression tests) |
| `pnpm lint` | Passed (492 files, 0 errors, 0 warnings) |
| `pnpm typecheck` | Passed (all 12 workspace packages + `tsconfig.scripts.json`) |
| `pnpm test` (`turbo run test --force`) | Passed: 808 tests across 65 files in 11 workspaces (`core` 141, `react` 24, `agent` 25, `ai-sdk` 45, `assistant-ui` 37, `mcp` 18, `echarts` 38, `cache` 55, `bi-kit` 38, `thoughtspot` 134, `web` 253) |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:check` | Passed: 6 v0.1 packages at `0.1.0-preview.2`, 27 registry items for `https://chartpatch.dev`, 72 client/public files scanned clean |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:manifest` | Verified on clean committed HEAD on Windows (6 v0.1 packages + 28 registry files) |

## Pre-merge adversarial review hardening — Final surgical pass (`v0.1.0-preview.2`) — 2026-12-26

Branch `feat/chartpatch-dev-launch`. Resolved the final 5 edge cases (4 P1 + 1 P2; zero P0s remaining):

- **Strict `rows` path truncation & segment allowlist (`@chartpatch/agent`, `@chartpatch/mcp`):** Truncated all `rows` error paths immediately after the numeric index regardless of issue code (preventing undeclared row keys with nested object values from leaking) and allowlisted all schema path segments in `packages/agent/src/tools/model-summary.ts` and `packages/mcp/src/model-safe.ts`.
- **MCP async eviction/revision fencing (`@chartpatch/mcp`):** Added monotonic `revision` tracking, `isCurrent`, `deleteIfCurrent`, and expected-entry guards on `applyRevision`/`undo` in `packages/mcp/src/store.ts` and rechecked exact entry identity + revision after `await resolveDataset(...)` across all reads, lists, edits, insights, and undo in `packages/mcp/src/server.ts`.
- **Required `scopeKey` on `PinChartInput` (`@chartpatch/bi-kit`, `/docs/bi-features`):** Made `scopeKey: string` mandatory on `PinChartInput` at both compile time and runtime so stale saved `pinChart` callbacks from a prior scope can never attach Scope A data into Scope B after a rerender.
- **Generation-specific physical cache keys & bypass `keyGen` bump (`@chartpatch/cache`):** Keyed physical store entries by `${scoped.key}:g:${tenantGen}:${resourceGen}:${scopeGen}:${keyGen}` and advanced `keyGeneration` on `bypassCache` writes so a paused `store.set` from an older miss can never overwrite a post-invalidation replacement or completed bypass.
- **Drilled `Pin starter chart` filter preservation (`bi-liveboard`):** Reused memoized `regionPinFilters` (including `drilledRegionValue`) on the empty Pinned Liveboard `"Pin starter chart"` button so reloading a pinned drilled chart re-resolves cleanly without `unknown-field`.

Gates run locally on Windows 11, Node 24.14.1, pnpm 10.28.0 with `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev`:

| Command | Result |
| --- | --- |
| `pnpm exec turbo run build --force --filter=./packages/*` | Passed: all 10 workspace packages built cleanly; verified `packages/mcp/dist/server.js` reports `0.1.0-preview.2` |
| `pnpm lint` | Passed (492 files, 0 errors, 0 warnings) |
| `pnpm typecheck` | Passed (all 12 workspace packages + `tsconfig.scripts.json`) |
| `pnpm test` (`turbo run test --force`) | Passed: 804 tests across 65 files in 11 workspaces (`core` 141, `react` 24, `agent` 25, `ai-sdk` 45, `assistant-ui` 37, `mcp` 18, `echarts` 38, `cache` 51, `bi-kit` 38, `thoughtspot` 134, `web` 253) |
| `pnpm test:deploy` | Passed: 43 tests (29 node + 14 tsx) |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm build:site` | Passed: all 10 packages built, 27 valid registry items for `https://chartpatch.dev`, 113 static pages built |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:check` | Passed: 6 v0.1 packages at `0.1.0-preview.2` (`agent`, `ai-sdk`, `assistant-ui`, `core`, `mcp`, `react`), 27 registry items for `https://chartpatch.dev`, 72 client/public files scanned clean |
| `pnpm --filter @chartpatch/web exec playwright test --project=chromium --workers=4` | Passed: 125 Chromium tests against production build (0 failures), including drilled `"Pin starter chart"` reload verification |
| `pnpm test:consumer --mode namespace --framework vite` | Passed: all 27 items installed via `@chartpatch` namespace from packed `0.1.0-preview.2` tarballs into a fresh Vite 8 app, `tsc -b && vite build` clean (524 ms), Chromium verification passed with 0 browser errors |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:manifest` | Verified on clean committed HEAD on Windows (6 v0.1 packages + 28 registry files) |

## Pre-merge adversarial review hardening — Round 2 (`v0.1.0-preview.2`) — 2026-12-26

Branch `feat/chartpatch-dev-launch`. Resolved all 11 remaining high-precision edge cases (3 P0, 8 P1) surfaced by live Node probes:

- **MCP fresh row-level reauthorization, byte-exact principals, closed warning allowlist, & full MCP Apps lifecycle (`@chartpatch/mcp`, `@chartpatch/agent`, `@chartpatch/ai-sdk`):** Removed cached HTML/row snapshots from `ResultStore`, stored original requested `datasetKey` (never substituted with `dataset.id`), and re-resolved + re-validated + freshly rendered on every `resources/list`, `resources/read`, `chart_edit`, `chart_insights`, and `undoResult` (evicting immediately on denial or post-narrowing validation failure); eliminated silent `.trim()` principal collapse with strict byte-exact validation and JSON-tuple keys (`JSON.stringify([tenantId, subjectId, scope ?? null])`); enforced shared closed allowlists (`MODEL_SAFE_WARNING_CODES`, `MODEL_SAFE_ISSUE_CODES`) and declared-`fieldId` filtering across `@chartpatch/agent`, `@chartpatch/ai-sdk`, and `@chartpatch/mcp`; upgraded `ui://chartpatch/app` to send JSON-RPC `resources/read` on `ui/notifications/tool-result` and mount sanitized SVG marks + exact tables with working Chart/Table toggle and revocation clearing.
- **Cache per-key shared generations, `authRevision` KV guard, BI-Kit/Liveboard scope isolation, & adapter percent/currency semantics (`@chartpatch/cache`, `@chartpatch/bi-kit`, `bi-liveboard`, `@chartpatch/core`):** Added store-backed `keyGeneration` (`__chartpatch_gen__:key:<keyHash>`), tuple-keyed singleflight/SWR maps across all 4 generations + `authRevision`, active-flight tracking, and pre-write re-reads so superseded or cross-instance invalidated flights never overwrite newer entries; added optional strongly-consistent `authRevision` binding and honest Cloudflare KV eventual-consistency documentation; quarantined legacy unscoped/cross-scope pins, stripped raw `dataset` rows before persistence, partitioned custom storage keys, and keyed `BiLiveboard` on `JSON.stringify([tenantId, scope])` so scope-only changes synchronously reset filters/drills/in-flight fetches; made percent measures, unresolved percent scales, and percent+currency metadata conflicts strictly non-additive across Cube, Metabase, `validateChart`, and `summarizeInsights`.
- **Production deploy branch/tag/npm/SHA guards & Cloudflare preflight (`deploy-production.yml`, `/api/health`, `docs/go-live-checklist.md`):** Enforced `refs/heads/main` fail-fast + job guards, removed `skip_npm_check`, required `v<version>` tag at `HEAD` and all 6 v0.1 packages on npm, exposed safe public `buildSha` on `/api/health` and asserted `buildSha === github.sha` + `meta.version` in `smoke-check`, disabled Cloudflare auto-fallback (`auto` selects Vercel only; explicit `cloudflare` fails preflight without `apps/web/open-next.config.ts` and `next >= 16.5.2`), and updated `docs/go-live-checklist.md` to make Vercel Path A.

Gates run locally on Windows 11, Node 24.14.1, pnpm 10.28.0 with `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev`:

| Command | Result |
| --- | --- |
| `pnpm exec turbo run build --force --filter=./packages/*` | Passed: all 10 workspace packages built cleanly; verified `packages/mcp/dist/server.js` reports `0.1.0-preview.2` |
| `pnpm lint` | Passed (492 files, 0 errors, 0 warnings) |
| `pnpm typecheck` | Passed (all 12 workspace packages + `tsconfig.scripts.json`) |
| `pnpm test` (`turbo run test --force`) | Passed: 800 tests across 65 files in 11 workspaces (`core` 141, `react` 24, `agent` 25, `ai-sdk` 45, `assistant-ui` 37, `mcp` 17, `echarts` 38, `cache` 49, `bi-kit` 37, `thoughtspot` 134, `web` 253) |
| `pnpm test:deploy` | Passed: 43 tests (29 node + 14 tsx) |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm build:site` | Passed: all 10 packages built, 27 valid registry items for `https://chartpatch.dev`, 113 static pages built |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:check` | Passed: 6 v0.1 packages at `0.1.0-preview.2` (`agent`, `ai-sdk`, `assistant-ui`, `core`, `mcp`, `react`), 27 registry items for `https://chartpatch.dev`, 72 client/public files scanned clean |
| `pnpm --filter @chartpatch/web exec playwright test --project=chromium --workers=4` | Passed: 124 Chromium tests against production build (0 failures), including Liveboard scope-only reset, legacy pin quarantine, and tuple-partitioned row-free storage |
| `pnpm test:consumer --mode namespace --framework vite` | Passed: all 27 items installed via `@chartpatch` namespace from packed `0.1.0-preview.2` tarballs into a fresh Vite 8 app, `tsc -b && vite build` clean (559 ms), Chromium verification passed with 0 browser errors |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:manifest` | Verified on clean committed HEAD on Windows (6 v0.1 packages + 28 registry files) |

## Pre-merge adversarial review hardening (`v0.1.0-preview.2`) — 2026-12-26

Branch `feat/chartpatch-dev-launch`. Resolved all 20 findings (2 P0, 15 P1, 3 P2) from the independent pre-merge review prior to `v0.1.0-preview.2` merge/release:

- **MCP principal isolation, model-safe boundary, HTTP hardening, & MCP Apps handshake (`@chartpatch/mcp`):** Partitioned result storage and every read/list/edit/insights/undo path by explicit authenticated `McpPrincipal` with fresh dataset reauthorization and revocation eviction; enforced a strict model-safe allowlist stripping `rows`, `field.label`, `warnings[].message`, `spec.title`/`description`/`presentation.series`, and `uiInsights` from tool text/JSON/errors; hardened HTTP with `Origin` allowlisting (`403`), mandatory `resolvePrincipal` (`401`), `application/json` `Content-Type` (`415`), streaming `maxBodyBytes` cancellation (`413`), and batch size capping (`-32600`); served preloadable `ui://chartpatch/app` implementing the MCP Apps `postMessage` handshake (`ui/initialize` / `ui/notifications/tool-result`); rendered escaped dual-axis labels in combo HTML; fixed `fromRows` docs in `packages/mcp/README.md` and `/docs/mcp`.
- **Agent model-summary boundary, core validation, & adapters (`@chartpatch/agent`, `@chartpatch/ai-sdk`, `@chartpatch/core`, `@chartpatch/react`):** Enforced an explicit model-safe allowlist in `packages/agent/src/tools/model-summary.ts` and opaque field IDs in validator/lint messages, verified with planted-canary tests across `@chartpatch/agent` and `@chartpatch/ai-sdk`; rejected omitted `roleField` (`waterfall-role-required`) on step-role waterfall datasets like `retail-profit-bridge`; enforced `percentScale` unit compatibility on shared axes (`combo`, stacked bars, lints, suggestions); fixed Cube `offset > 0` pagination completeness (`partial` / `unknown`) and preserved non-additive Metabase `type/Percentage` semantics; added non-string metadata guards and pass-1 unsafe integer rejection across all core adapters.
- **Tenant-safe cache hardening & BI Liveboard scope isolation (`@chartpatch/cache`, `@chartpatch/bi-kit`, `bi-liveboard`):** Embedded and verified full binding metadata + shared store-backed monotonic generation tokens on cache reads, singleflight joins, SWR refreshes, and `bypassCache` writes (enabling multi-instance KV/Redis invalidation); replaced raw upstream error messages in telemetry/stale metadata with safe codes and guarded synchronous `fetcher()` throws; switched canonical key serialization to disjoint type tags (`Date` vs plain objects); hardened `useLiveboard` and `BiLiveboard` to clear ready slots, cross-filters, drills, and in-flight requests immediately on tenant/scope/`storageKey` change; aligned `/docs/caching` and `/docs/bi-features` with implemented options and `0.1.0-preview.2`.
- **Studio privacy/completeness & standalone template typechecking (`apps/web`, `templates/`):** Separated and synchronously reset pasted-row consent across share links and React exports, stripped value-keyed `presentation.series` on schema-only zero-row exports, marked truncated React exports `completeness.status = "partial"` (raising the complete-only inline cap to 50 rows), added missing BI chart labels (`combo`, `funnel`, `waterfall`, `heatmap`) to `templates/vite-react-dashboard`, and added full `tsc` semantic typechecking across all 3 templates in `apps/web/test/template-integrity.test.ts`.
- **Deploy workflow, build pipeline, Windows release manifest, & docs polish (`.github/`, `scripts/`, `apps/web`):** Switched `.github/workflows/deploy-production.yml` `auto` default to Vercel, added npm package readiness check and live `/r/bar-basic.json` `meta.version` smoke assertion; updated `scripts/build-site.mjs` to build `./packages/*` (keeping `@chartpatch/mcp` in sync at `0.1.0-preview.2`); updated `scripts/release-manifest.ts` to use `scripts/windows-shell.mjs` on Windows; updated catalog `homepage` to `https://chartpatch.dev`, clarified client Canvas/SVG wording in `/llms.txt`, and added `caching` and `bi-features` to `OPTIONAL_DOCS`.

Gates run locally on Windows 11, Node 24.14.1, pnpm 10.28.0 with `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev`:

| Command | Result |
| --- | --- |
| `pnpm exec turbo run build --force --filter=./packages/*` | Passed: all 10 workspace packages built cleanly; verified `packages/mcp/dist/server.js` reports `0.1.0-preview.2` |
| `pnpm lint` | Passed (491 files, 0 errors, 0 warnings) |
| `pnpm typecheck` | Passed (all 12 workspace packages + `tsconfig.scripts.json`) |
| `pnpm test` (`turbo run test --force`) | Passed: 779 tests across 64 files in 11 workspaces (`core` 138, `react` 24, `agent` 25, `ai-sdk` 45, `assistant-ui` 37, `mcp` 13, `echarts` 38, `cache` 44, `bi-kit` 33, `thoughtspot` 134, `web` 248) |
| `pnpm test:deploy` | Passed: 38 tests (24 node + 14 tsx) |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm build:site` | Passed: all 10 packages built, 27 valid registry items for `https://chartpatch.dev`, 113 static pages built |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:check` | Passed: 6 v0.1 packages at `0.1.0-preview.2` (`agent`, `ai-sdk`, `assistant-ui`, `core`, `mcp`, `react`), 27 registry items for `https://chartpatch.dev`, 72 client/public files scanned clean |
| `pnpm --filter @chartpatch/web exec playwright test --project=chromium --workers=4` | Passed: 123 Chromium tests against production build (0 failures), including tenant-switch Liveboard isolation, synchronous Studio consent reset, Chart Crimes `waterfall-role-required`, light/dark `axe`, and 375/768/1440 checks |
| `pnpm test:consumer --mode namespace --framework vite` | Passed: all 27 items installed via `@chartpatch` namespace from packed `0.1.0-preview.2` tarballs into a fresh Vite 8 app, `tsc -b && vite build` clean (575 ms), Chromium verification passed with 0 browser errors |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:manifest` | Passed cleanly on Windows: wrote `.release/0.1.0-preview.2/manifest.json` covering all 6 v0.1 packages and 28 registry files |

## Unified `chartpatch.dev` launch consolidation — 2026-12-26

Branch `feat/chartpatch-dev-launch`. Unified three completed feature branches with zero regressions:

1. `feat/star-blitz-dashboards-adapters-mcp` (universal adapters, deterministic insights + `chart-insights`, 4 BI chart blocks, `analytics-workbench`, `@chartpatch/mcp`, `https://chartpatch.dev` cutover).
2. `feat/growth-starter-and-benchmark` (two-tool AI SDK starter, 18-case benchmark, multi-provider adapters, browser-only Studio CSV/TSV/JSON paste + share links + React/CLI export, 3 standalone templates, `hero-loop.webp`, `/docs/ai-chat`, production deploy workflow).
3. `feat/bi-cache-and-liveboard` (workspace-private v0.2 preview packages `@chartpatch/cache` and `@chartpatch/bi-kit`, `/examples/liveboard`, `/docs/caching`, `/docs/bi-features`, [ADR 0012](decisions/0012-tenant-safe-cache-and-bi-kit.md); `bi-liveboard` stays unregistered in `registry/items.ts` while `@chartpatch/cache` and `@chartpatch/bi-kit` remain private).

Skipped cleanly (still actively dirty with uncommitted edits and 0 commits ahead of `main`): `feat/echarts-canvas-engine`.

### Hosting dry-run: Cloudflare Workers OpenNext vs Vercel

- **Cloudflare Workers (`@opennextjs/cloudflare@1.21.2` dry-run, no deploy):** Failed immediately (`exit 1`) with `Error: No open-next.config.ts file was found in the project root`, warned against Windows builds, and declares `peerDependencies.next: ">=15.5.31 <16 || >=16.5.2"` whereas `apps/web` runs `next@16.4.5`. No `.open-next/` directory was produced (added `.open-next/` to `.gitignore`).
- **Vercel (`apps/web/vercel.json`):** Ready immediately on Next.js `16.4.5` with zero dependency changes (`pnpm build:site` generates 110 static pages + 27 valid registry items for `https://chartpatch.dev`, and `pnpm test:deploy` passes 36/36). **Recommendation:** launch `https://chartpatch.dev` on Vercel first; revisit OpenNext Cloudflare only after upgrading to `next >= 16.5.2` and adding `open-next.config.ts` on Linux CI.

Gates run locally on Windows 11, Node 24.14.1, pnpm 10.28.0 with `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev`:

| Command | Result |
| --- | --- |
| `pnpm lint` | Passed (469 files, 0 errors, 0 warnings) |
| `pnpm typecheck` | Passed (all 11 workspace packages + `tsconfig.scripts.json`) |
| `pnpm test` | Passed: 711 tests across 61 files (`core` 130, `react` 22, `agent` 24, `ai-sdk` 44, `assistant-ui` 37, `mcp` 9, `cache` 37, `bi-kit` 31, `thoughtspot` 134, `web` 243) |
| `pnpm test:deploy` | Passed: 36 tests (22 node + 14 tsx) |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm build:site` | Passed: 27 valid registry items for `https://chartpatch.dev`, 110 static pages built |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:check` | Passed: 6 v0.1 packages at `0.1.0-preview.1` (`agent`, `ai-sdk`, `assistant-ui`, `core`, `mcp`, `react`), 27 registry items for `https://chartpatch.dev`, 68 client/public files scanned clean |
| `pnpm --filter @chartpatch/web exec playwright test --project=chromium --workers=4` | Passed: 117 Chromium tests against production build, including light/dark `axe` and 375/768/1440 checks across `/examples/workbench`, `/examples/liveboard`, `/examples/ai-sdk-starter`, `/playground`, `/blocks`, `/charts`, all 4 BI chart pages, and all new docs (`/docs/adapters`, `/docs/caching`, `/docs/bi-features`, `/docs/ai-chat`, `/docs/mcp`) |
| `pnpm test:consumer --mode namespace --framework vite` | Passed: all 27 items installed via `@chartpatch` namespace from packed local tarballs into a fresh Vite 8 app, `tsc -b && vite build` clean (537 ms), Chromium verification passed with 0 browser errors |

## Star-Blitz expansion (`chartpatch.dev`) — 2026-12-26

Branch `feat/star-blitz-dashboards-adapters-mcp` ([decision 0010](decisions/0010-star-blitz-expansion.md), [merge notes](star-blitz-merge-notes.md)).

What changed:

- **Universal data & BI adapters (`@chartpatch/core/adapters`).** Added `fromRows`, `fromCubeResponse`, `fromMetabaseDataset`, and `fromColumnar` with zero new runtime dependencies, conservative type/role inference, exact >15-digit decimal and `bigint` preservation, prototype-pollution guards, and `/docs/adapters`.
- **Deterministic server-side insights (`summarizeInsights` + `chart-insights`).** Browser-only formatted takeaways (`uiInsights`) split cleanly from closed-enum row-free structural tags (`modelDescriptors`), verified with planted-canary tests across all 11 chart types, plus the copy-and-own `chart-insights` registry primitive.
- **Four new BI chart blocks.** Added `combo-bar-line`, `funnel-conversion`, `waterfall-variance`, and `heatmap-matrix` end-to-end across `@chartpatch/core` validation/lints/suggestions, `@chartpatch/react` models/editor/renderer, `ChartView`, synthetic `fixtures/`, `/charts` gallery, and `registry/items.ts` (now 27 registry items).
- **Flagship `analytics-workbench` block.** Split-view executive dashboard + zero-row AI presentation assistant with 10-step Undo, governed Region filter, `chart-insights` pills, live Prompt Inspector (`rows sent to model: 0`), and interactive 5 Chart Crimes validator sandbox, showcased at `/examples/workbench` and `/blocks`.
- **Zero-row MCP Apps server (`@chartpatch/mcp`) and `https://chartpatch.dev` origin.** Added `@chartpatch/mcp` (`chart_propose`, `chart_suggest`, `chart_edit`, `chart_insights`, CSP-safe HTML-escaped `ui://chartpatch/chart/<resultId>` views, stdio + Streamable HTTP, zero new external runtime deps) to v0.1 scope (`scripts/release-scope.ts`, now 6 packages), documented at `/docs/mcp`, and updated production origin references to `https://chartpatch.dev`.
- **pnpm 10 consumer smoke-test isolation.** Updated `scripts/smoke-consumer.ts` to pass `pnpm_config_cache_dir` / `npm_config_cache_dir` on `shadcn add` calls so pnpm 10 never reuses stale global metadata cache for local Verdaccio tarballs.

Gates run locally on Windows 11, Node 24.14.1, pnpm 10.28.0:

| Command | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck` | Passed (371 files, 0 errors/warnings; all 9 packages + scripts) |
| `pnpm test` | Passed: 574 tests across 40 files (`core` 130, `react` 22, `agent` 24, `ai-sdk` 22, `assistant-ui` 37, `mcp` 9, `thoughtspot` 134, `web` 196) |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm registry:build && pnpm registry:validate` | Passed: 27 items valid for `https://chartpatch.dev` |
| `pnpm test:deploy` | Passed: 36 tests (22 node + 14 tsx) |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm build:site` | Passed: 101 static pages built |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:check` | Passed: 6 packages at `0.1.0-preview.1`, 27 registry items for `https://chartpatch.dev`, 64 client/public files scanned clean |
| `pnpm --filter @chartpatch/web test:e2e` | Passed: 101 Chromium tests, including light/dark `axe` and 375/768/1440 overflow checks on `/examples/workbench`, `/blocks`, `/charts`, all 4 new BI chart pages, `/docs/adapters`, and `/docs/mcp` |
| `pnpm test:consumer --mode namespace --framework vite` | Passed: all 27 items installed via `@chartpatch` namespace into a fresh Vite app from packed local tarballs, `tsc -b && vite build` clean, Chromium verification passed with 0 errors |

## Growth Wave 2, `chartpatch.dev` cutover, and production auto-deploy — 2026-12-26

Branch `feat/growth-starter-and-benchmark`. Cut public docs, skill, standalone templates, Studio CLI export, and launch drafts over to `https://chartpatch.dev`, added viral Studio export/sharing, shipped two more standalone templates, and added production auto-deploy scaffolding with zero sibling-worktree overlap:

- **`chartpatch.dev` cutover & launch kit:** updated `README.md` (tightened top-fold conversion with `docs/launch/hero-loop.webp`, 1-command `https://chartpatch.dev/r/bar-basic.json`, compact AI SDK replay-safe snippet), `skills/chartpatch/SKILL.md`, `apps/web/content/docs/ai-chat.md`, `templates/nextjs-ai-sdk-starter/`, and `.release/launch-pack/{launch-posts,directory-submissions}.md` (Show HN, X thread, LinkedIn, Reddit `r/reactjs` & `r/nextjs`, shadcn registry directory, `21st.dev`, `awesome-shadcn-ui`).
- **Viral Studio export & privacy-safe `#s=` sharing (`apps/web/app/playground/share.ts`, `studio.tsx`):** 1-click Copy React Component (`.tsx`), Copy `shadcn add` CLI (`https://chartpatch.dev/r/<block>.json`), and URL hash `#s=...` share links with a strict pasted-data privacy guard (0 pasted rows embedded by default; explicit opt-in checkbox capped at 4 KB).
- **Multi-framework standalone templates:** added `templates/vite-react-dashboard/` (Vite + React 19 + Tailwind v4 executive dashboard with in-place edits, 10-step Undo, zero-refetch counter, and exact-value table toggle) and `templates/assistant-ui-chat/` (Next.js + `assistant-ui` + `@chartpatch/assistant-ui` zero-row conversational analytics template with scripted default and pluggable `/api/chat` recipe), both configured with `@chartpatch` pointing to `https://chartpatch.dev/r/{name}.json` and zero `workspace:` ranges.
- **Production auto-deploy (`apps/web/wrangler.jsonc`, `.github/workflows/deploy-production.yml`, `docs/go-live-checklist.md`):** verify → Cloudflare Workers (`wrangler.jsonc` + on-demand OpenNext Cloudflare build) and/or Vercel prebuilt deploy → post-deploy live smoke checks on `/api/health`, `/r/bar-basic.json`, and `/llms.txt` targeting `https://chartpatch.dev`.

Local checks on Windows 11, Node 24.14.1, pnpm 10.28.0 (`CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev`):

| Command | Result |
| --- | --- |
| `pnpm lint` | Passed (389 files, 0 errors, 0 warnings, including `apps/web/wrangler.jsonc`). |
| `pnpm typecheck` | Passed (12/12 tasks + `tsconfig.scripts.json`). |
| `pnpm test` | Passed: 551 tests across 7 workspaces (core 54, react 15, agent 24, ai-sdk 44, assistant-ui 37, thoughtspot 134, web 243 — incl. `studio-export.test.ts` 12 and `template-integrity.test.ts` 18 across all 3 templates). |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm build:site` | Passed: 21 valid registry items built for `https://chartpatch.dev`, 84 static pages generated. |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.dev pnpm release:check` | Passed: 5 packages at `0.1.0-preview.1`, 21 registry items verified for `https://chartpatch.dev`, 58 client/public files clean. |
| `pnpm --filter @chartpatch/web exec playwright test studio-paste.spec.ts --project=chromium` | 4/4 passed against production build (`localhost:3403`): zero-network local paste + `donut-not-additive`, light/dark axe + 375 px overflow, Sample mode CLI/React/Share-link round-trip, and Paste mode zero-canary privacy guard + opt-in round-trip. |

**Blocked pending owner approval / credentials:** pushing, publishing to npm, configuring Cloudflare/Vercel deploy secrets, live `chartpatch.dev` smoke checks, and paid real-model benchmark runs.

## Multi-provider benchmark, browser-only Studio paste, standalone starter template, and launch assets — 2026-12-26

Branch `feat/growth-starter-and-benchmark`. Extended the growth slice with zero new workspace dependencies, zero public schema/export changes, and zero registry layout changes:

- **Interchangeable direct LLM providers (`packages/ai-sdk/examples/providers.ts`):** zero-dependency `LanguageModelV4` adapters for OpenAI (plus custom `OPENAI_BASE_URL` for OpenRouter/Ollama/Groq/vLLM/LM Studio), Anthropic, Google Gemini, and Vercel AI Gateway, with key/header/query redaction and `abortSignal` propagation, wired into both `pnpm benchmark --live` and `/api/ai-sdk-starter`.
- **Expanded 18-case chart benchmark (`packages/ai-sdk/examples/benchmark/`):** 6 ordinary cases across bar, stacked bar, line, donut, scatter, and KPI; 11 semantic/structural traps triggering real `validateChart` codes (`donut-not-additive`, `donut-incomplete`, `donut-negative`, `stack-not-additive`, `unknown-field`, `incompatible-field`, `duplicate-keys`, `kpi-needs-one-row`, `unknown-key`, `unsupported-variant`, `dataset-mismatch`); 1 honest limitation (`wrong-metric`); plus a multi-model `combineReports()` Markdown matrix helper.
- **Browser-only CSV/TSV/JSON paste + Validator audit in Studio (`apps/web/app/playground/studio.tsx`, `apps/web/lib/parse-tabular.ts`):** zero-upload local parsing, explicit per-field semantics overrides (`role`, `aggregation`, `unit`, `currency`, `completeness`), a live "Validator audit — what your data rules out" panel showing verbatim `validateChart` refusals, and copyable `ChartDataset` JSON export.
- **Standalone Next.js starter template (`templates/nextjs-ai-sdk-starter/`):** self-contained copy-and-run template (zero `workspace:` ranges) using published `@chartpatch/*` preview packages, multi-provider adapter, `convertToModelMessages(..., { tools })` replay guard + omit-`tools` positive control test, and integrity checks in `apps/web/test/template-integrity.test.ts`.
- **Docs, skill, and visual launch assets:** fixed stale npm note in `skills/chartpatch/SKILL.md`, added `/docs/ai-chat` (`apps/web/content/docs/ai-chat.md`) with SDK-agnostic `@chartpatch/agent` recipes (AI SDK v6, OpenAI, Anthropic, Gemini), exported 528 KB looping `docs/launch/hero-loop.webp` for `README.md`, built `scripts/record-reels.ts`, and captured four 1080×1920 vertical reels in `.release/launch-pack/reels/`.

Local checks on Windows 11, Node 24.14.1, pnpm 10.28.0 (`CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.vercel.app`):

| Command | Result |
| --- | --- |
| `pnpm lint` | Passed (363 files, 0 errors, 0 warnings). |
| `pnpm typecheck` | Passed (12/12 tasks + `tsconfig.scripts.json`). |
| `pnpm test` | Passed: 525 tests across 7 workspaces (core 54, react 15, agent 24, ai-sdk 44, assistant-ui 37, thoughtspot 134, web 217). |
| `pnpm benchmark` | Passed 18 scripted cases per arm; omit-tools positive control exposed 9/9 planted cells. Schema-only: 11/18 wrong, 7/18 valid, 0/18 leak, 0/18 refusal, 1/12 repair. Chartpatch: 1/18 wrong (`wrong-metric`), 16/18 valid, 0/18 leak, 1/18 refusal (`duplicates`), 10/12 repair. |
| `pnpm build:site` | Passed: 21 valid registry items, 84 static pages (including `/docs/ai-chat` and `/md/docs/ai-chat`). |
| `pnpm release:check` | Passed: 5 packages at `0.1.0-preview.1`, 21 registry items, 57 client/public files scanned (including OpenAI/Anthropic/Gemini/Gateway/starter secret patterns). |
| `pnpm --filter @chartpatch/web exec playwright test --project=chromium --workers=4` | 93 passed against production build (`localhost:3401`), including `ai-sdk-starter.spec.ts` (light/dark axe) and `studio-paste.spec.ts` (zero-network local paste, `donut-not-additive` audit, 375/768/1440 overflow, light/dark axe). |
| `pnpm exec tsx scripts/record-reels.ts 3401 all` | Recorded and FFmpeg-encoded 4 vertical 1080×1920 silent H.264 reels in `.release/launch-pack/reels/` (`reel-1-what-model-saw.mp4` 3.28 MB, `reel-2-donut-of-averages.mp4` 1.80 MB, `reel-3-mister-profit.mp4` 2.00 MB, `reel-4-zero-refetch.mp4` 2.36 MB). |
| `ffmpeg` WebP export | Exported `docs/launch/hero-loop.webp` (720×450, 12 fps, 13.08 s, 527,834 bytes — under 1 MB). |

**Blocked pending owner keys and approval.** Live real-model benchmark runs across OpenAI, Anthropic, and Gemini have not run yet; model accuracy remains unmeasured. Linux visual baselines run in CI.

## Two-tool AI SDK starter and chart benchmark — 2026-12-25

Branch `feat/growth-starter-and-benchmark`. The [starter](../packages/ai-sdk/examples/README.md) uses synthetic orders, fixture identities and an expiring server-side thread. The model receives an opaque dataset ID and declared metadata. After one failed repair the server rechecks access and supplies the exact table separately. The example leaves package exports, public schemas and registry items unchanged.

Local checks used Windows, Node 24.14.1 and pnpm 10.28.0. Git’s bundled shell was on the process PATH for `just`. The site and release checks used `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.vercel.app`.

| Command | Result |
| --- | --- |
| `just check` | Passed lint (345 files), typechecking and 496 tests across seven workspaces, including 199 web and 33 AI SDK tests. |
| `pnpm --filter @chartpatch/ai-sdk exec vitest run test/starter.test.ts test/benchmark.test.ts` | Passed 6 starter and 5 benchmark tests. Cross-user lookups and chart calls denied. Zero planted cells in repair, reload, retry and follow-up prompts. Omitting tools exposed all 6 starter cells. Both a stalled and a repeated invalid proposal produced the table, and malformed tool input scores as refused without aborting the benchmark. |
| `pnpm --filter @chartpatch/web exec vitest run test/ai-sdk-starter.test.ts` | Passed 3 route tests covering identity, session isolation, origin and live opt-in. |
| `pnpm benchmark` | Passed 10 scripted cases per arm. Omitting tools exposed all 9 benchmark cells. JSON and Markdown matched byte for byte on a second installation. |
| `pnpm build:site` | Passed with 21 valid registry items and 82 static pages generated. |
| `pnpm release:check` | Passed for 5 packages at `0.1.0-preview.1` and 21 registry items. No privileged material found in 57 client and public files. |
| `pnpm --filter @chartpatch/web exec playwright test --project=chromium --workers=4` | 91 passed against the production fixture build started with `pnpm --filter @chartpatch/web exec next start -p 3399 --hostname localhost` and `CHARTPATCH_TEST_URL=http://localhost:3399`, including light and dark axe checks on `/examples/ai-sdk-starter`. |
| `pnpm --filter @chartpatch/web exec playwright test --list --project=visual` | Listed 78 tests. Counted 143 tracked PNG baselines. Linux screenshot comparisons were not run on Windows. |
| `pnpm exec tsx scripts/record-hero.ts 3397` | Captured the scripted chat and gallery locally. FFmpeg export verified with ffprobe at 720×450, silent H.264, 13.04 seconds, 399,304 bytes. |

**Clean installation.** A fresh copy of the local source without build outputs passed `pnpm install --offline --frozen-lockfile`, `pnpm exec turbo run build --filter=@chartpatch/web^...` and `pnpm benchmark`. With `pnpm --filter @chartpatch/web exec next dev --hostname localhost --port 3397` and the same test URL, `pnpm --filter @chartpatch/web exec playwright test --project=chromium ai-sdk-starter.spec.ts --timeout=90000` passed (1/1).

**Scripted outcomes.** These counts describe fixed proposals on synthetic data. Both validators accepted cost when the request asked for revenue. Chartpatch declined to chart duplicate regions and returned a table. Repair uses initially invalid proposals as its denominator.

| Validation | Wrong chart | Valid chart | Leak | Refusal | Repaired |
| --- | --- | --- | --- | --- | --- |
| Schema only | 7/10 | 3/10 | 0/10 | 0/10 | 1/8 |
| Chartpatch | 1/10 | 8/10 | 0/10 | 1/10 | 6/8 |

**Blocked pending owner keys and approval.** Live starter calls and the real-model benchmark have not run. Model accuracy remains unmeasured.

**Starter theme checks (2026-12-27).** Each theme now starts in a fresh Playwright context. On macOS with fixture data, `just check` passed 829 tests and `pnpm build` and `just registry` passed. The two axe checks passed all ten runs with `pnpm test:e2e --workers=2 --repeat-each=5 -g "starter passes axe"`. The full `pnpm test:e2e --workers=2` run passed 137 tests without retries.

## Lilac eyepatch brand — 2026-12-25

Branch `feat/eyepatch-brand`. The site wears the brand in [brand.md](brand.md) ([decision 0009](decisions/0009-lilac-eyepatch-brand.md)).

What changed:

- New home page. Its charts are registry blocks, its line-up errors come from `validateChart`, and its chat edits go through `useChartEditor`.
- Docs, Gallery, Blocks, Studio, Chat, Dashboard, and Agents share one header, page title band, and icon set, in light and dark. The home page reaches them through an Explore menu.
- New not-found, error, and loading pages, tab and home-screen icons, and Open Graph images.
- shadcn CLI install messages use the terminal face. Item layout, files, and dependencies are unchanged.
- Shipped blocks and `chartpatch-theme` keep their colors.
- `chart-card` and `chart-data-table`: the table view takes the plot’s exact height and scrolls inside it under a pinned header, so switching views never moves the page. Before, the table grew to 420 px, and its header never stuck because the shadcn table primitive scrolls in a wrapper of its own.
- Owner review of 2026-12-25, first round: the line-up fits one laptop screen, commands and code sit in windows with a copy button in the corner, GitHub shows its logo, and the footer uses the real mascot art.
- Second round: the chart and the eyepatch come around from behind together, on one strap. The setup section fits one laptop screen, its logos moved to a strip of their own, and install commands have a copy icon in the box again.
- Third round: the head is flat again and only the strap has depth. The hero, header, footer, chat, loading, and error pages share one movable Patch with moods, acts, and reactions ([brand.md](brand.md)).
- Fourth round: the logo in the header and footer keeps its strap and patch still and acts with its eye and bars, a different way each time. The speech bubble stands clear of the head and the headline. Patch starts moving as soon as its own scripts are ready: sections with charts keep their server HTML and start later (`apps/web/app/_home/later.tsx`).
- New registry item `chartpatch-lilac`: the site’s colors as a shadcn theme, read from `brand.css` by the registry build.
- `chart-card` gives axis labels the theme’s muted text color. Recharts 3 draws them outside the element shadcn’s `ChartContainer` styles, so they stayed `#666` in dark mode.
- The notes that said the packages are not on npm are gone. The five packages have been there since 2026-12-24.

Gates run locally on Windows 11, Node 24.14.1:

| Command | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck` | Passed |
| `pnpm test` | Passed: 482 tests (web 196, other packages unchanged at 286) |
| `pnpm build:site` with the production Vercel variables | Passed: 21 registry items valid |
| `playwright test --project=chromium` against that build | Passed: 89 tests, including axe in light and dark on every main page |
| `pnpm release:check` | Passed, including the secret scan of 55 client and public files |
| `pnpm test:deploy` | Passed: 36 tests. One needs `NoDefaultCurrentDirectoryInExePath` unset; where that variable is set, `cmd.exe` cannot find the test's shim |
| Block previews before and after | Of 132 card screenshots (every block, variant, theme, and `sm`/`md`), 24 are byte-identical. The rest differ in the color of their axis labels, and the four `data-table` ones in the header row, which is now pinned |
| `pnpm test:consumer --mode url --framework vite` | Passed: every item, the two themes included, installed by URL into a new Vite app using locally packed packages, then built and rendered with zero browser errors |
| `pnpm test:consumer --mode namespace --framework next` | Passed: the same for a new Next.js app, through the `@chartpatch` namespace |
| Time until Patch moves, first visit, median of 4 | 0.17 s, was 0.68 s. With a CPU slowed four times and 15 Mbit/s: 1.1 s, was 5.9 s, when the entrance was skipped as well. The older figures include up to half a second because the review server did not compress scripts then |
| `shadcn@4.23.0 init -t vite`, then `add https://chartpatch.vercel.app/r/bar-basic.json`, with npm | Passed against the deployed site and the public npm packages: `@chartpatch/core` and `@chartpatch/react` resolved at `0.1.0-preview.1`, and the app built and drew the chart with zero browser errors. The deployed blocks predate this branch |

The visual suite needs Linux, so its baselines came from the `visual-baselines` workflow (run 51873138658) and were compared with the old ones. Of 143, 119 changed: the site header, the color of the axis labels, and the `data-table` header row. Nothing else moved.

**Partial table row counts (#5, 2026-12-27).** The table caption and the source badge show the same localized count even after column selection or pagination. On macOS with fixture data, `just check` passed 834 tests, including the 29 in `pnpm --filter @chartpatch/react test`. `pnpm build`, `just registry` (27 items) and `pnpm release:check` passed. Chromium, Firefox and WebKit agreed on counts across the first two pages of a 1,234-row de-DE fixture. In Chromium, `pnpm test:e2e --workers=1 --reporter=list` passed 136 of 137 tests. The starter theme test timed out waiting for the first prompt (see #12).

## Public release preparation — 2026-12-23

Branch `chore/public-release-prep`. The repository is still private and nothing is on npm.

What changed:

- Agent attribution is allowed; its workflow, hook, and scripts are gone ([decision 0008](decisions/0008-agent-attribution-allowed.md)). Earlier sections that mention them are historical.
- `CHART_INVALID` issues for structural mistakes now name the unknown key or the accepted values. Before, they read "Invalid input" unless the process also loaded classic Zod, which the `ai` package does.
- The total-row lint names the field instead of quoting the cell. Lint warnings go to the model, so the old text put a label such as "Grand Total" in the prompt.
- `pnpm eval:recovery` runs ten kinds of bad spec through the real tool and AI SDK loop with a scripted model. It tests the error contract, not an LLM.

Gates run locally on Windows 11, Node 24.14.1, pnpm 10.28.0:

| Command | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck` | Passed |
| `pnpm test` (uncached) | Passed: 356 tests (core 54, react 15, agent 24, ai-sdk 22, assistant-ui 37, thoughtspot 134, web 70) |
| `pnpm eval:recovery` | Passed: 12 tests. Control: restoring a quoted cell in the lint text fails the total-row case |
| `pnpm test:deploy` | Passed: 36 tests |
| `pnpm build:site` with the production Vercel variables | Passed |
| `playwright test --project=chromium` against that build | Passed: 58 tests |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.vercel.app pnpm release:check` | Passed, including the secret scan of 48 client and public files |
| `pnpm pack` for the five packages | Passed: no `workspace:` ranges, and only `dist`, schemas, README, LICENSE, and the manifest. `npm pack` keeps the `workspace:` ranges, so publish with pnpm |
| `pnpm test:consumer --mode namespace` and `--mode url` | Passed in both modes: new Next.js and Vite apps installed from local tarballs, built, and rendered the chart with zero browser errors |

Not run locally: the visual suite, whose baselines are Linux-only. CI runs it on the pull request.

## Release review verification — 2026-12-03

Local checks on Windows 11 with Node 24.14.1 and pnpm 10.28.0. The repository remains private.

| Command | Result |
| --- | --- |
| `pnpm test:consumer` | Passed in the default namespace mode. Fresh Next.js and Vite apps installed from local Verdaccio tarballs, built for production, and rendered three bars and the exact-value table in Chromium. Both reports confirmed the copied card edit, zero iframes, and zero browser errors. All four test server ports were free after exit. |
| `just check` and `pnpm test --force` | Passed lint with zero warnings, package and scripts type checks, and commit attribution checks. The uncached run passed all 342 unit and contract tests. |
| `pnpm test:deploy` | Passed all 36 checks, including a real Windows shim, blank and declined approvals, manifest-only origin drift, unversioned scoped packages, and missing origin evidence. |
| `VERCEL_ENV=production VERCEL_PROJECT_PRODUCTION_URL=chartpatch.vercel.app VERCEL_URL=chartpatch-preview-123.vercel.app pnpm build:site` | Passed. HTTP checks against the local production build found zero preview or loopback references across 84 routes, including all 21 served registry files. All 68 registry dependency URLs used the production origin. Unit tests also exercised the docs with preview, custom, and local origins. |
| `pnpm build:site` with the same Vercel domains and `VERCEL_ENV=preview` | Served `/docs`, `/docs/index.md`, `/docs/agents`, `/docs/agents.md`, and `/llms-full.txt` with preview registry URLs throughout. |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.vercel.app pnpm release:check` | Passed for five packages and 20 items. The secret scan passed on 48 client and public files. |
| `pnpm release:check:thoughtspot` | Exited 1 as expected with exactly four blockers. The adapter is private, A05–A09 lack live evidence, the package name lacks approval, and written EULA clearance is outstanding. |
| `CHARTPATCH_TEST_URL=http://localhost:3219 pnpm --filter @chartpatch/web exec playwright test --project=chromium --workers=2` | Passed all 58 tests, including the block anchor position and preview install copy. The first run using `127.0.0.1` failed seven gateway-related tests. Opening a demo conversation returned HTTP 403 through the numeric loopback address and HTTP 201 through `localhost`. |
| `playwright test --project=visual --workers=3 --update-snapshots=none` | Passed all 78 tests in `mcr.microsoft.com/playwright:v1.63.0-noble` against the Windows production server, with the Linux baselines mounted read-only. The suite snapshots chart previews and the mobile header. |
| `sh scripts/check-attribution.test.sh` and `scripts/check-attribution.sh --range e9c62fe..HEAD` | Passed the human sign-off control, rejected automated sign-offs, and found no attribution violations in commit messages or identities. |

## v0.1 scope, production origin, and front door — 2026-12-03

Owner-directed scope, on a branch stacked on the deployment-preview PR (#7). Nothing was pushed, published, tagged, or deployed, and the repository stays private.

What changed:

- **Production origin.** A Vercel production build resolved its origin from `VERCEL_URL`, the per-deployment URL behind deployment protection, so the live registry, `llms.txt`, and Markdown twins pointed at a URL that redirects anonymous clients to a sign-in page. `build:site` now uses `VERCEL_PROJECT_PRODUCTION_URL` on production builds and passes the site origin to run-time routes ([deployment.md](deployment.md), [decision 0005](decisions/0005-deployment-previews.md) update).
- **v0.1 scope.** Five packages and the 20 registry items; `@chartpatch/thoughtspot` is private and experimental, gated separately for v0.2 ([decision 0006](decisions/0006-v0.1-without-the-thoughtspot-adapter.md)). `pnpm release:check` now also checks the built registry. This supersedes the `release:check` description in the Phase 5 table below.
- **Front door.** Home page, README, `llms.txt`, and footer lead with the general product. Header links to the chat and dashboard demos, `/blocks` previews all three product blocks, and every install shows the direct-URL command beside the `@chartpatch` namespace form.
- **Governance.** The branch prefix is the only record of the tool that did the work ([decision 0007](decisions/0007-branch-prefix-attribution.md)); the code of conduct routes reports through GitHub private reporting.
- **Windows.** `.gitattributes` checks out LF. `build:site`, the registry build and validation, `release:check`, and the adapter's bundle test now start their child processes on Windows. Before this, `pnpm registry:build` on Windows wrote nothing and exited 0.

Gates run locally on Windows 11, Node 24.14.1, pnpm 10.28.0:

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Passed |
| `pnpm lint` | Passed: 231 files, 0 errors, 0 warnings (the unused suppression in the React renderer is gone) |
| `pnpm typecheck` | Passed: 12 package tasks and the scripts project |
| `pnpm test` | Passed: 339 unit and contract tests (core 52, react 15, agent 24, ai-sdk 10, assistant-ui 37, thoughtspot 134, web 67) |
| `pnpm test:deploy` | Passed: 27 tests. 18 on origin resolution and build order, including the production domain winning over `VERCEL_URL` and a preview keeping its own URL; 1 registry build and validation; 8 on release scope |
| `VERCEL_ENV=production VERCEL_PROJECT_PRODUCTION_URL=chartpatch.vercel.app VERCEL_URL=chartpatch-preview-123.vercel.app pnpm build:site` | Passed: 20 items built and validated for `https://chartpatch.vercel.app`. All 68 registry dependency URLs in `apps/web/public/r/` use that origin. Served by `next start` with only `VERCEL_URL` set at run time, 30 routes (`/llms.txt`, `/llms-full.txt`, all 18 Markdown twins, `/r/bar-basic.json`, the home, blocks, gallery, docs, and Studio pages, and the per-request `/examples/chat`) contain zero occurrences of the preview host and zero of `localhost` |
| `CHARTPATCH_REGISTRY_ORIGIN=https://chartpatch.vercel.app pnpm release:check` | Passed: 5 packages at `0.1.0-preview.1`, 20 registry items for that origin, licenses, EULA, notices, trademark wording; secret scan clean on 48 client and public files. Controls: a different `CHARTPATCH_REGISTRY_ORIGIN` fails with `[registry]`; `pnpm release:check:thoughtspot` fails with `[scope]`, `[live]`, and two `[legal]` findings, as intended |
| `CHARTPATCH_TEST_URL=http://localhost:3217 pnpm --filter @chartpatch/web exec playwright test --project=chromium` | Passed: 57 Chromium tests against the production-origin build, and 56 against a CI-style build (`pnpm build && pnpm registry:build`, no origin variables; the deployment spec is excluded there because it requires a non-local origin whenever `CHARTPATCH_TEST_URL` is set). Port 3000 was in use on the machine, hence 3217 |
| `playwright test --project=visual` in `mcr.microsoft.com/playwright:v1.63.0-noble` | Passed: 78 tests against the committed baselines, mounted read-only, with the browser in the container and the production build served from the host. No baseline changed. CI builds inside the container, so the CI `visual` job remains the authoritative run |

Not run, and why:

- **CI.** Nothing was pushed, so no workflow has run on these commits.
- **`pnpm test:consumer`.** Not run: it was not attempted on Windows. Its shadcn CLI calls changed with the registry scripts (the CLI now starts through Node instead of the `.bin` shim), so the CI `consumer` job is the first check of that path on Linux.
- **Deployed verification.** `https://chartpatch.vercel.app` still serves the old origin until this work merges and deploys. Re-check `/r/bar-basic.json` and `/llms.txt` there afterwards.
- **A05–A09.** Still **blocked**: no tenant and no credentials. They now gate v0.2 only.
- **A01, A14 against npm.** _Resolved 2026-12-25, see the top section._ The `@chartpatch/*` packages are unpublished, so a registry install from the deployed site cannot resolve its package dependencies yet.

## Deployment preview preparation — 2026-11-10

Owner-authorized scope: cleanup PR and fixture web preview on Vercel; Railway deployment configuration only after the workspace free-plan resource limit blocked a separate preview project. No npm publication, live credentials, or repository visibility change.

- `pnpm build:site`: passed; workspace dependencies, 20 generated registry items, registry validation, and Next.js production build.
- `pnpm test:deploy`: passed, 3 build-order/origin regression tests.
- `pnpm lint`: passed with one pre-existing unused-suppression warning in the React renderer.
- `pnpm typecheck`: passed.
- `pnpm exec turbo run test --env-mode=loose`: passed, 330 unit/contract tests; loose mode passes the managed environment proxy to the existing `npx` boundary-test subprocess.
- `pnpm --filter @chartpatch/web test:e2e --workers=2`: passed, 41 Chromium tests against the production build (HTTP/SSE fixture transport).
- `pnpm release:check`: passed, including production client/public secret scan.
- Railway: not provisioned. Vercel hosted verification is recorded in the cleanup PR.
- Live acceptance gates remain blocked. Public consumer installation still requires matching npm package publication.

See [deployment.md](deployment.md) and [decision 0005](decisions/0005-deployment-previews.md).

## Current phase

**Phase 5: local release candidate `0.1.0-preview.1`** on `feat/phase-5-release-hardening`. The branch is stacked on Phase 4 (PR #5), which is stacked on Phase 3 (PR #4), which is stacked on Phase 2 (PR #3). PR #2 is merged into `main`.

- Nothing is published, deployed, or tagged.
- The live gates (A05–A09) are **blocked**: there is no tenant and no credentials.
- A14–A16 pass and are verified on CI (Phase 2 run 41881108842 and Phase 3 run 41884050407). Visual baselines come from the pinned Playwright image (see "Correction: earlier visual evidence").

Run configuration from the owner: decision 0002 accepted; **no ThoughtSpot access** (A05–A09 blocked); no publishing, deploys, or repository-setting changes.

## Phase 0 — external contracts

| Item | Result |
| --- | --- |
| Dependency versions and runtime matrix | Recorded in [compatibility.md](compatibility.md) |
| ThoughtSpot tenant, version, permissions, saved Answer, Liveboard, Spotter | **Blocked: no tenant or credentials provided.** |
| Generated-answer export sample | **Blocked.** Fixtures will be synthetic and labeled as such (Phases 3–4). |
| Upstream request/response schemas and auth recipe | Written from the public docs only: [research/thoughtspot-api-notes.md](research/thoughtspot-api-notes.md). Status "docs-verified, not tenant-verified". The prose docs do not document the `answer/data` and `liveboard/data` response JSON. |
| Demo resources and metadata mapping | Fixture resources only (Phase 3 adds the typed server config). |
| Package and namespace availability | Recorded as an owner prerequisite in [compatibility.md](compatibility.md#publication-prerequisites-owner-actions). |

## Phase 1 — what exists

| Area | State |
| --- | --- |
| Workspace | pnpm workspace, strict TypeScript 5.9, Turborepo, Biome, Vitest, Playwright, Changesets (pre mode `preview`), `justfile` wrapping the §21.1 scripts, CI (`.github/workflows/ci.yml`) |
| `@chartpatch/core` | Zod (`zod/mini`) schemas for ChartDataset, ChartSpec, ChartEdit. Also `validateDataset`, `validateChart` with the §8 semantic rules, `applyChartEdit` + `ChartHistory` (10 revisions), `suggestCharts` with the score table and lints, exact formatting, and the §15.2 error taxonomy |
| `@chartpatch/react` | `buildChartModel` / `useChartModel` (series, `ChartConfig`, formatters, description, table, selections), `useRevealOnce`, `usePrefersReducedMotion` |
| Registry | `chart-data-table`, `chart-card` (skeleton, empty, error, stale, invalid, partial, source), `bar-basic` (`default` and `gradient` variants), and the optional `chartpatch-theme`. Manifest in `registry/items.ts`; dependencies derived from imports ([decision 0003](decisions/0003-registry-layout-and-distribution-tests.md)) |
| Reference app | `apps/web`: home page, `/preview/bar-basic?state=…&size=…&variant=…&orientation=…`, `/preview/suggestions?fixture=…`, served registry at `/r/*.json` |
| Agent layer | Nested `AGENTS.md` in each package, `registry/`, and `apps/web`. First contributor skill: `.agents/skills/add-registry-item` (symlinked from `.claude/skills`) |
| Decisions | 0002 accepted; 0003 registry layout and distribution tests; 0004 architecture boundaries |

## Gate evidence (Phase 1)

All runs on 2026-11-04 in a Linux container (Node 22.23.4, pnpm 10.28.0, Chromium 153 via Playwright 1.63.0).

| Check | Command | Result |
| --- | --- | --- |
| Lint and format | `pnpm lint` | Pass |
| Types | `pnpm typecheck` | Pass (5 tasks) |
| Unit and contract tests | `pnpm test` | Pass: core 38 tests, react 9 tests |
| §7.3 fixture contract | `packages/core/test/contract.test.ts` | Pass: validates unchanged; 3 bars; values 125000/98000/112000; USD labels; palette edit leaves rows unchanged; `profit` edit fails and keeps the prior spec |
| Browser tests | `pnpm --filter @chartpatch/web test:e2e` | Pass: 17 tests (fixture render, keyboard table switch, accessible description, 6 states, axe light and dark, overflow at 375/768/1440, reduced motion, A03/A04 pages) |
| Registry build and validation | `pnpm registry:build && pnpm registry:validate` | Pass: 4 items; `shadcn registry validate` reports the root `registry.json` valid |
| Consumer, `@chartpatch` namespace | `pnpm test:consumer --mode namespace` | Pass: Next.js and Vite consumers (scaffolded by `shadcn@4.23.0 init -t next|vite`) |
| Consumer, direct URL | `pnpm test:consumer --mode url` | Pass: Next.js and Vite |
| Consumer, pinned GitHub ref | `pnpm test:consumer --mode github --framework next --github-ref d72d866c32144cd3f516026fe62031d16ea236a5` | Pass, using GitHub API access through `GH_TOKEN` against the private repository. The ref is on branch `test/github-registry-ref` (see note below) |

Each consumer run:
- publishes the packed `@chartpatch/core` and `@chartpatch/react` tarballs to a throwaway localhost Verdaccio registry;
- installs `bar-basic` with the pinned shadcn CLI and checks that the copied files contain no workspace imports or local origins;
- edits the copied `chart-card.tsx` (A02);
- runs `pnpm build`;
- checks the page in Chromium: 3 bars, `$0`/category ticks, exact table `$125,000 / $98,000 / $112,000`, "Sample data" label, the consumer edit present, no iframe, no console errors.

**GitHub ref note.** Registry dependencies resolve transitively against each dependency's own `registry.json` at its pinned ref. The committed root `registry.json` pins `#v0.1.0-preview.0`, which becomes self-consistent once that tag exists at release. To verify before any tag exists, `test/github-registry-ref` carries two commits that pin dependencies to earlier pushed commits:
- `c86e964` pins to `bf846bb`;
- `d72d866` pins to `c86e964`.

The branch is verification evidence only. Never merge it; the owner may delete it.

## Phase 2 — what exists

| Area | State |
| --- | --- |
| Presentations | All ten: `bar-basic`, `bar-grouped`, `bar-stacked`, `line-time-series`, `area-time-series`, `donut-share`, `scatter-correlation`, `kpi-single`, `kpi-trend`, `data-table` |
| Variants | Closed §10.5 set, implemented per block through the `chart-defs` primitive (gradient, dotted, hatched, dashed, glow). Solid under `forced-colors` |
| Primitives | `chart-card`, `chart-data-table`, `chart-defs` (with keyboard legend toggles), `chart-toolbar` (type picker with reasons, palette, variant, Undo, reset), `field-mapping`, `chart-view`, `chartpatch-theme` |
| Product blocks | `analytics-overview` (governed queries, server region filter, stale-on-failure) and `answer-card` (narrative, presentation edits with Undo, mapping fallback). The analytics chat block is Phase 4 |
| Packages | `@chartpatch/react` adds `useChartEditor`, `chartTypeOptions`, `useForcedColors`, and `ChartRenderer` (`/renderer`, `/bar`, `/line`, `/donut`, `/scatter`; Recharts is an optional peer). New: `@chartpatch/agent` (ChartToolResult, tool input, and conversation-event schemas; generated JSON Schemas; model instructions; `buildChartToolResult`) and `@chartpatch/ai-sdk` (`chartTool` for AI SDK 7; rows never sent to the model) |
| Fixtures | Deterministic retail generator (`pnpm fixtures:generate`, seed 20261031); 11 reconciled datasets |
| Site | `/` (dogfooded registry chart), `/charts` (search and filter), `/charts/[slug]` (variant/size/state switch, install, rules, spec, data, source, Copy install / prompt for AI / page as Markdown), `/blocks`, `/playground` (Studio), `/examples/dashboard`, `/docs/*`, `/llms.txt`, `/llms-full.txt`, `.md` twins, `/schema/v1/*.json`, Open Graph images |
| Gateway (fixture mode) | `POST /api/chartpatch/query`: registered resource keys and allowlisted filters only; `Cache-Control: private, no-store`; safe error shapes with correlation IDs |
| Agent docs | `docs/agent-guide.md` (served at `/docs/agents`), consumer skill `skills/chartpatch/SKILL.md`, `context7.json` |

## Correction: earlier visual evidence

This file previously reported "66 tests, 132 reviewed baselines … two consecutive runs identical", and a later local run reported 77/77. **That evidence was weak.**
- The baselines were rendered in the development container, and CI renders text differently.
- Playwright's default per-pixel threshold (0.2) hid stale images. Six baselines showed the *default* variant where the gradient variant was expected, and they still passed.
- At threshold 0.1, 13 local tests failed against that set.
- The review also found that kpi-trend's `gradient` variant rendered byte-identically to `default` (a silent fallback). It now uses a full-bodied 0.9 → 0.15 fill.

The visual evidence above replaces it.

Also fixed in this round: the shadcn CLI is a pinned root devDependency, run from the lockfile instead of `pnpm dlx`. A `dlx` run once failed CI on an npm publish lag.

## Gate evidence (Phase 2)

| Check | Command | Result |
| --- | --- | --- |
| Unit and contract tests | `pnpm test` | Pass: core 52, react 15, agent 24, ai-sdk 10, web 26 (palette contrast) |
| Browser tests | `pnpm --filter @chartpatch/web test:e2e` | Pass: 32 tests. Covers A10 (zero data requests for edits, Undo, and type switch; six gateway requests for a region filter), gateway input rejection, axe in light and dark plus overflow at 375/768/1440 on 8 main pages, every block renders natively, keyboard legend toggles, llms.txt/twins/schemas |
| Visual regression | CI `visual` job: `pnpm --filter @chartpatch/web test:visual` in `mcr.microsoft.com/playwright:v1.63.0-noble` | Pass in CI run [41881108842](https://github.com/ChristenJacquottet/chartpatch/actions/runs/41881108842): 143 baselines (10 blocks × supported variants × light/dark × sm/md, plus 375 px and header). Geist is asserted loaded before every screenshot, each compare waits for a settled render, per-pixel `threshold` 0.1 and `maxDiffPixelRatio` 0.01, and a guard fails if two variants of a block render byte-identically. The baselines were generated by the `visual-baselines` workflow (run 41879835054) in that image and reviewed before commit |
| Palette contrast | `apps/web/test/contrast.test.ts` | Pass after fixing four light tokens (`chart-2`, `chart-3`, `chart-8`, `chart-9` were below 3:1 on the card) |
| Budgets (§18) | `pnpm measure` | Pass; see [performance.md](performance.md) |
| Registry | `pnpm registry:build && pnpm registry:validate` | Pass: 19 items |

**Smoke-test caveat found in Phase 2.** Each consumer run republishes `0.1.0-preview.0` to a fresh local registry. pnpm's shared metadata cache could resolve an earlier run's tarball for the same version. The Phase 1 runs after the `zod/mini` change may therefore have installed an older `@chartpatch/core` build. The script now uses a per-run cache directory and fails unless the installed package code is byte-identical to the packed build.

| Consumer check (rerun with the fix) | Command | Result |
| --- | --- | --- |
| Namespace install of `bar-basic` plus all other presentations, primitives, `analytics-overview`, and `answer-card` (19 files) into clean Next.js and Vite apps; production builds; browser check | `pnpm test:consumer --mode namespace` (2026-11-04T15:34Z) | **Pass** for both. The rerun also caught a real defect, an unused import in `donut-share` that failed the Vite template's `noUnusedLocals`. It is fixed, and `apps/web` now compiles with the same strictness |

URL and GitHub-ref installs were last run in Phase 1 (bar-basic only) and are rerun at the end of Phase 5.

## Phase 3 — what exists (fixture-only; live validation pending)

| Area | State |
| --- | --- |
| `@chartpatch/thoughtspot` | The root entry exports types only. `/server` holds the transport, the adapter, the upstream schemas, and normalization (saved Answer and exactly one Liveboard visualization, through a trusted field map, with explicit pagination, sampling marked partial, and Custom Calendar dates). Under the `browser` condition, `/server` resolves to a module that throws on import. The response shapes are written from SPEC §13.4 and are **unverified against a tenant**; the package README lists every one |
| Transport | Fixed route templates on one https host, no cross-host redirects, a descriptive User-Agent, timeouts and cancellation, byte limits. A 401 re-mints the token once under the same identity, for reads only; a 403 is never escalated; a 429 honors Retry-After with bounded retries for reads only. Errors are safe and carry diagnostics |
| Gateway | `createGateway` has fixture and live modes and authorizes every query by server-derived tenant and scope. Fixture mode never calls upstream. Live mode reads `CHARTPATCH_LIVE_CONFIG` (resources, field maps, policy) and uses a token provider: a dev token (refused in production) or trusted auth (`/auth/token/full`, docs-only). Routes: `/api/chartpatch/query`, `/capabilities`, `/session` (demo personas, same-origin only), `/api/health` |
| Identity and state | HMAC-signed HttpOnly persona cookie (three synthetic demo personas) and a bounded in-memory `SessionStore` (30-minute idle TTL, 100 sessions) |
| Ops | Next.js standalone output (builds), `Dockerfile`, `.dockerignore`, `/api/health`. **The image was not built:** the container has the Docker CLI but no daemon. Unverified |

## Security fix: live-mode identity (reported in review of PR #4)

**Bug.** `resolveIdentity` fell back to the `analyst-all` demo persona whenever the cookie was missing or invalid, in every mode. In `CHARTPATCH_MODE=thoughtspot` that made every request, including anonymous ones, run as `analyst-all`. The token provider would then mint a ThoughtSpot token for that subject's configured user. A live deployment would have served that user's data to anyone who could reach it.

**Fix.**
- Demo personas and the default persona are now fixture-only (`resolveFixturePersona`).
- In live mode, `resolveIdentity` returns an identity only from the `resolveLiveIdentity` hook (`apps/web/server/live-identity.ts`). The hook ships returning `null`, and it accepts only well-formed contexts.
- Protected routes return `401 AUTH_REQUIRED` before any token or upstream call.
- `capabilities` reports safe flags only (no persona) in live mode.
- The guide gains "Wire your own sign-in", and decision 0004 records the rule.

| Check | Command | Result |
| --- | --- | --- |
| Route-boundary auth tests | `pnpm --filter @chartpatch/web exec vitest run test/live-auth.test.ts test/server.test.ts` | Pass. Live mode with a mocked adapter: no cookie, a forged cookie, and a correctly signed persona cookie each get 401 on `query`, with no token minted and no upstream fetch. `capabilities` exposes no persona, and `session` returns 404 with no cookie. Positive control: a resolver-supplied identity reaches upstream once. Conversation routes are covered on the Phase 4 branch |
| Mutation check | Restored the old fallback in `resolveIdentity` and reran the tests | 6 tests fail, so the tests detect the bug |
| Conversation routes (Phase 4 branch) | `pnpm --filter @chartpatch/web exec vitest run test/live-auth.test.ts` | Pass: 10 tests. No cookie, a forged cookie, and a signed persona cookie each get 401 on conversation create, messages, and stop, including against a real conversation id owned by another subject. No adapter method is called and no token is minted. Positive control: a resolver-supplied identity creates a conversation as that subject. The mutation check fails 8 of the 10 |
| Web unit tests | `pnpm --filter @chartpatch/web test` | Pass: 47 |

`pnpm check:secrets` reads build output, so it fails on a fresh checkout until `pnpm build && pnpm registry:build` has run. The error now says so, and `just check-secrets` builds first. CI already runs it after the build.

## Gate evidence (Phase 3)

| Check | Command | Result |
| --- | --- | --- |
| Adapter unit tests (data path) | `pnpm --filter @chartpatch/thoughtspot test` | Pass: 69 tests (transport 30, boundary 3, adapter 36) |
| Gateway and isolation | `pnpm --filter @chartpatch/web test` | Pass: 40 tests. Covers tenant B refused before any upstream call, the East scope enforced on the server, token values and the host absent from errors, CONFIG_MISSING, and fixture mode never calling upstream |
| Browser | `pnpm --filter @chartpatch/web test:e2e` | Pass: 35 tests, including persona isolation on the dashboard and cross-origin session switching refused |
| A17 secret scan | `pnpm check:secrets` (also in CI) | Pass: no secret names or values, bearer tokens, server modules, or key material in client bundles or public files. A positive control with a planted file was detected |
| Live gates | `pnpm test:live` | **BLOCKED** (exit 2): THOUGHTSPOT_HOST, CHARTPATCH_LIVE_CONFIG, and a token method are not provided |

## Phase 4 — conversation to chart (fixture-only; live validation pending)

Live chat against Spotter is **blocked** (no ThoughtSpot access). The Spotter V1 stream mapper, generated-answer CSV resolution, and conversation gateway are tested against synthetic payloads written from SPEC §13–§15; the browser demo runs on scripted fixtures through the same HTTP gateway.

| Area | State |
| --- | --- |
| Spotter adapter | `startConversation` (DATA_SOURCE context, `enable_save_chat: false`), `streamConversation` (SSE parser, V1 mapper, idle and total timeouts, byte limit, exactly one terminal event, never retried), `stopGeneration` (26.6.0.cl+), `resolveGeneratedAnswer` (`report/answer` CSV through a trusted field map). Shapes are **unverified against a tenant** |
| Conversation gateway | `apps/web/server/conversations.ts`: `POST /api/chartpatch/conversations`, `…/{id}/messages` (SSE), `…/{id}/stop`. Opaque application ids; a foreign or missing conversation is 404; one active generation (409); answer references bound to the conversation before resolution; `chart-ready` or `mapping-required` before `complete`. Same-origin checks on every mutation. Fixture mode replays the scripted turns and never calls upstream |
| Live config | `models` (1–10 trusted data source ids, field map, tenants, scopes) and `stopSupported` are validated by `parseLiveConfig`; example in `apps/web/server/live-config.example.json`; guide in `docs/thoughtspot-integration.md` ("Conversations") |
| Launch kit | Drafts in `docs/launch/` (README in the §22.2 order, hero recording script, repository settings and topics, 12 good-first-issue drafts); `CONTRIBUTING.md`; issue templates. Nothing posted or applied |

| Area | State |
| --- | --- |
| `@chartpatch/assistant-ui` | Event reducer over the `@chartpatch/agent` event contract (one terminal state, sequence ordering, `STREAM_INTERRUPTED` on early stream end), incremental SSE parser, HTTP transport (no automatic POST retries), `createScriptedTransport`, `useChartpatchRuntime` on assistant-ui 0.15.32 `useExternalStoreRuntime`, and `chartToolComponents` for `MessagePrimitive.Parts` |
| Registry | `analytics-chat` block: starter prompts, polite status announcements, plain-text narrative, inline `answer-card`, Stop/Retry, mode badge, in-memory note |
| Site | `/examples/chat`: scripted conversation over synthetic retail fixtures; "Show it as bars" is a local `replaceSpec` edit with no request; "Only the West region" is a new scripted request with West data aggregated from `retail-detail` |

| Check | Command | Result |
| --- | --- | --- |
| Unit tests | `pnpm turbo run test --force` (Phase 4 head) | Pass: core 52, react 15, agent 24, ai-sdk 10, thoughtspot 134, assistant-ui 37, web 47 (conversation service: ownership, 409, stop → cancelled, answer-ref → chart before complete, dropped stream → `STREAM_INTERRUPTED`, model tenant refusal) |
| Full check | `just check` | Pass |
| Browser tests (Phase 4 head) | `pnpm --filter @chartpatch/web build`, then `playwright test --project=chromium` | Pass: 40 tests; the chat now streams through `/api/chartpatch/conversations/:id/messages`, and the chat test asserts no iframe (A13) |
| Consumer install with chat | `CHARTPATCH_CONSUMER_DIR=… pnpm test:consumer --mode namespace` | Pass (exit 0): all 20 items, including `analytics-chat` with `@chartpatch/assistant-ui` packed from this branch, installed into clean Next.js and Vite apps; both production builds pass |
| Types and lint | `pnpm typecheck`; `pnpm lint` | Pass (10 tasks); lint has one pre-existing warning in `packages/react` |
| Registry | `pnpm registry:build && pnpm registry:validate` | Pass: 20 items |
| Browser tests | `playwright test --project=chromium` against this branch's production build | Pass: 37 tests (32 existing + 5 in `e2e/chat.spec.ts`: skeleton then one chart, zero requests for "show it as bars", Stop leaves a stopped message with no completion, error keeps text and offers Retry, axe light/dark and overflow at 375/768/1440). Run on port 3100 because another checkout's server held port 3000 |

## Phase 5 — release candidate (local; nothing published)

| Area | State |
| --- | --- |
| Version | `pnpm changeset version` in pre mode `preview` moved all six packages from `0.1.0-preview.0` to `0.1.0-preview.1` (commit `0828a17`) and wrote their CHANGELOGs. Two version strings that Changesets does not own were stale and are fixed: `registry/package.json`, which feeds the registry `meta.version` and the `#v<version>` pins, and the adapter's User-Agent version. `release:check` now fails on that drift |
| `pnpm release:check` (also in CI) | Checks that every package shares one version that stays `0.1.0-preview.N` until the live gates pass. Also checks MIT license and LICENSE file, `files` entries, and `workspace:` internal ranges. Production dependency licenses: published packages must be permissive (currently zod and papaparse, both MIT). The reference app has three reviewed exceptions (sharp's libvips LGPL binary, caniuse-lite CC-BY-4.0, Geist OFL). No `@thoughtspot/*`, Visual Embed, Charts SDK, or REST SDK dependency or import. Requires NOTICE, SECURITY.md, CODE_OF_CONDUCT.md, and CONTRIBUTING.md, plus the README and site-footer attribution line and ® on first use. Trademark wording: no possessive, plural, abbreviated, endorsement, or partnership forms, and no "compatible with" before the live gates pass. Then runs `check:secrets` |
| `pnpm release:manifest` | On a clean worktree, packs every package and hashes the tarballs, every registry file, and the root `registry.json`. Writes `.release/<version>/manifest.json`, which is gitignored and marked `published: false` |
| Fixes found by these checks | a premature compatibility claim next to the ThoughtSpot mark on the home page and in the README; a possessive in CONTRIBUTING; READMEs missing from `@chartpatch/core` and `@chartpatch/react` although their `files` lists named them; NOTICE, SECURITY.md, and CODE_OF_CONDUCT.md missing |
| Release notes | `docs/releases/v0.1.0-preview.1.md` (draft, with limitations and owner gates) |

### Gate run on the release candidate (`0828a17`)

All gates below ran on the commit that carries the `0.1.0-preview.1` versions. The later Phase 5 commits change only docs, tooling, and `apps/web` routes (the live identity fix); no package or registry source changed after `0828a17`.

| Check | Command | Result |
| --- | --- | --- |
| Lint, types, unit tests, attribution | `just check` | Pass |
| Registry | `pnpm registry:build && pnpm registry:validate` | Pass: 20 items; root `registry.json` pins `#v0.1.0-preview.1` |
| Browser | `playwright test --project=chromium` against the production build | Pass: 40 |
| Visual | `pnpm --filter @chartpatch/web test:visual` | Local "77 passed" against the old container baselines. **Superseded and not evidence:** those baselines were partly stale, and the default threshold hid it (see "Correction: earlier visual evidence"). The CI `visual` job in the pinned Playwright image, with the reviewed baselines, is the evidence |
| Budgets | `pnpm measure` | Pass: every budget (see `docs/performance.md`) |
| Release hygiene and secrets | `pnpm release:check` | Pass. Positive control: a planted file with a possessive mark, a "-compatible" claim, and an abbreviated mark produced exactly those three findings |
| Consumer, namespace | `CHARTPATCH_CONSUMER_DIR=… pnpm test:consumer --mode namespace` | Pass: all 20 items into clean Next.js and Vite apps from packed `0.1.0-preview.1` tarballs; both production builds pass |
| Consumer, direct URL | `… pnpm test:consumer --mode url` | Pass: Next.js and Vite, all 20 items |
| Consumer, pinned GitHub ref | `… pnpm test:consumer --mode github --framework next --github-ref c12f2d1e1eb6dac77bb1c1fa34bacf5b6bb3a7ca` | Pass: `bar-basic` and its registry dependencies resolved from GitHub; 3 bars, exact table, consumer edit, no iframe. The ref is on the verification branch `test/github-registry-ref-rc` (`b77de5b` pins to `0828a17`, `c12f2d1` pins to `b77de5b`). Never merge it; the owner may delete it |
| Repeatable artifacts (A18) | `pnpm release:manifest` twice; then a fresh worktree of `0828a17`: `pnpm install --frozen-lockfile && pnpm build && pnpm registry:build && pnpm release:manifest` | Pass: all 6 tarballs, all 21 registry files, and `registry.json` are byte-identical between runs and between the original and the clean rebuild |
| Live gates | `pnpm test:live` | **BLOCKED**: no credentials |

### After the merges (final state of the stacked branches)

| Check | Result |
| --- | --- |
| CI, all four jobs (`checks` incl. `release:check`, `e2e`, pinned-image `visual`, `consumer`) | Green on every PR: #3 [41881108842](https://github.com/ChristenJacquottet/chartpatch/actions/runs/41881108842), #4 [41884050407](https://github.com/ChristenJacquottet/chartpatch/actions/runs/41884050407), #5 [41885347583](https://github.com/ChristenJacquottet/chartpatch/actions/runs/41885347583), #6 [41885618064](https://github.com/ChristenJacquottet/chartpatch/actions/runs/41885618064) |
| `pnpm release:manifest` at `0da9bfa` compared with RC `0828a17` | All 6 package tarballs byte-identical. One registry file changed, `kpi-trend.json`: the reviewed fix that makes its gradient variant distinct. The tagged release commit must be the final head, and the consumer installs must run again on it before tagging |

## Measurements (Phase 1 first pass; superseded by performance.md)

| Item | Method | Result | Budget |
| --- | --- | --- | --- |
| `@chartpatch/core` | esbuild 0.25.12 bundle of `dist/index.js` with Zod, minified, `gzip -9` | 20,673 B gzip (after moving to `zod/mini`; the classic Zod entry alone measured 92,354 B) | < 60 KiB |
| `@chartpatch/react` | same; React and core external | 3,911 B gzip | < 40 KiB |

## Acceptance gates (SPEC.md §20)

| Gate | Status | Evidence / notes |
| --- | --- | --- |
| A01 Fresh fixture install | **Pass** | RC consumer runs: all 20 items by namespace and URL (Next.js and Vite), `bar-basic` by pinned GitHub ref |
| A02 Source ownership | **Pass** | Copied card edited; production builds pass in Next.js and Vite (RC runs) |
| A03 Metadata mapping | **Pass** | `packages/core/test/suggest.test.ts`; e2e `/preview/suggestions` |
| A04 Ambiguous mapping | **Pass (table fallback)** | Unknown roles → table first, every chart suggestion requires confirmation, reasons shown, no chart drawn. The `field-mapping` block (Phase 2) provides the confirmation UI |
| A05 Saved Answer | **Blocked** | No tenant. Adapter and gateway tested on synthetic payloads only |
| A06 Liveboard visualization | **Blocked** | No tenant. Selection of exactly one visualization is tested on synthetic payloads |
| A07 User isolation | **Blocked (live)**; fixture evidence passes | Gateway refuses other tenants and scopes before any upstream call; per-subject token cache; persona e2e |
| A08 Conversation answer | **Blocked (live)** | No tenant. Path built and tested with a fake adapter: answer reference → `report/answer` CSV → validated chart before `complete` |
| A09 Conversation edit | **Blocked (live)**; fixture evidence passes | "Show it as bars" edits the card in place with zero requests; a filter is a new question (`e2e/chat.spec.ts`) |
| A10 Presentation edit | **Pass** | e2e: answer-card and Studio edits, Undo, and type switch make zero data requests; the server filter makes governed requests |
| A11 Cancellation/failure | Partial (fixture) | Stop and early disconnect produce stopped / `STREAM_INTERRUPTED` states through the HTTP gateway (`packages/assistant-ui` and `apps/web/test/conversations.test.ts`, `e2e/chat.spec.ts`); a second send returns 409; a scripted timeout keeps text and offers Retry. The live rate-limit and stop-response paths are blocked on ThoughtSpot access |
| A12 Semantic integrity | **Pass** | Core contract tests: null/zero/false/empty, calendar dates and zones, percentage scales, decimal precision, duplicate keys, totals lint, partial/unknown completeness, row limits |
| A13 No chart iframe | **Pass** (fixture) | No iframe on any page, in consumer apps, or in the chat (`e2e/chat.spec.ts` asserts zero iframes and one native SVG chart per answer) |
| A14 Consumer portability | **Pass** | RC: Next.js and Vite production builds with all 20 items installed from packed `0.1.0-preview.1` artifacts (namespace and URL), plus `bar-basic` from a pinned GitHub ref. CI-verified in [41881108842](https://github.com/ChristenJacquottet/chartpatch/actions/runs/41881108842) (Phase 2) and [41884050407](https://github.com/ChristenJacquottet/chartpatch/actions/runs/41884050407) (Phase 3): the `consumer` job installs `bar-basic` by namespace and URL |
| A15 Accessibility | **Pass** | axe clean in light and dark on the main pages and the chat; keyboard chart/table switch, legend toggles, type picker; table alternative everywhere. CI-verified in [41881108842](https://github.com/ChristenJacquottet/chartpatch/actions/runs/41881108842) (Phase 2) and [41884050407](https://github.com/ChristenJacquottet/chartpatch/actions/runs/41884050407) (Phase 3) (`e2e`) |
| A16 Responsive | **Pass** | No horizontal overflow at 375/768/1440 on the main pages and the chat; 375 px tick-clipping checks. CI-verified in [41881108842](https://github.com/ChristenJacquottet/chartpatch/actions/runs/41881108842) (Phase 2) and [41884050407](https://github.com/ChristenJacquottet/chartpatch/actions/runs/41884050407) (Phase 3) (`e2e`, `visual`) |
| A17 Secret isolation | **Pass** | `pnpm check:secrets` on the production client bundle and public files; browser guard on `@chartpatch/thoughtspot/server` |
| A18 Repeatable release | **Pass (local RC)** | Packages, registry, and docs built from `0828a17` at `0.1.0-preview.1`; a clean rebuild reproduces every tarball and registry hash (`pnpm release:manifest`). The packages are on npm since 2026-12-24 and a deployed install passed on 2026-12-25; the `v0.1.0-preview.1` tag waits for the owner |

## Donut slice readability (#8) — 2026-12-27

Eight positive slices now trigger `lint/donut-many-slices` and a suggestion to use bars. Zero values stay out of the count. Nine positive slices still fail validation. Local core tests cover both numbers and decimal strings. The MCP suggestion test verifies that the warning code and advice reach the caller. `just check` passed locally.

## Chart and table keyboard help (#4) — 2026-12-27

Both view buttons reference the same keyboard instructions within their card. Playwright checks the descriptions and height at two sizes across all 13 switchable chart blocks. On the home page it checks focus, pressed state and axe results after switching in both directions.

Local fixture checks on top of `3417986` on macOS with Node 24.22.3 and pnpm 10.28.0:

- `just check` passed lint, type checks and 829 tests. Ran `pnpm test --concurrency=2` to avoid contention in the timing checks.
- `pnpm build` and `just registry` passed with 27 registry items.
- `pnpm test:e2e --workers=2 --reporter=list apps/web/e2e/chart-table.spec.ts` passed all 15 tests in Chromium.

## Blockers and owner actions

- ThoughtSpot tenant, credentials, and test resource IDs (A05–A09; Phase 0 tenant checks).
- The package-naming decision for `@chartpatch/thoughtspot` (§6.1) and written ThoughtSpot EULA clarification (§13.1) gate only the v0.2 adapter ([decision 0006](decisions/0006-v0.1-without-the-thoughtspot-adapter.md)).
- Registry origin: `https://chartpatch.vercel.app` on a Vercel production build; local builds default to `http://localhost:3000`. The fix is on this branch and is not deployed until it merges.
- Release: push the `v0.1.0-preview.1` tag on the release commit, which the root `registry.json` pins; the packages themselves are already on npm (release checklist).
- Repository settings and launch: social preview, topics, Discussions, private vulnerability reporting at public release, and squash-only merges (`docs/launch/`). Private collaborators can use the reporting routes in `CODE_OF_CONDUCT.md` and `SECURITY.md` now. Firefox, Safari, and mobile smoke checks have not run.

## Next work

2. Live validation (owner credentials): A05–A09 and the upstream shapes listed in `packages/thoughtspot/README.md`.
