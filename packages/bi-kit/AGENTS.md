# @chartpatch/bi-kit

Toggleable BI and Liveboard primitives built on `@chartpatch/core` and React 19: feature flags, drill-down, pin-to-board persistence, cross-filtering, formula-safe exports, underlying data inspection, cache freshness badges, and reference line evaluation.

## Commands

```bash
pnpm --filter @chartpatch/bi-kit test       # vitest + jsdom
pnpm --filter @chartpatch/bi-kit typecheck
pnpm --filter @chartpatch/bi-kit build
```

## Rules

- **Zero extra runtime dependencies.** Depend only on `@chartpatch/core` and peer `react`.
- **Self-styled with CSS variables.** Host Tailwind builds do not scan `packages/bi-kit/dist/`; style UI components with inline `style` objects referencing standard shadcn CSS variables (`var(--card, ...)`, `var(--card-foreground, ...)`, `var(--muted, ...)`, `var(--border, ...)`, `var(--primary, ...)`) with WCAG AA fallbacks, and accept `className` and `style` overrides.
- **Validate restored persistence.** Every item loaded from `localStorage` must pass `validateDataset` and `validateChart` from `@chartpatch/core`; drop corrupt or tampered entries safely.
- **Never re-aggregate client-side.** `applyCrossFilters` and `filterUnderlyingRows` filter existing rows and update `completeness` truthfully without summing non-additive measures.
- **Safe exports.** Always preserve exact unrounded numbers and decimal strings, neutralize CSV formula triggers by default, and escape Markdown pipes and newlines.
- **Accessible & SSR-safe.** Add `"use client";` to hook/component modules, guard all `window`/`document`/`localStorage` access, set `type="button"` on every `<button>`, and avoid clickable static `<div>` elements.
- **Private v0.1 package.** Keep `"private": true` and match the workspace version train until promoted.
