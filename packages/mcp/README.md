# @chartpatch/mcp

Zero-row, principal-isolated Model Context Protocol (MCP) server for Chartpatch with **MCP Apps** (`ui://chartpatch/app` and `ui://chartpatch/chart/<resultId>`) interactive chart views and zero external runtime dependencies beyond `@chartpatch/core`, `@chartpatch/agent`, and `zod`.

```bash
pnpm add @chartpatch/mcp @chartpatch/core
```

## Instant CLI demo (`npx @chartpatch/mcp`)

Try the zero-row MCP server immediately in Claude Desktop, Cursor, or VS Code using the built-in synthetic demo datasets (`demo-regional-revenue` and `demo-average-revenue`), or pass your own `ChartDataset` JSON files or CSV files with `--dataset`:

```bash
npx -y @chartpatch/mcp --demo
# Or load local ChartDataset JSON files:
npx -y @chartpatch/mcp --dataset ./sales.json
# Or a local CSV file with a header row (its dataset ID is the file name, "sales"):
npx -y @chartpatch/mcp --dataset ./sales.csv
```

CSV files must be UTF-8 and comma-separated. Empty cells become `null`. A CSV file has no units, so currencies and percent scales are never guessed; use a `ChartDataset` JSON file to set them.

```json
{
  "mcpServers": {
    "chartpatch": {
      "command": "npx",
      "args": ["-y", "@chartpatch/mcp", "--demo"]
    }
  }
}
```

## Quick start (stdio)

```ts
import { fromRows } from "@chartpatch/core";
import { createChartpatchMcpServer, serveStdio } from "@chartpatch/mcp";

const parsed = fromRows(
  [
    { region: "East", revenue: 125000 },
    { region: "West", revenue: 98000 },
    { region: "Central", revenue: 112000 },
  ],
  { id: "revenue-by-region", source: { resourceLabel: "Regional revenue" } },
);
if (!parsed.ok) {
  throw new Error(parsed.issues.map((i) => i.message).join("; "));
}
const dataset = parsed.value;

const server = createChartpatchMcpServer({ datasets: { [dataset.id]: dataset } });
serveStdio(server);
```

`serveStdio` automatically scopes local stdio calls to `LOCAL_STDIO_PRINCIPAL` (or pass a custom `principal` in `serveStdio(server, { principal })`).

## Tools (strictly row-free & model-safe)

Every MCP tool resolves datasets on the server for the authenticated `McpPrincipal` and enforces a strict model-safe output allowlist:

- **Dataset summary:** structural `fields` (`id`, `type`, `role`, `nullable`, units/time/aggregation), `rowCount`, `grain`, `completeness`, and warning `code`/`fieldId` only — never `rows`, cell values, `field.label`, `originalColumnId`, `warnings[].message`, or `source.resourceLabel`.
- **Chart specs:** structural encoding and enum presentation properties only — display text (`title`, `description`, `barAxisLabel`, `lineAxisLabel`, `presentation.series`) stays UI-only inside authorized `ui://` views.
- **Issues & warnings:** stable codes, allowlisted paths, and fixed template messages only.

| Tool | Purpose |
| --- | --- |
| `chart_propose` | Validate a proposed `ChartSpec` or rank suggestions for `datasetId`; stores complete results per principal and returns `ui://chartpatch/chart/<resultId>` + `modelDescriptors`. |
| `chart_suggest` | Return model-safe dataset metadata and ranked structural chart suggestions (`spec`, `warningCodes`, `requiresConfirmation`) without storing a result. |
| `chart_edit` | Apply a presentation edit (`setTitle`, `setLegend`, `setPalette`, `setVariant`, `setSort`, `replaceSpec`) in place on a principal-owned `resultId` after reauthorizing dataset access, with bounded undo support. |
| `chart_insights` | Return strictly row-free `modelDescriptors` for a principal-owned `resultId` or a `(datasetId, spec)` pair after dataset authorization; never returns `uiInsights` or cell values. |

## MCP Apps views (`ui://chartpatch/app` & `ui://chartpatch/chart/<resultId>`)

`resources/list` advertises the preloadable MCP Apps shell (`ui://chartpatch/app`) alongside only the authenticated principal's currently authorized chart results (`ui://chartpatch/chart/<resultId>`). `resources/read` serves self-contained HTML (`mimeType: "text/html;profile=mcp-app"`) with:

- Strict Content-Security-Policy (`default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'`) — no external scripts, network requests, or iframes.
- MCP Apps host `postMessage` handshake (`ui/initialize` → `ui/notifications/initialized`), theme sync (`ui/notifications/host-context-changed`), and safe DOM-only `ui/notifications/tool-result` handling.
- Escaped inline SVG chart visualizations across all Chartpatch chart types (including escaped dual-axis labels for combo charts).
- Deterministic browser-only `uiInsights` callout pills and full UI titles/labels/provenance.
- An interactive Chart / Exact-Value Table toggle using static JS with zero `eval` or `innerHTML`.

## Streamable HTTP transport & principal isolation

Shared HTTP servers **must** supply `resolvePrincipal(request)` returning `{ tenantId, subjectId, scope }` (non-empty strings). Missing, `null`, or invalid principals are rejected with `401 Unauthorized`.

Every stored result is partitioned by `${tenantId}\0${subjectId}\0${scope}` and reauthorized via `resolveDataset(datasetId, { operation, principal, reauthorize: true })` on `resources/list`, `resources/read`, `chart_edit`, `chart_insights`, and `undoResult`. Cross-principal reads return `-32002` (`RESOURCE_NOT_FOUND`) without leaking existence, and revoked access immediately denies and evicts stale cached results.

The HTTP handler also enforces `Origin` allowlisting (`403`), `Content-Type: application/json` (`415`), incremental streaming `maxBodyBytes` cancellation (`413`), and bounded JSON-RPC batch sizes (`maxBatchSize`, default `20`, returning `400` / `-32600`).

```ts
import { ChartpatchError } from "@chartpatch/core";
import { createChartpatchMcpServer, createHttpHandler } from "@chartpatch/mcp";

const server = createChartpatchMcpServer({
  async resolveDataset(datasetId, { principal }) {
    const dataset = await loadAuthorizedDataset(datasetId, principal);
    if (!dataset) throw new ChartpatchError("ACCESS_DENIED");
    return dataset;
  },
});

export const POST = createHttpHandler(server, {
  allowedOrigins: ["https://app.example.com"],
  async resolvePrincipal(request) {
    const session = await verifyBearerToken(request.headers.get("authorization"));
    if (!session) return null;
    return {
      tenantId: session.tenantId,
      subjectId: session.userId,
      scope: session.scope,
    };
  },
});
```

MIT licensed. See [https://chartpatch.dev/docs/mcp](https://chartpatch.dev/docs/mcp).
