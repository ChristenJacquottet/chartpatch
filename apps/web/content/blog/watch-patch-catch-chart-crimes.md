---
title: Watch Patch Catch Chart Crimes
description: The model picks the chart and never sees a row. Your server checks it, and sends a misleading one back to be fixed. The code lands in your repo. Four short films show how.
publishedAt: 2026-12-27
author: Christen Jacquottet
readingTime: 3 min read
tags: Launch, Zero-Row Architecture, Chart Crimes, Patch Mascot
---

# Watch Patch Catch Chart Crimes

The usual way to get a chart out of an AI chat is to paste the query result into the prompt and hope. Chartpatch works differently in three ways:

1. **The model never sees a row.** It gets a dataset ID, column names, types, and a row count. Your server keeps the data and draws the chart from it.
2. **Misleading charts get refused.** A validator on your server checks every proposed chart against the real dataset. A bad one goes back with the reason, and the model fixes its own spec.
3. **The code is yours.** The shadcn CLI copies the chart into your repo. It is React and Recharts, in your theme.

Patch is our mascot: a bar chart with an eyepatch, because it draws your data without looking at it.

## One bad chart, start to finish

Someone asks for average revenue by region as a donut. The model proposes one. Averages don't add up to a whole, so the slices would mean nothing. This is what the model gets back instead of a chart:

```json
{
  "code": "donut-not-additive",
  "message": "Field \"avg_revenue\" is not additive, so it cannot be shown as parts of a whole.",
  "path": ["value"]
}
```

That is enough to act on. The model changes the donut to bars and calls the tool again. Your user gets the chart with every number. The model gets this about the data:

```json
{
  "id": "ds_9f2a",
  "fields": [
    { "id": "region", "type": "string", "role": "dimension", "nullable": false },
    {
      "id": "avg_revenue",
      "type": "number",
      "role": "measure",
      "nullable": false,
      "unit": "currency",
      "currency": "USD",
      "aggregation": "avg"
    }
  ],
  "rowCount": 4
}
```

You decide how many tries it gets. If they run out, show the exact values in a table.

## The four films

- [**The model wears the patch**](/videos/03-linkedin-x-launch-hero-16x9.mp4) (16:9, 29 seconds). The whole idea in one trailer: what your user sees, what the model sees, a refusal, a repair, and the install.
- [**5 chart crimes your AI keeps committing**](/videos/04-social-five-chart-crimes-1x1.mp4) (1:1, 20 seconds). A donut of averages, stacked percentages, two Easts added together in silence, totals counted twice in a waterfall, and customer rows in the prompt.
- [**Your AI just lied on your revenue chart**](/videos/01-tiktok-donut-of-averages-9x16.mp4) (9:16, 20 seconds). The donut above, refused and repaired.
- [**Stop sending database rows to the model**](/videos/02-tiktok-zero-row-privacy-9x16.mp4) (9:16, 19 seconds). What the model sees next to what your user sees.

## What it can't catch

The validator checks whether a chart is honest about its data, not whether it is the chart you meant. Ask for revenue, and a chart of cost still passes if it is well formed.

Zero rows also covers Chartpatch's own tool, not your whole app. Keep row values out of your other tools, your column names, and your system prompt too. [Why we stopped sending database rows to LLMs](/blog/why-we-stopped-sending-database-rows-to-llms-for-charts) covers the traps, including the one that leaks rows on a follow-up question.

## How we made the films

No screen recording and no keyframes. [One script](https://github.com/ChristenJacquottet/chartpatch/blob/main/scripts/render-patch-videos.ts) draws every frame from the same artwork as this site.

- **The refusals are real.** Before it draws anything, the script runs each bad chart through the validator. If one passed, the render would stop.
- **The mouth follows the voice.** Patch has a synthetic voice made for it in ElevenLabs. The timing and loudness of each recording set the shape of its mouth, 30 times a second.
- **The stamp lands on its frame.** One timeline places the picture and the sound effects, and the music drops whenever Patch talks.
- **They work on mute.** The big type tells the story by itself, and every film has captions.

## Try it

```bash
npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json
```

- [AI SDK starter](/examples/ai-sdk-starter): run the donut above and read each request the model got.
- [Workbench](/examples/workbench): open the Prompt Inspector, then try to break the validator.
- [Patchboard](/examples/patchboard): right-click any mark to drill in, exclude it, or see its rows.
- [Seven chart crimes LLMs commit](/blog/seven-chart-crimes-llms-commit-and-how-to-catch-them): the rules behind each refusal.
