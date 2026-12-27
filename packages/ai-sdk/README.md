# @chartpatch/ai-sdk

A chart tool for the [Vercel AI SDK](https://ai-sdk.dev). Your model asks for a chart of a dataset your application already holds; the tool resolves the dataset on your server, validates the model's spec or ranks suggestions, runs the design lints, and returns a validated ChartToolResult.

```bash
pnpm add @chartpatch/ai-sdk @chartpatch/agent @chartpatch/core ai@7
```

**Replay requirement.** Use `convertToModelMessages(uiMessages, { tools })` with the same tool set you pass to generation. Without it, a reload, retry or follow-up can serialize the full chart result, including rows. Restore trusted server-side history scoped to the current user.

In this per-step example, the application supplies `query`, `user`, `lookupForUser` and `uiMessages`. The authorized query stores its rows behind an opaque ID and returns only that ID and declared metadata. Recheck access on every lookup.

```ts
import { chartSystemPrompt } from "@chartpatch/agent";
import { chartTool } from "@chartpatch/ai-sdk";
import { convertToModelMessages, streamText } from "ai";

const tools = {
  query,
  chart: chartTool({ resolveDataset: (id) => lookupForUser(user, id) }),
};
const result = streamText({
  model,
  system: chartSystemPrompt({ toolName: "chart" }),
  tools,
  messages: await convertToModelMessages(uiMessages, { tools }),
});
```

**Strict zero-row narration.** Let the model describe scope and structure only. Show figures in the chart and exact table. For a numeric sentence, compute the statistic deterministically on the server and render it separately. Keep the sentence out of stored messages and prompts. Review user text, metadata and other tools for sensitive content.

- **The model never supplies rows.** It names a dataset id and may propose a `spec`. The model receives a row-free summary (field metadata, row count, spec, findings); the full result with rows stays in the tool part for your UI.
- **Repairable errors.** An invalid spec returns `status: "error"` with `CHART_INVALID` and structured `issues` (code, path, message) so the model can fix it. Nothing is retried silently.
- **Unknown ids** return `RESOURCE_NOT_FOUND`. Throw a `ChartpatchError` from the resolver to report another code; other exceptions become `INTERNAL_ERROR` without their message.

The repository's Next.js starter at `/examples/ai-sdk-starter` renders the result with `AnswerCard`. On repeated `CHART_INVALID`, the starter reauthorizes the stored dataset and renders a separate table. An error result cannot carry rows. Never use a table to bypass a denial.

Requires `ai` 7.x (optional peer dependency). Teams on AI SDK v6 or another LLM SDK (OpenAI, Anthropic, Gemini) can use `@chartpatch/agent` directly (`toJsonSchema`, `buildChartToolResult`, `summarizeChartToolResult`, `chartSystemPrompt`) for the exact same zero-row contract with zero lock-in to `ai@7`. MIT licensed.
