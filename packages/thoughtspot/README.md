# @chartpatch/thoughtspot

Server-side ThoughtSpot® REST API v2 adapter for Chartpatch. It fetches governed results with raw `fetch`, validates them with hand-written schemas, and normalizes them to a validated `ChartDataset`. It also streams Spotter conversations as Chartpatch conversation events and resolves generated answers through the CSV export.

> **Status: fixture-only, live validation pending.** Everything here is docs-verified, not tenant-verified. It is tested against synthetic payloads written from the public documentation. No ThoughtSpot tenant has been tested.

Chartpatch is independently maintained. It is not affiliated with or endorsed by ThoughtSpot, Inc. It does not use, copy, or derive from any ThoughtSpot SDK or OpenAPI artifact.

## Entry points

| Import | Contents |
| --- | --- |
| `@chartpatch/thoughtspot` | Types only: `ThoughtSpotResource`, `AuthContext`, `ThoughtSpotCapabilities`, `FieldMap`, filter and option types. Safe for browser code. |
| `@chartpatch/thoughtspot/server` | `createThoughtSpotAdapter`, `createTransport`, the conversation functions, `parseCsvDataset`, `neutralizeSpreadsheetFormula`, errors, schemas. **Server only.** Under the `browser` export condition it resolves to a module that throws at import. |

## Usage

```ts
import { createThoughtSpotAdapter } from "@chartpatch/thoughtspot/server";

const adapter = createThoughtSpotAdapter({
  host: process.env.THOUGHTSPOT_HOST!, // https:// origin from server config
  getToken: (ctx) => mintTokenFor(ctx), // your trusted-auth recipe; returns { token, expiresAt }
});

const { dataset } = await adapter.fetchResource(
  { subjectId, tenantKey, authorizationScopeKey }, // derived on the server, never from the browser
  { kind: "saved-answer", answerId },
  { fieldMap, signal, allowedFilters, filters },
);
```

## Behavior

- **Transport.** Requests go only to `${host}/api/rest/2.0/…` through fixed route templates. Redirects are refused. Every request sends `Authorization: Bearer`, `Accept`, and `User-Agent: chartpatch/0.1.0-preview.1 (+https://github.com/christenjacquottet/chartpatch)`.
- **Limits.** 30 s per data operation (retries included), 5 MiB per response and across all pages of one result, 5,000 rows, 100 fields.
- **Auth.** Tokens are cached per tenant, subject, and authorization scope. A 401 re-mints the token once under the same identity and retries once, for read-only routes only. A 403 is `ACCESS_DENIED` and is never retried or escalated.
- **Retries.** Only read-only routes (data and report export) retry, at most twice, on 429 and transient 5xx. `Retry-After` is honored when it fits the remaining budget; jitter is bounded.
- **Errors.** `ThoughtSpotError` (a `ChartpatchError`) with the stable codes from `@chartpatch/core`. Messages never contain tokens, bodies, URLs, ids, or row values. `diagnostics` (server-side only, left out of `toJSON`) holds the endpoint category, status, and an allowlisted upstream code.
- **Pagination.** `record_offset` and `record_size` are always sent (default page 1,000; never `-1`). Paging stops at the end of data, the row limit, a repeated page, or an offset mismatch. Only a verified end with a matching `available_data_row_count` is `complete`.
- **Liveboards.** Exactly the requested visualization is selected. A missing one is `RESOURCE_NOT_FOUND`. Visualizations are never merged.
- **Normalization.** A trusted `FieldMap` assigns ids, types, roles, units, and currencies by upstream column name. Unmapped columns get positional ids (`c0`, `c1`, …) and conservative types: strings stay strings. Epoch-second and Custom Calendar `{v:{s,e}}` date cells are converted explicitly.
- **Filters.** Allowlisted `{fieldId, op: "in" | "between", values}` filters compile only to `runtime_filter` (`IN`, `BW_INC`). Values are never concatenated into a search expression.

## Conversations (Spotter, V1 stream protocol)

```ts
const { conversationId } = await adapter.startConversation(ctx, { dataSourceIds: [modelId] });
const stream = await adapter.streamConversation(ctx, conversationId, question, {
  requestId,
  messageId,
  signal,
});
for await (const item of stream) {
  if (item.kind === "event") send(item.event); // status, text-delta, and one terminal event
  if (item.kind === "answer-ref") {
    // Check that the ref belongs to this subject's conversation, then:
    const { dataset, preferTable } = await adapter.resolveGeneratedAnswer(ctx, item.ref, { fieldMap });
  }
}
```

- `startConversation` posts a `DATA_SOURCE` context with `enable_save_chat: false` unless the application opts in. `streamConversation` posts to `send/stream`; `stopGeneration` posts to `stop-response` (204 means "stop requested"). None of them is ever retried. A 409 is a `SessionBusyError`.
- Errors before the stream starts reject the promise. After that, the iterable never throws and ends with exactly one `complete`, `error`, or `cancelled` event.
- The SSE parser is incremental and standards-based: arbitrary chunk boundaries, split UTF-8, CRLF, comments, multi-line data, and a trailing event. Each `data:` payload may be a JSON array or a single object. Several `data:` lines without a blank line between them are parsed line by line.
- `text-chunk` items with the same id are appended, never deduplicated by id. Output marked `metadata.type: "thinking"` and answers with `metadata.is_hidden` are never visible. Answers before `FINAL_RESPONSE_NOTIFICATION` are not final.
- A final answer becomes an `answer-ref` (session id, `gen_no`, title, `sage_query` as display text), deduplicated by session and generation, in arrival order. An answer without `gen_no` or `session_id` becomes `answer-unresolvable`; nothing is guessed.
- `agent-interrupt` (as a code or a `*-interrupt` type) ends as `cancelled`. `approval_required` ends as `CAPABILITY_UNAVAILABLE` and is never approved. An `error` event ends as a typed error. Unknown event kinds are ignored and counted in `stream.diagnostics`.
- Timeouts: 60 s idle, 180 s total, both configurable.

**Terminal rule (inferred, not documented).** V1 has no end event. A clean end of stream after `FINAL_RESPONSE_NOTIFICATION` with no `error` is `complete`; an end of stream without it, or a disconnect, is `STREAM_INTERRUPTED`. Tests pin this rule; captured fixtures must confirm it.

## Generated answers

A Spotter answer is temporary: it has no saved-Answer id, so it is never sent to `answer/data`. It resolves through `POST /report/answer` with `session_identifier`, `generation_number`, `file_format: "CSV"`, and `Accept: application/octet-stream`. The CSV is parsed with papaparse (BOM, CRLF, quoted commas, quotes, and newlines). Duplicate and empty headers get stable ids and keep their labels. Mapped columns must parse strictly; locale-formatted values such as `1.234,56` stay strings with an `unparsed-values` warning, and `preferTable` is set. The export does not establish completeness, so status is `unknown` (or `partial` at the row limit). `neutralizeSpreadsheetFormula` prefixes `=`, `+`, `-`, `@`, tab, and CR for user-facing CSV downloads only, never for analysis.

## Unverified shapes

These are written from SPEC.md §13.4 field names or inferred, and must be checked against a tenant before the live gate:

- The `answer/data` and `liveboard/data` response JSON (`contents[]`, `column_names`, `data_rows`, `returned_data_row_count`, `available_data_row_count`, `sampling_ratio`, `record_offset`, `record_size`, `visualization_id`, `visualization_name`). The prose docs do not document it.
- Date values in `runtime_filter` (sent as epoch seconds at 00:00 UTC).
- Error bodies: the documented examples have no documented HTTP status.
- The V1 terminal rule above, the stream's response `Content-Type`, and the `Accept: application/json` header on `send/stream` (copied from the docs' curl example).
- The docs' example stream has its answer *before* `FINAL_RESPONSE_NOTIFICATION` and without `gen_no`. Under the rules above it yields no chart. Captured streams must show whether final answers follow the notification and carry `gen_no`.
- The CSV delimiter (`,`) and value formatting of `report/answer` exports, including `regional_settings` effects.
- `GET /system` is used only as a reachability check. Its release field is not documented, so `tenantRelease` comes from `declaredCapabilities`.

## License

MIT. ThoughtSpot is a trademark of ThoughtSpot, Inc.
