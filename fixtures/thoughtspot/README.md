# ThoughtSpot fixtures

**Every file here is SYNTHETIC**, except the files labeled "quoted from the public docs" below. Each file is hand-written from the public REST API v2 documentation ([notes](../../docs/research/thoughtspot-api-notes.md)). None was captured from a ThoughtSpot tenant, and none is evidence of how a tenant behaves. Synthetic GUIDs, names, and values are invented.

| Path | What it imitates | Basis |
| --- | --- | --- |
| `data/answer-*.json` | `POST /metadata/answer/data`, COMPACT format | Field names from SPEC.md §13.4. **The response JSON is not documented in the prose docs; unverified against a tenant.** |
| `data/liveboard-two-visualizations.json` | `POST /metadata/liveboard/data` with two visualizations | Same as above, plus `visualization_id` / `visualization_name` (unverified) |
| `data/answer-monthly-epoch-dates.json` | Date cells as epoch seconds | Documented date format (rest-apiv2-getstarted) |
| `data/answer-monthly-calendar-dates.json` | Custom Calendar `{"v":{"s":…,"e":…}}` date cells | Documented date format |
| `data/answer-unknown-shape.json` | A response shape Chartpatch does not support | Invented to test the failure path |
| `errors/send-session-expired.json` | `/send` error item | Quoted from the public docs example body |
| `errors/stop-conversation-not-found.json` | `stop-response` error body | Quoted from the public docs example body |
| `conversations/docs-example-stream.txt` | `send/stream` V1 events | **Quoted from the public docs example** (spotter-agent-streaming-apis), byte for byte, one event per line as shown there. Not captured. |
| `conversations/v1-two-answers.sse` | A full V1 stream: thinking, hidden and duplicate answers, two final answers, same-id text chunks, an unknown event kind, a comment, CRLF, multibyte UTF-8 | Synthetic, from the documented event types |
| `csv/generated-answer-*.csv` | `report/answer` CSV exports: BOM + CRLF, quoted quotes and newlines, duplicate and empty headers, locale-formatted numbers, a malformed row | Synthetic. The real delimiter and value formatting are unverified |

Pagination, row-limit, and byte-limit cases are generated inside the tests (`packages/thoughtspot/test/`), not stored here.

Replace or supplement these with sanitized captured payloads once a tenant is available, and label captured files as captured, with the tenant release (SPEC.md §13.4).
