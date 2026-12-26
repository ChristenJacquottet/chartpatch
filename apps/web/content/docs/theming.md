---
title: Theming
description: Colors, dark mode, variants, and sizes.
---

# Theming

Blocks use your shadcn theme. Data colors come from `--chart-1` … `--chart-12` through the `ChartConfig` that `useChartModel` builds, so each series gets `--color-s0`, `--color-s1`, and so on. A spec can only name theme tokens (`chart-3`), never raw CSS colors.

- **Dark mode** follows the `.dark` class. Switching themes changes CSS variables only; charts do not re-render or remount.
- **Palettes** (`default`, `categorical`, `sequential`, `diverging`) reorder the tokens. The optional `chartpatch-theme` registry item defines tokens 6–12 as ramps.
- **Variants** (`gradient`, `dotted`, `hatched`, `dashed`, `glow`) come from the `chart-defs` primitive. Under `forced-colors`, gradient, pattern, and glow fills fall back to solid.
- **This site** wears Lilac (below). The block previews at `/preview/<block>` use a neutral shadcn theme with the `chartpatch-theme` palette.
- **Sizes:** `sm` (chat bubble), `md` (dashboard), `lg` (detail page).
- **Motion:** one entrance animation per chart, under 400 ms, and none under `prefers-reduced-motion`.

## Lilac, the theme of this site

`chartpatch-lilac` is a full shadcn theme: surfaces, text, buttons, and all twelve chart colors, for light and dark mode.

```bash
npx shadcn@4.23.0 add https://chartpatch.vercel.app/r/chartpatch-lilac.json
```

It **replaces** the shadcn color tokens and the radius in your CSS, so commit first. It does not install fonts. For chart colors only, use `chartpatch-theme`.
