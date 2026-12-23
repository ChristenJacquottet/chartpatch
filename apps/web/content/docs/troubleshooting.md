---
title: Troubleshooting
description: Common errors and what they mean.
---

# Troubleshooting

| Message or symptom | Cause | Fix |
| --- | --- | --- |
| "More than one row has the same Month" | Duplicate category (or category + series) keys | Aggregate upstream, add a `series`, or use the table |
| "A KPI shows one validated value, but the result has N rows" | Plain KPI over several rows | Return one aggregated row, or use `trend` |
| "A donut needs a complete result" | `completeness.status` is not `complete` | Fetch the full result or use bars |
| "has values with more than 15 significant digits" | Decimal precision would be lost | Show the table, or round upstream deliberately |
| "is numeric but its metadata marks it as a dimension" | You plotted an identifier | Pick a measure field |
| `ERR_PNPM_FETCH_404 @chartpatch/react` during `shadcn add` | Packages are not on npm yet (preview) | Use the repository's `pnpm test:consumer` flow, or install packed tarballs |
| Install leaves an unresolved `@/components/ui/...` import | shadcn base components missing | Run `shadcn init` first; the block lists them as registry dependencies |
| Blank chart area | Container without height | Blocks set an explicit plot height; keep it if you restyle `ChartCard` |
