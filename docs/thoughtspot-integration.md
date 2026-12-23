# ThoughtSpot integration guide

**Status: fixture-only, live validation pending.** The adapter (`@chartpatch/thoughtspot`) and the reference gateway are tested against synthetic payloads written from the public REST API v2 documentation. No tenant has been tested. Gates A05–A09 are blocked until credentials are provided.

## Architecture

```
browser ──(resource key + allowlisted filters)──▶ /api/chartpatch/query
            gateway: resolve identity (server) → authorize resource for tenant + scope
            adapter (server only): token per subject → POST /api/rest/2.0/metadata/answer|liveboard/data
            validate upstream JSON → normalize with a trusted field map → ChartDataset
browser ◀──(validated dataset + suggestions, Cache-Control: private, no-store)──
```

- `@chartpatch/thoughtspot` exports types only. `@chartpatch/thoughtspot/server` is privileged; under the `browser` export condition it resolves to a module that throws on import. `pnpm check:secrets` scans the built client bundle for leaks.
- The browser never sends a host, URL, username, tenant, or raw expression. Filters are application-level (`region` here) and compile only to documented `runtime_filter` parameters for allowlisted columns.
- Authorization runs on every request. Holding a resource key is not authorization.

## Configure live mode

| Variable | Purpose |
| --- | --- |
| `CHARTPATCH_MODE=thoughtspot` | Enables live mode. Without it, the app stays in fixture mode and never calls ThoughtSpot |
| `THOUGHTSPOT_HOST` | `https://<tenant>`, the only allowed upstream host |
| `CHARTPATCH_LIVE_CONFIG` | Path to a JSON file like `apps/web/server/live-config.example.json`: subject → username map, registered resources, field maps, tenant/scope policy |
| `THOUGHTSPOT_TRUSTED_AUTH_SECRET` | Trusted-auth secret. It is equivalent to an admin login for token requests, so keep it server-side only |
| `THOUGHTSPOT_DEV_TOKEN` | Local-only static token; refused when `NODE_ENV=production` |
| `CHARTPATCH_SESSION_SECRET` | ≥ 32 characters; signs the fixture-mode demo persona cookie. Not used to authenticate anyone in live mode |

Token facts that shape the recipe:
- Tokens last 300 s by default and there is no refresh token, so the provider re-mints them.
- A 401 is retried once under the same identity, and only for reads. A 403 is never escalated.
- `/auth/token/object` grants read-only access to one object, which is the least-privilege option for reads. Its coverage of export and Spotter routes is unverified.
- The ABAC recipe (`/auth/token/custom` with `variable_values`) **persists attributes on the user object**. Keep `auto_create` off.

## Wire your own sign-in (required for live mode)

Live mode has no built-in users. The three demo personas, and the default persona that lets the public demo work without signing in, exist **in fixture mode only**. With `CHARTPATCH_MODE=thoughtspot`, only `resolveLiveIdentity` in `apps/web/server/live-identity.ts` can authenticate a request. The shipped implementation returns `null`, so a fresh live deployment refuses every data request until you replace it.

```ts
// apps/web/server/live-identity.ts
export const resolveLiveIdentity: LiveIdentityResolver = async (request) => {
  const session = await getSession(request);              // your auth library, server-side
  if (!session?.user) return null;                         // → 401 AUTH_REQUIRED
  const account = await accounts.lookup(session.user.id); // your user directory
  return {
    subjectId: account.chartpatchSubject,       // a key of `subjects` in CHARTPATCH_LIVE_CONFIG
    tenantKey: account.tenant,
    authorizationScopeKey: account.analyticsScope,
  };
};
```

- Derive all three values from your server-side session. Never read them from the request body, query string, or a header the browser controls.
- `subjectId` selects the ThoughtSpot user that tokens are minted for (`subjects` in the live config). A subject with no mapping cannot get a token.
- When the hook returns `null` or an incomplete context, `/api/chartpatch/query` and the conversation routes answer `401 AUTH_REQUIRED` before minting a token or calling ThoughtSpot. `/api/chartpatch/capabilities` returns safe flags only, and `/api/health` stays public. Persona cookies are ignored, and `/api/chartpatch/session` returns 404.
- `apps/web/test/live-auth.test.ts` checks this at the route boundary, using no cookie, a forged cookie, and a correctly signed persona cookie.

## Saved Answers versus generated answers

A saved Answer or a Liveboard visualization is fetched by ID through the data routes, with explicit paging (`record_size` is always sent; the upstream default is 10).

A Spotter-generated answer is temporary. It is resolved through `POST /api/rest/2.0/report/answer` with the `session_id` and `gen_no` from the answer event, exported as CSV, and never sent to the saved-Answer route. That needs an extra request after the answer streams; the UI shows "Loading chart data" in the meantime.

## Conversations (Spotter)

```
browser ──POST /api/chartpatch/conversations {model}──▶ authorize model for tenant + scope
                                                        → /ai/agent/conversation/create (DATA_SOURCE, enable_save_chat: false)
        ◀── {conversationId}  (opaque application id; the upstream id stays on the server)
browser ──POST …/conversations/{id}/messages {text, requestId}──▶ ownership check (subject + tenant)
        ◀── SSE: status · text-delta · chart-ready | mapping-required · exactly one complete | error | cancelled
browser ──POST …/conversations/{id}/stop {requestId}──▶ local abort; upstream stop-response only if stopSupported
```

- Configure `models` in `CHARTPATCH_LIVE_CONFIG` (see the example file): 1–10 trusted data source ids, an optional field map applied to generated-answer CSV headers, and the tenants and scopes allowed to use it.
- Every conversation route first requires an identity from `resolveLiveIdentity`. Without one it returns 401 `AUTH_REQUIRED` before any adapter call (see "Wire your own sign-in").
- A conversation id held by another subject or tenant returns 404, the same as a missing one. One generation runs per conversation; a second send returns 409.
- Each answer reference is bound to the conversation before `report/answer` resolves it to CSV, then validated and turned into a `ChartToolResult`. Ambiguous columns produce `mapping-required` instead of a guessed chart.
- Set `stopSupported: true` only after the tenant reports 26.6.0.cl or later. Otherwise Stop aborts locally and the gateway reports `upstream: "not-supported"`.
- Without `CHARTPATCH_MODE=thoughtspot`, the same routes replay the scripted demo and never call upstream.

## Verify

```bash
pnpm test:live      # BLOCKED (exit 2) without credentials; never reported as a pass
```

Upstream shapes still to confirm against a tenant are listed in `packages/thoughtspot/README.md`.
