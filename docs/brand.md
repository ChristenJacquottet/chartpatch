# Brand

Chartpatch is a chart that wears an eyepatch: it draws your data without seeing it. This file is the record of the look and the rules behind it. The decision is [0009](decisions/0009-lilac-eyepatch-brand.md).

<img src="brand/banner.svg" alt="The Chartpatch logo on lilac, with Patch looking in from the right" width="640">

## Where it lives

| What | Source |
| --- | --- |
| Logo, icons, mascot (shape data) | `apps/web/lib/brand/art.ts` |
| Still components: `Face`, `Wordmark`, `BrandIcon` | `apps/web/components/brand/art.tsx` |
| `Live`: the mascot or the logo face, alive | `apps/web/components/brand/live.tsx` |
| The strap around the head | `apps/web/lib/brand/strap.ts` |
| Movable parts, moods, acts | `rig.ts`, `acts.ts`, and `performer.ts` in `apps/web/lib/brand/` |
| Terminal and code windows | `apps/web/components/window.tsx` |
| Other projects’ logos | `apps/web/lib/logos.ts`, sources in [NOTICE](../NOTICE) |
| Colors, light and dark | `apps/web/app/brand.css` |
| Fonts and their licenses | `apps/web/fonts/`, loaded in `apps/web/app/fonts.ts` |
| Terminal messages | `docs` in `registry/items.ts` |
| Ready-made SVGs | [`docs/brand/`](brand/), written by `pnpm brand:assets` |

Change the art in `art.ts`, then run `pnpm brand:assets`. Never edit the SVGs by hand: `apps/web/test/brand.test.ts` fails when they differ, when an icon breaks the icon rule, or when a color pair loses its contrast.

## Logo

| | On light | On dark |
| --- | --- | --- |
| Face | [`mark.svg`](brand/mark.svg) | [`mark-on-dark.svg`](brand/mark-on-dark.svg) |
| Face and name | [`logo.svg`](brand/logo.svg) | [`logo-on-dark.svg`](brand/logo-on-dark.svg) |
| README banner | [`banner.svg`](brand/banner.svg) | [`banner-on-dark.svg`](brand/banner-on-dark.svg) |

- The face is three bars, one patch, one eye. The strap is a line chart.
- The name is lowercase `chartpatch` in the logo and Chartpatch in prose. A patch sits over the hole of the second “a”.
- Between 768 and 1023 px the site shows the face alone, because the seven sections need the room.
- On ink surfaces, such as the footer, use the reversed face: lime with an ink patch (`.brand-reversed`).

## Color

| Name | Light | Dark | Use |
| --- | --- | --- | --- |
| Lilac, the ground | `#dcd3ff` | `#1a113d` | Header, page titles, hero |
| Ink | `#241a4a` | `#f1ecff` | Text, icons |
| Patch lime | `#c9f26b` | `#c9f26b` | The patch, and one accent at a time |
| Pop pink | `#ffbad4` | `#5a2350` | One contrasting section or card |
| Stamp | `#b92f74` | `#ff8fbe` | “Refused” |
| Patch’s body | `#241a4a` | `#7d63f2` | The mascot |

Chart series use a darker violet, pink, and green on white, and lime, pink, and violet on ink. The first five stay apart for color-blind readers, and all twelve reach 3:1 on their card.

**Blocks never bring the brand along.** They wear whatever theme they land in. People who want these colors install `chartpatch-lilac`, which the registry build reads from `apps/web/app/brand.css`, so it always matches the site. `chartpatch-theme` keeps its neutral chart colors, from `apps/web/app/globals.css`. Block previews (`/preview/*`) stay neutral, so they show what a stock shadcn project gets.

## Type

| Font | Use |
| --- | --- |
| Dela Gothic One | Headlines and the logo. Never body text |
| Instrument Sans | Everything else |
| Geist Mono | Code, the terminal, and figures on the model’s side |
| Pixelify Sans | Only what the model sees, and only words: its 2 looks like an 8 |

All four are self-hosted under the SIL Open Font License 1.1.

**The user’s world is smooth and the model’s is dithered.** Where the two meet, the user’s side has flat color and solid lines, and the model’s has the same shapes in one ink: an 8×8 Bayer pattern of 4 px pixels (`apps/web/app/_home/dither.ts`). The grain never sits under text.

## Icons: one rule

**Solid ink, with exactly one piece in patch lime.** The lime piece is the part that matters: the bar being compared, the block you copied, the button you press. No outlines, gradients, or second accent. On dark, the ink turns lilac (`#a996ff`) so the lime still stands out.

There are 22, on a 48-unit grid:

<img src="brand/icons/bar.svg" alt="bar" width="36"> <img src="brand/icons/stacked.svg" alt="stacked" width="36"> <img src="brand/icons/grouped.svg" alt="grouped" width="36"> <img src="brand/icons/line.svg" alt="line" width="36"> <img src="brand/icons/area.svg" alt="area" width="36"> <img src="brand/icons/donut.svg" alt="donut" width="36"> <img src="brand/icons/scatter.svg" alt="scatter" width="36"> <img src="brand/icons/kpi.svg" alt="kpi" width="36"> <img src="brand/icons/table.svg" alt="table" width="36"> <img src="brand/icons/docs.svg" alt="docs" width="36"> <img src="brand/icons/gallery.svg" alt="gallery" width="36">

<img src="brand/icons/blocks.svg" alt="blocks" width="36"> <img src="brand/icons/studio.svg" alt="studio" width="36"> <img src="brand/icons/ask.svg" alt="ask" width="36"> <img src="brand/icons/dashboard.svg" alt="dashboard" width="36"> <img src="brand/icons/agents.svg" alt="agents" width="36"> <img src="brand/icons/no-peeking.svg" alt="no-peeking" width="36"> <img src="brand/icons/refused.svg" alt="refused" width="36"> <img src="brand/icons/undo.svg" alt="undo" width="36"> <img src="brand/icons/restyle.svg" alt="restyle" width="36"> <img src="brand/icons/dataset.svg" alt="dataset" width="36"> <img src="brand/icons/install.svg" alt="install" width="36">

Lucide icons stay for plain controls such as copy, menu, and close.

## Patch and its moods

The mascot is called Patch. Its eye, mouth, bars, and strap do the acting; the patch never comes off.

| Mood | | Where the site uses it |
| --- | --- | --- |
| `idle` | <img src="brand/moods/idle.svg" alt="" width="64"> | Hero, first chat message |
| `loading` | <img src="brand/moods/loading.svg" alt="" width="64"> | A demo page is loading |
| `happy` | <img src="brand/moods/happy.svg" alt="" width="64"> | An edit worked |
| `puzzled` | <img src="brand/moods/puzzled.svg" alt="" width="64"> | No search results, page error |
| `refused` | <img src="brand/moods/refused.svg" alt="" width="64"> | The validator said no |
| `no-peeking` | <img src="brand/moods/no-peeking.svg" alt="" width="64"> | Someone shows it the data, or a page does not exist |

### Patch is flat

**Patch and the logo are 2D, always.** No sides, no turned head, no shading. They may hop, lean a few degrees, stretch a little, and move their bars, all in the plane of the page. `apps/web/test/rig.test.ts` fails when the head changes shape while the strap moves.

Only the strap has depth. It is a loop around the head, and the chart line, the eyepatch, and the spare are fastened to it. They pass the edge of the head narrow and small, seen from the inside while they are behind it, and reach full size in front.

- On load the strap comes around from behind the left edge: first the chart, climbing across the face, then the eyepatch it pulls along. Never slide a patch in from the top or fade it in.
- Shown data, Patch gets a spare patch from behind the right edge.
- At rest every part lies exactly on the artwork in `art.ts`, so the still and the moving character never differ.

### What Patch does

Acts come from what it is made of: a head that is a bar chart, a strap that is a line chart, an eye that can be a donut.

| Act | What happens | When |
| --- | --- | --- |
| `blink`, `double blink`, `glance` | The usual signs of life | Between everything else |
| `recount` | The three bars bounce like a level meter | Idle; the logo does it on every new page |
| `tick` | Live data runs along the strap and the eye follows | Idle |
| `spin` | The strap goes once around the head | Idle; poke the eyepatch. Never the logo |
| `donut` | The eye fills up like a donut chart | Idle |
| `flap` | The eyepatch flips up. There is another one under it | Idle |
| `wink` | A happy eye and a hop | Someone copies something |
| `eye roll`, `squint`, `dance` | Seen it; does that axis start at zero; on the beat | Idle; point at the logo |
| `duck` | Drops out of sight, peeks over the edge, pops back up | Point at the logo |
| `hooray` | Two jumps | Press the logo |
| `nod`, `nope` | Yes, no | A chart edit worked, or the validator refused it |
| `dazzled`, `lights out` | Squints, or the pupil grows | Someone switches the theme |
| `ow` | Flinches | Someone pokes its eye |
| `breathe`, `startle` | Dozes off, wakes up | Nobody has touched the page for 28 seconds, then someone does |
| `compute` | Bars and strap at work, on a loop | A demo is loading |
| `rise` | Comes up over the edge | Someone reaches the footer |

`Live` plays them. Give it `idle` to pass the time, `watch` to follow the pointer, and `cues` to react to the page; anything can send a cue with `cue("wink")` from `apps/web/lib/brand/cue.ts`. An act takes less than five seconds and ends where it began. With reduced motion, Patch changes mood and looks around, and plays nothing.

**The logo keeps its strap and patch still.** That show belongs to the big Patch. In the header and the footer its eye and bars do the acting, in moves that show at 36 px: a different one each time someone points at it. In the icon set the lime piece is the one that moves, when someone points at its link or button.

The entrance must start at once. Whatever is heavy, such as charts further down, waits until it is over (`apps/web/app/_home/later.tsx`), and a busy page delays it but never skips it.

The speech bubble floats over the first bar with room on every side, tail toward the face. Never stretch the artwork to fit a space; crop it.

## In the terminal

The face is three block characters, and the patch and eye are two more. This is what the shadcn CLI prints:

```text
▃▅█ chartpatch
    rows sent to the model: 0
◗ ● bar-basic copied to your repo
    Render <BarBasic dataset={dataset} spec={spec} />. …
```

The CLI prints the messages of an item and everything it depends on. The banner therefore lives only on `chart-card`, which every block uses, so it appears once. Each block adds its own `◗ ●` line through `copied()` in `registry/items.ts`.

On the site, a command or a code file sits in a window: three dots, the third in patch lime, then the program or file name, then one copy button in the top right corner. An install command also has a copy icon in its own box.

## Other projects’ logos

GitHub and the projects in the home page’s logo strip appear with their own logos, in the text color and otherwise unchanged. The strip lists only what the blocks and packages use or are tested in. They name what Chartpatch works with, so never place them as customers or partners.

## Voice

Short, dry, sure of itself. The jokes are about charts and about not looking.

- Say what happened: “Refused. I kept the last good chart.”
- **Patch never quotes a value.** It stands in for a model that cannot see the rows, so it may say “36 rows” or “one line per region”, but not a revenue figure or which region won.
- Errors on the site are the validator’s own words, never rewritten for a laugh.
- No unsupported claims: no “first”, “official”, “100% accurate”, or invented customers ([SPEC §16.2](../SPEC.md)).
