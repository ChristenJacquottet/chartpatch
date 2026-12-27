---
title: Privacy
description: Zero telemetry in packages and copied blocks, browser-only Studio, and strictly cookieless analytics on chartpatch.dev.
---

# Privacy

We are not here to mega-track anyone. Chartpatch exists to keep your data rows private, and `chartpatch.dev` follows the same instinct: just enough aggregate signal to see which docs, chart blocks, and examples help people—and where folks hit friction—so we can make the project better.

## Packages and copied blocks: 0% telemetry

- Every `@chartpatch/*` npm package (`@chartpatch/core`, `@chartpatch/react`, `@chartpatch/agent`, `@chartpatch/ai-sdk`, `@chartpatch/assistant-ui`, `@chartpatch/mcp`, and workspace preview packages) contains **zero telemetry** and makes **zero analytics or phone-home requests**.
- Every component copied into your app via `npx shadcn add` is plain source code you own, with **zero analytics** inside.

## Browser-only Studio (`/playground`)

- CSV, TSV, and JSON files you paste or drop into [Studio](/playground) stay **100% in your browser**. They are never uploaded, logged, or sent to any analytics or server endpoint.
- Any `#s=` shareable link hash or `?spec=` query string is stripped before a pageview is ever recorded.

## Website (`chartpatch.dev`) analytics

The documentation and demo site (`apps/web`) sends strictly cookieless, memory-only events directly to PostHog's Capture API using a tiny, zero-dependency client:

- **No cookies** (`document.cookie` is never read or written; fallback `fetch` uses `credentials: "omit"`).
- **No `localStorage` or `sessionStorage`**: each page load gets a random ephemeral `distinct_id` in memory only, discarded on reload or tab close.
- **No person profiles**: every event sets `$process_person_profile: false`.
- **No third-party JS SDK or script tags**, **no session replay**, and **no autocapture**.
- **Do Not Track & Global Privacy Control honored**: when `navigator.doNotTrack === "1"` or `navigator.globalPrivacyControl === true`, zero requests are emitted.
- **Query and referrer scrubbing**: hashes and every query parameter except standard campaign tags (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `ref`) are stripped; `document.referrer` is reduced to its external hostname only.
- **Off in dev, CI, and tests**: when `NEXT_PUBLIC_POSTHOG_KEY` is unset, the client is a complete no-op.

## Exact events collected

We record only these five small event groups—never dataset rows, pasted values, specs, or prompt text:

1. **`$pageview`** — `$pathname`, sanitized `$current_url` (origin, path, and UTM/`ref` params only), external `$referring_domain` (domain only), and `utm_*`/`ref` properties.
2. **`install_command_copied`** — `{ item, surface }` when you copy an install command.
3. **`video_played` & `video_downloaded`** — `{ videoId }` once per video play per page load, or when clicking Download MP4 on the launch video showcase.
4. **`workbench_crime_triggered`** — `{ crimeId }` when clicking one of the five static Chart Crimes buttons in the Analytics Workbench sandbox.
5. **`github_clicked`** — `{ location }` when clicking an outbound link to the Chartpatch GitHub repository.

## Audit the code in 10 seconds

The entire analytics client lives in one small file with zero dependencies—read every line yourself:

- [apps/web/lib/analytics.ts on GitHub](https://github.com/ChristenJacquottet/chartpatch/blob/main/apps/web/lib/analytics.ts)

## Questions or feedback

If anything here feels unclear, surprising, or heavier than it needs to be, please tell us directly on [GitHub Discussions](https://github.com/ChristenJacquottet/chartpatch/discussions) or open an issue on [GitHub Issues](https://github.com/ChristenJacquottet/chartpatch/issues).
