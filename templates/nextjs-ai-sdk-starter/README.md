# Chartpatch Next.js + Vercel AI SDK Starter

A standalone, copy-and-run Next.js App Router template demonstrating Chartpatch's row-free two-tool architecture with the Vercel AI SDK (`ai@7`):

- **Two-tool boundary:** `query` returns only an opaque, user-scoped `datasetId` plus field metadata; `chart` resolves rows server-side and strips them from model history via `toModelOutput`.
- **Replay-leak protection:** Every turn passes `{ tools }` to `convertToModelMessages(uiMessages, { tools })` and guards every model call inside `wrapLanguageModel` with a canary check.
- **1-repair cap + exact table fallback:** Invalid proposals (such as a donut of averages) get one structured repair attempt before falling back to an authorized exact-value HTML table.
- **Zero-key scripted default + multi-provider ready:** Runs offline immediately, or switches cleanly to OpenAI, OpenRouter, Ollama, Anthropic, Gemini, or Vercel AI Gateway with zero extra provider SDK packages.

## 1. Run in 60 seconds (zero API keys)

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) and click **Try a donut of averages**. Inspect the side-by-side **What the model saw** vs **What the UI got** panel, then try **Repeat the mistake** and **Ask for bars** (or reload the page to verify session persistence).

## 2. Switch to a live model provider

Copy `.env.example` to `.env.local`, set `CHARTPATCH_PROVIDER`, the matching key, and a local `CHARTPATCH_STARTER_TOKEN` (entered in the UI to prevent accidental API spend):

```bash
cp .env.example .env.local
```

| Provider | Env variables | Default model |
| --- | --- | --- |
| Scripted (default) | None required | `scripted-offline` |
| OpenAI | `CHARTPATCH_PROVIDER=openai`, `OPENAI_API_KEY` | `gpt-4.1-mini` |
| OpenRouter / Ollama | `CHARTPATCH_PROVIDER=openai`, `OPENAI_BASE_URL`, optional `OPENAI_API_KEY` | set `CHARTPATCH_MODEL` |
| Anthropic | `CHARTPATCH_PROVIDER=anthropic`, `ANTHROPIC_API_KEY` | `claude-sonnet-4-20250514` |
| Google Gemini | `CHARTPATCH_PROVIDER=gemini`, `GEMINI_API_KEY` | `gemini-2.5-flash` |
| Vercel AI Gateway | `CHARTPATCH_PROVIDER=gateway`, `AI_GATEWAY_API_KEY` | `openai/gpt-4.1-mini` |

Example for local Ollama (no API key needed):

```env
CHARTPATCH_PROVIDER=openai
OPENAI_BASE_URL=http://localhost:11434/v1
CHARTPATCH_MODEL=qwen2.5:14b
CHARTPATCH_STARTER_TOKEN=local-dev-passphrase
```

## 3. Swap in your real auth and database query

1. **Authentication (`src/app/api/chat/route.ts`):** Replace the local dev placeholder inside `resolveUser(request)` with Clerk, NextAuth, or Supabase session resolution. Never read a user or tenant ID from the request body.
2. **Data query (`src/lib/starter.ts`):** Replace `queryOrders()` with a parameterized SQL, ORM, or warehouse query scoped by the verified user identity, and validate the returned dataset with `parseDataset(...)`.
3. **Session store (`src/app/api/chat/route.ts`):** Replace the process-local `Map` with Redis or Postgres keyed by your opaque session cookie + verified owner key before deploying to production.

## 4. Swap in copy-and-own shadcn chart blocks

This starter renders charts with `ChartRenderer` from `@chartpatch/react/renderer` so it works with zero boilerplate. When you want full ownership of card chrome, tooltips, legend layout, and table controls, install the Chartpatch shadcn block:

```bash
npx shadcn@4.23.0 add https://chartpatch.dev/r/answer-card.json
```

Then replace `<ChartRenderer ... />` in `src/components/starter-chat.tsx` with `<AnswerCard result={turn.result} narrative={turn.narrative} />`.

## 5. Run the replay-leak verification suite

```bash
pnpm test
```

`test/replay-leak.test.ts` proves:

1. A donut of averages is refused (`donut-not-additive`) and repaired to vertical bars in one step.
2. A second user cannot invoke the query, run turns on the thread, look up the dataset, or chart it.
3. Zero synthetic row cells reach the model across repair, JSON-serialized reload, retry, and follow-up turns.
4. **Positive control:** omitting `{ tools }` from `convertToModelMessages(thread.messages)` immediately exposes every planted row cell.
5. Repeated `CHART_INVALID` stops after 1 repair and returns an authorized fallback dataset separately from the error result.
