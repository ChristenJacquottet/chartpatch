# Record the hero loop locally

Target a silent 10–15 second H.264 clip under 1 MB, captured at 1440×900 and exported at 720 px wide. Keep the **Scripted demo · sample data** badge visible throughout the chat. The gallery is a separate cut. The chat switches to bars, never to stacked bars.

Run `pnpm build:site` in fixture mode, then `pnpm --filter @chartpatch/web start`. Use the approved registry origin at build time if the install command will appear publicly. Leave live-data and demo redirects unset. In another terminal at the workspace root, run the following command with the local port.

```sh
pnpm exec tsx scripts/record-hero.ts 3000
```

The [capture script](../../scripts/record-hero.ts) uses the workspace Playwright browser, light theme and normal motion. It permits only the local origin and saves a raw WebM under a new `.release/launch-pack/capture-*` folder. It stops if the fixture badge leaves the frame after the edit or the copy action fails.

| Approximate time | Shot |
| --- | --- |
| 0–4 s | In `/examples/chat`, ask for monthly revenue over the last 12 months. Let the script finish streaming. |
| 4–8 s | Hold on the line, choose “Show it as bars” and show the same card redrawn. |
| 8–10 s | Cut to the gallery at `/charts/bar-stacked`. Hold on the stacked chart. |
| 10–13 s | Scroll to Install. Click “Copy install command” and hold on its checkmark above the usage example. |

With a local FFmpeg installation, substitute the printed file path below. Inspect the opening frames and adjust the seek to cut any loading frame. Check the duration, size, label, command origin and copy feedback before approval. Keep the result private until reviewed.

```sh
ffmpeg -ss 0.44 -i "<raw capture>" -an -vf "fps=24,scale=720:-2:flags=lanczos" -c:v libx264 -crf 17 -pix_fmt yuv420p -movflags +faststart .release/launch-pack/hero.mp4
ffprobe -v error -show_entries "stream=codec_name,width,height:format=duration,size" .release/launch-pack/hero.mp4
```
