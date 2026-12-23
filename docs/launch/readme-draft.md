<!-- Superseded on 2026-12-02: the root README.md was written from this draft, repositioned
     per decision 0006. Kept for the two assets the README still lacks (logo, hero loop).
     Placeholders in ‹angle quotes› need the owner's real values (domain, hero file). -->

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="‹logo-dark.svg›">
    <img alt="Chartpatch" src="‹logo-light.svg›" height="48">
  </picture>
</p>

<p align="center"><strong>Copy-and-own React chart blocks with typed data contracts — for dashboards, AI chat, and governed ThoughtSpot® data.</strong></p>

<p align="center">
  <a href="‹docs-url›/docs">Docs</a> ·
  <a href="‹docs-url›/charts">Gallery</a> ·
  <a href="‹docs-url›/playground">Studio</a> ·
  <a href="docs/agent-guide.md">Agents</a>
</p>

<p align="center">
  <!-- At most five badges. -->
  <a href="https://github.com/christenjacquottet/chartpatch/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/christenjacquottet/chartpatch/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue">
  <img alt="Status: engineering preview" src="https://img.shields.io/badge/status-engineering%20preview-orange">
</p>

<!-- Hero loop (10–15 s, < 1 MB): question → answer → chart → "make it stacked" → copied source.
     See docs/launch/hero-recording.md. -->
<p align="center"><img alt="Asking a question, getting a chart, restyling it, and copying its source" src="‹hero.webp›" width="720"></p>

## Install

```bash
npx shadcn@latest add @chartpatch/bar-basic
npx shadcn@latest mcp init --client ‹your-agent›   # lets coding agents search and add @chartpatch blocks
```

<!-- Show the shadcn@latest form only after it passes the consumer smoke test (SPEC §12.2);
     until then use the pinned, tested shadcn@4.23.0. -->

## Blocks

<!-- Light/dark thumbnail grid. Each image links to its gallery page. -->
| | | |
| --- | --- | --- |
| [![Bar](apps/web/public/og/bar-basic.png)](‹docs-url›/charts/bar-basic) | [![Line](apps/web/public/og/line-time-series.png)](‹docs-url›/charts/line-time-series) | [![Donut](apps/web/public/og/donut-share.png)](‹docs-url›/charts/donut-share) |
| [![Stacked bar](apps/web/public/og/bar-stacked.png)](‹docs-url›/charts/bar-stacked) | [![KPI trend](apps/web/public/og/kpi-trend.png)](‹docs-url›/charts/kpi-trend) | [![Table](apps/web/public/og/data-table.png)](‹docs-url›/charts/data-table) |

## How it compares

<!-- Owner: re-check each neighbour's current docs on launch day; these are summaries, not benchmarks. -->

| | Chartpatch | shadcn/ui charts | Tremor | EvilCharts |
| --- | --- | --- | --- | --- |
| Distribution | shadcn registry, copy-and-own | shadcn registry, copy-and-own | npm package and copy-paste components | copy-paste components |
| Runtime data contract | ChartDataset/ChartSpec schemas, validated at the boundary | Chart config only | Component props | Component props |
| AI chat | Tool result schema, AI SDK adapter, assistant-ui block | — | — | — |
| ThoughtSpot | Server adapter (fixture-only, live validation pending) | — | — | — |
| Agent support | AGENTS.md, llms.txt, Markdown docs, Agent Skill | llms.txt, MCP server | ‹verify› | ‹verify› |

Chartpatch builds on shadcn/ui charts and Recharts rather than replacing them. If you only need a few static charts, shadcn/ui charts alone are simpler.

## What works today, and what does not

- Ten chart and data presentations, three product blocks (`analytics-overview`, `answer-card`, `analytics-chat`), fixture mode with synthetic data, and a playable demo with no signup.
- Accessibility: table alternative on every chart, keyboard legends, axe-clean in light and dark (see the gate table in `docs/implementation-status.md`).
- **ThoughtSpot: fixture-only, live validation pending.** The adapter and gateway are tested against synthetic payloads written from public documentation; no tenant has been tested.
- Recharts is the only renderer. No waterfall, heatmap, funnel, treemap, box plot, or Sankey yet.
- Copied blocks never update themselves; upgrades follow the release notes.

---

ThoughtSpot, the ThoughtSpot logo, Spotter, and other ThoughtSpot marks are trademarks or registered trademarks of ThoughtSpot, Inc. in the United States and other countries. Chartpatch is not affiliated with or endorsed by ThoughtSpot, Inc.
