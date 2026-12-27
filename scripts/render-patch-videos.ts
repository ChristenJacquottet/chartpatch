/**
 * Render the four launch videos starring Patch, frame by frame, with sound.
 *
 * Every frame is a pure function of time: no browser clock, no screen recording, no randomness.
 * Node writes the markup for a frame, headless Chromium photographs it as a PNG, and FFmpeg gets
 * the PNGs in order at exactly 30 fps. Two runs give the same pictures.
 *
 * Patch talks. Its lines, effects, and music come from ElevenLabs once and are then kept on disk
 * (patch-sound.ts), its mouth follows the recording (patch-mouth.ts), and the mix is made here too
 * (patch-mix.ts). What is heard is described in patch-cast.ts; when, next to each film's scenes.
 *
 * Patch is the site's own rig (apps/web/lib/brand), the errors are what `validateChart` returns, and
 * the callouts are what `summarizeInsights` returns. All data is synthetic: the datasets in fixtures/,
 * plus a few small ones written below. The charts are redrawn for video from that data; they are
 * illustrations, not recordings of the blocks.
 *
 * Usage: pnpm exec tsx scripts/render-patch-videos.ts [all|1|2|3|4] [option]
 *   Videos, contact sheets, and keyframes go to .release/gtm-pack/videos/ (ignored by git).
 *   --stills 0.5,2,7.1  writes only those moments, to .release/gtm-pack/stills/
 *   --cues              prints what is said and when, and renders nothing
 *   --remix             keeps the pictures of the last render and mixes the sound again
 *   --publish           also copies the videos, posters, and captions to apps/web/public/videos/
 *
 * Needs ffmpeg and ffprobe on PATH, and Playwright's Chromium.
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import { getHighDensitySeriesDataset } from "../apps/web/app/examples/high-density/dataset.ts";
import {
  AI_SDK,
  ASSISTANT_UI,
  GITHUB,
  type Logo,
  RECHARTS,
  SHADCN,
} from "../apps/web/lib/logos.ts";
import {
  type ChartDataset,
  type ChartSpec,
  summarizeInsights,
  validateChart,
  validateDataset,
} from "../packages/core/src/index.ts";
import { EFFECTS, type EffectName, MUSIC, VOICE } from "./patch-cast.ts";
import { type Mix, mix as mixSound, pulse, repeatBar } from "./patch-mix.ts";
import { lipSync, type Mouth, SILENT } from "./patch-mouth.ts";
import {
  music as compose,
  type Effect,
  effect,
  type Line,
  levels,
  type Music,
  type Phrase,
  speak,
} from "./patch-sound.ts";

const root = path.resolve(import.meta.dirname, "..");
const FPS = 30;

/* ---------- Brand (docs/brand.md) ---------- */

const LILAC = "#dcd3ff";
const INK = "#241a4a";
const LIME = "#c9f26b";
const PINK = "#ffbad4";
const STAMP = "#b92f74";
const PAPER = "#ffffff";
/** The dark ground, the card on it, and quiet text on ink. */
const NIGHT = "#1a113d";
const SLAB = "#2a1f5e";
const SOFT = "#cdc5ea";
const MUTED = "#5d5484";
/** Series colors, in their fixed order: on white, then on ink. */
const ON_WHITE = ["#5b3df0", "#d9488f", "#5b9a10", "#2b8fd6"] as const;

const DISPLAY = "Dela";
const TEXT = "Instrument";
const MONO = "GeistMono";
/** Only what the model sees. */
const PIXEL = "Pixelify";

/* ---------- Evidence: real datasets, real refusals, real callouts ---------- */

const fixture = (name: string) =>
  JSON.parse(readFileSync(path.join(root, "fixtures/datasets", `${name}.json`), "utf8")) as Dataset;
type Dataset = ChartDataset;

const num = (value: unknown) => Number(value);
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const compact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const count = new Intl.NumberFormat("en-US");

/** A hand-written synthetic dataset, checked like any other. */
function synthetic(id: string, fields: Dataset["fields"], rows: Dataset["rows"], key: string[]) {
  const checked = validateDataset({
    schemaVersion: "1",
    id,
    fields,
    rows,
    grain: "aggregated",
    primaryKey: key,
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: {
      provider: "fixture",
      resourceLabel: "Synthetic launch-video fixture",
      retrievedAt: "2026-10-31T12:00:00Z",
    },
    warnings: [],
  });
  if (!checked.ok) throw new Error(`${id}: ${checked.issues[0]?.message}`);
  return checked.value;
}
const dimension = (id: string, label: string) =>
  ({ id, label, type: "string", role: "dimension", nullable: false }) as const;

const averages = synthetic(
  "synthetic-average-revenue",
  [
    dimension("region", "Region"),
    {
      id: "avg_revenue",
      label: "Average revenue per account",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "avg",
    },
  ],
  [
    { region: "East", avg_revenue: 48_200 },
    { region: "West", avg_revenue: 31_400 },
    { region: "Central", avg_revenue: 61_800 },
    { region: "South", avg_revenue: 26_900 },
  ],
  ["region"],
);
/** The same win rates as the "Stack percentages" crime in the Analytics Workbench. */
const winRates = synthetic(
  "synthetic-win-rates",
  [
    dimension("region", "Region"),
    dimension("channel", "Channel"),
    {
      id: "win_rate",
      label: "Win rate",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "percent",
      percentScale: "whole",
      aggregation: "avg",
    },
  ],
  [
    { region: "East", channel: "Online", win_rate: 42 },
    { region: "East", channel: "Retail", win_rate: 38 },
    { region: "West", channel: "Online", win_rate: 46 },
    { region: "West", channel: "Retail", win_rate: 35 },
    { region: "Central", channel: "Online", win_rate: 39 },
    { region: "Central", channel: "Retail", win_rate: 41 },
  ],
  ["region", "channel"],
);
const byRegion = fixture("retail-monthly-revenue-by-region");
const combo = fixture("retail-combo-revenue-margin");
const funnel = fixture("retail-conversion-funnel");
const bridge = fixture("retail-profit-bridge");
const heat = fixture("retail-region-quarter-heatmap");

const spec = (dataset: Dataset, rest: Record<string, unknown>) =>
  ({
    schemaVersion: "1",
    id: "launch-video",
    datasetId: dataset.id,
    title: "Launch video",
    ...rest,
  }) as unknown as ChartSpec;
const bars = (category: string, measure: string, rest: Record<string, unknown> = {}) => ({
  type: "bar",
  category,
  measures: [measure],
  orientation: "vertical",
  stacking: "none",
  ...rest,
});

interface Refusal {
  code: string;
  message: string;
}
/** Asks the real validator. A bad chart that passes, or another code, stops the render. */
function refuse(code: string, dataset: Dataset, bad: Record<string, unknown>): Refusal {
  const result = validateChart(dataset, spec(dataset, bad));
  const issue = result.ok ? undefined : result.issues[0];
  if (issue?.code !== code) throw new Error(`Expected ${code}, got ${issue?.code ?? "a pass"}.`);
  return { code, message: issue.message };
}
const REFUSED = {
  donut: refuse("donut-not-additive", averages, {
    type: "donut",
    category: "region",
    value: "avg_revenue",
  }),
  stack: refuse(
    "stack-not-additive",
    winRates,
    bars("region", "win_rate", { series: "channel", stacking: "normal" }),
  ),
  twins: refuse("duplicate-keys", byRegion, bars("region", "revenue")),
  totals: refuse("waterfall-role-required", bridge, {
    type: "waterfall",
    category: "step",
    value: "amount",
  }),
};
if (!validateChart(averages, spec(averages, bars("region", "avg_revenue"))).ok)
  throw new Error("The repaired bar chart must pass.");

const callouts = summarizeInsights(
  byRegion,
  spec(byRegion, { type: "line", x: "month", measures: ["revenue"], series: "region" }),
).uiInsights;
const callout = (kind: string) => {
  const found = callouts.find((c) => c.kind === kind);
  if (!found) throw new Error(`No ${kind} callout.`);
  return found;
};

/** What the model is given about `byRegion`: the fields, in the words of `summarizeDataset`. */
const revenueField = byRegion.fields.find((f) => f.id === "revenue")!;
const SEES = [
  `revenue: ${[revenueField.type, revenueField.unit, revenueField.currency, revenueField.aggregation].join(", ")}`,
  `rowCount: ${byRegion.rows.length}`,
  `completeness: ${byRegion.completeness.status}`,
];
const REGIONS = ["East", "Central", "West"] as const;
const series = REGIONS.map((name) =>
  byRegion.rows.filter((r) => r.region === name).map((r) => num(r.revenue)),
);
const TOTAL = usd.format(series.flat().reduce((sum, v) => sum + v, 0));

/* ---------- Motion ---------- */

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const outCubic = (t: number) => 1 - (1 - t) ** 3;
const outExpo = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));
const inOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
/** How far along a move is, 0 to 1, from `at` for `length` seconds. */
const during = (t: number, at: number, length: number) => clamp((t - at) / length);

/** A damped spring from 0 to 1, solved exactly, so any frame can be drawn without the last one. */
function spring(t: number, at: number, hz = 2.7, damping = 0.56) {
  const s = t - at;
  if (s <= 0) return 0;
  const w = 2 * Math.PI * hz;
  const wd = w * Math.sqrt(1 - damping ** 2);
  return (
    1 - Math.exp(-damping * w * s) * (Math.cos(wd * s) + ((damping * w) / wd) * Math.sin(wd * s))
  );
}

/** A value that moves to the next stop at each stop's time. */
function track(t: number, stops: readonly (readonly [at: number, value: number])[], length = 0.6) {
  let value = stops[0]![1];
  for (const [at, next] of stops.slice(1)) value = lerp(value, next, inOut(during(t, at, length)));
  return value;
}

/** A jolt after something heavy lands. */
function jolt(t: number, at: number, strength = 22) {
  const s = t - at;
  if (s < 0 || s > 0.5) return [0, 0] as const;
  const left = strength * Math.exp(-9 * s);
  return [Math.sin(s * 71) * left, Math.cos(s * 57) * left * 0.8] as const;
}

const channels = (hex: string) =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
function mix(a: string, b: string, t: number) {
  const [from, to] = [channels(a), channels(b)];
  return `#${from
    .map((v, i) =>
      Math.round(lerp(v, to[i]!, clamp(t)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/* ---------- Markup ---------- */

type Style = Record<string, string | number>;
const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const css = (style: Style) =>
  Object.entries(style)
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
const n = (v: number) => Math.round(v * 100) / 100;

/** Something at a place. `text` marks words that must stay inside the safe area. */
function box(
  [x, y, w, h]: readonly [x: number, y: number, w?: number | undefined, h?: number | undefined],
  style: Style,
  body = "",
  text = false,
) {
  const place: Style = { position: "absolute", left: `${n(x)}px`, top: `${n(y)}px` };
  if (w !== undefined) place.width = `${n(w)}px`;
  if (h !== undefined) place.height = `${n(h)}px`;
  return `<div${text ? " data-words" : ""} style="${css({ ...place, ...style })}">${body}</div>`;
}
const type = (font: string, size: number, color: string, rest: Style = {}): Style => ({
  "font-family": font,
  "font-size": `${n(size)}px`,
  color,
  "white-space": "pre",
  "line-height": 1.2,
  ...(font === DISPLAY ? { "letter-spacing": "-0.025em" } : {}),
  ...(font === TEXT ? { "font-weight": 700 } : {}),
  // Its "fi" ligature reads as an A.
  ...(font === PIXEL ? { "font-weight": 700, "font-variant-ligatures": "none" } : {}),
  ...rest,
});
const svg = (
  [x, y, w, h]: readonly [number, number, number, number],
  viewBox: string,
  body: string,
  style: Style = {},
) =>
  `<svg viewBox="${viewBox}" style="${css({ position: "absolute", left: `${n(x)}px`, top: `${n(y)}px`, width: `${n(w)}px`, height: `${n(h)}px`, overflow: "visible", ...style })}">${body}</svg>`;

/** Springs into place: from below, a little small, a little tilted. */
function pop(t: number, at: number, { from = 0.7, rise = 50, tilt = 0, hz = 2.7 } = {}): Style {
  const s = spring(t, at, hz);
  return {
    opacity: n(during(t, at, 0.07)),
    transform: `translateY(${n(rise * (1 - s))}px) rotate(${n(tilt * (1 - s))}deg) scale(${n(lerp(from, 1, s))})`,
  };
}

/**
 * A headline that lands word by word. Words in [brackets] sit on a colored slip. A time below
 * zero means the words are already there on the first frame.
 */
function headline(
  t: number,
  at: number,
  [x, y]: readonly [number, number],
  size: number,
  lines: readonly string[],
  { color = INK, slip = LIME, step = 0.07, leading = 1.1 } = {},
) {
  let i = 0;
  const rows = lines.map((line) => {
    const words = [...line.matchAll(/\[([^\]]+)\]|([^\s[]+)/g)].map(([, marked, plain]) => {
      const when = at + step * i++;
      const s = spring(t, when, 2.9, marked ? 0.5 : 0.6);
      const style: Style = {
        display: "inline-block",
        opacity: n(during(t, when, 0.06)),
        "transform-origin": "50% 80%",
        transform: marked
          ? `rotate(${n(lerp(-14, -2.2, s))}deg) scale(${n(lerp(1.9, 1, s))})`
          : `translateY(${n((1 - s) * 0.55 * size)}px) scale(${n(lerp(0.8, 1, s))})`,
      };
      if (marked)
        Object.assign(style, {
          background: slip,
          color: slip === STAMP ? PAPER : INK,
          border: `${n(size * 0.045)}px solid ${INK}`,
          "border-radius": `${n(size * 0.16)}px`,
          padding: `0 ${n(size * 0.15)}px ${n(size * 0.12)}px`,
          margin: `0 ${n(size * -0.02)}px`,
          "line-height": 1.12,
        });
      return `<span data-words style="${css(style)}">${esc(marked ?? plain ?? "")}</span>`;
    });
    return `<div style="height:${n(size * leading)}px;display:flex;align-items:center;gap:${n(size * 0.24)}px">${words.join("")}</div>`;
  });
  return box([x, y], type(DISPLAY, size, color), rows.join(""));
}

type Span = readonly [text: string, color: string];
/** Text being typed. What is still to come takes up its room, so nothing moves. */
function typed(t: number, at: number, speed: number, spans: readonly Span[], caret = LIME) {
  let left = Math.max(0, Math.floor((t - at) * speed));
  const all = spans.reduce((sum, [text]) => sum + text.length, 0);
  const typing = left < all && t >= at;
  let placed = false;
  const parts = spans.map(([text, color]) => {
    const shown = text.slice(0, left);
    const rest = text.slice(left);
    left = Math.max(0, left - text.length);
    const mark =
      rest && !placed && typing
        ? `<span style="position:absolute;width:.5em;height:1.05em;margin-left:.06em;background:${caret}"></span>`
        : "";
    if (rest) placed = true;
    return `<span style="color:${color}">${esc(shown)}</span>${mark}<span style="visibility:hidden">${esc(rest)}</span>`;
  });
  return parts.join("");
}

const card = (style: Style = {}): Style => ({
  background: PAPER,
  border: `5px solid ${INK}`,
  "border-radius": "28px",
  "box-sizing": "border-box",
  overflow: "hidden",
  ...style,
});

/** The proof, on a lime slip with a beating dot. */
function pill(
  t: number,
  at: number,
  [x, y]: readonly [number, number],
  size: number,
  text = "rows sent to the model: 0",
) {
  const beat = 1 + 0.28 * Math.max(0, Math.sin((t - at) * 6.2));
  return box(
    [x, y],
    {
      ...type(MONO, size, INK, { "font-weight": 700, "letter-spacing": "-0.02em" }),
      background: LIME,
      border: `5px solid ${INK}`,
      "border-radius": "99px",
      padding: `${n(size * 0.36)}px ${n(size * 0.8)}px`,
      display: "flex",
      "align-items": "center",
      gap: `${n(size * 0.5)}px`,
      ...pop(t, at, { tilt: 5 }),
    },
    `<i style="width:${n(size * 0.42)}px;height:${n(size * 0.42)}px;border-radius:50%;background:${INK};transform:scale(${n(beat)})"></i>${esc(text)}`,
    true,
  );
}

/** Slams down at `at`, throws lines, and shakes whatever `jolt` is applied to. */
function stamp(
  t: number,
  at: number,
  [cx, cy]: readonly [number, number],
  size: number,
  word = "REFUSED",
) {
  if (t < at) return "";
  const hit = outExpo(during(t, at, 0.2));
  const burst = during(t, at + 0.06, 0.32);
  const rays = Array.from({ length: 18 }, (_, i) => {
    const a = (i / 18) * 2 * Math.PI + 0.1;
    const [near, far] = [size * (2.1 + burst * 1.1), size * (2.4 + burst * 1.8)];
    return `M${n(Math.cos(a) * near * 1.35)} ${n(Math.sin(a) * near * 0.72)}L${n(Math.cos(a) * far * 1.35)} ${n(Math.sin(a) * far * 0.72)}`;
  }).join("");
  const lines =
    burst > 0 && burst < 1
      ? svg(
          [cx, cy, 1, 1],
          "0 0 1 1",
          `<path d="${rays}" stroke="${STAMP}" stroke-width="${n(size * 0.12 * (1 - burst))}" stroke-linecap="round" fill="none"/>`,
        )
      : "";
  return (
    lines +
    box(
      [cx, cy],
      {
        ...type(DISPLAY, size, STAMP, { "line-height": 1, "letter-spacing": "0" }),
        background: PINK,
        border: `${n(size * 0.13)}px solid ${STAMP}`,
        "border-radius": `${n(size * 0.24)}px`,
        "box-shadow": `0 0 0 ${n(size * 0.07)}px ${PAPER}`,
        padding: `${n(size * 0.16)}px ${n(size * 0.3)}px ${n(size * 0.24)}px`,
        opacity: n(during(t, at, 0.05)),
        transform: `translate(-50%,-50%) rotate(${n(lerp(-24, -9, hit))}deg) scale(${n(lerp(2.7, 1, hit))})`,
      },
      word,
      true,
    )
  );
}

const DOTS = (color: string, size: number) =>
  [color, color, LIME]
    .map(
      (c) => `<i style="width:${size}px;height:${size}px;border-radius:50%;background:${c}"></i>`,
    )
    .join("");

/** A terminal running the shadcn CLI, and the lines the registry prints when it is done. */
function terminal(
  t: number,
  at: number,
  [x, y, w]: readonly [number, number, number],
  size: number,
  item: string,
) {
  const command: Span[] = [
    ["$ ", LIME],
    ["npx shadcn add\n", PAPER],
    [`  https://chartpatch.dev/r/${item}.json`, LIME],
  ];
  const typedAt = at + 0.3;
  const speed = 62;
  const done = typedAt + (command.reduce((s, [text]) => s + text.length, 0) + 6) / speed;
  const reply = (delay: number, body: string) =>
    `<div style="opacity:${during(t, done + delay, 0.05)}">${body}</div>`;
  const u = size * 0.5;
  // The face as the CLI prints it: three blocks, then the patch and the eye.
  const face = `<svg width="${n(u * 3.6)}" height="${n(size)}" viewBox="0 0 36 20" style="vertical-align:-.12em"><path d="M0 20v-8h10v8ZM12 20V7h10v13ZM24 20V0h10v20Z" fill="${LIME}"/></svg>`;
  const eyes = `<svg width="${n(u * 3.6)}" height="${n(size)}" viewBox="0 0 36 20" style="vertical-align:-.12em"><path d="M4 2a8 8 0 0 1 0 16Z" fill="${LIME}"/><circle cx="25" cy="10" r="7" fill="${PAPER}"/></svg>`;
  return box(
    [x, y, w],
    {
      ...card({ background: "#0d0820", "border-color": "#a996ff" }),
      ...pop(t, at, { rise: 90 }),
    },
    `<div style="display:flex;gap:${n(size * 0.3)}px;align-items:center;padding:${n(size * 0.5)}px ${n(size * 0.75)}px;background:${SLAB}">${DOTS("#6d5f9e", n(size * 0.42))}</div>
<div style="${css({ ...type(MONO, size, PAPER, { "line-height": 1.42, "letter-spacing": "-0.03em", "font-weight": 600 }), padding: `${n(size * 0.6)}px ${n(size * 0.75)}px ${n(size * 0.75)}px`, position: "relative" })}"><div data-words>${typed(t, typedAt, speed, command)}</div>
${reply(0, `<span style="display:block;height:${n(size * 0.4)}px"></span>${face} chartpatch`)}${reply(0.16, `<span style="color:${SOFT}">${" ".repeat(4)}rows sent to the model: 0</span>`)}${reply(0.32, `${eyes} <span data-words>${item} copied to your repo</span>`)}</div>`,
  );
}

/** A `CHART_INVALID` result: the code and the message, exactly as the validator wrote them. */
function refusal(
  t: number,
  at: number,
  [x, y, w]: readonly [number, number, number],
  size: number,
  { code, message }: Refusal,
) {
  return box(
    [x, y, w],
    {
      ...card({ background: NIGHT, "border-radius": "24px" }),
      padding: `${n(size * 0.62)}px ${n(size * 0.8)}px ${n(size * 0.72)}px`,
      ...pop(t, at, { rise: 120 }),
    },
    `<div data-words style="${css(type(MONO, size * 0.76, PINK, { "font-weight": 700 }))}">CHART_INVALID</div>
<div data-words style="${css(type(MONO, size * 1.18, LIME, { "font-weight": 700, "letter-spacing": "-0.03em", margin: `${n(size * 0.1)}px 0 ${n(size * 0.22)}px` }))}">${code}</div>
<div data-words style="${css(type(TEXT, size, PAPER, { "white-space": "normal", "font-weight": 600, "line-height": 1.28 }))}">${esc(message)}</div>`,
  );
}

const logo = (art: Logo, height: number, color: string) => {
  const [, , w = 1, h = 1] = art.viewBox.split(" ").map(Number);
  const lines = art.lines
    ? `<path d="${art.lines.d}" fill="none" stroke="${color}" stroke-width="${art.lines.width}"/>`
    : "";
  return `<svg viewBox="${art.viewBox}" style="height:${n(height)}px;width:${n((height * w) / h)}px;flex:none"><path d="${art.d}" fill="${color}" fill-rule="evenodd"/>${lines}</svg>`;
};

/* ---------- Patch ---------- */

/**
 * The parts of the site's rig used here. It is loaded at run time because the site resolves
 * imports without file extensions, which this folder's TypeScript settings do not allow.
 */
type Pose = Record<string, number>;
type Mood = "idle" | "happy" | "puzzled" | "refused" | "no-peeking";
type Act =
  | "arrive"
  | "blink"
  | "dance"
  | "donut"
  | "eye roll"
  | "flap"
  | "glance"
  | "hooray"
  | "nod"
  | "nope"
  | "recount"
  | "rise"
  | "spin"
  | "squint"
  | "startle"
  | "tick"
  | "wink";
interface Figure {
  patch: string;
  patchOutline: number;
  strapWidth: number;
  eye: { x: number; y: number; r: number };
  pupil: { x: number; y: number; r: number };
  below: number;
}
interface Rig {
  FIGURES: { patch: Figure };
  draw: (figure: Figure, pose: Pose) => Record<string, string>;
}
interface Acts {
  ACTS: Record<Act, object>;
  MOOD_POSES: Record<Mood, Pose>;
  duration: (act: object) => number;
  pose: (...layers: Pose[]) => Pose;
  sample: (act: object, ms: number) => Pose;
}
const brand = (file: string): Promise<unknown> =>
  import(new URL(`../apps/web/lib/brand/${file}.ts`, import.meta.url).href);
const rig = (await brand("rig")) as Rig;
const acts = (await brand("acts")) as Acts;

/** The whole mascot, with a body long enough to leave by the bottom of any picture. */
const FIGURE: Figure = { ...rig.FIGURES.patch, below: 3000 };

interface Role {
  moods: readonly (readonly [at: number, mood: Mood])[];
  acts?: readonly (readonly [at: number, act: Act])[];
  /** Where it looks from a moment on, or `null` for wherever its mood looks. */
  looks?: readonly (readonly [at: number, to: readonly [number, number] | null])[];
  /** Its mouth, when it has something to say. */
  mouth?: (t: number) => Mouth;
}

/** Lands a little past the goal and comes back, as on the site (lib/brand/performer.ts). */
const settle = (t: number) => 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2;

function poseAt(t: number, role: Role): Pose {
  let now = acts.pose(acts.MOOD_POSES[role.moods[0]![1]]);
  for (const [at, mood] of role.moods.slice(1)) {
    if (t < at) break;
    const next = acts.pose(acts.MOOD_POSES[mood]);
    const k = settle(during(t, at, 0.42));
    now = Object.fromEntries(Object.keys(next).map((c) => [c, lerp(now[c]!, next[c]!, k)]));
  }
  const rest = { x: now.lookX!, y: now.lookY! };
  let eye = rest;
  for (const [at, to] of role.looks ?? []) {
    const k = inOut(during(t, at, 0.24));
    const goal = to ? { x: to[0], y: to[1] } : rest;
    eye = { x: lerp(eye.x, goal.x, k), y: lerp(eye.y, goal.y, k) };
  }
  const played = (role.acts ?? []).map(
    ([at, name]) => [at, at + acts.duration(acts.ACTS[name]) / 1000, name] as const,
  );
  const layers = played
    .filter(([from, to]) => t >= from && t <= to)
    .map(([from, , name]) => acts.sample(acts.ACTS[name], (t - from) * 1000));
  // Blinks between everything else, on a steady beat.
  const beat = 1.3 + Math.floor((t - 1.3) / 2.3) * 2.3;
  const busy = played.some(([from, to]) => beat < to + 0.1 && beat + 0.3 > from);
  if (t >= 1.3 && !busy && now.lid! < 0.1)
    layers.push(acts.sample(acts.ACTS.blink, (t - beat) * 1000));
  if (role.mouth) layers.push(speaking(t, role.mouth));
  return acts.pose({ ...now, lookX: eye.x, lookY: eye.y }, ...layers);
}

/** Talking moves the whole head: it is a bar chart, so its bars follow the voice like a meter. */
function speaking(t: number, mouth: (t: number) => Mouth): Pose {
  const { energy, talking } = mouth(t);
  return {
    stretch: 0.02 * energy,
    hop: -5 * energy,
    lean: 1.1 * talking * Math.sin(t * 2.3),
    bar1: -11 * energy,
    bar2: -17 * mouth(t - 0.05).energy,
    bar3: -24 * mouth(t - 0.1).energy,
  };
}

/**
 * The mouth. At rest it is the mood's own line; talking, the line parts into two lips with a tongue
 * behind them. Surprise (the rig's `gape`) opens the same mouth.
 */
function lips(pose: Pose, said: Mouth, look: Look) {
  const gape = clamp(pose.gape!);
  const open = Math.max(said.open, gape);
  const loose = Math.max(said.talking, clamp(gape * 5));
  const wide = lerp(said.wide, -0.7, gape);
  // The mood's line, as the ends and the two handles of a curve.
  const [x, y, end] = [pose.mouthX!, pose.mouthY!, pose.endX!];
  const bend = pose.bendY! - pose.endY! / 2;
  const rest = {
    left: [x, y],
    right: [x + end, y + pose.endY!],
    in: [x + (pose.bendX! * 2) / 3, y + (pose.bendY! * 2) / 3],
    out: [
      x + end + ((pose.bendX! - end) * 2) / 3,
      y + pose.endY! + ((pose.bendY! - pose.endY!) * 2) / 3,
    ],
  } as const;
  const [cx, cy] = [x + end / 2, y + pose.endY! / 2 + bend * 0.3 - open * 18];
  const half = 60 + wide * (wide > 0 ? 18 : 26);
  // A smile stays a smile and a scowl a scowl while it talks.
  const mood = bend * 0.42;
  const part = (from: number, to: number) => n(lerp(from, to, loose));
  const [lx, ly] = [part(rest.left[0], cx - half), part(rest.left[1], cy - mood * 0.4)];
  const [rx, ry] = [part(rest.right[0], cx + half), part(rest.right[1], cy - mood * 0.4)];
  // Round lips bow up as much as down; spread lips stay flat on top.
  const up = mood - open * lerp(44, 14, (wide + 1) / 2);
  const down = mood + open * lerp(132, 122, (wide + 1) / 2);
  const tuck = lerp(0.02, 0.24, (wide + 1) / 2) * half;
  const curve = (by: number) => ({
    in: `${part(rest.in[0], cx - half + tuck)} ${part(rest.in[1], cy + by)}`,
    out: `${part(rest.out[0], cx + half - tuck)} ${part(rest.out[1], cy + by)}`,
  });
  const [above, below] = [curve(up), curve(down)];
  const d = `M${lx} ${ly}C${above.in} ${above.out} ${rx} ${ry}C${below.out} ${below.in} ${lx} ${ly}Z`;
  const line = `stroke="${look.mouth}" stroke-width="${n(lerp(16, 13, loose))}" stroke-linecap="round" stroke-linejoin="round"`;
  if (open < 0.04) return `<path d="${d}" fill="${look.mouth}" ${line}/>`;
  // Named after its own outline, so two drawings of one frame never share the wrong clip.
  const id = `m${d.replaceAll(/[^0-9]/g, "")}`;
  const tongue = cy + down * 0.75 + 30 - open * 34;
  return `<clipPath id="${id}"><path d="${d}"/></clipPath><path d="${d}" fill="${look.throat}"/><g clip-path="url(#${id})"><ellipse cx="${n(cx + 4)}" cy="${n(tongue)}" rx="${n(half * 0.72)}" ry="36" fill="${PINK}"/></g><path d="${d}" fill="none" ${line}/>`;
}

interface Look {
  body: string;
  line: string;
  mouth: string;
  /** Behind the lips. */
  throat: string;
}
const BY_DAY: Look = { body: INK, line: INK, mouth: PAPER, throat: STAMP };
const BY_NIGHT: Look = { body: "#7d63f2", line: "#1a1238", mouth: "#1a1238", throat: "#1a1238" };
const dusk = (k: number): Look => ({
  body: mix(BY_DAY.body, BY_NIGHT.body, k),
  line: mix(BY_DAY.line, BY_NIGHT.line, k),
  mouth: mix(BY_DAY.mouth, BY_NIGHT.mouth, k),
  throat: mix(BY_DAY.throat, BY_NIGHT.throat, k),
});

/** Draws Patch as components/brand/live.tsx does: flat, with a strap that goes around. */
function patch(
  t: number,
  role: Role,
  [x, y, size]: readonly [number, number, number],
  look: Look = BY_DAY,
) {
  const pose = poseAt(t, role);
  const d = rig.draw(FIGURE, pose);
  const { eye, pupil, strapWidth } = FIGURE;
  const inside = mix(look.line, LIME, 0.62);
  const outlined = (width: number, fill: string) =>
    `fill="${fill}" stroke="${look.line}" stroke-width="${width}" stroke-linejoin="round" paint-order="stroke"`;
  const stitch = `fill="none" stroke="${look.line}" stroke-width="6" stroke-dasharray="14 10" stroke-linejoin="round"`;
  const band = `fill="none" stroke-width="${strapWidth}" stroke-linejoin="round"`;
  const drawn = `fill="none" stroke="${look.mouth}" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"`;
  const [a, b] = FIGURE.patch.match(/-?[\d.]+ -?[\d.]+/g)!.map((p) => p.split(" ").map(Number));
  const [ex, ey] = [(a![0]! + b![0]!) / 2, (a![1]! + b![1]!) / 2];
  const p = (name: string, attributes: string) =>
    d[name] ? `<path d="${d[name]}" ${attributes}/>` : "";
  return svg(
    [x, y, size, size],
    "0 0 640 640",
    `<g transform="${d.root}">
${p("spareBack", outlined(10, inside))}${p("strapBack", `${band} stroke="${inside}"`)}${p("patchBack", outlined(FIGURE.patchOutline, inside))}
${p("body", `fill="${look.body}"`)}
<circle cx="${eye.x}" cy="${eye.y}" r="${eye.r}" fill="#fff"/>
<g transform="${d.pupil}"><circle r="${pupil.r}" fill="${INK}"/><circle r="${pupil.r * 0.62}" fill="none" stroke="${LIME}" stroke-width="${pupil.r * 0.42}" pathLength="1" stroke-dasharray="${d.donut}" transform="rotate(-90)"/><circle cx="16" cy="-18" r="14" fill="#fff"/></g>
${p("lid", `fill="${look.body}"`)}${p("arc", drawn)}${lips(pose, role.mouth?.(t) ?? SILENT, look)}
${p("spare", outlined(10, LIME))}${p("spareStitch", stitch)}${p("strap", `${band} stroke="${LIME}"`)}
<g transform="translate(${ex} ${ey}) scale(.58) translate(${-ex} ${-ey})">${p("under", outlined(FIGURE.patchOutline, LIME))}${p("underStitch", stitch)}</g>
<g transform="${d.flap}">${p("patch", outlined(FIGURE.patchOutline, LIME))}${p("stitch", stitch)}${p("lining", `fill="${inside}"`)}</g>
</g>`,
  );
}

/**
 * What Patch says, over its first bar, with the tail toward its face. Never a cell value. Each word
 * appears as it is spoken, so the bubble never gives away the joke.
 */
function bubble(
  t: number,
  { words }: Pick<Phrase, "words">,
  until: number,
  [px, py, size]: readonly [number, number, number],
  width: number,
  type_ = 36,
) {
  const at = words[0]!.from - 0.14;
  if (t < at || t > until + 0.12) return "";
  const text = words
    .map(({ text: word, from }) =>
      t >= from - 0.05 ? esc(word) : `<span style="visibility:hidden">${esc(word)}</span>`,
    )
    .join(" ");
  const s = spring(t, at, 3.1, 0.55) * (1 - during(t, until, 0.12));
  const [right, bottom] = [px + 0.3125 * size - 14, py + 0.42 * size - 40];
  return `<div style="${css({ position: "absolute", left: `${n(right - width)}px`, bottom: `calc(100% - ${n(bottom)}px)`, width: `${width}px`, "box-sizing": "border-box", padding: "18px 24px 20px", background: PAPER, border: `5px solid ${INK}`, "border-radius": "28px", "transform-origin": "calc(100% - 30px) calc(100% + 28px)", transform: `scale(${n(s)})`, ...type(TEXT, type_, INK, { "white-space": "normal", "line-height": 1.18, "text-wrap": "balance" }) })}"><span data-words>${text}</span><svg viewBox="0 0 40 30" style="position:absolute;top:100%;right:26px;width:48px;height:36px;overflow:visible"><path d="M2 -2H26V6H2Z" fill="${PAPER}"/><path d="M2 2C5 14 18 26 38 28 28 21 25 11 26 2" fill="${PAPER}" stroke="${INK}" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/></svg></div>`;
}

/* ---------- Charts, redrawn for video. `k` runs 0 to 1 while a chart draws itself. ---------- */

type Size = readonly [w: number, h: number];
const label = (
  x: number,
  y: number,
  size: number,
  text: string,
  { fill = INK, anchor = "middle", font = TEXT, weight = 700, opacity = 1 } = {},
) =>
  `<text x="${n(x)}" y="${n(y)}" font-family="${font}" font-size="${n(size)}" font-weight="${font === DISPLAY ? 400 : weight}" fill="${fill}" text-anchor="${anchor}" opacity="${n(opacity)}">${esc(text)}</text>`;
const rect = (x: number, y: number, w: number, h: number, fill: string, r = 8) =>
  h < 0.5
    ? ""
    : `<path d="M${n(x)} ${n(y + h)}v${n(-(h - Math.min(r, h)))}q0 ${n(-Math.min(r, h))} ${r} ${n(-Math.min(r, h))}h${n(w - 2 * r)}q${r} 0 ${r} ${n(Math.min(r, h))}v${n(h - Math.min(r, h))}Z" fill="${fill}"/>`;
const grid = (w: number, ys: readonly number[], color = INK) =>
  ys
    .map(
      (y) =>
        `<path d="M0 ${n(y)}H${n(w)}" stroke="${color}" stroke-opacity=".12" stroke-width="2"/>`,
    )
    .join("");

const AVERAGES = averages.rows.map((r) => ({
  name: String(r.region),
  value: num(r.avg_revenue),
}));

function donut([w, h]: Size, k: number, center: readonly string[], names = 1) {
  const total = AVERAGES.reduce((sum, d) => sum + d.value, 0);
  const r = Math.min(w, h) * lerp(0.355, 0.315, names);
  const width = r * 0.62;
  const [cx, cy] = [w / 2, h / 2];
  let from = 0;
  const slices = AVERAGES.map((d, i) => {
    const share = d.value / total;
    const [a0, a1] = [from, from + share];
    from = a1;
    const end = Math.min(a1, k);
    if (end <= a0) return "";
    const at = (a: number, radius: number) =>
      [cx + radius * Math.sin(a * 2 * Math.PI), cy - radius * Math.cos(a * 2 * Math.PI)] as const;
    const [p, q] = [at(a0 + 0.004, r), at(Math.max(a0 + 0.005, end - 0.004), r)];
    const middle = (a0 + a1) / 2;
    const [tx, ty] = at(middle, r);
    const [nx, ny] = at(middle, r + width * 0.5 + r * 0.2);
    const shown = during(k, a1 - 0.02, 0.02);
    return `<path d="M${n(p[0])} ${n(p[1])}A${n(r)} ${n(r)} 0 ${end - a0 > 0.5 ? 1 : 0} 1 ${n(q[0])} ${n(q[1])}" fill="none" stroke="${ON_WHITE[i]}" stroke-width="${n(width)}"/>${label(tx, ty + r * 0.09, r * 0.27, `${Math.round(share * 100)}%`, { fill: PAPER, opacity: shown })}${label(nx, ny + r * 0.08, r * 0.22, d.name, { opacity: shown * names, anchor: nx > cx ? "start" : "end" })}`;
  });
  return (
    slices.join("") +
    center
      .map((line, i) =>
        label(cx, cy + r * (0.12 + (i - (center.length - 1) / 2) * 0.32), r * 0.32, line, {
          font: DISPLAY,
          opacity: k,
        }),
      )
      .join("")
  );
}

function averageBars(t: number, at: number, [w, h]: Size) {
  const top = Math.max(...AVERAGES.map((d) => d.value));
  const floor = h - 52;
  const slot = w / AVERAGES.length;
  const wide = slot * 0.6;
  const drawn = AVERAGES.map((d, i) => {
    const k = Math.max(0, spring(t, at + i * 0.09, 2.2, 0.6));
    const tall = (d.value / top) * (floor - 62) * k;
    const x = slot * i + (slot - wide) / 2;
    return `${rect(x, floor - tall, wide, tall, ON_WHITE[0], 12)}${label(x + wide / 2, floor - tall - 16, 36, compact.format(d.value * outCubic(during(t, at + i * 0.09, 0.5))), { opacity: clamp(k * 2) })}${label(x + wide / 2, floor + 42, 33, d.name, { fill: MUTED })}`;
  });
  return `${grid(
    w,
    [0.25, 0.5, 0.75, 1].map((q) => floor - q * (floor - 62)),
  )}<path d="M0 ${floor}H${w}" stroke="${INK}" stroke-width="4"/>${drawn.join("")}`;
}

const MONTHS = byRegion.rows
  .filter((r) => r.region === "East")
  .map((r) =>
    new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(
      new Date(String(r.month)),
    ),
  );

/** Three regions, twelve months. With `turn` above 0 the lines become stacked months of bars. */
function regionLines([w, h]: Size, k: number, { type: size = 28, names = 150 } = {}) {
  const [low, high] = [90_000, 160_000];
  const floor = h - size * 1.7;
  const right = w - names;
  const x = (i: number) => (right * i) / (MONTHS.length - 1);
  const y = (v: number) => floor - ((v - low) / (high - low)) * (floor - 14);
  const reach = k * (MONTHS.length - 1);
  // Lines that end close together still get names of their own, a line of text apart.
  const ends = series.map((values, s) => ({ s, y: y(values.at(-1)!) })).sort((a, b) => a.y - b.y);
  ends.forEach((end, i) => {
    const above = ends[i - 1];
    if (above) end.y = Math.max(end.y, above.y + size * 1.12);
  });
  const lines = series.map((values, s) => {
    const points = values.slice(0, Math.floor(reach) + 1).map((v, i) => [x(i), y(v)] as const);
    const i = Math.floor(reach);
    const next = values[i + 1];
    const tip =
      next === undefined
        ? points.at(-1)!
        : ([x(reach), y(lerp(values[i]!, next, reach - i))] as const);
    const d = [...points, tip].map((p) => `${n(p[0])} ${n(p[1])}`).join("L");
    return `<path d="M${d}" fill="none" stroke="${ON_WHITE[s]}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${n(tip[0])}" cy="${n(tip[1])}" r="12" fill="${ON_WHITE[s]}" stroke="${PAPER}" stroke-width="4"/>${label(right + 26, ends.find((end) => end.s === s)!.y + size * 0.35, size, REGIONS[s]!, { anchor: "start", opacity: during(k, 0.9, 0.1) })}`;
  });
  const ticks = [100_000, 120_000, 140_000, 160_000];
  return `${grid(right, ticks.map(y))}${MONTHS.map((m, i) =>
    i % 3 === 0 || i === MONTHS.length - 1
      ? label(x(i), h - 4, size * 0.86, m, { fill: MUTED, anchor: i === 0 ? "start" : "middle" })
      : "",
  ).join("")}${lines.join("")}`;
}

/** One dithered pixel is on when its gray is darker than this. The site's #how section does it. */
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28,
  52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7,
  39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => (v + 0.5) / 64);
const threshold = (x: number, y: number) => BAYER[(y % 8) * 8 + (x % 8)]!;
/** Pixels as one path. */
function pixels(cols: number, rows: number, px: number, on: (x: number, y: number) => boolean) {
  let d = "";
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (!on(x, y)) continue;
      let run = 1;
      while (x + run < cols && on(x + run, y)) run++;
      d += `M${x * px} ${y * px}h${run * px}v${px}h${-run * px}Z`;
      x += run;
    }
  return d;
}

/** Revenue as three hills, back to front, as on the home page. */
const HILLS = [
  { fill: LIME, top: 0.1, from: 0.54, to: 0.93 },
  { fill: PAPER, top: 0.33, from: 0.36, to: 0.81 },
  { fill: INK, top: 0.58, from: 0.08, to: 0.42 },
] as const;
/** The height of hill `i` at `x`, both 0 to 1 from the top left. */
function hill(i: number, x: number) {
  const values = series[i]!;
  const at = clamp(x) * (values.length - 1);
  const j = Math.min(values.length - 2, Math.floor(at));
  const s = at - j;
  const v = lerp(values[j]!, values[j + 1]!, s * s * (3 - 2 * s));
  return HILLS[i]!.top + (1 - (v - 95_000) / 60_000) * 0.32;
}
const hills = ([w, h]: Size) =>
  HILLS.map(({ fill }, i) => {
    const points = Array.from(
      { length: 121 },
      (_, j) => `${n((w * j) / 120)} ${n(hill(i, j / 120) * h)}`,
    );
    return `<path d="M0 ${h}L${points.join("L")}L${w} ${h}Z" fill="${fill}"/>`;
  }).join("");
function dithered([w, h]: Size, px: number) {
  const [cols, rows] = [Math.ceil(w / px), Math.ceil(h / px)];
  return pixels(cols, rows, px, (x, y) => {
    let gray = 1;
    HILLS.forEach(({ from, to }, i) => {
      const top = hill(i, x / cols);
      if (y / rows > top) gray = lerp(from, to, (y / rows - top) / (1 - top));
    });
    return gray <= threshold(x, y);
  });
}

function comboChart([w, h]: Size, t: number, at: number) {
  const rows = combo.rows.map((r) => [num(r.revenue), num(r.gross_margin)] as const);
  const [left, right, floor] = [112, w - 96, h - 54];
  const slot = (right - left) / rows.length;
  const y = (v: number) => (v / 440_000) * (floor - 60);
  const line = (v: number) => floor - 40 - ((v - 0.36) / 0.09) * (floor - 130);
  const k = inOut(during(t, at + 0.25, 0.6));
  const shown = rows.slice(0, Math.max(1, Math.ceil(k * rows.length)));
  const x = (i: number) => left + slot * (i + 0.5);
  return `${label(0, 26, 27, "Revenue (USD)", { anchor: "start" })}${label(w, 26, 27, "Gross margin", { anchor: "end", fill: "#b02f70" })}
${[0, 200_000, 400_000].map((v) => label(left - 18, floor - y(v) + 9, 25, compact.format(v), { anchor: "end", fill: MUTED })).join("")}
${[0.38, 0.41, 0.44].map((v) => label(right + 16, line(v) + 9, 25, `${Math.round(v * 100)}%`, { anchor: "start", fill: MUTED })).join("")}
<g transform="translate(${left})">${grid(
    right - left,
    [y(200_000), y(400_000)].map((v) => floor - v),
  )}</g>
${rows
  .map(([v], i) => {
    const tall = y(v) * Math.max(0, spring(t, at + i * 0.03, 2.4, 0.65));
    return rect(x(i) - slot * 0.34, floor - tall, slot * 0.68, tall, ON_WHITE[0], 7);
  })
  .join("")}
<path d="M${shown.map(([, m], i) => `${n(x(i))} ${n(line(m))}`).join("L")}" fill="none" stroke="${PAPER}" stroke-width="15" stroke-linejoin="round"/>
<path d="M${shown.map(([, m], i) => `${n(x(i))} ${n(line(m))}`).join("L")}" fill="none" stroke="${ON_WHITE[1]}" stroke-width="7" stroke-linejoin="round"/>
${shown.map(([, m], i) => `<circle cx="${n(x(i))}" cy="${n(line(m))}" r="10" fill="${ON_WHITE[1]}" stroke="${PAPER}" stroke-width="4"/>`).join("")}
<path d="M${left} ${floor}H${right}" stroke="${INK}" stroke-width="4"/>
${MONTHS.map((m, i) => (i % 2 ? "" : label(x(i), h - 12, 25, m, { fill: MUTED }))).join("")}`;
}

function funnelChart([w, h]: Size, t: number, at: number) {
  const rows = funnel.rows.map((r) => [String(r.stage), num(r.sessions)] as const);
  const top = rows[0]![1];
  const slot = h / rows.length;
  const [left, reach] = [282, w - 282 - 210];
  return rows
    .map(([name, v], i) => {
      const k = Math.max(0, spring(t, at + i * 0.08, 2.4, 0.65));
      const wide = Math.max(20, (v / top) * reach * k);
      const y = slot * i + 10;
      const before = rows[i - 1]?.[1];
      const shown = during(t, at + 0.2 + i * 0.08, 0.15);
      return `${label(left - 24, y + slot * 0.52, 29, name, { anchor: "end" })}<rect x="${left}" y="${n(y)}" width="${n(wide)}" height="${n(slot - 24)}" rx="12" fill="${ON_WHITE[0]}"/>${label(left + wide + 20, y + (before ? slot * 0.4 : slot * 0.52), 31, count.format(v), { anchor: "start", opacity: shown })}${before ? label(left + wide + 20, y + slot * 0.7, 24, `${Math.round((v / before) * 100)}% continue`, { anchor: "start", fill: MUTED, opacity: shown }) : ""}`;
    })
    .join("");
}

const STEPS = bridge.rows.map((r) => ({
  name: String(r.step),
  amount: num(r.amount),
  role: String(r.step_role),
}));
/** The profit bridge. Counting every row as a change is the crime; reading its role is the fix. */
function waterfallChart([w, h]: Size, t: number, at: number, wrong = false) {
  let running = 0;
  const steps = STEPS.map((s) => {
    const whole = !wrong && s.role !== "delta";
    const from = whole ? 0 : running;
    running = whole ? s.amount : running + s.amount;
    return { ...s, whole, from, to: running };
  });
  const names = wrong ? 0 : 74;
  const pace = wrong ? 0.045 : 0.07;
  const floor = h - names - 4;
  const top = Math.max(...steps.map((s) => Math.max(s.from, s.to)));
  const y = (v: number) => floor - (v / top) * (floor - (wrong ? 88 : 48));
  const slot = w / steps.length;
  const drawn = steps.map((s, i) => {
    const k = clamp(spring(t, at + i * pace, 2.6, 0.75));
    const x = slot * i + slot * 0.1;
    const [a, b] = [y(s.from), y(lerp(s.from, s.to, k))];
    const fill = s.whole ? ON_WHITE[0] : s.to > s.from ? ON_WHITE[2] : ON_WHITE[1];
    const shown = during(t, at + 0.12 + i * pace, 0.12);
    const last = i === steps.length - 1;
    const words = s.name.split(" ");
    const half = Math.ceil(words.length / 2);
    const text = wrong
      ? last
        ? label(w - 8, 44, 44, `${s.name}: ${compact.format(s.to)}?`, {
            opacity: shown,
            anchor: "end",
          })
        : ""
      : label(x + slot * 0.4, Math.min(a, b) - 13, 25, compact.format(s.amount), {
          opacity: shown,
        }) +
        [words.slice(0, half), words.slice(half)]
          .map((part, j) =>
            label(x + slot * 0.4, floor + 34 + j * 27, 22, part.join(" "), { fill: MUTED }),
          )
          .join("");
    const link =
      i < steps.length - 1 && k > 0.5
        ? `<path d="M${n(x + slot * 0.8)} ${n(y(s.to))}h${n(slot * 0.2)}" stroke="${INK}" stroke-width="3" stroke-opacity=".4"/>`
        : "";
    return `<rect x="${n(x)}" y="${n(Math.min(a, b))}" width="${n(slot * 0.8)}" height="${n(Math.abs(a - b))}" rx="6" fill="${fill}"/>${link}${text}`;
  });
  return `${drawn.join("")}<path d="M0 ${floor}H${w}" stroke="${INK}" stroke-width="4"/>`;
}

function heatChart([w, h]: Size, t: number, at: number) {
  const quarters = [...new Set(heat.rows.map((r) => String(r.quarter)))];
  const regions = [...new Set(heat.rows.map((r) => String(r.region)))];
  const [left, top] = [146, 54];
  const [cw, ch] = [(w - left) / quarters.length, (h - top) / regions.length];
  const reach = Math.max(...heat.rows.map((r) => Math.abs(num(r.growth_pct))));
  const cells = heat.rows.map((r) => {
    const [i, j] = [quarters.indexOf(String(r.quarter)), regions.indexOf(String(r.region))];
    const v = num(r.growth_pct);
    const strength = Math.abs(v) / reach;
    const fill = mix("#f0eef4", v < 0 ? ON_WHITE[1] : ON_WHITE[0], 0.12 + strength * 0.88);
    const k = clamp(spring(t, at + (i + j) * 0.05, 2.8, 0.7), 0, 1.05);
    const [cx, cy] = [left + cw * (i + 0.5), top + ch * (j + 0.5)];
    const text = `${v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(1)}%`;
    return `<g transform="translate(${n(cx)} ${n(cy)}) scale(${n(k)})"><rect x="${n(-cw / 2 + 5)}" y="${n(-ch / 2 + 5)}" width="${n(cw - 10)}" height="${n(ch - 10)}" rx="14" fill="${fill}"/>${label(0, 11, 32, text, { fill: strength > 0.42 ? PAPER : INK })}</g>`;
  });
  return `${quarters.map((q, i) => label(left + cw * (i + 0.5), 32, 28, q, { fill: MUTED })).join("")}${regions.map((r, j) => label(left - 24, top + ch * (j + 0.5) + 10, 30, r, { anchor: "end" })).join("")}${cells.join("")}`;
}

/** The first crime of stacking: win rates that seem to add up to 80%. */
function stackedRates([w, h]: Size, t: number, at: number) {
  const names = [...new Set(winRates.rows.map((r) => String(r.region)))];
  const floor = h - 50;
  const slot = w / names.length;
  const wide = slot * 0.56;
  return `${names
    .map((name, i) => {
      const parts = winRates.rows.filter((r) => r.region === name).map((r) => num(r.win_rate));
      const x = slot * i + (slot - wide) / 2;
      let base = floor;
      const drawn = parts.map((v, j) => {
        const k = Math.max(0, spring(t, at + i * 0.06 + j * 0.24, 2.6, 0.7));
        const tall = (v / 100) * (floor - 6) * k;
        base -= tall;
        return `<rect x="${n(x)}" y="${n(base)}" width="${n(wide)}" height="${n(Math.max(0, tall - 4))}" rx="8" fill="${ON_WHITE[j]}"/>${label(x + wide / 2, base + tall / 2 + 11, 32, `${v}%`, { fill: PAPER, opacity: clamp(k * 2 - 1) })}`;
      });
      const total = parts.reduce((s, v) => s + v, 0);
      return `${drawn.join("")}${label(x + wide / 2, base - 14, 34, `${total}%?`, { opacity: during(t, at + 0.5, 0.1) })}${label(x + wide / 2, h - 8, 30, name, { fill: MUTED })}`;
    })
    .join("")}<path d="M0 ${floor}H${w}" stroke="${INK}" stroke-width="4"/>`;
}

/** Two rows called East slide together and quietly become one tall bar. */
function twins([w, h]: Size, t: number, at: number) {
  const floor = h - 50;
  const together = inOut(during(t, at + 0.42, 0.34));
  const east = series[0]!;
  const others = [series[2]!.at(-1)!, series[1]!.at(-1)!];
  const [first, second] = [east.at(-2)!, east.at(-1)!];
  const scale = (floor - 60) / (first + second);
  const wide = w * 0.17;
  const grow = (i: number) => Math.max(0, spring(t, at + i * 0.06, 2.6, 0.65));
  const x = (i: number) => w * (0.05 + i * 0.245);
  const [a, b] = [first * scale * grow(0), second * scale * grow(1)];
  const slid = lerp(x(1), x(0), together);
  return `${rect(x(0), floor - a, wide, a, ON_WHITE[1], 8)}${rect(slid, floor - b - a * together, wide, b, ON_WHITE[1], 8)}
${label(x(0) + wide / 2, h - 8, 32, "East")}${label(slid + wide / 2, h - 8, 32, "East", { opacity: 1 - together })}
${label(x(0) + wide + 18, floor - (a + b) + 40, 34, "East + East?", { anchor: "start", opacity: during(t, at + 0.74, 0.1) })}
${others.map((v, i) => `${rect(x(i + 2), floor - v * scale * grow(i + 2), wide, v * scale * grow(i + 2), ON_WHITE[0], 8)}${label(x(i + 2) + wide / 2, h - 8, 32, ["West", "Central"][i]!, { fill: MUTED })}`).join("")}
<path d="M0 ${floor}H${w}" stroke="${INK}" stroke-width="4"/>`;
}

/** Customer rows on their way into a prompt, until a patch lands on every cell. */
function leak([w, h]: Size, t: number, at: number, blocked: number) {
  const rows = [
    ["Ada Example", "ada@example.com", "$4,210"],
    ["Bo Sample", "bo@example.com", "$2,870"],
    ["Cy Specimen", "cy@example.com", "$6,340"],
    ["Di Fixture", "di@example.com", "$1,950"],
  ];
  const tall = h / rows.length;
  const columns = [0, w * 0.36, w * 0.8];
  const widths = [w * 0.33, w * 0.41, w * 0.2];
  return rows
    .map((cells, i) =>
      cells
        .map((text, j) => {
          const y = tall * i;
          const seen = during(t, at + i * 0.1 + j * 0.03, 0.08);
          const s = spring(t, blocked + i * 0.05 + j * 0.04, 3.2, 0.6);
          const [cx, cy] = [columns[j]! + widths[j]! / 2, y + tall / 2];
          const [hw, hh] = [widths[j]! / 2 - 2, tall * 0.4];
          const cover =
            s > 0
              ? `<g transform="translate(${n(cx)} ${n(cy)}) rotate(${n(((i + j) % 2 ? 2 : -2) * s)}) scale(${n(s)})"><rect x="${n(-hw)}" y="${n(-hh)}" width="${n(hw * 2)}" height="${n(hh * 2)}" rx="16" fill="${LIME}" stroke="${INK}" stroke-width="5"/><rect x="${n(-hw + 11)}" y="${n(-hh + 11)}" width="${n(hw * 2 - 22)}" height="${n(hh * 2 - 22)}" rx="9" fill="none" stroke="${INK}" stroke-width="3" stroke-dasharray="10 7"/></g>`
              : "";
          return `${label(columns[j]!, cy + 12, 36, text, { anchor: "start", font: MONO, weight: 600, opacity: seen })}${cover}`;
        })
        .join(""),
    )
    .join("");
}

/** All 50,000 points of the high-density demo, as one path in a 1000 × 100 space. */
const DENSITY_POINTS = 50_000;
function densityPath() {
  const values = getHighDensitySeriesDataset(DENSITY_POINTS).rows.map((r) =>
    num(r.requests_per_sec),
  );
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const points = values.map(
    (v, i) =>
      `${((i / (values.length - 1)) * 1000).toFixed(2)} ${(100 - ((v - low) / (high - low)) * 100).toFixed(1)}`,
  );
  return `M${points.join("L")}`;
}

/* ---------- Scenes ---------- */

interface Scene {
  at: number;
  ground: string;
  draw: (t: number) => string;
}
/** A new scene rises inside three bars, like Patch's head, and covers the old one. */
const WIPE = 0.44;
function stage(t: number, [w, h]: Size, scenes: readonly Scene[]) {
  const i = scenes.filter((s) => t >= s.at).length - 1;
  const now = scenes[i]!;
  const before = scenes[i - 1];
  // The faint rules of a chart, so a bar chart has something to stand against.
  const fill = (color: string) => {
    const rule = mix(color, channels(color)[0]! > 128 ? INK : LILAC, 0.055);
    return box([0, 0, w, h], {
      background: `repeating-linear-gradient(${rule} 0 4px,${color} 4px 120px) 0 -34px`,
    });
  };
  const since = t - now.at;
  if (!before || since >= WIPE) return fill(now.ground) + now.draw(t);
  const bars = [
    [0, 0.31, 0.08],
    [0.3, 0.34, 0.04],
    [0.63, 0.38, 0],
  ].map(([x = 0, wide = 0, late = 0]) => {
    const k = outCubic(during(since, late, WIPE - 0.1));
    const [left, right, top, round] = [x * w, (x + wide) * w, h * (1 - k), 70 * (1 - k)];
    return `M${n(left)} ${h}V${n(top + round)}q0 ${n(-round)} ${n(round)} ${n(-round)}H${n(right - round)}q${n(round)} 0 ${n(round)} ${n(round)}V${h}Z`;
  });
  return (
    fill(before.ground) +
    before.draw(t) +
    `<div style="position:absolute;inset:0;clip-path:path('${bars.join("")}')">${fill(now.ground)}${now.draw(t)}</div>`
  );
}
const shaken = ([x, y]: readonly [number, number], body: string) =>
  `<div style="position:absolute;inset:0;transform:translate(${n(x)}px,${n(y)}px)">${body}</div>`;
const note = (
  t: number,
  at: number,
  [x, y]: readonly [number, number],
  size: number,
  text: string,
  color = INK,
  rest: Style = {},
) =>
  box([x, y], { ...type(TEXT, size, color, rest), ...pop(t, at, { rise: 30 }) }, esc(text), true);
const SAMPLE = "Synthetic sample data";

interface Video {
  id: string;
  slug: string;
  size: Size;
  seconds: number;
  /** Where words may be, as left, top, right, bottom. App buttons cover the rest. */
  safe: (y: number) => readonly [number, number, number, number];
  /** Four moments worth checking by eye, in seconds. The one in `poster` stands for the film. */
  keys: readonly [number, number, number, number];
  poster: 0 | 1 | 2 | 3;
  phrases: readonly Phrase[];
  cues: readonly Cue[];
  music: Music & { gain: number };
  draw: (t: number) => string;
}
/** An effect at a moment, in decibels louder or softer than usual, cut to `length` seconds. */
type Cue = readonly [
  at: number,
  name: EffectName,
  how?: { gain?: number; length?: number; pan?: number },
];

/** Has Patch say its lines, and finds them again by name. */
async function perform(film: string, seconds: number, lines: readonly Line[]) {
  const phrases: Phrase[] = [];
  for (const line of lines)
    phrases.push(...(await speak(VOICE, { ...line, id: `${film}-${line.id}` })));
  const mouth = lipSync(
    phrases.map((p) => ({ ...p, level: levels(p.audio) })),
    seconds,
  );
  const said = (id: string, part = 0) => {
    const found = phrases.filter((p) => p.line === `${film}-${id}`)[part];
    if (!found) throw new Error(`Patch never says ${id} ${part}.`);
    return found;
  };
  return { phrases, mouth, said };
}
const wordAt = ({ words }: Phrase, text: string) => {
  const found = words.find((w) => w.text.toLowerCase().startsWith(text));
  if (!found) throw new Error(`"${text}" is not in "${words.map((w) => w.text).join(" ")}".`);
  return found.from;
};
/** Moments counted in beats of a film's music, so its cuts land on them. */
const onBeat = <T extends readonly number[]>({ bpm }: Music, ...beats: T) =>
  beats.map((b) => (b * 60) / bpm) as { [K in keyof T]: number };
/** A stamp comes down: the thump and the paper land on the frame where it stops growing. */
const slam = (hit: number): Cue[] => [
  [hit + 0.06, "stamp"],
  [hit + 0.06, "slap"],
];
/** The sound of a scene rising into place. */
const wipe = (at: number, gain = 0): Cue => [at + 0.16, "whoosh", { gain }];

/**
 * Upright video: TikTok, Reels, and Shorts put their own text over the bottom quarter and buttons
 * down the right side, below about y = 860.
 */
const upright: Video["safe"] = (y) => [56, 190, y > 860 ? 956 : 1024, 1490];

/* ---------- 1. The donut of averages ---------- */

async function donutOfAverages(): Promise<Video> {
  const [ask, no, hit, fix, end, last] = onBeat(MUSIC.donut, 5.5, 14, 15, 21, 30.5, 36);
  const seconds = 20;
  const { phrases, mouth, said } = await perform("1", seconds, [
    {
      id: "hook",
      say: "[mischievously] Psst! Your AI just lied on your revenue chart.",
      at: [0.18],
    },
    {
      id: "ask",
      say: "You ask for a donut. | [cheerfully] The model says, sure!",
      at: [ask + 0.1, ask + 1.32],
    },
    { id: "slice", say: "[deadpan] A slice of what, exactly?", at: [ask + 3.08] },
    {
      id: "nope",
      say: "[firmly] Nope! | Averages don’t add up to a whole.",
      at: [hit + 0.2, hit + 0.82],
    },
    {
      id: "fix",
      say: "So the model fixes it. | [pleased] Bars. Excellent taste.",
      at: [fix + 0.1, fix + 1.45],
      take: 2,
    },
    { id: "rows", say: "[smugly] Four rows. Didn’t see a thing.", at: [fix + 3.24], take: 3 },
    {
      id: "end",
      say: "[confident] Charts that lie get caught. | {chartpatch.dev=Chartpatch dot dev}!",
      at: [end + 0.15, end + 1.95],
      take: 2,
    },
  ]);
  const role: Role = {
    mouth,
    moods: [
      [0, "puzzled"],
      [no + 0.55, "refused"],
      [fix + 0.4, "happy"],
      [end + 0.2, "idle"],
    ],
    acts: [
      [0, "rise"],
      [ask + 2.0, "squint"],
      [hit, "nope"],
      [no + 2.5, "nope"],
      [fix + 0.45, "nod"],
      [fix + 2.4, "wink"],
      [end + 0.5, "hooray"],
      [last - 0.1, "wink"],
    ],
    looks: [
      [0.7, [-34, -58]],
      [ask + 0.3, [20, -58]],
      [ask + 1.5, [-40, -50]],
      [ask + 3.7, [44, -52]],
      [hit - 0.1, null],
      [end + 0.2, [-10, -30]],
      [end + 1.6, null],
    ],
  };
  const spot = (t: number) =>
    [
      track(t, [
        [0, 236],
        [ask, 344],
        [fix, 352],
        [end, 214],
      ]),
      track(t, [
        [0, 1012],
        [ask, 1092],
        [fix, 1146],
        [end, 1130],
      ]),
      track(t, [
        [0, 800],
        [ask, 620],
        [fix, 600],
        [end, 670],
      ]),
    ] as const;

  const scenes: Scene[] = [
    {
      at: 0,
      ground: LILAC,
      draw: (t) =>
        headline(t, -0.35, [64, 188], 158, ["Your AI"]) +
        headline(t, 0.16, [60, 376], 158, ["[just lied]"], { slip: STAMP }) +
        headline(t, 0.42, [64, 566], 158, ["on your", "revenue", "chart."], { step: 0.09 }),
    },
    {
      at: ask,
      ground: "#f1ecff",
      draw: (t) =>
        headline(t, ask + 0.26, [64, 196], 104, ["You ask for", "a donut."]) +
        box(
          [168, 462, 856],
          {
            background: INK,
            "border-radius": "38px 38px 10px 38px",
            padding: "26px 36px 30px",
            "box-sizing": "border-box",
            ...type(TEXT, 48, PAPER, { "white-space": "normal", "line-height": 1.22 }),
            ...pop(t, ask + 0.42, { rise: 60 }),
          },
          typed(t, ask + 0.6, 46, [["Show average revenue by region as a donut.", PAPER]]),
          true,
        ) +
        box(
          [56, 672, 456, 352],
          {
            ...card({ background: NIGHT }),
            padding: "26px 28px",
            ...pop(t, ask + 1.6, { rise: 70, tilt: -4 }),
          },
          `<div data-words style="${css(type(TEXT, 36, SOFT, { "margin-bottom": "14px" }))}">The model says sure</div><div data-words style="${css(type(MONO, 31, SOFT, { "line-height": 1.95, "letter-spacing": "-0.04em", "font-weight": 600 }))}">${typed(
            t,
            ask + 1.8,
            60,
            [
              ["type: ", SOFT],
              ['"donut"\n', LIME],
              ["category: ", SOFT],
              ['"region"\n', LIME],
              ["value: ", SOFT],
              ['"avg_revenue"', LIME],
            ],
          )}</div>`,
        ),
    },
    {
      at: no,
      ground: PINK,
      draw: (t) =>
        shaken(
          jolt(t, hit),
          headline(t, no + 0.28, [64, 200], 108, ["Patch says no."]) +
            refusal(t, no + 1.05, [56, 800, 896], 38, REFUSED.donut),
        ),
    },
    {
      at: fix,
      ground: LILAC,
      draw: (t) =>
        headline(t, fix + 0.26, [64, 196], 108, ["So the model", "fixes it."]) +
        box(
          [56, 458, 896, 530],
          { ...card(), ...pop(t, fix + 0.4, { rise: 90 }) },
          svg([40, 92, 806, 380], "0 0 806 380", averageBars(t, fix + 0.85, [806, 380])) +
            box(
              [40, 28],
              {
                ...type(MONO, 34, INK, { "font-weight": 700, "letter-spacing": "-0.03em" }),
                display: "flex",
                gap: "22px",
                "align-items": "center",
              },
              `<span style="color:${STAMP};position:relative">type: "donut"<i style="position:absolute;left:-4px;right:-4px;top:54%;height:6px;border-radius:3px;background:${STAMP};transform-origin:0 50%;transform:scaleX(${n(outCubic(during(t, fix + 0.6, 0.25)))})"></i></span><span style="background:${LIME};border-radius:12px;padding:4px 16px;${css(pop(t, fix + 0.85, { rise: 0, tilt: 8 }))}">type: "bar"</span>`,
              true,
            ) +
            box(
              [40, 476],
              type(TEXT, 26, MUTED, { "font-weight": 600 }),
              `Average revenue per account · ${SAMPLE}`,
              true,
            ),
        ) +
        pill(t, fix + 1.55, [56, 1008], 46),
    },
    {
      at: end,
      ground: NIGHT,
      draw: (t) =>
        headline(t, end + 0.22, [64, 184], 94, ["Charts that lie", "[get caught.]"], {
          color: PAPER,
          leading: 1.3,
        }) +
        terminal(t, end + 0.4, [56, 456, 896], 35, "bar-basic") +
        headline(t, end + 1.0, [60, 886], 96, ["chartpatch.dev"], { color: LIME }) +
        note(t, end + 1.2, [66, 1002], 38, "Open source. MIT.", SOFT),
    },
  ];

  /** The donut stays on screen from the moment it is proposed until it is refused. */
  const exhibit = (t: number) => {
    const at = ask + 2.35;
    if (t < at || t > fix + WIPE) return "";
    const k = inOut(during(t, no + 0.02, 0.5));
    const [x, y, w, h] = [
      lerp(536, 216, k),
      lerp(672, 346, k),
      lerp(488, 640, k),
      lerp(352, 430, k),
    ];
    const gone = t > fix ? during(t, fix, WIPE) : 0;
    const center = t < wordAt(said("slice"), "what") ? ["100%"] : ["of", "what?"];
    const [dx, dy] = jolt(t, hit);
    const drawn = shaken(
      [dx, dy - gone ** 2 * 1500],
      box(
        [x, y, w, h],
        { ...card(), ...pop(t, at, { rise: 70, tilt: 4 }) },
        svg(
          [0, 0, w - 10, h - 10],
          `0 0 ${n(w - 10)} ${n(h - 10)}`,
          donut([w - 10, h - 10], inOut(during(t, at + 0.15, 0.75)), center, k),
        ),
      ) + stamp(t, hit, [x + w / 2, y + h / 2], 116),
    );
    return gone ? drawn.replaceAll(" data-words", "") : drawn;
  };

  return {
    id: "1",
    slug: "01-tiktok-donut-of-averages-9x16",
    size: [1080, 1920],
    seconds,
    safe: upright,
    keys: [1.8, no - 0.4, fix - 1.2, end - 1],
    poster: 2,
    phrases,
    cues: [
      [0.2, "pop"],
      [0.5, "boing", { gain: -3 }],
      wipe(ask),
      [ask + 0.6, "keys", { length: 0.95 }],
      [ask + 1.68, "pop", { pan: -0.3 }],
      [ask + 1.85, "keys", { length: 0.9, gain: -2 }],
      [ask + 2.43, "pop", { pan: 0.3 }],
      wipe(no),
      ...slam(hit),
      [hit + 0.12, "denied"],
      [no + 1.12, "pop", { gain: -3 }],
      wipe(fix),
      [fix + 0.9, "bars"],
      [fix + 1, "chime"],
      [fix + 1.63, "pop"],
      wipe(end),
      [end + 0.7, "keys", { length: 1 }],
      [end + 1.05, "reveal", { gain: -3 }],
      [end + 0.6, "boing", { gain: -5 }],
      [last, "pop"],
    ],
    music: { ...MUSIC.donut, gain: 0 },
    draw: (t) => {
      const at = spot(t);
      return (
        stage(t, [1080, 1920], scenes) +
        patch(t, role, at, dusk(during(t, end + 0.1, 0.25))) +
        exhibit(t) +
        bubble(t, said("slice"), no - 0.05, at, 420, 40) +
        bubble(t, said("nope", 1), fix - 0.05, at, 430, 40) +
        bubble(t, said("rows"), end - 0.05, at, 400, 40)
      );
    },
  };
}

/* ---------- 2. Zero rows ---------- */

async function zeroRows(): Promise<Video> {
  /** In the middle, the count of zero lands and then the user's half slides up. */
  const [split, zero, rise, stack, end, last] = onBeat(MUSIC.rows, 6, 12, 14, 20, 28, 36);
  const seconds = 19.2;
  const { phrases, mouth, said } = await perform("2", seconds, [
    { id: "panic", say: "[panicked] Whoa, whoa, nope! Not allowed to look at that!", at: [0.3] },
    {
      id: "model",
      say: "What I see: column names, a row count, | and zero rows.",
      at: [split + 0.12, ["zero", zero + 0.08]],
      take: 2,
    },
    { id: "user", say: "What your user sees? [warmly] Everything.", at: [rise + 0.38] },
    {
      id: "keep",
      say: "Keep your SDK. Keep your data. | [mischievously] I’ll keep the patch on.",
      at: [stack + 0.15, stack + 2.6],
      take: 2,
    },
    {
      id: "end",
      say: "Zero rows sent to the model. | {chartpatch.dev=Chartpatch dot dev}!",
      at: [end + 0.2, end + 2.4],
    },
  ]);
  const role: Role = {
    mouth,
    moods: [
      [0, "idle"],
      [0.85, "no-peeking"],
      [stack + 0.1, "idle"],
      [end + 0.3, "idle"],
    ],
    acts: [
      [0.35, "startle"],
      [1.9, "nope"],
      [zero + 0.1, "nod"],
      [rise + 1.1, "recount"],
      [stack + 0.9, "tick"],
      [stack + 2.9, "spin"],
      [end + 0.5, "hooray"],
      [last - 0.1, "wink"],
    ],
    looks: [
      [0, [-20, -58]],
      [stack, null],
    ],
  };
  const latest = String(byRegion.rows.at(-1)!.month);
  const table = [...byRegion.rows].reverse();
  const month = (iso: unknown) =>
    new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(
      new Date(String(iso)),
    );
  if (month(latest) !== "Oct 2026") throw new Error("The fixture’s last month moved.");
  const row = (cells: readonly string[], size: number, color: string, weight: number) =>
    `<div data-words style="${css({ ...type(MONO, size, color, { "font-weight": weight, "letter-spacing": "-0.03em" }), display: "grid", "grid-template-columns": "1.1fr 1fr 1fr" })}">${cells.map((c, i) => `<span style="${i === 2 ? "text-align:right" : ""}">${esc(c)}</span>`).join("")}</div>`;

  const chip = (
    t: number,
    at: number,
    [x, y, w, h]: readonly [number, number, number, number],
    body: string,
  ) =>
    box(
      [x, y, w, h],
      {
        ...card({ "border-radius": "22px", overflow: "visible" }),
        display: "flex",
        "align-items": "center",
        "justify-content": "center",
        gap: "16px",
        ...type(TEXT, 40, INK),
        ...pop(t, at, { tilt: 6, rise: 40 }),
      },
      body,
      true,
    );
  const models = [
    logo(AI_SDK, 42, INK),
    logo(ASSISTANT_UI, 44, INK),
    "OpenAI",
    "Anthropic",
    "Gemini",
    "MCP Apps",
  ];
  const sources = ["Postgres", "Drizzle", "Prisma", "DuckDB", "Cube", "Metabase"];
  const land = dithered([1080, 620], 10);

  const scenes: Scene[] = [
    {
      at: 0,
      ground: PINK,
      draw: (t) =>
        headline(t, -0.5, [64, 196], 108, ["Stop sending"]) +
        headline(t, -0.35, [60, 334], 104, ["[database rows]"]) +
        headline(t, 0.05, [64, 474], 108, ["to OpenAI"], { step: 0.06 }) +
        headline(t, 0.3, [64, 594], 74, ["just to draw a chart."], { step: 0.05 }) +
        // The rows it must not see slide in over Patch's head.
        box(
          [120 + 1100 * (1 - spring(t, 0.2, 1.7, 0.84)), 706, 700],
          {
            ...card(),
            padding: "24px 32px 26px",
            transform: `rotate(${n(-3 + 2.2 * Math.sin(t * 2.4) * Math.exp(-t * 0.6))}deg)`,
          },
          row(["month", "region", "revenue"], 32, MUTED, 600) +
            table
              .slice(0, 3)
              .map(
                (r) =>
                  `<div style="height:3px;margin:14px 0;background:${LILAC}"></div>${row([month(r.month), String(r.region), usd.format(num(r.revenue))], 36, INK, 700)}`,
              )
              .join(""),
        ),
    },
    {
      at: split,
      ground: NIGHT,
      draw: (t) => {
        const line = (i: number, spans: Span[]) =>
          `<div data-words>${typed(t, split + 0.45 + i * 0.4, 72, spans)}</div>`;
        const up = spring(t, rise, 1.8, 0.78);
        const lower = 1920 - 1140 * up;
        const beat = 1 + 0.045 * Math.max(0, Math.sin((t - split) * 5.2));
        const chart = inOut(during(t, rise + 0.25, 1.2));
        const insight = (at: number, x: number, w: number, kind: string) => {
          const { label: named, value, detail } = callout(kind);
          const top = REGIONS.find((region) => detail.includes(region));
          const name = kind === "leader" ? `${top} leads` : named;
          return box(
            [x, 394, w, 74],
            {
              background: kind === "trend" ? "#e3f7b4" : "#ebe5ff",
              border: `4px solid ${INK}`,
              "border-radius": "99px",
              "box-sizing": "border-box",
              display: "flex",
              "align-items": "center",
              "justify-content": "center",
              gap: "14px",
              ...type(TEXT, 34, INK),
              ...pop(t, at, { tilt: 5 }),
            },
            `<span style="font-weight:600">${esc(name)}</span><span>${esc(value)}</span>`,
            true,
          );
        };
        return (
          svg([0, 1920 - 620, 1080, 620], "0 0 1080 620", `<path d="${land}" fill="#46378f"/>`) +
          box(
            [64, 196],
            { ...type(PIXEL, 84, LIME, { "line-height": 1 }), ...pop(t, split + 0.26) },
            "What the model sees",
            true,
          ) +
          box(
            [66, 306],
            type(PIXEL, 50, PAPER, { "line-height": 1.24 }),
            line(0, [
              ["datasetId: ", SOFT],
              ['"ds_9f2a"', PAPER],
            ]) +
              line(1, [
                ["fields: ", SOFT],
                ["month, region,", PAPER],
              ]) +
              line(2, [["        revenue (USD, sum)", PAPER]]) +
              line(3, [
                ["rowCount: ", SOFT],
                [String(byRegion.rows.length), PAPER],
              ]),
          ) +
          box(
            [64, 584],
            {
              ...type(PIXEL, 128, INK, { "line-height": 1 }),
              background: LIME,
              padding: "14px 34px 22px",
              ...pop(t, zero, { tilt: -8 }),
              ...(t > zero + 0.85 ? { transform: `scale(${n(beat)})` } : {}),
            },
            "rows: 0",
            true,
          ) +
          box(
            [0, lower, 1080, 1200],
            { background: PAPER, "border-top": `12px solid ${LIME}`, "box-sizing": "border-box" },
            box([64, 14], type(DISPLAY, 68, INK), "What your user sees", true) +
              svg(
                [64, 108, 880, 272],
                "0 0 880 272",
                regionLines([880, 272], chart, { type: 30, names: 136 }),
              ) +
              insight(rise + 1.25, 64, 400, "trend") +
              insight(rise + 1.45, 484, 460, "leader") +
              box(
                [64, 486, 880],
                {},
                table
                  .slice(0, 3)
                  .map((r, i) => {
                    const shown = during(t, rise + 0.6 + i * 0.12, 0.14);
                    return `<div style="opacity:${n(shown)};transform:translateX(${n(30 * (1 - outCubic(shown)))}px);padding:7px 0;border-top:3px solid ${LILAC}">${row([month(r.month), String(r.region), usd.format(num(r.revenue))], 36, INK, 600)}</div>`;
                  })
                  .join(""),
              ),
          )
        );
      },
    },
    {
      at: stack,
      ground: LILAC,
      draw: (t) =>
        headline(t, stack + 0.24, [64, 200], 104, ["Keep your SDK.", "Keep your data."], {
          step: 0.06,
        }) +
        models
          .map((body, i) =>
            chip(
              t,
              stack + 0.6 + i * 0.13,
              [56 + (i % 2) * 456, 468 + Math.floor(i / 2) * 110, 440, 96],
              body,
            ),
          )
          .join("") +
        box(
          [56, 806, 896, 94],
          {
            ...card({ background: NIGHT, "border-radius": "22px" }),
            display: "flex",
            "align-items": "center",
            "justify-content": "center",
            ...type(MONO, 42, PAPER, { "font-weight": 700, "letter-spacing": "-0.03em" }),
            ...pop(t, stack + 1.6, { rise: 60 }),
          },
          `<span data-words>${typed(t, stack + 1.75, 40, [
            ["fromRows", LIME],
            ["(rows, options)", PAPER],
          ])}</span>`,
        ) +
        sources
          .map((name, i) =>
            chip(
              t,
              stack + 2.2 + i * 0.1,
              [56 + (i % 3) * 303, 918 + Math.floor(i / 3) * 88, 290, 76],
              name,
            ),
          )
          .join(""),
    },
    {
      at: end,
      ground: NIGHT,
      draw: (t) =>
        box(
          [58, 176],
          {
            ...type(DISPLAY, 430, LIME, { "line-height": 1 }),
            "transform-origin": "50% 70%",
            ...pop(t, end + 0.2, { from: 2.2, rise: 0, tilt: -16, hz: 2.2 }),
          },
          "0",
          true,
        ) +
        headline(t, end + 0.45, [474, 252], 84, ["rows sent", "to the", "model."], {
          color: PAPER,
        }) +
        headline(t, end + 0.95, [63, 632], 96, ["chartpatch.dev"], { color: LIME }) +
        note(t, end + 1.2, [66, 764], 40, "Open source. MIT.", PAPER) +
        note(t, end + 1.35, [66, 820], 40, "Copy-and-own shadcn blocks.", PAPER),
    },
  ];
  const spot = (t: number) =>
    [
      track(
        t,
        [
          [0, 280],
          [split, 250],
          [rise, 380],
          [stack, 330],
          [end, 190],
        ],
        0.5,
      ),
      track(
        t,
        [
          [0, 1138],
          [split, 1000],
          [rise, 1474],
          [stack, 1108],
          [end, 930],
        ],
        0.5,
      ),
      track(
        t,
        [
          [0, 720],
          [split, 700],
          [rise, 452],
          [stack, 610],
          [end, 760],
        ],
        0.5,
      ),
    ] as const;
  return {
    id: "2",
    slug: "02-tiktok-zero-row-privacy-9x16",
    size: [1080, 1920],
    seconds,
    safe: upright,
    keys: [2.4, stack - 0.6, end - 0.9, seconds - 1.4],
    poster: 1,
    phrases,
    cues: [
      [0.36, "slide"],
      [0.95, "flap"],
      wipe(split),
      [split + 0.45, "keys", { length: 1.6 }],
      [zero + 0.1, "reveal"],
      [rise + 0.28, "slide", { gain: -2 }],
      [rise + 0.6, "bars"],
      [rise + 1.33, "pop", { pan: -0.3 }],
      [rise + 1.53, "pop", { pan: 0.3 }],
      wipe(stack),
      ...[0, 1, 2, 3, 4, 5].map(
        (i): Cue => [stack + 0.68 + i * 0.13, "pop", { gain: -7, pan: i % 2 ? 0.35 : -0.35 }],
      ),
      [stack + 1.75, "keys", { length: 0.6 }],
      [stack + 2.95, "slide", { gain: -8 }],
      wipe(end),
      [end + 0.3, "reveal"],
      [end + 0.6, "boing", { gain: -4 }],
      [last, "pop"],
    ],
    music: { ...MUSIC.rows, gain: -4 },
    draw: (t) => {
      const at = spot(t);
      const night = during(t, split + 0.1, 0.25) - during(t, rise + 0.15, 0.2);
      return (
        stage(t, [1080, 1920], scenes) +
        patch(t, role, at, dusk(night + during(t, end + 0.1, 0.25))) +
        bubble(t, said("panic"), split - 0.05, at, 440, 40) +
        bubble(t, said("keep", 1), end - 0.05, at, 380, 40)
      );
    },
  };
}

/* ---------- 3. The launch film ---------- */

async function launchFilm(): Promise<Video> {
  const [views, repair, hit, fixed, show, edit, dense, end, last] = onBeat(
    MUSIC.launch,
    ...([8.5, 15, 18.5, 21.5, 24.5, 32.5, 36.5, 41.5, 52] as const),
  );
  const [cut] = onBeat(MUSIC.launch, 2);
  const [W, H] = [1920, 1080];
  const seconds = 29.4;
  const { phrases, mouth, said } = await perform("3", seconds, [
    {
      id: "hi",
      say: "[cheerful] Hi! I’m Patch. | [mischievously] I wear this, so your model never sees your rows.",
      at: [0.28, 1.65],
      take: 2,
    },
    {
      id: "views",
      say: "You see every dollar. | [whispers] The model? Just column names.",
      at: [views + 0.12, views + 1.62],
      take: 2,
      tempo: 1.05,
    },
    {
      id: "crime",
      say: "[suspicious] A donut of averages? | Nope! | The error says why. The model fixes it.",
      at: [repair + 0.15, hit + 0.18, hit + 0.7],
      tempo: 1.06,
    },
    {
      id: "tour",
      say: "[excited] Combo! | Funnel! | Waterfall! | Heatmap!",
      at: [0, 1, 2, 3].map((i) => show + cut * i + 0.12),
    },
    {
      id: "edit",
      say: "[playful] Change your mind? | Zero refetch.",
      at: [edit + 0.1, edit + 1.14],
    },
    {
      id: "dense",
      say: "[impressed] Fifty thousand points? | [cocky] One canvas.",
      at: [dense + 0.1, dense + 2.08],
    },
    {
      id: "end",
      say: "[clearly] {npx=N. P. X.} {shadcn=shad C. N.} {add.=add!} | {chartpatch.dev=Chartpatch dot dev}. | [mischievously] I’ll keep an eye out.",
      at: [end + 0.25, end + 2.52, end + 3.95],
      take: 3,
      tempo: 1.08,
    },
  ]);
  const role: Role = {
    mouth,
    moods: [
      [0, "idle"],
      [views + 0.2, "no-peeking"],
      [repair, "puzzled"],
      [hit, "refused"],
      [fixed + 0.15, "happy"],
      [show, "idle"],
      [edit + 0.9, "happy"],
      [end, "idle"],
    ],
    acts: [
      [0, "arrive"],
      [wordAt(said("hi", 1), "this") - 0.1, "flap"],
      [views + 1.9, "nope"],
      [hit, "nope"],
      [fixed + 0.3, "nod"],
      [fixed + 1.1, "wink"],
      [show + 0.15, "recount"],
      [show + cut + 0.1, "hooray"],
      [show + cut * 2 + 0.1, "recount"],
      [show + cut * 3 + 0.1, "nod"],
      [edit + 1.0, "nod"],
      [end + 0.7, "hooray"],
      [last - 0.1, "wink"],
    ],
    looks: [
      [1.9, [-20, 6]],
      [views, null],
      [repair + 0.2, [-10, -58]],
      [hit - 0.1, null],
      [show, [54, -36]],
      [dense, [-40, 50]],
      [end, [-50, -10]],
      [end + 2.2, null],
    ],
  };
  const land = dithered([W, 500], 10);
  const [note1, note2, note3] = SEES;

  /** The home page's split: the user on the left, the model on the right, one divider. */
  const twoViews = (t: number) => {
    const s = t - views;
    const x =
      s < 1.1
        ? W + 80
        : lerp(W + 80, 966, spring(t, views + 1.1, 1.05, 0.74)) + 14 * Math.sin((s - 2) * 1.6);
    const size = 236;
    const words = (font: string, color: string) =>
      box([88, 96], type(font, font === PIXEL ? 64 : 60, color), "Your model will never see", true);
    const glyphs = TOTAL.length;
    const wide = 1694;
    const px = 14;
    const noise = pixels(Math.floor(wide / px), 13, px, (cx, cy) => {
      const slot = wide / px / glyphs;
      const inside = cx % slot;
      if (inside < 1 || inside > slot - 1) return false;
      const v =
        0.55 +
        0.42 * Math.sin(cx * 0.26 + s * 3 + Math.floor(cx / slot)) * Math.cos(cy * 0.32 - s * 2);
      return v > threshold(cx, cy);
    });
    return (
      words(DISPLAY, INK) +
      box(
        [80, 176],
        {
          ...type(DISPLAY, size, INK, { "letter-spacing": "-0.05em", "line-height": 1.12 }),
          ...pop(t, views + 0.4, { rise: 80 }),
        },
        TOTAL,
        true,
      ) +
      svg(
        [0, 580 + 500 * (1 - outCubic(during(t, views + 0.3, 0.6))), W, 500],
        `0 0 ${W} 500`,
        hills([W, 500]),
      ) +
      box(
        [88, 900],
        {
          ...card({ "border-radius": "20px" }),
          padding: "16px 26px 18px",
          ...type(TEXT, 32, INK, { "line-height": 1.25 }),
          ...pop(t, views + 0.8),
        },
        "Your user sees a year of revenue,<br>down to the dollar.",
        true,
      ) +
      `<div style="position:absolute;inset:0;background:${PAPER};clip-path:inset(0 0 0 ${n(clamp(x, 0, W))}px)">` +
      words(PIXEL, INK) +
      svg([84, 226, wide, 182], `0 0 ${wide} 182`, `<path d="${noise}" fill="${INK}"/>`) +
      svg([0, 580, W, 500], `0 0 ${W} 500`, `<path d="${land}" fill="${INK}"/>`) +
      patch(t, role, [1440, 650, 430]) +
      box(
        [1040, 452],
        {
          ...card({ "border-radius": "0" }),
          padding: "18px 28px 22px",
          ...type(PIXEL, 34, INK, { "line-height": 1.36 }),
        },
        `<span style="font-size:44px">The model sees</span><br>${[note1, note2, note3].map((l) => esc(l ?? "")).join("<br>")}`,
        true,
      ) +
      "</div>" +
      box([x - 7, 0, 14, H], { background: INK }) +
      svg(
        [x - 60, 490, 120, 116],
        "0 0 108 104",
        `<path d="M4 6h100c6 56-14 86-50 96C18 92-2 62 4 6Z" fill="${INK}"/><path d="M15 17h78c3 42-10 64-39 74C25 81 12 59 15 17Z" fill="none" stroke="${LIME}" stroke-width="4" stroke-dasharray="9 7"/><path d="M42 38 28 50l14 12M66 38l14 12-14 12" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
      ) +
      pill(t, views + 2.1, [88, 790], 38)
    );
  };

  const cuts = [
    { name: ["Combo"], item: "combo-bar-line", ground: PINK, chart: comboChart },
    { name: ["Funnel"], item: "funnel-conversion", ground: "#f1ecff", chart: funnelChart },
    { name: ["Water-", "fall"], item: "waterfall-variance", ground: PINK, chart: waterfallChart },
    { name: ["Heat-", "map"], item: "heatmap-matrix", ground: LILAC, chart: heatChart },
  ];
  const showcase = cuts.map(({ name, item, ground, chart }, i): Scene => {
    const at = show + cut * i;
    const inner: Size = [1060, 780];
    return {
      at,
      ground,
      draw: (t) =>
        headline(t, at + 0.12, [80, 90], 128, name) +
        box(
          [84, 90 + name.length * 141 + 18],
          {
            ...type(MONO, 38, INK, { "font-weight": 700, "letter-spacing": "-0.03em" }),
            background: LIME,
            "border-radius": "12px",
            padding: "8px 20px 10px",
            ...pop(t, at + 0.2),
          },
          item,
          true,
        ) +
        box(
          [690, 90, 1150, 900],
          { ...card(), ...pop(t, at + 0.06, { rise: 140, tilt: 3, hz: 3.1 }) },
          svg([40, 36, ...inner], `0 0 ${inner.join(" ")}`, chart(inner, t, at + 0.12)) +
            box([40, 842], type(TEXT, 25, MUTED, { "font-weight": 600 }), SAMPLE, true),
        ),
    };
  });

  /** Same rows, new spec: every point of the line drops down into a bar. */
  const restyle = (t: number) => {
    const turn = (i: number) => spring(t, edit + 1.05 + i * 0.03, 2.4, 0.68);
    const values = combo.rows.map((r) => num(r.revenue));
    const [w, h] = [1060, 640];
    const floor = h - 50;
    const slot = w / values.length;
    const x = (i: number) => slot * (i + 0.5);
    const y = (v: number) => floor - (v / 440_000) * (floor - 20);
    const line = 1 - during(t, edit + 1.0, 0.2);
    const drawn = inOut(during(t, edit + 0.25, 0.5));
    const points = values.map((v, i) => `${n(x(i))} ${n(y(v))}`);
    return (
      headline(t, edit + 0.14, [80, 90], 118, ["Edit it.", "Zero", "refetch."]) +
      box(
        [84, 520, 540],
        {
          background: INK,
          "border-radius": "34px 34px 10px 34px",
          padding: "20px 32px 24px",
          "box-sizing": "border-box",
          ...type(TEXT, 44, PAPER),
          ...pop(t, edit + 0.4),
        },
        typed(t, edit + 0.45, 32, [["Show it as bars", PAPER]]),
        true,
      ) +
      box(
        [690, 90, 1150, 900],
        { ...card(), ...pop(t, edit + 0.06, { rise: 140, hz: 3.1 }) },
        box([40, 30], type(TEXT, 40, INK), "Monthly revenue", true) +
          svg(
            [40, 116, w, h],
            `0 0 ${w} ${h}`,
            `${grid(w, [y(100_000), y(200_000), y(300_000), y(400_000)])}<g opacity="${n(line)}"><path d="M${points.join("L")}" fill="none" stroke="${ON_WHITE[0]}" stroke-width="9" stroke-linejoin="round" stroke-linecap="round" pathLength="1" stroke-dasharray="${n(drawn)} 1"/></g>${values
              .map((v, i) => {
                const k = Math.max(0, turn(i));
                const tall = (floor - y(v)) * k;
                const dot = drawn > i / values.length && k < 0.02;
                return `${rect(x(i) - slot * 0.34, floor - tall, slot * 0.68, tall, ON_WHITE[0], 9)}${dot ? `<circle cx="${n(x(i))}" cy="${n(y(v))}" r="13" fill="${ON_WHITE[0]}" stroke="${PAPER}" stroke-width="5"/>` : ""}${i % 2 ? "" : label(x(i), h - 8, 26, MONTHS[i]!, { fill: MUTED })}`;
              })
              .join("")}<path d="M0 ${floor}H${w}" stroke="${INK}" stroke-width="4"/>`,
          ) +
          box(
            [40, 842],
            type(TEXT, 25, MUTED, { "font-weight": 600 }),
            `analytics-workbench · ${SAMPLE}`,
            true,
          ),
      )
    );
  };

  const scenes: Scene[] = [
    {
      at: 0,
      ground: LILAC,
      draw: (t) =>
        headline(t, -0.5, [92, 170], 146, ["The model", "wears", "the patch."], { step: 0.05 }) +
        note(
          t,
          1.7,
          [100, 740],
          44,
          "Chart blocks for AI chat and dashboards.\nThe model picks the chart.\nYour server brings the numbers.",
          INK,
          { "line-height": 1.32, "font-weight": 600 },
        ),
    },
    { at: views, ground: PINK, draw: twoViews },
    {
      at: repair,
      ground: LILAC,
      draw: (t) =>
        shaken(
          jolt(t, hit),
          headline(t, repair + 0.2, [92, 120], 106, ["Bad charts", "get sent back."]) +
            refusal(t, hit + 0.3, [92, 430, 840], 37, REFUSED.donut) +
            box(
              [92, 760],
              {
                ...type(MONO, 42, INK, { "font-weight": 700, "letter-spacing": "-0.03em" }),
                background: LIME,
                border: `5px solid ${INK}`,
                "border-radius": "20px",
                padding: "16px 28px 20px",
                ...pop(t, fixed, { tilt: -5 }),
              },
              'type: "donut" → "bar"'.replace("→", "&rarr;").replaceAll('"', "&quot;"),
              true,
            ) +
            note(t, fixed + 0.25, [96, 876], 38, "The error says what to fix. The model fixes it."),
        ) +
        shaken(
          jolt(t, hit),
          box(
            [1010, 90, 820, 560],
            { ...card(), ...pop(t, repair + 0.12, { rise: 120, tilt: 3 }) },
            t < fixed
              ? svg(
                  [0, 0, 810, 550],
                  "0 0 810 550",
                  donut([810, 550], inOut(during(t, repair + 0.2, 0.6)), ["100%"]),
                )
              : box([44, 30], type(TEXT, 34, INK), "Average revenue per account", true) +
                  svg([44, 100, 722, 400], "0 0 722 400", averageBars(t, fixed + 0.05, [722, 400])),
          ) + (t < fixed ? stamp(t, hit, [1432, 376], 122) : ""),
        ),
    },
    ...showcase,
    { at: edit, ground: LILAC, draw: restyle },
    {
      at: dense,
      ground: "#f1ecff",
      draw: (t) => {
        const k = inOut(during(t, dense + 0.15, 1.2));
        return (
          svg(
            [0, 430, W, 560],
            "0 0 1000 100",
            `<clipPath id="reveal"><rect x="0" y="-10" width="${n(1000 * k)}" height="120"/></clipPath><use href="#density" clip-path="url(#reveal)" fill="none" stroke="${ON_WHITE[0]}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`,
            { "--n": 1 },
          ).replace("<svg ", '<svg preserveAspectRatio="none" ') +
          headline(t, dense + 0.12, [92, 84], 150, [
            `${count.format(Math.round((DENSITY_POINTS * k) / 100) * 100)} points.`,
          ]) +
          note(
            t,
            dense + 0.35,
            [100, 268],
            46,
            "One Canvas. Opt-in ECharts engine, v0.2 preview.",
            MUTED,
          )
        );
      },
    },
    {
      at: end,
      ground: NIGHT,
      draw: (t) => {
        const works = [
          `${logo(SHADCN, 42, PAPER)}<span>shadcn/ui</span>`,
          logo(RECHARTS, 46, PAPER),
          logo(AI_SDK, 38, PAPER),
          logo(ASSISTANT_UI, 44, PAPER),
          "<span>MCP Apps</span>",
        ];
        return (
          headline(t, end + 0.18, [90, 92], 128, ["chartpatch.dev"], { color: LIME }) +
          terminal(t, end + 0.4, [92, 280, 1080], 34, "analytics-workbench") +
          box(
            [96, 706],
            {
              ...type(MONO, 36, PAPER, { "font-weight": 600, "letter-spacing": "-0.03em" }),
              display: "flex",
              "align-items": "center",
              gap: "20px",
              ...pop(t, end + 1.0, { rise: 30 }),
            },
            `${logo(GITHUB, 46, PAPER)}github.com/ChristenJacquottet/chartpatch · MIT`,
            true,
          ) +
          note(t, end + 1.3, [96, 806], 32, "Works with", SOFT) +
          [works.slice(0, 3), works.slice(3)]
            .map((row, i) =>
              box(
                [96, 860 + i * 78],
                {
                  display: "flex",
                  "align-items": "center",
                  gap: "56px",
                  height: "54px",
                  ...type(TEXT, 38, PAPER),
                },
                row
                  .map(
                    (body, j) =>
                      `<div data-words style="${css({ display: "flex", "align-items": "center", gap: "14px", ...pop(t, end + 1.4 + (i * 3 + j) * 0.1, { rise: 30 }) })}">${body}</div>`,
                  )
                  .join(""),
              ),
            )
            .join("")
        );
      },
    },
  ];
  return {
    id: "3",
    slug: "03-linkedin-x-launch-hero-16x9",
    size: [W, H],
    seconds,
    safe: () => [64, 56, W - 64, H - 40],
    keys: [3.2, repair - 1, hit + 1.05, show + cut * 2 + 0.95],
    poster: 0,
    phrases,
    cues: [
      [0.25, "slide", { gain: -4 }],
      [1.62, "pop"],
      [wordAt(said("hi", 1), "this"), "flap"],
      wipe(views),
      [views + 1.45, "slide"],
      [views + 2.18, "chime", { gain: -3 }],
      wipe(repair),
      ...slam(hit),
      [hit + 0.12, "denied"],
      [fixed + 0.05, "chime"],
      [fixed + 0.1, "bars"],
      ...cuts.map((_, i) => wipe(show + cut * i, -2)),
      [show + 0.35, "bars", { gain: -2 }],
      [show + cut * 2 + 0.35, "bars", { gain: -2 }],
      wipe(edit),
      [edit + 0.45, "keys", { length: 0.5 }],
      [edit + 1.05, "bars"],
      wipe(dense),
      [dense + 0.15, "swarm"],
      wipe(end),
      [end + 0.7, "keys", { length: 1 }],
      [end + 0.75, "boing", { gain: -5 }],
      [end + 1.85, "reveal", { gain: -2 }],
      [last, "pop"],
    ],
    music: { ...MUSIC.launch, gain: 0 },
    draw: (t) => {
      const shown = (at: readonly [number, number, number], look = BY_DAY) =>
        patch(t, role, at, look);
      const over = stage(t, [W, H], scenes);
      if (t < views + 0.3) {
        const at = [1080, 190 + 1100 * inOut(during(t, views - 0.05, 0.32)), 800] as const;
        return over + shown(at) + bubble(t, said("hi"), said("hi", 1).from - 0.1, at, 322, 44);
      }
      if (t < repair) return over;
      if (t < show) {
        const leave = 560 * inOut(during(t, show - 0.2, 0.2));
        const at = [
          1180,
          650 + leave + 600 * (1 - spring(t, repair + 0.35, 2, 0.62)),
          450,
        ] as const;
        return over + shown(at) + bubble(t, said("crime"), hit - 0.05, at, 330, 36);
      }
      if (t < dense) {
        const leave = 560 * inOut(during(t, dense - 0.2, 0.2));
        const at = [150, 660 + leave + 600 * (1 - spring(t, show + 0.15, 2.2, 0.62)), 430] as const;
        return over + shown(at);
      }
      if (t < end) {
        // It looks over the top of the chart, which is as tall as the picture is wide.
        const ledge = 424;
        const up = 420 * (1 - spring(t, dense + 0.3, 2.1, 0.66));
        return `${over}${box([0, 0, W, ledge], { overflow: "hidden" }, shown([1444, 8 + up, 392]))}${box([0, ledge, W, 6], { background: INK })}`;
      }
      return over + shown([1270, 330 + 900 * (1 - spring(t, end + 0.3, 1.8, 0.6)), 590], BY_NIGHT);
    },
  };
}

/* ---------- 4. Five chart crimes ---------- */

async function chartCrimes(): Promise<Video> {
  // Five beats for each crime, and the stamp comes down on the fourth.
  const [strike, each, last] = onBeat(MUSIC.crimes, 3, 5, 36);
  const intro = each;
  const end = intro + each * 5;
  const seconds = 20.1;
  const at = (i: number) => intro + each * i;
  const crimes = [
    {
      title: ["A donut", "of averages"],
      code: REFUSED.donut.code,
      message: REFUSED.donut.message,
      ground: LILAC,
      chart: (size: Size, t: number, from: number) =>
        donut(size, inOut(during(t, from, 0.55)), ["100%"]),
    },
    {
      title: ["Stacked", "percentages"],
      code: REFUSED.stack.code,
      message: REFUSED.stack.message,
      ground: PINK,
      chart: stackedRates,
    },
    {
      title: ["Two Easts,", "silently summed"],
      code: REFUSED.twins.code,
      message: REFUSED.twins.message,
      ground: LILAC,
      chart: twins,
    },
    {
      title: ["Totals", "counted twice"],
      code: REFUSED.totals.code,
      message: REFUSED.totals.message,
      ground: PINK,
      chart: (size: Size, t: number, from: number) => waterfallChart(size, t, from, true),
    },
    {
      title: ["Customer rows", "in the prompt"],
      code: "rows sent to the model: 0",
      message:
        "chartTool() tells the model field names, types, and a row count. Your server keeps the rows.",
      ground: NIGHT,
      chart: (size: Size, t: number, from: number) => leak(size, t, from, from + strike - 0.35),
    },
  ];
  const verdict = (i: number) => [at(i) - 0.04, at(i) + strike + 0.16] as const;
  const { phrases, mouth } = await perform("4", seconds, [
    {
      id: "intro",
      say: "[excited] Five chart crimes your AI keeps committing!",
      at: [0.12],
      take: 4,
    },
    {
      id: "donut",
      say: "[fast] One: donut of averages! | Nope!",
      at: verdict(0),
      take: 2,
      tempo: 1.06,
    },
    {
      id: "stack",
      say: "[fast] Two: stacked percentages! | Nuh-uh.",
      at: verdict(1),
      take: 3,
      tempo: 1.04,
    },
    {
      id: "twins",
      say: "[fast] Three: two Easts, one bar! | [smugly] Caught you.",
      at: verdict(2),
      take: 2,
      tempo: 1.08,
    },
    {
      id: "totals",
      say: "[fast] Four: totals counted twice! | Denied!",
      at: verdict(3),
      take: 2,
      tempo: 1.1,
    },
    {
      id: "leak",
      say: "[shocked] Five: rows in the prompt?! | [firmly] Not on my watch.",
      at: verdict(4),
      take: 4,
      tempo: 1.13,
    },
    {
      id: "end",
      say: "[charming] Let me guard your charts. | {chartpatch.dev=Chartpatch dot dev}!",
      at: [end + 0.36, end + 1.98],
      take: 2,
    },
  ]);
  const role: Role = {
    mouth,
    moods: [
      [0, "idle"],
      [at(0) + strike, "refused"],
      [at(1) + 0.1, "puzzled"],
      [at(1) + strike, "refused"],
      [at(2) + 0.1, "idle"],
      [at(2) + strike + 0.3, "refused"],
      [at(3) + 0.1, "puzzled"],
      [at(3) + strike, "refused"],
      [at(4) + 0.35, "no-peeking"],
      [end + 0.1, "happy"],
      [end + 1.1, "idle"],
    ],
    acts: [
      [0.5, "squint"],
      [at(0) + strike, "nope"],
      [at(1) + strike, "nope"],
      [at(2) + strike - 0.1, "eye roll"],
      [at(3) + strike, "nope"],
      [at(4) + strike, "recount"],
      [end + 0.3, "hooray"],
      [last - 0.1, "wink"],
    ],
    looks: [
      [0, [-50, -20]],
      [at(0) + 0.1, [-56, -10]],
      [end, null],
    ],
  };

  const scenes: Scene[] = [
    {
      at: 0,
      ground: LILAC,
      draw: (t) =>
        headline(t, -0.5, [56, 60], 124, ["5 chart", "crimes"], { step: 0.04 }) +
        headline(t, -0.7, [56, 350], 74, ["your AI", "[keeps]", "committing."], {
          step: 0.05,
          slip: PINK,
          leading: 1.2,
        }),
    },
    ...crimes.map(({ title, code, message, ground, chart }, i): Scene => {
      const from = at(i);
      const night = ground === NIGHT;
      const color = night ? PAPER : INK;
      const hit = from + strike;
      return {
        at: from,
        ground,
        draw: (t) =>
          shaken(
            jolt(t, hit, 18),
            box(
              [52, 24],
              {
                ...type(DISPLAY, 176, night ? LIME : INK, { "line-height": 1 }),
                ...pop(t, from + 0.1, { from: 1.7, rise: 0, tilt: -10 }),
              },
              String(i + 1),
              true,
            ) +
              headline(t, from + 0.16, [238, 54], 62, title, { color, step: 0.05 }) +
              box(
                [56, 244, 968, 424],
                {
                  ...card(night ? { "border-color": "#a996ff" } : {}),
                  ...pop(t, from + 0.12, { rise: 90, tilt: -3 }),
                },
                svg([35, 26, 888, 362], "0 0 888 362", chart([888, 362], t, from + 0.2)),
              ) +
              stamp(t, hit, [500, 548], 108, i === 4 ? "BLOCKED" : "REFUSED") +
              box(
                [56, 704, 660],
                {
                  ...card({
                    background: night ? SLAB : NIGHT,
                    "border-radius": "22px",
                    "border-color": night ? "#a996ff" : INK,
                  }),
                  padding: "20px 26px 24px",
                  ...pop(t, hit + 0.12, { rise: 90 }),
                },
                `<div data-words style="${css(type(MONO, 39, LIME, { "font-weight": 700, "letter-spacing": "-0.04em" }))}">${code}</div><div data-words style="${css(type(TEXT, 30, PAPER, { "white-space": "normal", "font-weight": 600, "line-height": 1.26, "margin-top": "8px" }))}">${esc(message)}</div>`,
              ),
          ) +
          // Five bars, one per crime: how far along we are.
          svg(
            [860, 52, 164, 92],
            "0 0 164 92",
            crimes
              .map((_, j) => {
                const tall = [40, 56, 48, 74, 92][j]!;
                const lit = j < i || (j === i && t > hit);
                return rect(
                  j * 34,
                  92 - tall,
                  24,
                  tall,
                  lit ? (night ? LIME : STAMP) : mix(ground, color, 0.22),
                  6,
                );
              })
              .join(""),
          ),
      };
    }),
    {
      at: end,
      ground: LILAC,
      draw: (t) =>
        headline(t, end + 0.18, [56, 56], 112, ["Let Patch", "guard your", "charts."], {
          step: 0.05,
        }) +
        box(
          [56, 470],
          {
            ...type(DISPLAY, 74, INK, { "line-height": 1.1 }),
            background: LIME,
            border: `6px solid ${INK}`,
            "border-radius": "22px",
            padding: "12px 28px 20px",
            ...pop(t, end + 0.55, { tilt: -7, rise: 70 }),
          },
          "chartpatch.dev",
          true,
        ) +
        note(t, end + 0.85, [62, 624], 38, "Open source. MIT."),
    },
  ];
  return {
    id: "4",
    slug: "04-social-five-chart-crimes-1x1",
    size: [1080, 1080],
    seconds,
    safe: () => [44, 24, 1036, 1050],
    keys: [1.4, at(0) + 2.2, at(3) + 2.2, at(4) + 2.2],
    poster: 0,
    phrases,
    cues: [
      [0.1, "boing", { gain: -4 }],
      ...crimes.flatMap((_, i): Cue[] => [
        wipe(at(i), -2),
        ...slam(at(i) + strike),
        [at(i) + strike + 0.14, "denied", { gain: i === 4 ? 0 : -3 }],
      ]),
      [at(4) + strike - 0.3, "flap"],
      wipe(end),
      [end + 0.6, "reveal"],
      [end + 0.4, "boing", { gain: -4 }],
      [last, "pop"],
    ],
    music: { ...MUSIC.crimes, gain: 0 },
    draw: (t) => {
      const spot = [
        track(
          t,
          [
            [0, 420],
            [intro, 716],
            [end, 440],
          ],
          0.4,
        ),
        track(
          t,
          [
            [0, 460],
            [intro, 690],
            [end, 520],
          ],
          0.4,
        ),
        track(
          t,
          [
            [0, 640],
            [intro, 362],
            [end, 600],
          ],
          0.4,
        ),
      ] as const;
      const night = during(t, at(4) + 0.1, 0.2) - during(t, end + 0.1, 0.2);
      return stage(t, [1080, 1080], scenes) + patch(t, role, spot, dusk(night));
    },
  };
}

/* ---------- Camera ---------- */

/** Pictures without sound, and the stems of each mix. */
const WORK = path.join(root, ".release/gtm-pack/work");
const FILMS = [donutOfAverages, zeroRows, launchFilm, chartCrimes] as const;

const font = (family: string, file: string, weight: string) =>
  `@font-face{font-family:${family};font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(path.join(root, file)).toString("base64")}) format("woff2")}`;
const FONTS = [
  font(DISPLAY, "apps/web/fonts/DelaGothicOne-latin.woff2", "400"),
  font(TEXT, "apps/web/fonts/InstrumentSans-latin.woff2", "400 700"),
  font(PIXEL, "apps/web/fonts/PixelifySans-latin.woff2", "400 700"),
  font(
    MONO,
    "apps/web/node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2",
    "100 900",
  ),
].join("");

/** A page with the fonts loaded and nothing on it that moves by itself. */
async function studio(browser: Browser, [width, height]: Size): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  await context.route("**/*", (route) => route.abort());
  const page = await context.newPage();
  await page.setContent(
    `<!doctype html><style>${FONTS}*{margin:0}html,body{overflow:hidden;background:${INK}}#stage{position:relative;width:${width}px;height:${height}px;overflow:hidden;-webkit-font-smoothing:antialiased}</style><svg width="0" height="0" style="position:absolute"><defs><path id="density" d="${densityPath()}"/></defs></svg><div id="stage"></div>`,
  );
  const loaded = await page.evaluate(
    async (families) => {
      await Promise.all(families.map((f) => document.fonts.load(`40px ${f}`, "Patch 0")));
      return families.every((f) => document.fonts.check(`40px ${f}`));
    },
    [DISPLAY, TEXT, PIXEL, MONO],
  );
  if (!loaded) throw new Error("A brand font did not load.");
  return page;
}

async function shoot(page: Page, video: Video, t: number) {
  await page.evaluate((html) => {
    document.getElementById("stage")!.innerHTML = html;
  }, video.draw(t));
  return page.screenshot({ type: "png", animations: "allow", caret: "initial" });
}

/** Words outside the safe area, or cut off by their card. */
async function strays(page: Page, video: Video) {
  const words = await page.evaluate(() =>
    [...document.querySelectorAll("[data-words]")].flatMap((el) => {
      let opacity = 1;
      for (let e: Element | null = el; e; e = e.parentElement)
        opacity *= Number(getComputedStyle(e).opacity);
      const range = document.createRange();
      range.selectNodeContents(el);
      const area = range.getBoundingClientRect();
      // Letters fill about the middle 60% of a line box.
      const slack = Number.parseFloat(getComputedStyle(el).fontSize) * 0.28;
      const { left, right } = area;
      const [top, bottom] = [area.top + slack, area.bottom - slack];
      const springing =
        el instanceof HTMLElement &&
        Math.abs(el.getBoundingClientRect().width / Math.max(1, el.offsetWidth) - 1) > 0.03;
      if (opacity < 0.95 || springing || right - left < 2) return [];
      const holder = el.parentElement?.closest<HTMLElement>("[style*='overflow:hidden']");
      const frame = holder?.id === "stage" ? undefined : holder?.getBoundingClientRect();
      const cut = frame ? right > frame.right + 1 || bottom > frame.bottom + 1 : false;
      return [{ text: (el.textContent ?? "").slice(0, 40), left, top, right, bottom, cut }];
    }),
  );
  return words.filter(({ left, top, right, bottom, cut }) => {
    const [l, u, r, d] = video.safe(top);
    const [w, h] = video.size;
    // Words wholly off the frame are waiting for their entrance.
    if (left > w || top > h || right < 0 || bottom < 0) return false;
    return cut || left < l || top < u || right > r || bottom > d;
  });
}

/** The strays that are still in the same place a tenth of a second later: not just passing through. */
async function settled(page: Page, video: Video, t: number) {
  const now = await strays(page, video);
  if (!now.length) return [];
  await page.evaluate(
    (html) => {
      document.getElementById("stage")!.innerHTML = html;
    },
    video.draw(t + 0.1),
  );
  const later = await strays(page, video);
  return now.filter((a) =>
    later.some((b) => a.text === b.text && Math.hypot(a.left - b.left, a.top - b.top) < 4),
  );
}

const run = (command: string, args: readonly string[]) => {
  const done = spawnSync(command, args, { encoding: "utf8", maxBuffer: 1 << 26 });
  if (done.status !== 0) throw new Error(`${command} failed: ${done.stderr?.slice(-800)}`);
  return done.stdout;
};

/** H.264 that phones and every upload form accept, with the colors tagged so lilac stays lilac. */
const encoder = (file: string) => [
  ...["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png"],
  ...["-i", "-", "-an"],
  // FFmpeg takes the tags from the frames, not from its color options, so the frames need them too.
  "-vf",
  [
    "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd,format=yuv420p",
    "setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv",
  ].join(","),
  ...["-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", "14", "-g", "60"],
  ...["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"],
  ...["-color_range", "tv", "-r", String(FPS), "-movflags", "+faststart", file],
];

async function film(browser: Browser, video: Video, file: string) {
  const frames = Math.round(video.seconds * FPS);
  const ffmpeg = spawn("ffmpeg", encoder(file), { stdio: ["pipe", "ignore", "inherit"] });
  const closed = once(ffmpeg, "close");
  const pages = await Promise.all(
    Array.from({ length: Math.max(2, Math.min(6, Math.floor(os.cpus().length / 5))) }, () =>
      studio(browser, video.size),
    ),
  );
  // Each page takes the next frame. FFmpeg gets them strictly in order.
  const waiting = new Map<number, Buffer>();
  const found = new Map<string, string>();
  let next = 0;
  let written = 0;
  let writing = Promise.resolve();
  const flush = async () => {
    for (let png = waiting.get(written); png; png = waiting.get(written)) {
      waiting.delete(written++);
      if (!ffmpeg.stdin.write(png)) await once(ffmpeg.stdin, "drain");
    }
  };
  await Promise.all(
    pages.map(async (page) => {
      while (next < frames) {
        const i = next++;
        waiting.set(i, await shoot(page, video, i / FPS));
        if (i % 6 === 0)
          for (const s of await settled(page, video, i / FPS))
            if (!found.has(s.text))
              found.set(
                s.text,
                `${(i / FPS).toFixed(1)}s "${s.text}" at ${[s.left, s.top, s.right, s.bottom].map(Math.round).join(", ")}${s.cut ? " (cut off)" : ""}`,
              );
        writing = writing.then(flush);
        await writing;
      }
    }),
  );
  ffmpeg.stdin.end();
  const [code] = await closed;
  await Promise.all(pages.map((page) => page.context().close()));
  if (code !== 0) throw new Error(`ffmpeg failed on ${video.slug}.`);
  return [...found.values()];
}

/** Patch says one thing at a time, and finishes before the film does. */
function checkTiming(video: Video) {
  const clash = [...video.phrases]
    .sort((a, b) => a.from - b.from)
    .find((p, i, all) => p.to > (all[i + 1]?.from ?? video.seconds - 0.1));
  if (clash) throw new Error(`${video.slug}: "${clash.text}" runs into what comes after it.`);
}

/** Puts the sound under the pictures. */
async function score(video: Video, picture: string, file: string): Promise<Mix> {
  const heard = new Map<EffectName, Float32Array>();
  for (const name of new Set(video.cues.map(([, name]) => name)))
    heard.set(name, await effect(name, EFFECTS[name]));
  const { gain, ...asked } = video.music;
  const heardAs = pulse(await compose(video.slug, asked), asked.bpm);
  const steady = await compose(video.slug, asked, asked.bpm / heardAs.bpm);
  const { first } = pulse(steady, asked.bpm);
  const audio =
    asked.again === undefined ? steady : repeatBar(steady, first, asked.bpm, asked.again);
  return mixSound(picture, file, path.join(WORK, video.slug), video.seconds, {
    phrases: video.phrases,
    hits: video.cues.map(([at, name, how]) => ({
      at,
      audio: heard.get(name)!,
      effect: EFFECTS[name],
      ...how,
    })),
    score: { audio, skip: first, gain },
  });
}

/** What is said and heard, as WebVTT. */
function captions({ phrases, cues }: Video) {
  const clock = (t: number) => `00:${t.toFixed(3).padStart(6, "0")}`;
  const sounds = cues.flatMap(([at, name]) => {
    const { caption }: Effect = EFFECTS[name];
    return caption ? [{ from: at, to: at + 0.7, text: `[${caption}]` }] : [];
  });
  // A line stays up a moment longer than it sounds, unless the next one is already starting.
  const speech = phrases.map(({ from, to, text }, i) => ({
    from,
    to: Math.min(to + 0.15, phrases[i + 1]?.from ?? Number.POSITIVE_INFINITY),
    text,
  }));
  const lines = [...speech, ...sounds].sort((a, b) => a.from - b.from);
  return `WEBVTT\n\n${lines.map(({ from, to, text }) => `${clock(from)} --> ${clock(to)}\n${text}\n`).join("\n")}`;
}

/** Reads the finished file back: what a phone will get, not what we meant to write. */
function inspect(video: Video, file: string, { integrated, truePeak, clear }: Mix) {
  const frames = Math.round(video.seconds * FPS);
  const probe = JSON.parse(
    run("ffprobe", [
      ...["-v", "error", "-count_frames", "-select_streams", "v:0", "-of", "json"],
      ...["-show_entries"],
      "stream=codec_name,profile,width,height,pix_fmt,r_frame_rate,avg_frame_rate,nb_read_frames,color_space,color_primaries,color_transfer:format=duration,bit_rate",
      file,
    ]),
  ) as { streams: Record<string, string | number>[]; format: Record<string, string> };
  const s = probe.streams[0]!;
  const sound = JSON.parse(
    run("ffprobe", [
      ...["-v", "error", "-select_streams", "a", "-of", "json", "-show_entries"],
      ...["stream=codec_name,sample_rate,channels,duration", file],
    ]),
  ) as { streams: Record<string, string | number>[] };
  const [a, ...extra] = sound.streams;
  if (
    !a ||
    extra.length ||
    `${a.codec_name} ${a.sample_rate} ${a.channels}` !== "aac 48000 2" ||
    Math.abs(Number(a.duration) - video.seconds) > 0.05
  )
    throw new Error(`${video.slug}: the sound is ${JSON.stringify(sound.streams)}`);
  const want: Record<string, string | number> = {
    codec_name: "h264",
    profile: "High",
    width: video.size[0],
    height: video.size[1],
    pix_fmt: "yuv420p",
    r_frame_rate: `${FPS}/1`,
    avg_frame_rate: `${FPS}/1`,
    nb_read_frames: String(frames),
    color_space: "bt709",
    color_primaries: "bt709",
    color_transfer: "bt709",
  };
  const wrong = Object.entries(want).filter(([key, value]) => s[key] !== value);
  if (wrong.length)
    throw new Error(
      `${video.slug}: ${wrong.map(([k, v]) => `${k} is ${s[k]}, not ${v}`).join("; ")}`,
    );
  return {
    file: path.relative(root, file).replaceAll("\\", "/"),
    size: `${s.width}×${s.height}`,
    seconds: Number(probe.format.duration),
    frames: Number(s.nb_read_frames),
    codec: `${s.codec_name} ${s.profile} ${s.pix_fmt}, ${a.codec_name} stereo`,
    LUFS: integrated,
    dBTP: truePeak,
    voice: `+${clear.toFixed(1)} dB`,
    megabytes: Number((statSync(file).size / 1e6).toFixed(2)),
  };
}

/** Four full-size keyframes and one sheet of evenly spaced frames, taken from the finished file. */
function sample(video: Video, file: string, out: string) {
  mkdirSync(path.join(out, "frames"), { recursive: true });
  video.keys.forEach((at, i) => {
    const png = path.join(out, "frames", `${video.slug}-${i + 1}.png`);
    run("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-ss",
      String(at),
      "-i",
      file,
      "-frames:v",
      "1",
      png,
    ]);
  });
  const [columns, rows] = video.size[0] > video.size[1] ? [5, 5] : [8, 3];
  const every = Math.floor((video.seconds * FPS) / (columns * rows));
  run("ffmpeg", [
    ...["-y", "-loglevel", "error", "-i", file, "-frames:v", "1", "-vf"],
    `select=not(mod(n\\,${every})),scale=${video.size[0] > video.size[1] ? 480 : 300}:-2,tile=${columns}x${rows}:padding=8:color=white`,
    path.join(out, `${video.slug}-contact-sheet.png`),
  ]);
}

const args = process.argv.slice(2);
const has = (flag: string) => args.includes(flag);
const stillsAt = args.indexOf("--stills");
const stills = stillsAt < 0 ? undefined : (args[stillsAt + 1] ?? "").split(",").map(Number);
const pick = args[0]?.startsWith("--") ? "all" : (args[0] ?? "all");
const chosen = FILMS.filter((_, i) => pick === "all" || pick === String(i + 1));
if (!chosen.length || stills?.some(Number.isNaN))
  throw new Error(
    "Usage: render-patch-videos.ts [all|1|2|3|4] [--stills 0.5,2,7.1 | --cues | --remix] [--publish]",
  );

const videos: Video[] = [];
for (const make of chosen) videos.push(await make());

/** What is said when, with the silence that follows each phrase. */
function cueSheet(video: Video) {
  const phrases = [...video.phrases].sort((a, b) => a.from - b.from);
  console.log(`\n${video.slug} (${video.seconds} s)`);
  console.table(
    phrases.map((p, i) => ({
      from: n(p.from),
      to: n(p.to),
      gap: n((phrases[i + 1]?.from ?? video.seconds) - p.to),
      text: p.text,
    })),
  );
}

async function takeStills(browser: Browser, moments: readonly number[]) {
  const out = path.join(root, ".release/gtm-pack/stills");
  mkdirSync(out, { recursive: true });
  for (const video of videos) {
    for (const old of readdirSync(out).filter((name) => name.startsWith(`${video.id}-`)))
      rmSync(path.join(out, old));
    const page = await studio(browser, video.size);
    for (const t of moments) {
      writeFileSync(
        path.join(out, `${video.id}-${t.toFixed(2).padStart(5, "0")}.png`),
        await shoot(page, video, t),
      );
      for (const s of await settled(page, video, t))
        console.warn(`${video.id} at ${t}s: "${s.text}" strays`, s);
    }
    await page.context().close();
  }
  console.log(`Stills are in ${out}`);
}

/** Copies a finished film to the site, with its poster and captions. */
function publish(video: Video, file: string, out: string) {
  const site = path.join(root, "apps/web/public/videos");
  for (const dir of ["posters", "captions"]) mkdirSync(path.join(site, dir), { recursive: true });
  copyFileSync(file, path.join(site, `${video.slug}.mp4`));
  copyFileSync(
    path.join(out, "frames", `${video.slug}-${video.poster + 1}.png`),
    path.join(site, "posters", `${video.slug}.png`),
  );
  writeFileSync(path.join(site, "captions", `${video.slug}.vtt`), captions(video));
}

async function finish(browser: Browser) {
  const out = path.join(root, ".release/gtm-pack/videos");
  mkdirSync(out, { recursive: true });
  const results = [];
  const complaints: string[] = [];
  for (const video of videos) {
    checkTiming(video);
    const picture = path.join(WORK, `${video.slug}.mp4`);
    mkdirSync(WORK, { recursive: true });
    if (!has("--remix") || !existsSync(picture))
      for (const s of await film(browser, video, picture)) complaints.push(`${video.slug}: ${s}`);
    const file = path.join(out, `${video.slug}.mp4`);
    results.push(inspect(video, file, await score(video, picture, file)));
    sample(video, file, out);
    if (has("--publish")) publish(video, file, out);
  }
  console.table(results);
  if (complaints.length) {
    console.error(`Words outside the safe area:\n${complaints.join("\n")}`);
    process.exitCode = 1;
  }
}

if (has("--cues")) for (const video of videos) cueSheet(video);
else {
  const browser = await chromium.launch();
  try {
    if (stills) await takeStills(browser, stills);
    else await finish(browser);
  } finally {
    await browser.close();
  }
}
