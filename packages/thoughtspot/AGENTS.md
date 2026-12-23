# @chartpatch/thoughtspot

Server-side ThoughtSpot REST v2 adapter: transport, upstream schemas, normalization to `ChartDataset`, Spotter V1 streaming, generated-answer CSV. SPEC.md §13–§15, §17.1; research in `docs/research/thoughtspot-api-notes.md`.

## Commands

```bash
pnpm --filter @chartpatch/thoughtspot test       # builds dist, then vitest (boundary test bundles dist with esbuild)
pnpm --filter @chartpatch/thoughtspot typecheck
```

## Rules

- **Server/client boundary.** The root entry (`src/index.ts`) exports types only. Everything with a host, token, or fetch lives under `src/server/`. The `browser` export condition maps `/server` to `browser-guard.js`, which throws; keep it listed in `sideEffects` so bundlers cannot drop it.
- **No ThoughtSpot SDKs.** Never install, read, copy, or derive from `@thoughtspot/rest-api-sdk`, visual-embed-sdk, ts-chart-sdk, mcp-server, or the OpenAPI spec repository (EULA, SPEC.md §13.1). Use raw `fetch` and hand-written `zod/mini` schemas from the public prose docs only.
- **Fixtures.** Hand-written payloads go in `fixtures/thoughtspot/` and are labeled SYNTHETIC in its README. Never describe them as captured. A captured payload must be sanitized and labeled with the tenant release.
- **Adding an upstream shape.** Add a new schema next to the existing ones in `src/server/upstream-schemas/`, with a fixture and a test, and select it explicitly. Never make an existing schema optional or permissive to accept one payload. Unknown shapes fail with `UPSTREAM_SCHEMA_UNSUPPORTED`. Mark anything not in the prose docs "unverified against a tenant" in code and the README.
- **Errors.** Throw `ThoughtSpotError` with a safe message and `diagnostics` (endpoint category, status, allowlisted code). Never attach `cause`, tokens, bodies, URLs, ids, or row values.
- **Retries.** Only routes marked `readOnly` in `transport/routes.ts` retry. Stateful POSTs (conversation create, send, stop) are never resent.
- **Generated answers are not saved Answers.** A Spotter answer has only `session_id` + `gen_no`; resolve it through `report/answer` CSV, never `answer/data`, and never rebuild a query from its text.
- **Streams.** One parser per protocol (`conversations/spotter-v1.ts`); a V2 parser is a new module behind the same items. Exactly one terminal event per request. The V1 terminal rule is inferred: keep it labeled and pinned by tests.
- Every behavior change gets a test with an injected fake fetch. Tests never touch the network, except the boundary test, which runs `npx esbuild@0.25.12`.
