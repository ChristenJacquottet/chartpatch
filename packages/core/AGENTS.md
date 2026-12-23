# @chartpatch/core

Data and chart contracts: Zod schemas (types derive from them), `validateDataset`, `validateChart`, `applyChartEdit` with `ChartHistory`, `suggestCharts` with design lints, and formatting. SPEC.md §7–§9.

## Commands

```bash
pnpm --filter @chartpatch/core test        # vitest, fast
pnpm --filter @chartpatch/core typecheck
pnpm --filter @chartpatch/core build       # tsc → dist (ESM + .d.ts)
```

## Rules

- **No React, chart engine, DOM, or network imports.** Only `zod`. Budget: under 60 KiB gzip (SPEC.md §18).
- Schemas are strict: unknown keys fail. Never loosen a schema globally to accept one payload; normalize upstream shapes in the adapter that owns them.
- Validation returns `Result` with stable kebab-case issue codes; it never throws on untrusted input. `parseDataset` is the throwing variant for trusted boundaries.
- Never sum, fill, round, or reorder data silently. Duplicate keys, partial donuts, implicit KPI sums, and unsafe decimals are errors with a message that says what to do instead.
- Suggestions are deterministic: the score table in `inference/suggest.ts` plus chart type and spec id tie-breakers. Metadata outranks names; never use column names as evidence.
- Lints are warnings with codes in `LINT_CODES`; hard rules belong in `validate/chart.ts`.
- Error codes (`errors.ts`) and exported names are public API: changing them needs the owner and a changeset.
- Every behavior change gets a test in `test/`. The §7.3 fixture test must keep passing unchanged.
