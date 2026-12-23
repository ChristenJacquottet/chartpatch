# @chartpatch/ai-sdk

A chart tool for the [Vercel AI SDK](https://ai-sdk.dev). Your model asks for a chart of a dataset your application already holds; the tool resolves the dataset on your server, validates the model's spec or ranks suggestions, runs the design lints, and returns a validated ChartToolResult.

```bash
pnpm add @chartpatch/ai-sdk @chartpatch/agent @chartpatch/core ai
```

```ts
import { chartSystemPrompt } from "@chartpatch/agent";
import { chartTool } from "@chartpatch/ai-sdk";
import { streamText } from "ai";

const result = streamText({
  model,
  system: chartSystemPrompt({ toolName: "chart" }),
  tools: {
    chart: chartTool({
      // Runs on the server, after your own authorization. Return undefined for unknown ids.
      resolveDataset: async (datasetId) => datasets.get(datasetId),
    }),
  },
  messages,
});
```

- **The model never supplies rows.** It names a dataset id and may propose a `spec`. The model receives a row-free summary (field metadata, row count, spec, findings); the full result with rows stays in the tool part for your UI.
- **Repairable errors.** An invalid spec returns `status: "error"` with `CHART_INVALID` and structured `issues` (code, path, message) so the model can fix it. Nothing is retried silently.
- **Unknown ids** return `RESOURCE_NOT_FOUND`. Throw a `ChartpatchError` from the resolver to report another code; other exceptions become `INTERNAL_ERROR` without their message.

Render the tool part's input, output, and error states with the same Answer card used for other Chartpatch results.

Requires `ai` 7.x (optional peer dependency). MIT licensed.
