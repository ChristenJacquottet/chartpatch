# @chartpatch/agent

Agent contracts: `ChartToolResultSchema` (discriminated on `status`), `ChartToolInputSchema`, `ConversationEventSchema`, `ChartSuggestionSchema`, the `ChartEditSchema` re-export, `buildChartToolResult`, the row-free `summarizeChartToolResult`, JSON Schema export, and generated model instructions. SPEC.md §8, §14.2, §14.3, §14.6.

## Commands

```bash
pnpm --filter @chartpatch/agent test
pnpm --filter @chartpatch/agent typecheck
pnpm --filter @chartpatch/agent build
pnpm --filter @chartpatch/agent schemas   # regenerate schemas/v1/*.json (needs core built)
```

## Rules

- Only `@chartpatch/core` and `zod/mini`. No React, AI SDK, network, or provider code here.
- Reuse core schemas and constants; never redefine a ChartSpec or dataset shape. Schemas are strict.
- Results are discriminated: `complete` has dataset + spec, `needs-mapping` has dataset + suggestions, `error` has error and no dataset/spec. Never add an optional field that allows a mixed state.
- The dataset always comes from the application. A model never supplies rows; anything sent to a model goes through `summarizeChartToolResult` (field metadata and counts only).
- Invalid input returns an `error` result with structured issues. Never throw on untrusted input and never retry.
- `schemas/v1/*.json` is generated. Change the runtime schema, run `schemas`, and commit both; a test fails on drift. Do not add `$id` until the owner fixes the public origin.
- Model instructions (`chartToolDescription`, `chartSystemPrompt`) are built from core constants. Do not hard-code chart types, variants, palettes, lint codes, or limits.
- Error codes come from core `ERROR_CODES`; exported names are public API and need a changeset.
