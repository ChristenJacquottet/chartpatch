# Compatibility

This is the tested matrix. It contains only versions that ran in this repository, plus ThoughtSpot notes read from the public documentation. Nothing here is a claim about a live tenant.

_Last updated: 2026-11-04 (Phase 5, release candidate `0.1.0-preview.1`)._

## Toolchain and dependencies (pinned)

| Concern              | Version                         | Where pinned                                        | Notes                                                                                                                              |
| -------------------- | ------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Node.js              | 22.23.4                         | `.nvmrc` (22), `engines` ≥ 22.12                    | Active maintenance LTS on the date of testing; the version available in the build container.                                       |
| pnpm                 | 10.28.0                         | `packageManager`                                    |                                                                                                                                    |
| TypeScript           | 5.9.3                           | root `devDependencies`                              | TypeScript 7.0 (native port) was current but is not yet adopted by the Next.js and Vite toolchains; revisit with a measured trial. |
| React / React DOM    | 19.3.1                          | `apps/web`, `registry/package.json`; peer `^19.0.0` |                                                                                                                                    |
| Next.js              | 16.4.5                          | `apps/web`                                          | Consumer test used the version scaffolded by the shadcn CLI (16.4.3 on 2026-11-04).                                                |
| Recharts             | 3.8.0                           | `apps/web`, `registry/package.json`                 | Matches the version the shadcn `chart` item installs (`recharts@3.8.0`); blocks declare `recharts@^3.8.0`.                         |
| shadcn CLI | 4.23.0 | root `devDependencies` (exact, so its dependency tree is in the lockfile); `SHADCN_VERSION` in `scripts/build-registry.ts` must match | Scripts run the installed binary, never `pnpm dlx`, which re-resolved transitive dependencies each run and once failed CI on an npm publish lag. Used for `build`, `registry validate`, `init -t next` / `init -t vite`, and `add`. The current CLI imports `cn` from the `cn` package (shadcn-ui/cn) in new projects. |
| Zod                  | 4.6.7 (`zod/mini` entry)        | `@chartpatch/core`                                  | Only runtime dependency of core. The classic entry measured ~92 KB gzip on its own; `zod/mini` keeps core at 20.3 KiB gzip.                                                                                                   |
| Tailwind CSS         | 4.3.4                           | `apps/web`                                          |                                                                                                                                    |
| Vitest               | 5.1.0                           | root                                                |                                                                                                                                    |
| Playwright           | 1.63.0 (Chromium 153.0.8010.12) | root, `apps/web`                                    | Pinned to the browser build available in the container.                                                                            |
| Biome                | 2.6.5                           | root                                                | Format and lint.                                                                                                                   |
| Turborepo            | 2.11.10                         | root                                                |                                                                                                                                    |
| Verdaccio            | 6.2.4                           | `scripts/smoke-consumer.ts`                         | Throwaway local npm registry used only by the consumer test.                                                                       |
| assistant-ui (`@assistant-ui/react`) | 0.15.32 | `@chartpatch/assistant-ui` peer and dev, `registry/package.json`, `apps/web` | `useExternalStoreRuntime`; the `analytics-chat` block installs it. |
| Vercel AI SDK (`ai`) | 7.0.162 | `@chartpatch/ai-sdk` (optional peer `^7.0.0`; dev pin) | `chartTool` built on `tool()`; tested with the AI SDK test helpers, no model calls. |

Browsers: Chromium 153 (Playwright) only so far. Firefox, Safari, and mobile smoke checks are release gates (SPEC.md §18) and have **not** run.

## Consumer install matrix

| Consumer                           | Scaffolded by                | Install path               | Status                                                 |
| ---------------------------------- | ---------------------------- | -------------------------- | ------------------------------------------------------ |
| Next.js (App Router, `radix-nova`) | `shadcn@4.23.0 init -t next` | `@chartpatch` namespace    | See `docs/implementation-status.md` for the latest run |
| Vite + React (`radix-nova`)        | `shadcn@4.23.0 init -t vite` | `@chartpatch` namespace    | See status                                             |
| Next.js                            | as above                     | pinned GitHub registry ref | See status                                             |

The namespace and URL runs install all 20 items; the GitHub-ref run installs `bar-basic` and its dependencies.

## ThoughtSpot

**Status: docs-verified, not tenant-verified.** No ThoughtSpot tenant, credentials, or resource IDs were available. Every ThoughtSpot code path in this repository runs against synthetic fixtures. Detailed notes, with the source page for each fact: [research/thoughtspot-api-notes.md](research/thoughtspot-api-notes.md).

| Path                                    | Route                                                 | Documented from | Chartpatch status      |
| --------------------------------------- | ----------------------------------------------------- | --------------- | ---------------------- |
| Saved Answer data                       | `POST /api/rest/2.0/metadata/answer/data`             | 9.0.0.cl        | Fixture-only (Phase 3) |
| Liveboard visualization data            | `POST /api/rest/2.0/metadata/liveboard/data`          | 9.0.0.cl        | Fixture-only (Phase 3) |
| Start conversation                      | `POST /api/rest/2.0/ai/agent/conversation/create`     | 26.5.0.cl GA    | Fixture-only (Phase 4) |
| Stream conversation (V1 array protocol) | `POST …/conversation/{id}/send/stream`                | 26.5.0.cl       | Fixture-only (Phase 4) |
| Stop generation                         | `POST …/conversation/{id}/stop-response`              | 26.6.0.cl       | Fixture-only (Phase 4) |
| Generated-answer CSV                    | `POST /api/rest/2.0/report/answer`                    | 9.0.0.cl        | Fixture-only (Phase 4) |
| Spotter V2 object protocol              | same stream route, `spotter_experience_version: "V2"` | Beta            | Unsupported in v0.1    |

Findings that shape the implementation, from the 2026-11-04 docs read:

- The prose docs **do not document the JSON response shape** of `answer/data` and `liveboard/data` (`contents[]`, `column_names`, `data_rows`, `available_data_row_count`, `sampling_ratio`). The field schemas appear only in the JavaScript Playground. Chartpatch's upstream schemas for these routes follow SPEC.md §13.4 and are **unverified until a sanitized live payload is captured**.
- `record_size` defaults to 10; Chartpatch always sends it explicitly and never sends `-1`.
- Date cells arrive as epoch seconds, or as `{"v":{"s":…,"e":…}}` objects under Custom Calendar.
- The stream example shows each `data:` line as a JSON array, while the per-event reference shows single objects. The V1 parser accepts both.
- `spotter_experience_version` does not appear in the public prose docs read on this date.
- The object-scoped token takes `object_id`; full and object tokens take an integer `org_id`, the custom (ABAC) token a string `org_identifier`. Default token lifetime: 300 s.
- `GET /api/rest/2.0/system` exists, but the docs do not name the field that holds the release version. The capability probe reports the release as unknown until verified.
- Rate limits: about 100 requests/s per client IP; 50 requests/s per Org from 26.11.0.cl; per user per minute, 10 conversation creates and 30 sends.

## Publication prerequisites (owner actions)

The two ThoughtSpot rows gate the experimental v0.2 adapter. Once the owner has the corresponding approval on file, set that row's status to `Approved` or `Cleared`. The `pnpm release:check:thoughtspot` command checks both status cells. See [decision 0006](decisions/0006-v0.1-without-the-thoughtspot-adapter.md).

| Item                                                                                              | Status                                                                                                  |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| npm organization `@chartpatch`                                                                    | Not claimed. On 2026-11-04 `@chartpatch/*` names returned 404 (unpublished); that is not a reservation. |
| Package naming with the ThoughtSpot mark (`@chartpatch/thoughtspot`, `examples/next-thoughtspot`) | Undecided (SPEC.md §6.1). Workspace names kept.                                                         |
| Written ThoughtSpot clarification that an independent MIT REST client is acceptable               | Not obtained (SPEC.md §13.1). Release gate.                                                             |
| Registry origin / docs domain | `https://chartpatch.vercel.app` (Vercel production). A production `pnpm build:site` resolves it from `VERCEL_PROJECT_PRODUCTION_URL`; `CHARTPATCH_REGISTRY_ORIGIN` overrides it, and local builds default to `http://localhost:3000`. |
