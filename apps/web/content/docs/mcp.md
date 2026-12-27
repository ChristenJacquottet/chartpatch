---
title: MCP Apps server
description: Zero-row, principal-isolated Model Context Protocol (MCP) tools and CSP-safe interactive chart views for Claude Desktop, Cursor, VS Code, and custom hosts.
---

# MCP Apps server

`@chartpatch/mcp` is a zero-row, principal-isolated Model Context Protocol (MCP) server with **MCP Apps** (`ui://chartpatch/app` and `ui://chartpatch/chart/<resultId>`) interactive chart views. It ships with zero third-party runtime dependencies beyond `@chartpatch/core`, `@chartpatch/agent`, and `zod`.

## Zero-row & model-safe boundary

Every tool resolves datasets strictly on your server for the authenticated `McpPrincipal`. Tool responses pass through a strict model-safe allowlist: the LLM sees structural field metadata (`id`, `type`, `role`, `nullable`, units/time/aggregation), counts, structural specs, fixed-template repairable issues, structural `modelDescriptors`, and opaque `ui://` URIs — never raw rows, cell values, `field.label`, `dataset.warnings[].message`, `source.resourceLabel`, `spec.title`, or `uiInsights`.

| Tool | What the model gets |
| --- | --- |
| `chart_propose` | Validates a proposed `ChartSpec` (or ranks suggestions), stores complete results in a principal-partitioned bounded LRU cache, and returns a model-safe summary, `modelDescriptors`, and `ui://chartpatch/chart/<resultId>`. |
| `chart_suggest` | Returns model-safe dataset metadata plus ranked structural candidate specs, `warningCodes`, fixed-template reasons, and `requiresConfirmation` flags. |
| `chart_edit` | Reauthorizes dataset access and applies a presentation edit (`setTitle`, `setLegend`, `setPalette`, `setVariant`, `setSort`, `replaceSpec`) in place with bounded undo; invalid edits return repairable `CHART_INVALID` issues and keep the previous spec intact. |
| `chart_insights` | Reauthorizes dataset access and returns strictly row-free `modelDescriptors` for a principal-owned `resultId` or a `(datasetId, spec)` pair — never `uiInsights` or cell values. |

## MCP Apps views (`ui://chartpatch/app` & `ui://chartpatch/chart/<resultId>`)

`resources/list` advertises the preloadable MCP Apps shell (`ui://chartpatch/app`) plus only the authenticated principal's currently authorized chart views. `resources/read` serves self-contained `text/html;profile=mcp-app` documents:

- Strict Content-Security-Policy (`default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'`) with no external scripts, network requests, or iframes.
- MCP Apps host `postMessage` handshake (`ui/initialize` → `ui/notifications/initialized`), host theme synchronization (`ui/notifications/host-context-changed`), and safe DOM-only `ui/notifications/tool-result` rendering.
- Strictly HTML-escaped inline SVG visualizations across all Chartpatch chart types (including escaped dual-axis labels for combo charts).
- Deterministic browser-only `uiInsights` callout pills and full UI titles, labels, warnings, and provenance.
- An interactive Chart / Exact-Value Table toggle using static inline JS with zero `eval` or `innerHTML`.

## Quick start (`stdio`)

Install `@chartpatch/mcp` and `@chartpatch/core`, unwrap `fromRows(...)`, and expose your server-side datasets over stdio:

```ts
import { fromRows } from "@chartpatch/core";
import { createChartpatchMcpServer, serveStdio } from "@chartpatch/mcp";

const parsed = fromRows(
  [
    { region: "East", revenue: 125000 },
    { region: "West", revenue: 98000 },
  ],
  { id: "revenue-by-region", source: { resourceLabel: "Regional revenue" } },
);
if (!parsed.ok) {
  throw new Error(parsed.issues.map((i) => i.message).join("; "));
}
const dataset = parsed.value;

serveStdio(createChartpatchMcpServer({ datasets: { [dataset.id]: dataset } }));
```

## Production Streamable HTTP (`createHttpHandler`)

For multi-tenant or shared HTTP deployments, pass `resolveDataset(datasetId, { principal })` and mount `createHttpHandler(server, { resolvePrincipal, allowedOrigins })` on a Web Fetch `POST` route:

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

Every HTTP request requires a valid `{ tenantId, subjectId, scope }` principal (`401 Unauthorized` otherwise). Stored results are strictly partitioned per principal and reauthorized on `resources/list`, `resources/read`, `chart_edit`, `chart_insights`, and `undoResult` — revoked access immediately denies and evicts stale cached results. The HTTP transport also enforces `Origin` validation (`403`), `Content-Type: application/json` (`415`), incremental streaming `maxBodyBytes` cancellation (`413`), and bounded JSON-RPC batch sizes (`maxBatchSize`, default `20`).

## Client configuration

Try Chartpatch MCP immediately with the built-in synthetic demo datasets (`demo-regional-revenue` and `demo-average-revenue`) using `npx -y @chartpatch/mcp --demo`, pass your own `ChartDataset` JSON file with `--dataset ./sales.json` or CSV file with `--dataset ./sales.csv`, or point your client at a custom Node server entrypoint:

### Claude Desktop (`claude_desktop_config.json`)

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

### Cursor (`.cursor/mcp.json`)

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

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "chartpatch": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@chartpatch/mcp", "--demo"]
    }
  }
}
```
