---
title: ThoughtSpot adapter (experimental)
description: An optional, experimental server-side adapter for ThoughtSpot data. Not part of the v0.1 packages.
---

# ThoughtSpot® adapter (experimental)

> **Optional and experimental; planned for v0.2. Status: fixture-only, live validation pending.** Chartpatch v0.1 does not need this adapter: every block renders any validated ChartDataset. `@chartpatch/thoughtspot` lives in the repository and is not published with v0.1. It is built and tested against synthetic payloads written from the public REST API v2 documentation, and no ThoughtSpot tenant has been tested yet. See the [compatibility notes](https://github.com/christenjacquottet/chartpatch/blob/main/docs/compatibility.md).

ThoughtSpot, the ThoughtSpot logo, Spotter, and other ThoughtSpot marks are trademarks or registered trademarks of ThoughtSpot, Inc. in the United States and other countries. Chartpatch is not affiliated with or endorsed by ThoughtSpot, Inc.

## How it works

1. Your server holds the ThoughtSpot host and a token provider. Neither ever reaches the browser.
2. The browser asks your gateway for an application-owned resource key, for example `revenue-by-region`.
3. The gateway authorizes the user, resolves the key to a saved Answer, a Liveboard visualization, or a generated answer, and calls the REST API with raw `fetch` and a descriptive `User-Agent`.
4. The adapter validates the raw response, normalizes it to a ChartDataset (keeping row limits, sampling, and completeness), and returns suggestions.
5. Blocks render the dataset natively. There is no iframe and no embedded ThoughtSpot UI.

## Three resource types

| Resource | Route | Notes |
| --- | --- | --- |
| Saved Answer | `POST /api/rest/2.0/metadata/answer/data` | Paged with an explicit `record_size` (the default is 10) |
| Liveboard visualization | `POST /api/rest/2.0/metadata/liveboard/data` | Exactly the requested visualization is selected |
| Generated (Spotter) answer | `POST /api/rest/2.0/report/answer` with `session_identifier`, `generation_number`, `file_format: "CSV"` | Never sent to the saved-Answer route |

## Authentication boundary

- Supply `getToken(authContext)`. It re-mints short-lived tokens (300 s by default; there is no refresh token).
- The trusted-auth secret is equivalent to an admin login for token requests. Keep it server-side only.
- Never accept a ThoughtSpot username, tenant, or host from the browser.
- A 401 is retried once under the same identity. A 403 is never escalated.
- The ABAC token endpoint (`/auth/token/custom` with `variable_values`) **persists attributes on the user object**, which is an upstream side effect.

## Embedded UI versus Chartpatch rendering

| Area | Embedded ThoughtSpot UI | Chartpatch |
| --- | --- | --- |
| Rendering | ThoughtSpot renders in an iframe | Your React components render validated data |
| Look and layout | ThoughtSpot styling options | Your design system, editable source |
| Auth | Browser-side SDK session | Server-side token provider and gateway |
| Your responsibility | Embedding and configuration | Gateway, authorization, mapping, and UI |

## Server setup

Set `CHARTPATCH_MODE=thoughtspot`, `THOUGHTSPOT_HOST`, `CHARTPATCH_LIVE_CONFIG` (registered resources, field maps, and the tenant/scope policy), and one token method. Then wire your own sign-in into `resolveLiveIdentity` (`apps/web/server/live-identity.ts`). Live mode has no demo personas and no default user, so every data request gets `401 AUTH_REQUIRED` until that hook authenticates it. The full guide is `docs/thoughtspot-integration.md` in the repository. `pnpm test:live` reports the live gates as blocked until credentials exist.
