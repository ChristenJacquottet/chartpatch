# @chartpatch/mcp

Zero-row, principal-isolated Model Context Protocol (MCP) server with MCP Apps (`ui://chartpatch/app` and `ui://chartpatch/chart/<resultId>`) resources, stdio transport (`serveStdio`), and hardened Web Fetch HTTP transport (`createHttpHandler`).

## Commands

```bash
pnpm --filter @chartpatch/mcp test
pnpm --filter @chartpatch/mcp typecheck
pnpm --filter @chartpatch/mcp build
```

## Rules

- Keep zero extra external npm dependencies: only `@chartpatch/core`, `@chartpatch/agent`, and `zod`.
- Strict model-safe output boundary: no MCP tool response (`chart_propose`, `chart_suggest`, `chart_edit`, `chart_insights`, including error and lint responses) may ever contain dataset rows, cell text, numeric row values, `uiInsights`, `field.label`, `originalColumnId`, `dataset.warnings[].message`, `source.resourceLabel`, `spec.title`, `spec.description`, `barAxisLabel`, `lineAxisLabel`, or `presentation.series`.
- Principal-scoped isolation & reauthorization: reject principals with leading/trailing whitespace or control characters (never `.trim()`), partition `ResultStore` by `JSON.stringify([tenantId, subjectId, scope ?? null])`, store ONLY `{ resultId, datasetKey, spec, pastSpecs }` (never cached rows or HTML snapshots), require `resolvePrincipal(request)` on HTTP (`401` if missing/invalid), and re-resolve using the exact original `datasetKey` plus re-validate dataset and spec on every `resources/list`, `resources/read`, `chart_edit`, `chart_insights`, and `undoResult` (evicting stale entries immediately upon denial or invalidation).
- `resources/read` serves self-contained `text/html;profile=mcp-app` documents (for `ui://chartpatch/app`, legacy `ui://chartpatch/chart/{resultId}`, and authorized `ui://chartpatch/chart/<resultId>`) with strict CSP (`default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'`) and the MCP Apps `ui/initialize` host handshake. Escape every untrusted string; never interpolate untrusted strings into `<script>` or HTML event attributes, and never use `eval` or `innerHTML`.
- Unknown or cross-principal `resultId` URIs return JSON-RPC error `-32002` without leaking existence.
- Harden HTTP transport with `Origin` validation (`403`), `Content-Type: application/json` (`415`), incremental streaming `maxBodyBytes` cancellation (`413`), and bounded `maxBatchSize` (`400` / `-32600`).
- Keep the LRU result store bounded (`maxStoredResults`, default 50) and presentation undo bounded (`LIMITS.undoRevisions`).
- Resolver errors map to safe `ChartpatchError` codes or `INTERNAL_ERROR`; never echo raw exception messages or upstream bodies.
