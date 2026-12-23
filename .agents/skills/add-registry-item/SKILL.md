---
name: add-registry-item
description: Internal contributor workflow for adding or changing a Chartpatch registry block (chart presentation or primitive) end to end — spec/validation, model, fixture, block source, variants, registry manifest, tests, and consumer install. Use when asked to add a chart block, primitive, or variant to the Chartpatch registry.
metadata:
  internal: true
---

# Add a registry item

Read `registry/AGENTS.md` and the SPEC.md sections for the presentation (§8, §10, §11) first.

1. **Contract.** If the chart type or a rule is new, change the schema in `packages/core/src/schemas/spec.ts` and the semantic checks in `packages/core/src/validate/chart.ts`. Add tests in `packages/core/test/` for the accepted and rejected shapes. Schema or export changes need the owner's approval.
2. **Model.** Extend `buildChartModel` in `packages/react/src/compiler/model.ts` so the block gets series data, `ChartConfig`, formatters, description, and table rows. Test it in `packages/react/test/`.
3. **Fixture.** Add a synthetic fixture under `fixtures/datasets/` (and a spec under `fixtures/specs/`). Mark it synthetic in `fixtures/README.md`. Never present a fixture as captured data.
4. **Block.** Create `registry/chartpatch/<name>/<name>.tsx`: readable Recharts JSX on `ChartContainer`, `ChartTooltip`, `ChartLegend`, wrapped in `ChartCard`. Call `useChartModel`; do not re-derive validation, formatting, or colors. Keep `accessibilityLayer` on. Use `useRevealOnce()` for the single entrance animation.
5. **Variants.** Implement only variants listed for the type in `SUPPORTED_VARIANTS`. Export `<NAME>_VARIANTS` from the block and list them in `meta.variants`.
6. **Manifest.** Add the item to `registry/items.ts` with a `description` and a short `docs` install note. If the block imports a new npm package, add it to `registry/package.json` (adding a runtime dependency needs the owner).
7. **App.** Render it in `apps/web` from `@/components/chartpatch/<name>/<name>`; never copy the source.
8. **Verify.**
   - `just check`
   - `pnpm registry:build && pnpm registry:validate`
   - Look at it: light and dark, 375/768/1440 px, `sm` and `md` sizes, loading/empty/error states.
   - `pnpm test:consumer` before opening a PR that changes installed files.
9. **Changeset.** Add `.changeset/*.md` for user-facing package changes.
