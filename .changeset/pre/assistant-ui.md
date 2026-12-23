---
"@chartpatch/assistant-ui": minor
---

Add `@chartpatch/assistant-ui`, an adapter between Chartpatch conversation events and assistant-ui. It includes a pure event reducer with one terminal state per request, sequence ordering, and `STREAM_INTERRUPTED` for streams that end early; an HTTP transport with an incremental Server-Sent Events parser and Stop; a deterministic `createScriptedTransport` for fixtures; `useChartpatchRuntime`, which wires both into the external-store runtime with one active generation, Stop, Retry, and local presentation edits; and `chartToolComponents` for rendering chart tool parts.
