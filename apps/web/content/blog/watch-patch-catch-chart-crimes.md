---
title: "Watch Patch Catch Chart Crimes: Launch Videos & Animated Reels"
description: Watch and download four animated shorts in which Patch, our mascot, does the talking—zero-row privacy, donut-of-averages refusals, five AI chart crimes, and the full chartpatch.dev launch trailer—rendered frame by frame from Patch's real 2D SVG rig.
publishedAt: 2026-12-27
author: Christen Jacquottet
readingTime: 5 min read
tags: Launch, Patch Mascot, Chart Crimes, Zero-Row Architecture
---

# Watch Patch Catch Chart Crimes: Launch Videos & Animated Reels

Charts that lie rarely throw an exception. They just render a clean donut of regional averages, stack percentages past 100%, or quietly copy customer rows into a third-party LLM prompt.

To show how Chartpatch stops those failures before a pixel renders, we rendered four short animated films starring **Patch**—our bar-chart mascot who wears an eyepatch so the model draws your charts without ever seeing your rows. Turn your sound on: Patch tells the story in its own voice. All four MP4s are embedded above for instant playback and one-click download in widescreen (`16:9`), square (`1:1`), and vertical (`9:16`) formats.

## How we rendered them from Patch's real 2D SVG rig

None of these videos are screen recordings or hand-keyframed motion graphics. Every clip is generated deterministically in code by [`scripts/render-patch-videos.ts`](https://github.com/ChristenJacquottet/chartpatch/blob/main/scripts/render-patch-videos.ts):

- **Pure function of time.** Each frame at time `t` is computed analytically—damped springs, eased tracks, and Patch's live 2D SVG rig from `apps/web/lib/brand`—with zero browser clocks and zero randomness. Recorded sounds are kept on disk, so running the script twice produces identical frames.
- **Real validator refusals and insights.** Before rendering a single frame, the script runs our synthetic datasets (`fixtures/datasets/`) through `validateDataset()`, `validateChart()`, and `summarizeInsights()` from `@chartpatch/core`. Every `CHART_INVALID` code and error message stamped on screen (`donut-not-additive`, `stack-not-additive`, `duplicate-keys`, `waterfall-role-required`) comes straight from the real validator—if a bad chart ever passed, the render aborts.
- **Self-hosted typography and platform safe areas.** Headless Playwright Chromium loads the site's exact self-hosted fonts (`Dela Gothic One`, `Instrument Sans`, `Geist Mono`, and `Pixelify Sans` strictly for what the model sees), checks that settled captions stay inside mobile safe areas, and pipes raw PNG frames in strict order into FFmpeg at 30 fps (`libx264` High, `yuv420p`, BT.709 color tags so Lilac stays Lilac everywhere, `-movflags +faststart`).
- **A voice made for Patch.** Patch speaks in the first person with a synthetic character voice we designed for the mascot in ElevenLabs: small, quick, and a little too pleased with itself. We recorded several takes of every line and kept the ones with the best timing.
- **Lip-sync from the recording itself.** Each recording comes back with a timestamp for every character. The script turns those into lip shapes—closed on *m* and *p*, wide on *ee*, round on *oo*—and scales them by how loud Patch is at that moment, 30 times a second. When the line ends, the mouth settles back into Patch's mood.
- **Effects on the exact frame.** The stamp, the buzzer, the whooshes, the keystrokes, and the chime at `rows: 0` are generated once, then placed by the same timeline that draws the picture, so a stamp is heard on the frame where it lands.
- **Music that knows when to be quiet.** Each film has its own instrumental, and its scenes are counted in beats, so the cuts land on them. Sidechain compression ducks the music whenever Patch talks. The final mix is 48 kHz stereo AAC, mastered to about −14 LUFS with true peaks below −1.5 dBTP.
- **Still clear on mute.** The big on-screen type carries each story by itself, and every player above has captions.

## Inside the four cuts

### 1. The Launch Trailer (`16:9` · `1920×1080` · `29.4s`)

Built for LinkedIn, X, and YouTube. Patch introduces the zero-row boundary—your user sees a full year of revenue (`$4,406,860`) down to the dollar while the model receives only field metadata and `rowCount: 36` (`rows sent to the model: 0`). From there it tours a live `donut-not-additive` refusal and repair, four analytical chart blocks (`combo-bar-line`, `funnel-conversion`, `waterfall-variance`, `heatmap-matrix`), zero-refetch presentation edits, and the opt-in 50,000-point Apache ECharts Canvas preview.

### 2. Five Chart Crimes Your AI Keeps Committing (`1:1` · `1080×1080` · `20.1s`)

Built for square social feeds. A fast line-up of five real failures stopped at the contract boundary:

1. **A donut of averages** — refused with `donut-not-additive`.
2. **Stacked percentages** — refused with `stack-not-additive`.
3. **Two Easts, silently summed** — refused with `duplicate-keys`.
4. **Totals counted twice in a waterfall** — refused with `waterfall-role-required`.
5. **Customer rows in the prompt** — blocked by `chartTool()`, keeping `rows sent to the model: 0`.

### 3. Donut of Averages Refusal (`9:16` · `1080×1920` · `20s`)

Built for TikTok, Reels, and YouTube Shorts. A user asks for average revenue by region as a donut. The model proposes `type: "donut"` on `avg_revenue`, Patch stamps `REFUSED` (`donut-not-additive`), and the model repairs the spec to `type: "bar"` on the very next turn—without seeing a single row of revenue data.

### 4. Zero-Row Privacy Boundary (`9:16` · `1080×1920` · `19.2s`)

Built for TikTok, Reels, and YouTube Shorts. A side-by-side split between **What the model sees** (`datasetId`, field schema, `rowCount: 36`, `rows: 0`) and **What your user sees** (the multi-region line chart, deterministic insight pills like `Trend +13.6%`, and exact rows), paired with the SDKs and data sources Chartpatch plugs into—Vercel AI SDK, assistant-ui, OpenAI, Anthropic, Gemini, MCP Apps, Postgres, Drizzle, Prisma, DuckDB, Cube, and Metabase.

## Try what Patch just showed you

Copy a chart block directly into your React project with the shadcn CLI—no runtime theme lock-in, full code ownership:

```bash
npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json
```

Or explore the interactive demos behind every clip right in your browser:

- Trigger all five live validator refusals and inspect the row-free model payload in the [Analytics Workbench](/examples/workbench).
- Paste your own browser-only CSV or JSON data, switch chart types, and test `validateChart()` live in [Studio](/playground).
- Test drill-down, cross-filtering, pinning, underlying data drawers, and formula-safe exports in the [BI Liveboard](/examples/liveboard).
- Dive deeper into the validator rules in [Seven chart crimes LLMs commit (and how to catch them before a pixel renders)](/blog/seven-chart-crimes-llms-commit-and-how-to-catch-them).
