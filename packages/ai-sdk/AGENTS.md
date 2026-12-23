# @chartpatch/ai-sdk

`chartTool({ resolveDataset, description?, resultId? })`: a Vercel AI SDK `tool()` that resolves an application dataset on the server and returns a ChartToolResult. SPEC.md §14.6.

## Commands

```bash
pnpm --filter @chartpatch/ai-sdk test       # includes a generateText run with ai/test MockLanguageModelV4
pnpm --filter @chartpatch/ai-sdk typecheck
pnpm --filter @chartpatch/ai-sdk build
```

## Rules

- `ai` is an optional peer dependency (major 7). The dev dependency is pinned exactly; check the installed types before using any AI SDK API.
- Keep this a thin adapter. Schemas, result building, and instructions live in `@chartpatch/agent`.
- The input schema shown to the model is the full `chart-tool-input` JSON Schema, inlined (no `$ref`). Validation only checks the envelope; `spec` is validated in `execute` so problems return as repairable `CHART_INVALID` results.
- `toModelOutput` sends the row-free summary. Rows never go to the model by default.
- Resolver failures map to safe default messages. Never echo upstream error text, and never retry.
- Server-only: the resolver runs where your data and credentials live.
