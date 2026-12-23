# @chartpatch/assistant-ui

Folds Chartpatch `ConversationEvent`s into an in-memory chat model and exposes it as an assistant-ui external-store runtime. Also: an HTTP/SSE `ChatTransport`, a deterministic `createScriptedTransport` for fixtures, and a chart tool-part helper. SPEC.md §14.3–§14.5, §15.3, §19.4.

## Commands

```bash
pnpm --filter @chartpatch/assistant-ui test       # vitest + jsdom
pnpm --filter @chartpatch/assistant-ui typecheck
pnpm --filter @chartpatch/assistant-ui build
```

## Layout

- `event-adapter.ts`: pure reducer. Validates every event with `ConversationEventSchema`.
- `convert-message.ts`: the only module that builds assistant-ui message shapes.
- `sse.ts`, `transport.ts`, `scripted-transport.ts`: transports.
- `use-chartpatch-runtime.ts`, `chart-tool-ui.tsx`: React wiring.

## Rules

- Reuse `@chartpatch/agent` schemas and `@chartpatch/core` error codes; never redefine an event or result.
- Exactly one terminal state per request. Ignore events after it, out-of-order or duplicate sequences, and unknown types. A stream that ends without a terminal event is `STREAM_INTERRUPTED`, never complete.
- Never retry a POST. Stop aborts and calls `transport.stop`; a new submit stops the running request first.
- Text is plain. Never produce HTML; renderers escape it.
- No registry or UI components here: the consumer renders chart parts through a render prop.
- History stays in memory. Never write transcripts to browser storage.
- `@assistant-ui/react` is an optional peer, pinned exactly as a dev dependency. Check the installed types before using an API; avoid ones marked deprecated (for example `makeAssistantToolUI`; use `MessagePrimitive.Parts` `tools.by_name`).
