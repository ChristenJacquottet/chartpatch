---
title: Accessibility
description: What every Chartpatch block provides and what you should keep.
---

# Accessibility

- Every chart card is a `figure` named by its title and described by a deterministic sentence, for example: "Bar chart of Revenue by Region. 3 categories. Highest: East ($125,000). Lowest: West ($98,000)."
- The chart/table switch is keyboard-operable and exposes `aria-pressed`. The table is a scrollable, focusable region with a caption and column headers, and values are never rounded. It takes the exact height of the chart, so the page does not move when you switch.
- Recharts' `accessibilityLayer` stays on, so tooltips are reachable with arrow keys. Do not disable it.
- Labels are rendered as escaped text. No label is ever injected as HTML.
- Loading uses a single polite status. Streaming status does not announce every token.
- Color is never the only signal: series have labels and legends, and `dotted`, `hatched`, and `dashed` add non-color encodings.
- Automated checks: axe runs on the reference pages in light and dark mode in CI. That doesn't prove full plot accessibility; the table is the complete alternative.
