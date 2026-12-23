# Hero loop recording script

Target: 10–15 s, under 1 MB, looping WebP or MP4 (H.264, no audio), 1440×900 captured, exported at 720 px wide. Synthetic data only; the "Scripted demo · sample data" badge stays visible.

Run against a production build in fixture mode (`pnpm build && pnpm --filter @chartpatch/web start`), light theme, reduced motion **off** (the reveal animation is part of the story).

| Time | Screen | Action |
| --- | --- | --- |
| 0.0–1.5 s | `/examples/chat`, empty conversation | Cursor moves to the starter "Show monthly revenue for the last 12 months" |
| 1.5–5.0 s | Chat | Click. Status line, then streamed narrative, then the chart skeleton, then the line chart |
| 5.0–8.0 s | Chat | Click "Show it as bars". The same card turns into bars; the note "presentation change, so no new query ran" appears |
| 8.0–10.5 s | `/charts/bar-stacked` (cut) | The stacked variant in the gallery |
| 10.5–13.5 s | Same page, code tab | Click "Copy"; the toast confirms; the `npx shadcn add` line is highlighted |
| 13.5–14.0 s | — | Cut back to frame 1 for a clean loop |

The SPEC wording is "make it stacked". The scripted chat currently offers "Show it as bars", not a stacked edit, so either record the bars step as above or add a scripted "Make it stacked" starter before recording. Do not caption a step that the demo does not actually perform.

Capture with Playwright's `recordVideo` or a screen recorder, then:

```bash
ffmpeg -i raw.webm -vf "fps=24,scale=720:-1:flags=lanczos" -loop 0 -q:v 60 hero.webp
ls -l hero.webp   # must be < 1,048,576 bytes
```
