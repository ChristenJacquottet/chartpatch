# @chartpatch/ai-sdk

## 0.1.0-preview.3

### Patch Changes

- 6259bdb: Add a 3-tier configurable `PrivacyMode` (`strict-zero-row`, `pseudonymized-vault`, `aggregated-only`) and zero-dependency streaming PII token vault (`createPrivacyVault`) to `@chartpatch/agent`, and wire optional `privacyMode` and `vault` support into `@chartpatch/ai-sdk`'s `chartTool()` while keeping `strict-zero-row` as the backward-compatible default.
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

- dd97dba: Add the agent contracts and the AI SDK chart tool. `@chartpatch/agent` adds the discriminated `ChartToolResultSchema`, `ChartToolInputSchema`, `ConversationEventSchema`, `ChartSuggestionSchema`, `buildChartToolResult`, a row-free `summarizeChartToolResult`, JSON Schemas for chart specs, edits, datasets, tool input and output, and conversation events (`toJsonSchemas`, committed in `schemas/v1/`), and generated `chartToolDescription` and `chartSystemPrompt`. `@chartpatch/ai-sdk` adds `chartTool({ resolveDataset })` for the Vercel AI SDK 7, which resolves datasets on the server and returns structured, repairable results.

### Patch Changes

- Updated dependencies [dd97dba]
- Updated dependencies [a9f4276]
  - @chartpatch/agent@0.1.0-preview.1
  - @chartpatch/core@0.1.0-preview.1
