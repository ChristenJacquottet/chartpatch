---
"@chartpatch/agent": minor
"@chartpatch/ai-sdk": minor
---

Add the agent contracts and the AI SDK chart tool. `@chartpatch/agent` adds the discriminated `ChartToolResultSchema`, `ChartToolInputSchema`, `ConversationEventSchema`, `ChartSuggestionSchema`, `buildChartToolResult`, a row-free `summarizeChartToolResult`, JSON Schemas for chart specs, edits, datasets, tool input and output, and conversation events (`toJsonSchemas`, committed in `schemas/v1/`), and generated `chartToolDescription` and `chartSystemPrompt`. `@chartpatch/ai-sdk` adds `chartTool({ resolveDataset })` for the Vercel AI SDK 7, which resolves datasets on the server and returns structured, repairable results.
