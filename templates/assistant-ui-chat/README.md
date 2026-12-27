# Chartpatch + assistant-ui Analytics Chat

A standalone Next.js 16 + React 19 + `assistant-ui` + `@chartpatch/assistant-ui` conversational analytics template demonstrating zero-row model boundaries, local presentation edits, and validated streaming charts:

- **Offline scripted default (zero API keys):** Runs immediately with `createScriptedTransport` and a clear `Scripted demo · sample data` badge.
- **Zero-round-trip presentation edits:** Follow-ups like `"Show it as bars"` run locally through `resolvePresentationEdit` + `applyChartEdit` without touching the network or changing rows.
- **Governed data-scope turns:** Filter requests like `"Only the West region"` always run as a new backend turn with an authorized, owner-scoped opaque `datasetId`.
- **Zero-row model feedback:** Every chart result is summarized for model history with `summarizeChartToolResult(result)` so row cells stay on the server/UI boundary.

## 1. Run in 5 minutes (zero API keys)

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) and try the starter prompts in order:

1. **Show monthly revenue for the last 12 months** — streams status, narrative, inline chart, exact-value table toggle, and the row-free `summarizeChartToolResult` inspector.
2. **Show it as bars** — switches the chart in place with **0 server requests**.
3. **Only the West region** — runs a new governed query turn for the filtered slice.
4. **Show average order value by account as a donut** — demonstrates explicit semantic refusal (`CHART_INVALID` / `donut-not-additive`).

## 2. Connect the server endpoint (`/api/chat`)

Copy `.env.example` to `.env.local` and switch to live transport mode:

```bash
cp .env.example .env.local
```

```env
NEXT_PUBLIC_CHARTPATCH_CHAT_MODE=live
NEXT_PUBLIC_CHARTPATCH_CHAT_URL=/api/chat
```

`src/app/api/chat/route.ts`, `src/app/api/chat/[...path]/route.ts`, and `src/lib/chat-server.ts` provide a pluggable `server-only` SSE/JSON endpoint wired for `createHttpTransport({ baseUrl: "/api/chat" })`. Replace `resolveSessionUser()` with Clerk, NextAuth, or Supabase session auth and swap the synthetic dataset helpers with your parameterized SQL or warehouse queries.

## 3. Replay-safety checklist

Before deploying a live LLM or warehouse backend:

- [ ] **Authenticate server-side:** Derive user/tenant identity from a verified session cookie or server auth provider — never from the request body.
- [ ] **Use opaque `datasetId` handles:** Store fetched rows server-side keyed by `(owner, datasetId)` and reject cross-user lookups with `RESOURCE_NOT_FOUND`.
- [ ] **Strip rows on every turn:** Pass only `summarizeChartToolResult(result)` into model conversation history, including on retries and reloads.
- [ ] **Render plain text only:** Keep narrative deltas as React text nodes (never `dangerouslySetInnerHTML` or raw HTML).
- [ ] **Cap repair retries:** Stop after 1 structured repair attempt on `CHART_INVALID` and fall back to an authorized exact-value table.

## 4. Run the contract test suite

```bash
pnpm test
```

`test/chat-contract.test.ts` validates every scripted turn against `ConversationEventSchema`, `ChartToolResultSchema`, `validateDataset`, and `validateChart`, verifies local vs governed routing, checks `donut-not-additive` refusal, and asserts zero planted canary row cells leak into `summarizeChartToolResult(result)`.

## 5. Copy-and-own shadcn registry blocks

`components.json` is configured with the `@chartpatch` registry namespace (`https://chartpatch.dev/r/{name}.json`). Copy full block source into your app at any time:

```bash
npx shadcn@4.23.0 add @chartpatch/analytics-chat @chartpatch/answer-card
```

Learn more at [https://chartpatch.dev](https://chartpatch.dev).
