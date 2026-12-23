# @chartpatch/assistant-ui

Connect a Chartpatch analytics backend to an [assistant-ui](https://www.assistant-ui.com) thread. The package folds Chartpatch conversation events (status, text, chart results, terminal states) into an in-memory chat model and exposes it as an assistant-ui external-store runtime. Chart results arrive as tool parts you render with your own Answer card.

```bash
pnpm add @chartpatch/assistant-ui @chartpatch/agent @chartpatch/core @assistant-ui/react
```

```tsx
"use client";
import { AssistantRuntimeProvider, MessagePrimitive } from "@assistant-ui/react";
import {
  chartToolComponents,
  createHttpTransport,
  useChartpatchRuntime,
} from "@chartpatch/assistant-ui";

const transport = createHttpTransport({ baseUrl: "/api/chartpatch" });
const tools = chartToolComponents((view) =>
  view.state === "output" ? <AnswerCard result={view.result} /> : <AnswerCard pendingLabel="Loading chart data" />,
);

export function Chat() {
  const chat = useChartpatchRuntime({ transport, mode: "live" });
  return (
    <AssistantRuntimeProvider runtime={chat.runtime}>
      {/* ThreadPrimitive / ComposerPrimitive UI; render assistant parts with: */}
      <MessagePrimitive.Parts components={{ tools }} />
    </AssistantRuntimeProvider>
  );
}
```

## What it does

- **Event reducer.** Each request gets one assistant message with a short status label, appended narrative text, and chart results keyed by stable `resultId` (a repeated `chart-ready` updates in place). Exactly one terminal state (complete, error, or cancelled) ends a request. Later events, out-of-order or duplicate sequences, and unknown types are ignored. A stream that ends without a terminal event is reported as `STREAM_INTERRUPTED`, not as a completed answer.
- **HTTP transport.** `POST /conversations` → `{ conversationId }`, `POST /conversations/:id/messages` `{ text, requestId }` → Server-Sent Events whose `data:` lines are JSON ConversationEvents, and `POST /conversations/:id/stop` `{ requestId }`. The SSE parser is incremental and handles UTF-8 and CRLF splits across chunks. POSTs are never retried automatically.
- **One active generation.** A new message while one is running stops the previous request first. Stop aborts the stream and calls `stop`; the answer is marked stopped. Retry resends the last question as a new request.
- **Presentation edits.** Pass `resolvePresentationEdit` to answer follow-ups like "show it as bars" with a validated `ChartEdit` on the latest chart. Rows stay the same and no request is sent.
- **Fixtures.** `createScriptedTransport({ turns })` replays deterministic events with small delays and honors abort. Label it as a scripted demo in your UI.
- **Memory only.** History is not written to browser storage. A refresh resets the chat.

Narrative text is plain text. Render it with React text nodes, never as HTML.

## License

MIT
