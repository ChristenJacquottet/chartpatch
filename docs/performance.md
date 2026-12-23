# Performance

Budgets from SPEC.md §18, measured with `pnpm measure` (`scripts/measure-budgets.ts`) against a production build of `apps/web` started with `pnpm --filter @chartpatch/web start`. The script header documents each method. These numbers describe this build in this environment only; they are not benchmark claims.

## Latest run (Phase 5, release candidate `0.1.0-preview.1`, commit `0828a17`)

Measured 2026-11-04T16:26:41.618Z · Node v22.23.4 · Chromium 153.0.8010.12 · Intel(R) Xeon(R) Processor @ 2.10GHz × 4 · linux

| Budget | Measured | Limit | Result |
| --- | --- | --- | --- |
| Core package (gzip, with zod/mini) | 20.3 KiB | 60 KiB | pass |
| React wrapper (gzip, excl. React, Recharts, core) | 4.6 KiB | 40 KiB | pass |
| Bar route incremental JS (gzip vs /bench/blank) | 148.9 KiB | 300 KiB | pass |
| Line route incremental JS (gzip vs /bench/blank) | 167.8 KiB | 300 KiB | pass |
| First render, bar (p95 of 40) | 34.9 ms (median 33.3 ms) | 300 ms | pass |
| First render, line (p95 of 40) | 40.7 ms (median 33.4 ms) | 300 ms | pass |
| Normalize 5,000 × 10 (p95 of 30) | 45.8 ms (median 22.9 ms) | 100 ms | pass |
| Cleanup: live ResizeObservers after 85 mount/unmount cycles | 0 | 0 | pass |

Other packages (gzip): agent 17.5 KiB, ai-sdk 0.7 KiB. Blank route JS: 188.3 KiB.

The Phase 2 run (bar route 148.6 KiB, line route 167.6 KiB) is in this file's history; the RC adds about 0.3 KiB to each route.

## Notes

- **Route JS** is the gzip size of every script a route's HTML references, minus the blank baseline route. The baseline already contains React, Next.js, and the site shell. Link prefetches are excluded.
- **First render** is measured with data and code already loaded: mount → SVG marks painted. Reduced motion is on, so the reveal animation is excluded. Network and query latency are separate from these numbers.
- **Cleanup** wraps `ResizeObserver` and counts live observations after repeated mount/unmount of the bar and line blocks.
- Line and scatter plots are limited to 5,000 points by validation, so SVG DOM cost stays bounded (SPEC.md §7.2, §10.2).
