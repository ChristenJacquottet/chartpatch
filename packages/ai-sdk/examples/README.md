# From an authorized query to an Answer card

Run the starter from the workspace root with Node 22.12+ and the pinned pnpm version. The Next.js reference app supplies React, the site shell and the canonical registry blocks. This example uses the adapter's existing AI SDK 7 development dependency. Example files stay outside the published package.

```sh
pnpm install --frozen-lockfile
pnpm exec turbo run build --filter=@chartpatch/web^...
pnpm dev
```

Open [the local starter](http://localhost:3000/examples/ai-sdk-starter). Leave live settings unset. The model is scripted, the orders are synthetic and the AI SDK executes both tools.

1. Choose **Try a donut of averages**. The conversation lists each step: query, proposed, refused, repaired. Select the proposed step to open its request under **On the wire** and find the query result in it. The server computed average order value per account from integer cents. The model received an opaque ID, field declarations and completeness.
2. Select the refused step. **Model saw** shows the request that carried the refusal back, because averages cannot form a whole. **Browser got** shows the repaired bar chart result, rows included. The server summary under the chart is a deterministic statistic that never enters history.
3. Reload, choose **Ask for bars**, then **Retry**. The requests include earlier tool summaries. **Force two refusals** exhausts one repair and shows both refusals above the exact table. **Start over** clears the thread for a fresh ID.

## Adapt the example

- [Next route](../../../apps/web/app/api/ai-sdk-starter/route.ts) owns the thread. It checks same-origin mutations and binds an opaque HttpOnly session to tenant, subject and authorization scope. The reference app's fixture identities are synthetic. Replace them with authenticated server identities for production. Replace the bounded, single-process store with expiring user-scoped storage. A restart or 15 minutes of inactivity loses the session.
- [Query and chart tools](starter.ts) keep the data in that thread. Replace `queryOrders` with a parameterized, authorized report. Declare semantics from the source. Never run model-written SQL. Enforce authorization again when resolving an ID or rendering a fallback. A missing or foreign ID must never yield a table.
- [Model boundary](model.ts) passes the same tools to `convertToModelMessages(uiMessages, { tools })` and `generateText` at each step. Only the server appends history. The chart tool's `toModelOutput` summarizes the full UI result. Check user text, labels, warnings and other tools separately.
- [Provider adapters](providers.ts) supply zero-dependency `LanguageModelV4` adapters for OpenAI, Anthropic, Google Gemini, OpenAI-compatible servers, and Vercel AI Gateway.
- [Client](../../../apps/web/app/examples/ai-sdk-starter/starter.tsx) renders `AnswerCard` or a separately authorized `DataTable`. The model may select a scope-only caption. Free-form numeric narration is discarded. Keep computed summaries outside the message list. The audit panel shows SDK prompts and tools, not provider HTTP headers. Restrict developer traces before using sensitive data.

## Supported live providers

Both the optional live starter and the benchmark resolve a model through `resolveLiveModel`. If exactly one provider key is present in the environment, it is auto-detected. If multiple keys are set, select one explicitly via `CHARTPATCH_PROVIDER` (or `CHARTPATCH_STARTER_PROVIDER` / `CHARTPATCH_BENCHMARK_PROVIDER` / `--provider`).

| Provider | `--provider` / env value | API key env var | Optional endpoint env var | Example model ID |
| --- | --- | --- | --- | --- |
| OpenAI | `openai` | `OPENAI_API_KEY` | `OPENAI_BASE_URL` (default `https://api.openai.com/v1`) | `gpt-4o-mini` |
| OpenAI-compatible (OpenRouter, Ollama, Groq, Together, LM Studio) | `openai` | `OPENAI_API_KEY` (optional for local keyless endpoints) | `OPENAI_BASE_URL` (e.g. `https://openrouter.ai/api/v1` or `http://localhost:11434/v1`) | `qwen2.5:14b` or `anthropic/claude-3.5-sonnet` |
| Anthropic | `anthropic` | `ANTHROPIC_API_KEY` | `ANTHROPIC_BASE_URL` (default `https://api.anthropic.com/v1`) | `claude-sonnet-4-20250514` |
| Google Gemini | `gemini` | `GEMINI_API_KEY` or `GOOGLE_GENERATIVE_AI_API_KEY` | `GEMINI_BASE_URL` (default `https://generativelanguage.googleapis.com/v1beta`) | `gemini-2.5-flash` |
| Vercel AI Gateway | `gateway` | `AI_GATEWAY_API_KEY` | — | `openai/gpt-4o-mini` |

### Optional live starter

Only after approval, set server environment variables in the local development process. Use `CHARTPATCH_STARTER_LIVE=1`, `CHARTPATCH_STARTER_MODEL`, one provider's credentials (plus optional `CHARTPATCH_STARTER_PROVIDER`), and a separate random `CHARTPATCH_STARTER_TOKEN`. Restart `pnpm dev` on localhost. Enter **only the starter token** in the page. A click can now incur charges. The orders stay synthetic and model decisions can vary. Never put provider keys in browser code or public environment variables.

## Benchmark

```sh
pnpm benchmark
pnpm --filter @chartpatch/ai-sdk exec vitest run test/providers.test.ts test/benchmark.test.ts test/starter.test.ts
```

The default command runs offline with no keys across 18 synthetic cases (6 ordinary requests spanning `bar`, stacked `bar`, `line`, `donut`, `scatter`, and `kpi`; 11 semantic and structural traps enforced by `validateChart`, including `area` and grouped `bar` repairs; and 1 honest limitation `wrong-metric` case). Read `.release/benchmark/offline.md` and `.release/benchmark/offline.json`. The JSON includes synthetic datasets, expected mappings, prompts, proposals, outcomes and denominators. The script prescribes the initial proposals and repairs. Its scores describe those paths only.

[Cases](benchmark/cases.ts) define the answers before execution. [Both arms](benchmark/compare.ts) receive identical first prompts, field metadata, tool descriptions, input envelopes, row-free output handling, renderer contract and a one-repair budget. Both require explicit specs. The baseline checks structure with `ChartToolInputSchema` and resolves the outer dataset ID. Chartpatch also checks the proposal against the data. A refusal can change the next prompt.

| Measure | Definition |
| --- | --- |
| Wrong / valid | Final chart proposals that miss / match the required type and field mapping, divided by requests. Scored at handoff to the renderer. This does not test pixels, prose or upstream query correctness. |
| Refusal | Requests ending without a chart, including a safe table for duplicate categories. A refusal never counts as a valid chart. |
| Repair | Initially invalid proposals ending in a valid chart, divided by initially invalid proposals. A wrong metric accepted on the first try is an unrepaired error. No denominator yields `n/a`. |
| Leak | Requests with a planted cell in any SDK prompt or reconstructed next turn. A detected outbound canary blocks the call. The offline positive control deliberately omits tools on replay and must expose every planted cell. This detects literal sample values only. |

**Live scores are pending keys and approval.** After approval, set `CHARTPATCH_BENCHMARK_APPROVED=1`, a provider API key, and `CHARTPATCH_BENCHMARK_MODEL` (or pass `--provider` and `--model`):

```sh
# OpenAI
CHARTPATCH_BENCHMARK_APPROVED=1 OPENAI_API_KEY=... pnpm benchmark -- --live --provider openai --model gpt-4o-mini

# Anthropic
CHARTPATCH_BENCHMARK_APPROVED=1 ANTHROPIC_API_KEY=... pnpm benchmark -- --live --provider anthropic --model claude-sonnet-4-20250514

# Google Gemini
CHARTPATCH_BENCHMARK_APPROVED=1 GEMINI_API_KEY=... pnpm benchmark -- --live --provider gemini --model gemini-2.5-flash

# OpenAI-compatible (e.g., OpenRouter or local Ollama)
CHARTPATCH_BENCHMARK_APPROVED=1 OPENAI_BASE_URL=http://localhost:11434/v1 pnpm benchmark -- --live --provider openai --model qwen2.5:14b

# Vercel AI Gateway
CHARTPATCH_BENCHMARK_APPROVED=1 AI_GATEWAY_API_KEY=... pnpm benchmark -- --live --provider gateway --model openai/gpt-4o-mini
```

Keep the same checkout and settings across runs. Each model can incur up to 72 generation calls for 18 cases with two arms and one repair. A transport failure stops the run. Inspect `.release/benchmark/live-*.json` and `.md` before sharing. Use `combineReports(reports)` in [compare.ts](benchmark/compare.ts) to render a side-by-side Markdown comparison matrix across multiple model reports. Reruns for the same ID replace that model’s reports. Live responses can vary even with pinned versions.
