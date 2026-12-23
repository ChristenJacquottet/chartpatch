# `good first issue` drafts

Drafts to open before launch day (SPEC §22.2). Each is scoped to one block or module, with tests named. None has been filed.

1. **Add the `hatched` variant to `donut-share`.** Reuse the pattern fills in `registry/chartpatch/chart-defs` (bars and areas already have them), keep forced-colors mode readable, add a visual baseline. Files: `registry/chartpatch/donut-share/`, `registry/items.ts`, `apps/web/e2e/visual.spec.ts`.
2. **Show the data-table row count in the caption.** `data-table` should say "Showing 50 of 1,240 rows" when the dataset is partial. Add a unit test in `packages/react`.
3. **Add a `compact` density to `kpi-single`.** Smaller padding and type for dense dashboards; add a gallery variant and a visual baseline.
4. **Format durations.** Support `unit: "duration"` (seconds) in `packages/core` formatting, for example `1h 05m`. Add cases to the formatting tests.
5. **Keyboard shortcut hint on the chart/table switch.** Add a visually hidden description to the toggle in `chart-view`; extend the axe e2e test.
6. **Empty-state illustration for `answer-card`.** Replace the plain text empty state with an accessible, theme-aware SVG. No new dependencies.
7. **`line-time-series`: optional point markers.** A `showDots` prop, off by default, on when the series has fewer than 12 points. Unit test in `packages/react`.
8. **Copy-as-CSV on `data-table`.** A toolbar button that copies the visible rows as CSV, escaping quotes and commas. Unit test for the escaping.
9. **Document `suggestCharts` reasons.** List every reason code in `/docs/concepts` with an example dataset for each.
10. **Add a Vite example to the docs.** A short "Use with Vite" page mirroring what `pnpm test:consumer` does.
11. **Locale switcher in the playground.** Let `/playground` render with `de-DE` and `ja-JP` number and date formatting; add an e2e check.
12. **Lint: warn on more than seven pie/donut slices.** Add a `lintChart` rule in `packages/core` that suggests a bar chart instead. Add a test.
