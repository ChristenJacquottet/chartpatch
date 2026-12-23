# @chartpatch/thoughtspot

## 0.1.0-preview.1

### Minor Changes

- 601eb8c: Add `@chartpatch/thoughtspot`, a server-side ThoughtSpot REST API v2 adapter. The root entry exports shared types only. `@chartpatch/thoughtspot/server` adds `createThoughtSpotAdapter` and `createTransport`: a fixed-route transport with per-identity token caching, a single 401 re-mint, bounded read-only retries, timeouts, cancellation, and byte limits. It also normalizes saved Answers and selected Liveboard visualizations to validated datasets, with explicit pagination and completeness, a trusted field map, and allowlisted runtime filters. Spotter conversations add `startConversation`, `streamConversation` (an incremental SSE parser and a V1 protocol mapper that emits Chartpatch conversation events and final answer references, with exactly one terminal event), and `stopGeneration`. Generated answers resolve through the CSV report export with `parseCsvDataset`, and `neutralizeSpreadsheetFormula` supports spreadsheet-safe downloads. The server entry throws when bundled for browsers. Tested against synthetic payloads only; live validation is pending.

### Patch Changes

- Updated dependencies [dd97dba]
- Updated dependencies [a9f4276]
  - @chartpatch/agent@0.1.0-preview.1
  - @chartpatch/core@0.1.0-preview.1
