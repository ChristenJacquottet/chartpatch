# 0004 — Architecture boundaries

- **Status:** Accepted
- **Date:** 2026-11-04
- **Context:** SPEC.md §25 asks for recorded decisions on dataset/spec separation, source-versus-package ownership, the REST server boundary, generated-answer CSV support, and assistant-ui isolation. The spec already decides each one; this record makes them explicit and points to where they are enforced.

## Decisions

1. **Dataset and spec are separate contracts.**
   - `ChartDataset` holds validated rows plus provenance.
   - `ChartSpec` holds field references and presentation only: no rows, URLs, markup, or callbacks.
   - Presentation edits (`applyChartEdit`) never touch rows. A data-scope change needs a new dataset from the backend; `replaceSpec` with a different `datasetId` is rejected.
   - Enforced in `packages/core` (schemas, `validateChart`, `applyChartEdit`) and its tests.
2. **Source versus package ownership.**
   - Packages own tested logic: validation, mapping, formatting, colors, accessible text, and later transport and normalization.
   - Registry blocks own visible composition and are copied into the consumer's project.
   - Blocks call `useChartModel` and never re-derive that logic.
   - Copied files never update at runtime.
3. **REST server boundary.**
   - ThoughtSpot is reached only from server code, with raw `fetch` and hand-written schemas taken from the public docs. No ThoughtSpot SDK or OpenAPI artifact is used.
   - Browsers send application-owned opaque IDs; the gateway resolves them and authorizes every request.
   - Identity is resolved on the server. The synthetic demo personas exist in fixture mode only; in live mode only the application's `resolveLiveIdentity` hook (`apps/web/server/live-identity.ts`) can authenticate a request, there is no default identity, and an unauthenticated request gets 401 `AUTH_REQUIRED` before any token is minted.
   - `@chartpatch/thoughtspot/server` must fail a browser-import check.
4. **Generated answers use the CSV export path.** A Spotter answer resolves through `report/answer` with `session_identifier`, `generation_number`, and `file_format: "CSV"`. It is never sent to the saved-Answer route, and no query is reconstructed from its text.
5. **assistant-ui is isolated.**
   - Chat integration lives in `@chartpatch/assistant-ui`, with optional peer dependencies.
   - Core, React, and the ThoughtSpot transport never import chat-library message shapes.
   - The base chart bundle excludes assistant-ui.
