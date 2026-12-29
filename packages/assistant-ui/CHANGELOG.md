# @chartpatch/assistant-ui

## 0.1.0-preview.3

### Patch Changes

- Updated dependencies [8a8b0b1]
- Updated dependencies [2183148]
- Updated dependencies [f35ad19]
- Updated dependencies [f5cef72]
- Updated dependencies [00259fb]
- Updated dependencies [6259bdb]
- Updated dependencies [4deafe1]
  - @chartpatch/core@0.1.0-preview.3
  - @chartpatch/agent@0.1.0-preview.3

## 0.1.0-preview.2

### Patch Changes

- Add 4 new BI chart families (`combo`, `funnel`, `waterfall`, `heatmap`), universal zero-dependency data adapters (`@chartpatch/core/adapters`), deterministic server-side insights (`summarizeInsights` + `chart-insights`), flagship `analytics-workbench`, zero-row `@chartpatch/mcp` Apps server, and `https://chartpatch.dev` registry origin.
- Updated dependencies
  - @chartpatch/core@0.1.0-preview.2
  - @chartpatch/agent@0.1.0-preview.2

## 0.1.0-preview.1

### Minor Changes

- 705012e: Add `@chartpatch/assistant-ui`, an adapter between Chartpatch conversation events and assistant-ui. It includes a pure event reducer with one terminal state per request, sequence ordering, and `STREAM_INTERRUPTED` for streams that end early; an HTTP transport with an incremental Server-Sent Events parser and Stop; a deterministic `createScriptedTransport` for fixtures; `useChartpatchRuntime`, which wires both into the external-store runtime with one active generation, Stop, Retry, and local presentation edits; and `chartToolComponents` for rendering chart tool parts.

### Patch Changes

- Updated dependencies [dd97dba]
- Updated dependencies [a9f4276]
  - @chartpatch/agent@0.1.0-preview.1
  - @chartpatch/core@0.1.0-preview.1
