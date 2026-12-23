---
title: Theming
description: Colors, dark mode, variants, and sizes.
---

# Theming

Blocks use your shadcn theme. Data colors come from `--chart-1` … `--chart-12` through the `ChartConfig` that `useChartModel` builds, so each series gets `--color-s0`, `--color-s1`, and so on. A spec can only name theme tokens (`chart-3`), never raw CSS colors.

- **Dark mode** follows the `.dark` class. Switching themes changes CSS variables only; charts do not re-render or remount.
- **Palettes** (`default`, `categorical`, `sequential`, `diverging`) reorder the tokens. The optional `chartpatch-theme` registry item defines tokens 6–12 as ramps.
- **Variants** (`gradient`, `dotted`, `hatched`, `dashed`, `glow`) come from the `chart-defs` primitive. Under `forced-colors`, gradient, pattern, and glow fills fall back to solid.
- **Sizes:** `sm` (chat bubble), `md` (dashboard), `lg` (detail page).
- **Motion:** one entrance animation per chart, under 400 ms, and none under `prefers-reduced-motion`.
