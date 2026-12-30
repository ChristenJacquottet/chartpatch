---
title: Privacy
description: Configurable 3-tier AI privacy dial, zero package telemetry, browser-only Studio, cookieless site analytics, and Cloud waitlist privacy.
---

# Privacy

Chartpatch exists to keep your data rows private. That applies both to the **3-tier privacy dial** built into `@chartpatch/agent` and `@chartpatch/ai-sdk`, and to how `chartpatch.dev` itself handles analytics and the `/cloud` early access waitlist.

## 3-tier AI privacy dial

When an LLM charts data through `chartTool` (`@chartpatch/ai-sdk`) or `summarizeChartToolResult` (`@chartpatch/agent`), your server controls exactly what crosses the model boundary with `privacyMode`. In every mode, the UI still receives the complete, validated `ChartDataset` directly from your server.

| Mode | Sent to model | Real PII / names | Exact numbers | Best for |
| --- | --- | --- | --- | --- |
| `strict-zero-row` *(default)* | Field schema, row count, completeness, warning codes | Never | Never | Formal zero-egress compliance floors |
| `pseudonymized-vault` | Bounded rows with `[[E01]]` tokens + relative metrics | Never (re-hydrated in app stream) | Hidden by default (`normalizeMagnitudes: true`) | Root-cause explanations ("why did Q4 drop?") without exposing customer names or exact dollars |
| `aggregated-only` | Bounded `aggregated` rows with PII columns stripped | Stripped (`strippedFields`) | Included (within `maxRows`) | Enterprise zero-data-retention (ZDR) or private-VPC model deployments |

### 1. `strict-zero-row` (default)

Zero rows and zero cell values leave your server. The model sees only structural field metadata (`id`, `type`, `role`, `nullable`, `unit`, `currency`, `percentScale`, `timeZone`, `timeGrain`, `aggregation`), `rowCount`, `grain`, `completeness`, allowlisted warning codes, and sanitized specs or suggestions. Omitting `privacyMode` always selects `strict-zero-row`.

### 2. `pseudonymized-vault`

When users ask *why* a metric moved, the model needs relational structure without learning real entity identities or raw financial figures. Create one ephemeral, server-side `PrivacyVault` per conversation with `createPrivacyVault()` (exported from both `@chartpatch/agent` and `@chartpatch/ai-sdk`):

- **Deterministic entity tokenization.** String dimensions and PII or entity identifier columns are replaced with session-scoped tokens (`[[E01]]`, `[[E02]]`, …). Customize with `tokenPrefix`, `sensitiveFields` (always tokenized), and `preserveFields`.
- **Relative magnitude normalization.** With `normalizeMagnitudes: true` (the default), numeric and decimal measures are replaced with relative metrics: `index` (column mean absolute magnitude = 100), `rank` (1-based descending), `sharePct` (when additive, non-negative, and complete), and `deltaPct` (period-over-period change for temporal series).
- **Streaming re-hydration and prompt sanitization.** Pipe streamed model text through `vault.createRehydrationStream()` (or call `vault.rehydrateText(text)`) so `[[E01]]` becomes the real entity name seamlessly across arbitrary chunk boundaries before reaching the user. Unknown or hallucinated tokens such as `[[E99]]` fail closed via `onUnknownToken` (`"placeholder"` -> `"[redacted entity]"` by default, or `"strip"` / `"keep"`). On follow-up turns, run `vault.sanitizeUserPrompt(text)` so entity names typed by the user are tokenized before calling the model.
- **Custom stream pipelines.** `@chartpatch/agent` also exports the lower-level `createTokenRehydrationStream` and `createTokenRehydrator` state machine directly when building outside `PrivacyVault`.

```ts
import { chartSystemPrompt } from "@chartpatch/agent";
import { chartTool, createPrivacyVault } from "@chartpatch/ai-sdk";
import { convertToModelMessages, streamText } from "ai";

// Keep one ephemeral vault per server conversation/session.
const vault = createPrivacyVault({
  maxRows: 50,
  normalizeMagnitudes: true,
  onUnknownToken: "placeholder",
});

const tools = {
  chart: chartTool({
    resolveDataset: (id) => lookupForUser(user, id),
    privacyMode: "pseudonymized-vault",
    vault,
  }),
};

// Sanitize follow-up user text so known entities become tokens before reaching the model.
const safeMessages = uiMessages.map((msg) =>
  msg.role === "user"
    ? {
        ...msg,
        parts: msg.parts.map((p) =>
          p.type === "text" ? { ...p, text: vault.sanitizeUserPrompt(p.text) } : p,
        ),
      }
    : msg,
);

const result = streamText({
  model,
  system: chartSystemPrompt({
    toolName: "chart",
    privacyMode: "pseudonymized-vault",
  }),
  tools,
  messages: await convertToModelMessages(safeMessages, { tools }),
});

// Stream re-hydrated prose back to the client while keeping real names off the model.
const rehydratedTextStream = result.textStream.pipeThrough(
  vault.createRehydrationStream(),
);
```

> **Security boundary note:** Token maps live strictly inside private server closure memory (`JSON.stringify(vault)` never exposes mappings). Pseudonymization and magnitude normalization provide **defense-in-depth PII and commercial secret minimization**, not formal differential privacy against quasi-identifier triangulation. Keep `privacyMode: "strict-zero-row"` whenever formal zero-egress isolation is required.

### 3. `aggregated-only`

Explicit opt-in for enterprise ZDR or private-VPC models that may inspect pre-aggregated summary tables:

- **Blocks raw-grain datasets by default.** If `dataset.grain === "raw"`, row inclusion is refused (`rowsIncluded: false`, `refusalReason: "raw-grain-blocked"`) unless you explicitly pass `allowRawGrain: true`.
- **Strips PII and identifier columns.** Direct PII fields (`email`, `phone`, `ssn`, `dob`, `address`, etc.), entity identifier columns (`customer`, `account`, `name`, `user`, `client`, etc.), and any `sensitiveFields` you declare are dropped before rows reach the model (`strippedFields`), while aggregate measures (such as `customer_count` or `account_revenue`) remain. Residual inline email/SSN patterns in retained strings are redacted as defense-in-depth.
- **Row-capped.** Enforces `maxRows` (default `50`) on both live tool turns and conversation replay.

See [AI chat](/docs/ai-chat) for multi-turn replay protection and SDK-agnostic integration patterns.

## Packages and copied blocks: 0% telemetry

- Every `@chartpatch/*` npm package (`@chartpatch/core`, `@chartpatch/react`, `@chartpatch/agent`, `@chartpatch/ai-sdk`, `@chartpatch/assistant-ui`, `@chartpatch/mcp`, and workspace preview packages) contains **zero telemetry** and makes **zero analytics or phone-home requests**.
- Every component copied into your app via `npx shadcn add` is plain source code you own, with **zero analytics** inside.

## Browser-only Studio (`/playground`)

- CSV, TSV, and JSON files you paste or drop into [Studio](/playground) stay **100% in your browser**. They are never uploaded, logged, or sent to any analytics or server endpoint.
- Any `#s=` shareable link hash or `?spec=` query string is stripped before a pageview is ever recorded.

## Website & Cloud waitlist privacy

We are not here to mega-track anyone. `chartpatch.dev` collects only lightweight aggregate usage signal and the contact details you explicitly submit on the Cloud waitlist.

### Website (`chartpatch.dev`) cookieless analytics

The documentation and demo site (`apps/web`) sends strictly cookieless, memory-only events directly to PostHog's Capture API using a tiny, zero-dependency client:

- **No cookies** (`document.cookie` is never read or written; fallback `fetch` uses `credentials: "omit"`).
- **No `localStorage` or `sessionStorage`**: each page load gets a random ephemeral `distinct_id` in memory only, discarded on reload or tab close.
- **No person profiles**: every event sets `$process_person_profile: false`.
- **No third-party JS SDK or script tags**, **no session replay**, and **no autocapture**.
- **Do Not Track & Global Privacy Control honored**: when `navigator.doNotTrack === "1"` or `navigator.globalPrivacyControl === true`, zero requests are emitted.
- **Query and referrer scrubbing**: hashes and every query parameter except standard campaign tags (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `ref`) are stripped; `document.referrer` is reduced to its external hostname only.
- **Off in dev, CI, and tests**: when `NEXT_PUBLIC_POSTHOG_KEY` is unset, the client is a complete no-op.

### Exact events collected

We record only these five small event groups—never dataset rows, pasted values, specs, waitlist form inputs, or prompt text:

1. **`$pageview`** — `$pathname`, sanitized `$current_url` (origin, path, and UTM/`ref` params only), external `$referring_domain` (domain only), and `utm_*`/`ref` properties.
2. **`install_command_copied`** — `{ item, surface }` when you copy an install command.
3. **`video_played` & `video_downloaded`** — `{ videoId }` once per video play per page load, or when clicking Download MP4 on the launch video showcase.
4. **`workbench_crime_triggered`** — `{ crimeId }` when clicking one of the five static Chart Crimes buttons in the Analytics Workbench sandbox.
5. **`github_clicked`** — `{ location }` when clicking an outbound link to the Chartpatch GitHub repository.

### Cloud early access waitlist (`/cloud`)

When you submit the early access waitlist form on `/cloud`:

- **What we collect:** Only the fields you voluntarily submit — your **email address** (required), plus the **interest** you pick and optional **company**, **stack**, and **note**.
- **How it is delivered and used:** Submissions are delivered via **Resend** solely so we can follow up with you about Chartpatch Cloud early access and prioritize what to build first.
- **One confirmation:** When a verified sender is configured, the form sends a one-time confirmation to the address you entered; it repeats nothing you typed.
- **Booking calendar:** When founder booking is open, `/cloud` embeds the Cal.com calendar. Your browser loads it by itself when you get near that section, which on a large screen can be as soon as the page opens. Cal.com then sees your IP address and sets its own cookie, as if you had opened the booking page there, and [Cal.com's privacy policy](https://cal.com/privacy) applies. We send it the site's theme and colors, and nothing about you.
- **No selling, sharing, or analytics:** We never sell or share waitlist emails with third parties for marketing, and waitlist submissions are never logged to stdout or sent to PostHog or any analytics service.
- **Abuse rate limiting:** Request throttling uses ephemeral, salted in-memory hashes of the IP address and the email address, per server process. Neither is stored in readable form. Resend also gets a keyed hash with each confirmation, so it can drop a repeat.
- **Removal:** To be removed from the waitlist at any time, reply to any waitlist message or reach out via [GitHub Discussions](https://github.com/ChristenJacquottet/chartpatch/discussions).

## Audit the code in 10 seconds

The entire analytics client lives in one small file with zero dependencies—read every line yourself:

- [apps/web/lib/analytics.ts on GitHub](https://github.com/ChristenJacquottet/chartpatch/blob/main/apps/web/lib/analytics.ts)

## Questions or feedback

If anything here feels unclear, surprising, or heavier than it needs to be, please tell us directly on [GitHub Discussions](https://github.com/ChristenJacquottet/chartpatch/discussions) or open an issue on [GitHub Issues](https://github.com/ChristenJacquottet/chartpatch/issues).
