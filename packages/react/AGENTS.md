# @chartpatch/react

`buildChartModel` / `useChartModel`: map a validated dataset and ChartSpec to series data, a shadcn-compatible `ChartConfig`, exact and axis formatters, accessible description, table rows, issues, and selections. Also `useRevealOnce` and `usePrefersReducedMotion`. SPEC.md §10, decision 0002.

## Commands

```bash
pnpm --filter @chartpatch/react test       # vitest + jsdom
pnpm --filter @chartpatch/react typecheck
pnpm --filter @chartpatch/react build
```

## Rules

- **No layout or styling here.** Visible composition lives in registry blocks that consumers own.
- Blocks must not re-derive validation, formatting, or color assignment; add it here instead, with a test.
- Series dataKeys are generated (`s0`, `s1`, …), never user strings: Recharts treats dots and brackets in a dataKey as a path.
- Colors are `var(--chart-N)` tokens only. Never emit raw CSS colors or anything derived from labels.
- Labels are plain text. Never produce HTML strings; React escapes them at render.
- Server-safe imports: no `window` or `document` access at module evaluation.
- React is a peer dependency. Do not add Recharts here until the convenience `ChartRenderer` needs it, and then as a peer.
- Budget: under 40 KiB gzip excluding React, Recharts, and core (SPEC.md §18).
