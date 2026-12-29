# Screen Studio and social kit

Drafts for the owner. Nothing here has been recorded, posted, or scheduled.

Every label, number, and timing below was read from the running pages on 2026-12-28 at 1440 × 810. If a page changes, walk through the shots once before you record.

1. [Three things to know first](#three-things-to-know-first)
2. [Recording blueprint](#recording-blueprint): setup, the 58-second film, the 15-second hook, Patch in the corner, sound
3. [Launch copy](#launch-copy): Show HN, X, LinkedIn
4. [Facts you can quote](#facts-you-can-quote)

## Three things to know first

**Rewrite the Hacker News text yourself.** Hacker News [asks people not to post generated or AI-edited text](https://news.ycombinator.com/newsguidelines.html). The maker comment below is a fact sheet in comment form. Use its facts and order, and write the sentences in your own words.

**The Workbench repair is a button.** Clicking a chart crime there runs the real validator, and `Apply safe fix` swaps in a prepared chart. The loop where a model is refused and repairs the chart by itself is on the [AI SDK starter](https://chartpatch.dev/examples/ai-sdk-starter). The film shows both and says which is which.

**The benchmark is scripted.** Its 18 bad and good proposals were written by hand, and no real model has been scored yet. Keep the word "scripted" next to every number.

## Recording blueprint

### Set up

Screen Studio needs a Mac with macOS 13.1 or later. The labels below come from its public guide.

| What | Setting |
| --- | --- |
| Browser | A clean Chrome profile, no bookmarks bar, page area 1440 × 810, zoom 100% |
| Theme | Add `?theme=light` to each address |
| Terminal | 100 columns, 20 pt or larger, a short prompt with no user name or private path |
| Automatic zooms | Off: Show Settings > Recording > "Create zooms automatically". Add each zoom by hand |
| Cursor | Larger than default. Turn on "Hide cursor if it's not moving" and "Remove cursor shakes" |
| Clicks | Mouse click sounds on |
| Canvas | Wide 16:9 for the film, Square 1:1 for the hook on X |

Record each shot as its own take, then join them. Reload the page before every take. Use "Start over" on the AI SDK starter.

Run the install once before you film it. The first run took 43 seconds here, and later runs should be faster because the packages are cached. It needs a project that already has a `components.json`.

### Zooms and the corner

Screen Studio's guide gives no zoom numbers, so match the framing. "Magnification" is how much larger the page should look than in the full 1440-pixel view.

Keep the bottom-right corner free: the right 18% and the bottom 33% of the frame belong to your face or to Patch. Each zoom below puts its target outside that corner.

### The film: 58 seconds

The voice column is 116 words. Read it at a normal pace, and leave the gaps alone.

| Time | Screen | Cursor | Zoom | Voice |
| --- | --- | --- | --- | --- |
| 0:00–0:05 | [Workbench](https://chartpatch.dev/examples/workbench?theme=light), assistant panel, `Try to break it` already open | Rest beside `2. Partial donut`. Click at 0:01. Stay still. | Start at 1.8×, on the assistant panel. `CHART_INVALID` and `donut-incomplete` fill the upper right. | "A donut, from three of twelve rows. Chartpatch won't draw it." |
| 0:05–0:18 | [Patchboard](https://chartpatch.dev/examples/patchboard?theme=light) | Right-click the West bar at 0:07. Pause one second on the menu. Click `Exclude "West"` at 0:10. Drift up to Revenue. Click the dashed West bar at 0:15. | 1.4× on "Revenue by region", with the Revenue total in frame. Pull out to full at 0:16. | "Here's a board built with it. Right-click a bar, exclude it, and every total follows. It leaves a ghost behind. Click the ghost, and it's back." |
| 0:18–0:29 | Workbench, `Edit board` tab | Circle `rows sent to model: 0` once. Click `Prompt Inspector` at 0:21. Scroll slowly through the payload. | 2× on the badge. At 0:21, ease down to the payload and keep `"rowsSentToModel": 0` in view. | "This is the part I care about. Here's what a model would get: field names, types, a row count. No rows." |
| 0:29–0:39 | Workbench, `Try to break it` tab | Click `2. Partial donut` at 0:31. Wait two seconds. Click `Apply safe fix` at 0:36. | 1.8× on the result card. Hold through the change from `CHART_INVALID` to `CHART_VALID`. | "A model can still ask for a misleading chart, so a validator checks every one. Refused, with a reason. I apply the fix." |
| 0:39–0:49 | [AI SDK starter](https://chartpatch.dev/examples/ai-sdk-starter?theme=light) | Click `Try a donut of averages` at 0:40. Take your hand off the mouse. | Full page, so "Scripted model · sample data" is readable. At 0:43, 1.6× on steps 3 and 4. At 0:46, across to `0 data rows sent to the model`. | "In a chat, the model does that part itself. It asks for a donut of averages, gets refused, reads why, and sends bars." |
| 0:49–0:56 | Terminal | Paste the install command, press Return. | 1.5× on the command. Cut the wait. Land on `bar-basic copied to your repo`. | "One command copies the chart into your repo. The code is yours." |
| 0:56–0:58 | Logo on lilac, `chartpatch.dev` | Hidden | None | None |

```bash
npx shadcn@4.23.0 add https://chartpatch.dev/r/bar-basic.json
```

What you will see, so you know when a take is good:

- **Patchboard:** the West menu reads "$1,335,627 · 30.3% of total". Revenue goes from $4,406,860 to $3,071,233, and a `Region: not West` chip appears. The change takes about 0.2 seconds.
- **AI SDK starter:** the refusal lands about 1.1 seconds after the click and the repair at 2.0 seconds. The page paces those steps so people can read them, and says so. Don't speed it up or call it a speed test.
- **Terminal:** the last lines are `rows sent to the model: 0` and `bar-basic copied to your repo`. If you cut the wait, use a visible jump cut.

Keep "Sample data" and "Scripted model" in the frame at least once per page. Patchboard is a preview and isn't in the public install list yet, so don't tell people to install it.

### The hook: 15 seconds

It has to work with the sound off. Export it square for X and at 16:9 for everywhere else.

| Time | Screen | Cursor and zoom | Caption |
| --- | --- | --- | --- |
| 0:00–0:03 | AI SDK starter, right as you click `Try a donut of averages` | 1.6× on the conversation. The red REFUSED stamp lands near 0:01. | The AI asked for a donut of averages. Refused. |
| 0:03–0:06 | Same take, bars drawn | Hold on steps 3 and 4 and the chart. | It read why, and sent bars. |
| 0:06–0:09 | Same take | Glide to `0 data rows sent to the model`, 2×. | It never saw a row of the data. |
| 0:09–0:12 | Patchboard | Right-click West, click `Exclude "West"`. 1.4×. | People can right-click any mark. |
| 0:12–0:15 | Terminal, last lines of the install | 1.5×. End on `chartpatch.dev`. | Copy the chart into your repo. |

The captions are ready in [`hook-15s.srt`](hook-15s.srt). To burn them in, run this from `docs/launch`:

```bash
ffmpeg -i hook.mp4 -vf "subtitles=hook-15s.srt:force_style='FontName=Arial,FontSize=15,Bold=1,Outline=2,MarginV=12'" -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a copy -movflags +faststart hook-captioned.mp4
```

### You or Patch in the corner

**Your face.** Record with the camera on. On the Layouts timeline, use "Default" for every shot and move the camera to the bottom right. For the end card, switch to "Screen only". A new layout starts fullscreen, so check the first one.

**Patch.** Screen Studio's guide doesn't mention adding a picture as the camera, so export the film without one and add Patch afterwards. Four stills are in [`pip/`](pip/), made from `docs/brand/moods/`. The command changes Patch's mood on the beats above and takes Patch off before the end card:

```bash
ffmpeg -i film.mp4 -i pip/patch-idle.png -i pip/patch-no-peeking.png -i pip/patch-refused.png -i pip/patch-happy.png -filter_complex "[1]scale=300:-1[idle];[2]scale=300:-1[hide];[3]scale=300:-1[no];[4]scale=300:-1[yes];[0][idle]overlay=W-w-48:H-h-48:enable='lt(t,56)'[a];[a][hide]overlay=W-w-48:H-h-48:enable='between(t,18,29)'[b];[b][no]overlay=W-w-48:H-h-48:enable='between(t,1,5)+between(t,31,36)+between(t,41,42)'[c];[c][yes]overlay=W-w-48:H-h-48:enable='between(t,36,39)+between(t,42,56)'[v]" -map "[v]" -map "0:a?" -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a copy -movflags +faststart film-with-patch.mp4
```

It expects a 1920 × 1080 export. If your cut lands on different seconds, change the numbers inside `between(...)`.

| Mood | When |
| --- | --- |
| Idle | Patchboard, and between beats |
| No peeking | The Prompt Inspector |
| Refused | Every refusal |
| Happy | A repaired chart, and the install |

Use one or the other. Patch never says a number out loud, so keep figures on the screen.

### Sound

These levels are starting points. Trust your ears over the numbers.

- **Voice:** record it separately, in one sitting, with "Noise reduction" only if the room needs it. Start each line just after the cut.
- **Music:** one quiet instrumental from Screen Studio's library, about 20 dB under the voice.
- **The refusals:** drop the music for half a second at 0:01, 0:31, and 0:41. The gap makes the refusal land better than an effect would.
- **Clicks:** keep the right-click, `Apply safe fix`, and the Return key audible.
- **Last check:** watch once with no sound, once with no picture, and once on a phone.

### Export

| Cut | Shape | Where |
| --- | --- | --- |
| Film, 58 s | 16:9, 1920 × 1080 | LinkedIn, README, YouTube |
| Hook, 15 s | 1:1 | X |
| Hook, 15 s | 9:16 | Shorts. Re-frame every zoom; a 16:9 zoom won't survive the crop |

LinkedIn takes 3 seconds to 15 minutes, up to 5 GB. Shorts take up to 3 minutes, square or vertical. X's help pages couldn't be read while writing this, so check its current video limits before you export.

## Launch copy

### Show HN

Link to the [AI SDK starter](https://chartpatch.dev/examples/ai-sdk-starter). Show HN is for things people can try, and it opens without a signup. A blog post or landing page is [off topic there](https://news.ycombinator.com/showhn.html).

**Title**

> Show HN: Chartpatch – AI chat charts where the model never sees your rows

Alternates:

> Show HN: Chartpatch – A chart tool for the AI SDK that refuses misleading charts

> Show HN: Chartpatch – Row-free chart specs for AI chat, checked before render

**Maker comment: facts and order, for you to rewrite**

> I built Chartpatch because [your reason, in one sentence].
>
> When you add charts to an AI chat, the easy way is to return query results from a tool. That puts the rows in the model's context, and they go out again on every later turn.
>
> Chartpatch splits the result in two. Your server resolves the dataset. The browser gets the rows and draws the chart. The model gets a summary through the AI SDK's `toModelOutput`: field ids, types, roles, a row count, and whether the spec passed. The summary is an allowlist, so a new field has to be added on purpose.
>
> That creates a second problem. A model that can't see the data can still ask for a bad chart: a donut of averages, stacked percentages, a donut of a truncated result. So a deterministic validator checks each spec against the dataset before anything renders. A refusal comes back as a code and a reason, and the model can try again. No second model judges the first.
>
> What I've measured: 18 scripted cases, the same proposals through both arms. With schema checks only, 11 ended as a wrong chart. With the validator, 1 did. Of the 12 that started out bad, 1 recovered with schema checks and 10 with the validator. A separate recovery suite runs 10 kinds of bad spec through the real tool loop and scans every prompt for planted values.
>
> What that doesn't show: the proposals are hand-written. I haven't scored a live model yet. Neither arm leaked a row in that test, because both used the same row-free output, so the benchmark compares the validator and says nothing about privacy.
>
> What it can't do: read intent. Ask for revenue, get a well-formed chart of cost, and it passes. That is the one wrong chart above. It also covers only its own tool. If another tool returns rows, or a column is named after a customer, the model sees that.
>
> The charts are React blocks on Recharts that you copy into your repo with the shadcn CLI. MIT licensed, still a preview.
>
> The demo uses a scripted model and sample data, so you can see the exact requests. Code: https://github.com/ChristenJacquottet/chartpatch
>
> I'd like to hear which misleading charts it should catch and doesn't.

Before you post, delete anything you wouldn't say out loud. Then stay for the comments, and don't [ask friends to upvote](https://news.ycombinator.com/showhn.html).

**Questions to expect**

| Question | Short answer |
| --- | --- |
| Why not let the model write chart code? | Then you run code a model wrote. A typed spec can be checked, and it can't do anything but describe a chart. |
| How does the model describe a chart it can't see? | It covers scope and structure. Exact figures come from the chart, the table, and summaries computed in the browser. |
| Isn't a schema enough? | A schema accepts a donut of averages. In the scripted cases, 11 of 18 passed the schema and were still wrong. |
| Does this make us compliant? | No. It removes one path for rows. Your other tools, column names, and prompts are still yours to check. |

### X thread

Post the hook as native video with the first post. Every post is under 280 characters.

**1. Hook, with the 15-second clip**

```text
An AI asked for a donut chart of averages.

Averages don't add up to a whole, so Chartpatch refused to draw it. The model read why and sent bars instead.

It never saw a row of the data.
```

**2. With a screenshot of the Prompt Inspector, `"rowsSentToModel": 0` in view**

```text
How the rows stay out: your server runs the query and the browser draws the result.

The model gets field ids, types, a row count, and whether its chart passed. It writes a chart spec. It never touches the numbers.
```

**3. With a screenshot of `CHART_INVALID` and `donut-incomplete`**

```text
Hiding the rows isn't enough. A model can still ask for a donut of 3 rows out of 12, or stack percentages.

So a plain validator checks every spec before it renders. No second AI. A refusal comes with a reason the model can act on.
```

**4. With benchmark screenshot A**

```text
18 scripted cases, same proposals both ways.

Ended as a wrong chart:
11 with schema checks only
1 with the validator

Recovered from a bad start:
1 of 12
10 of 12

The proposals are hand-written. I haven't scored a live model yet.
```

**5. With benchmark screenshot B**

```text
The one it misses: you ask for revenue and get a tidy chart of cost.

The chart is well formed. It's the wrong metric. A validator can check whether a chart is honest about its data, not whether it's the chart you meant.
```

**6. No picture, so the link gets a card**

```text
The charts are React blocks on Recharts. One command copies the source into your repo, and it's yours to change.

MIT, still a preview. Try to break it, no signup:

https://chartpatch.dev/examples/ai-sdk-starter
```

**Benchmark screenshots**

Run `pnpm benchmark` in a terminal with a large font.

| Shot | Frame | Why |
| --- | --- | --- |
| A | "Synthetic data · scripted proposals" down to the two-row summary table | The caveat is inside the picture, so it survives a repost |
| B | The two `wrong-metric` rows, both ending in `wrong` | It shows the miss, not only the wins |
| Spare | The two `averages` rows: `task mismatch` against `donut-not-additive → valid` | A good reply when someone asks what "recovered" means |

Don't crop out the word "scripted". Don't post the leak column as a win: both rows are 0.

### LinkedIn

Written for engineering leaders in fintech, payments, and BI. Attach the 58-second film. Don't tag or name companies such as Plaid or Stripe: they aren't customers, and a mention would read as if they were.

```text
Why regulated teams can't ship AI analytics chat — and how zero-row chart specs fix it

The demo always goes well. Someone asks "how did revenue do by region?" and a chart appears.

Then security asks what the model received. Often the answer is the query result: balances, account names, transaction rows, sent to a third party and sent again with every follow-up question.

There's a second question that comes up less often. Who checks the chart? A model will happily draw a donut from 3 of 12 rows, and it will look just as confident as a correct one.

I built Chartpatch, an open-source chart library for AI chat, around both questions.

1. The model gets no rows from the chart tool. It receives field ids, types, a row count, and whether its chart passed. Your server resolves the data and the browser draws it.

2. Every chart is checked before it renders. The rules are ordinary code, so the same chart gets the same answer each time. A refused chart comes back with a reason, and the model can correct it.

3. The code lives in your repo. Your team can read it, change it, and review it like anything else you ship.

What it won't do: make you compliant on its own. Your other tools, column names, and prompts still need the same care. And it can't tell that you meant revenue when the model picked cost.

It's MIT licensed and still a preview. The demo runs a scripted model on sample data and shows every request it gets, word for word: https://chartpatch.dev/examples/ai-sdk-starter

If your team has stalled on this, which question stopped you: what the model sees, or whether the chart is right?
```

"Can't ship" is a strong claim, and some regulated teams have shipped. A safer first line:

> Two questions that stall AI analytics chat at regulated companies

## Facts you can quote

| Claim | Where it comes from |
| --- | --- |
| Wrong charts: 11 of 18 with schema checks, 1 of 18 with the validator | `pnpm benchmark`, run 2026-12-28. Scripted proposals, synthetic data |
| Recovered from a bad proposal: 1 of 12 and 10 of 12 | Same run, one repair allowed |
| One bad proposal ended with no chart (duplicate rows) | Same run. This is a refusal, not a wrong chart |
| 10 kinds of bad spec recover, and no planted value appears in a prompt | `pnpm eval:recovery`, 13 of 13 tests. Scripted model |
| The install command works against the live registry | Run in an empty project on 2026-12-28 with shadcn 4.23.0. It added 10 files |

Run both commands again on launch day and use the new numbers if they moved.

Leave these out: user counts, customer names, "first", "official", "100% accurate", "compliant", any claim about a named model, and any speed claim that isn't in [performance.md](../performance.md).
