"use client";

import type { PrivacyMode } from "@chartpatch/agent";
import * as React from "react";
import { Live, type Stage } from "@/components/brand/live";
import type { ActName } from "@/lib/brand/acts";
import type { Mood } from "@/lib/brand/art";
import { cn } from "@/lib/utils";
import {
  bar,
  HILLS,
  hillPath,
  LAND,
  PX,
  paint,
  type Shades,
  shade,
  wholeLetters,
  withheld,
} from "./dither";
import s from "./home.module.css";
import type { Band, Door } from "./story";

/** The privacy dial, from the least the model gets to the most. */
const DIAL = [
  {
    mode: "strict-zero-row",
    name: "Strict Zero-Row",
    short: "Zero-Row",
    status: "Default",
    mood: "no-peeking",
    angle: 52,
    sees: "column names.",
    how: "Two column names, their types, and how many rows there are. Not one value.",
  },
  {
    mode: "pseudonymized-vault",
    name: "Pseudonymized Vault",
    short: "Vault",
    status: "New",
    mood: "puzzled",
    angle: 0,
    sees: "tokens, not names.",
    how: "Names become tokens, dollars become shares. Your server puts the names back as the answer streams.",
  },
  {
    mode: "aggregated-only",
    name: "Aggregated Only",
    short: "Aggregated",
    status: "New",
    mood: "idle",
    act: "donut",
    angle: -52,
    sees: "one total.",
    how: "Rolled up first, with no customer column. For a model in your warehouse or your VPC.",
  },
] as const satisfies readonly {
  mode: PrivacyMode;
  name: string;
  short: string;
  status: string;
  /** The further the dial turns, the more Patch's good eye gets to see. */
  mood: Mood;
  act?: ActName;
  /** Where the knob points. Straight down is 0. */
  angle: number;
  sees: string;
  how: string;
}[];
type Setting = (typeof DIAL)[number];

/** How long a turn of the dial takes to run through the model's side. */
const WAVE = 800;

/**
 * Patch is the door. The user's table runs in on the left, smooth; what the model gets comes out
 * on the right, dithered. The dial on Patch's chest decides what passes. The left never changes.
 */
export function TwoViews({ bands, door }: { bands: Band[]; door: Door }) {
  const [setting, setSetting] = React.useState<Setting>(DIAL[0]);
  const root = React.useRef<HTMLElement>(null);
  const theirs = React.useRef<HTMLDivElement>(null);
  const grain = React.useRef<HTMLCanvasElement>(null);
  const land = React.useRef<SVGSVGElement>(null);
  const stage = React.useRef<Stage>(null);
  const turned = React.useRef(() => {});
  const paths = React.useMemo(
    () => bands.map((band, i) => hillPath(band.values, HILLS[i]!.top)),
    [bands],
  );

  const turn = (next: Setting) => {
    if (next.mode === setting.mode) return;
    setSetting(next);
    if ("act" in next) stage.current?.play(next.act);
  };

  React.useEffect(() => {
    const side = theirs.current!;
    const canvas = grain.current!;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stacked = matchMedia("(max-width: 900px)");
    const ink = () => getComputedStyle(side).color;
    let shades: Shades;
    let phase = 0;

    function drawBars(which = "[data-bar]") {
      for (const box of side.querySelectorAll<HTMLElement>(which)) {
        const w = Math.floor(box.clientWidth / PX);
        const h = Math.floor(box.clientHeight / PX);
        const canvas = box.querySelector("canvas")!;
        const { share, bar: seed } = box.dataset;
        if (share) paint(canvas, w, h, ink(), bar(w, Number(share)));
        else paint(canvas, wholeLetters(w), h, ink(), withheld(h, phase + Number(seed)));
      }
    }
    /** `front`: how far the wave has come, from 0 at Patch to 1 at the far edge. */
    function drawGrain(front?: number) {
      const { w, h, dark } = shades;
      paint(canvas, w, h, ink(), (x, y) => {
        const base = dark[y * w + x]!;
        if (front === undefined || !base) return base;
        const away = (stacked.matches ? y / h : x / w) - front * 1.3 + 0.15;
        return base + 0.55 * Math.exp(-((away * 7) ** 2));
      });
    }
    const draw = () => {
      const { paddingLeft, paddingRight, paddingTop } = getComputedStyle(side);
      const [left, right, top] = [paddingLeft, paddingRight, paddingTop].map(Number.parseFloat);
      shades = shade(
        { width: side.clientWidth, height: side.clientHeight },
        {
          paths,
          height: land.current!.clientHeight,
          width: root.current!.clientWidth,
          from: stacked.matches ? 0 : 0.5,
        },
        stacked.matches
          ? { left: 0, right: 0, top: top! - 14 }
          : { left: left! - 18, right: right! - 12, top: 0 },
      );
      drawGrain();
      drawBars();
    };

    // The noise shimmers for under five seconds on arrival, then rests. Turning the dial or
    // moving over the section wakes it again; motion never runs unattended.
    let frame = 0;
    let last = 0;
    let awakeUntil = 0;
    let waveFrom = Number.NEGATIVE_INFINITY;
    function tick(now: number) {
      if (now - last > 60) {
        last = now;
        phase += 0.09;
        drawBars("[data-bar]:not([data-share])");
        const front = (now - waveFrom) / WAVE;
        if (front < 1) drawGrain(Math.max(0, front));
        else if (waveFrom > 0) {
          waveFrom = Number.NEGATIVE_INFINITY;
          drawGrain();
        }
      }
      frame = now < awakeUntil ? requestAnimationFrame(tick) : 0;
    }
    const wake = (ms: number) => {
      if (calm) return;
      awakeUntil = Math.max(awakeUntil, performance.now() + ms);
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const wave = (ms: number) => {
      waveFrom = performance.now();
      wake(ms);
    };

    turned.current = () => {
      drawBars();
      if (!calm) wave(2600);
    };
    draw();
    const arrival = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        arrival.disconnect();
        if (!calm) wave(4600);
      },
      { threshold: 0.4 },
    );
    arrival.observe(side);
    const resized = new ResizeObserver(draw);
    resized.observe(side);
    // Canvas pixels do not follow CSS variables, so repaint when the theme changes.
    const themed = new MutationObserver(draw);
    themed.observe(document.documentElement, { attributeFilter: ["class"] });
    const onMove = () => wake(900);
    side.addEventListener("pointermove", onMove);
    return () => {
      cancelAnimationFrame(frame);
      arrival.disconnect();
      resized.disconnect();
      themed.disconnect();
      side.removeEventListener("pointermove", onMove);
      turned.current = () => {};
    };
  }, [paths]);

  // Another setting brings new rows, and their bars start out empty.
  React.useLayoutEffect(() => turned.current(), [setting]);

  return (
    <section
      ref={root}
      id="how"
      className={s.views}
      aria-label="What your user sees next to what the model sees"
    >
      <svg
        ref={land}
        className={s.land}
        preserveAspectRatio="none"
        viewBox={`0 0 ${LAND.w} ${LAND.h}`}
        aria-hidden="true"
      >
        {paths.map((d, i) => (
          <path key={bands[i]!.name} d={d} fill={HILLS[i]!.fill} />
        ))}
      </svg>

      <div className={s.yours}>
        <h2>
          Your user sees <br />
          every row.
        </h2>
        <div className={s.columns}>
          <span>customer</span>
          <span>revenue</span>
        </div>
        <ul className={s.records}>
          {door.yours.map((row) => (
            <li key={row.name}>
              <b className={s.entry}>{row.name}</b>
              <b className={s.entry}>{row.amount}</b>
            </li>
          ))}
        </ul>
        <p className={s.caption}>On every setting. The dial never touches this side.</p>
      </div>

      <div className={s.keeper}>
        <Live
          figure="patch"
          mood={setting.mood}
          stage={stage}
          idle
          watch
          cues
          // The body goes on below the picture, behind the dial.
          style={{ clipPath: "none" }}
        />
        <div className={s.chest}>
          <Dial setting={setting} onTurn={turn} />
        </div>
      </div>

      <div className={s.theirs} ref={theirs}>
        <div className={s.grain} aria-hidden="true">
          <canvas ref={grain} />
        </div>
        <h2>
          Your model sees <br />
          {setting.sees}
        </h2>
        {/* A new key per setting, so the rows come out from behind Patch again. */}
        <Outcome key={setting.mode} mode={setting.mode} door={door} />
        <p className={s.caption} aria-live="polite">
          {setting.how}
        </p>
      </div>
    </section>
  );
}

/** What gets past Patch. */
function Outcome({ mode, door }: { mode: PrivacyMode; door: Door }) {
  if (mode === "strict-zero-row")
    return (
      <>
        <div className={s.columns}>
          <span>
            <mark>customer</mark> {door.strict.customer}
          </span>
          <span>
            <mark>revenue</mark> {door.strict.revenue}
          </span>
        </div>
        <ul className={s.records}>
          {/* Widths that say nothing about what is behind them. */}
          {[57, 49, 53].map((width, i) => (
            <li key={width} style={{ "--nth": i } as React.CSSProperties}>
              <Dithered seed={i * 2} style={{ width: `${width}%` }} />
              <Dithered seed={i * 2 + 5} style={{ width: "29%" }} />
              <span className="sr-only">Withheld</span>
            </li>
          ))}
        </ul>
      </>
    );
  if (mode === "pseudonymized-vault") {
    const most = Math.max(...door.vault.map((row) => row.share));
    return (
      <>
        <div className={s.columns}>
          <span>customer</span>
          <span>share of revenue</span>
        </div>
        <ul className={s.records}>
          {door.vault.map((row, i) => (
            <li key={row.token} style={{ "--nth": i } as React.CSSProperties}>
              <b className={cn(s.figure, s.token)}>{row.token}</b>
              <Dithered share={row.share / most} />
              <b className={s.figure}>{row.share.toFixed(1)}%</b>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <>
      <div className={s.columns}>
        <span>
          <s>{door.aggregated.dropped.join(", ")}</s> dropped
        </span>
        <span>sum(revenue)</span>
      </div>
      <ul className={s.records}>
        <li className={s.rolled}>
          <b className={s.sum}>
            <Tight>{door.aggregated.total}</Tight>
          </b>
          <Dithered share={1} />
        </li>
      </ul>
    </>
  );
}

/** The code font gives a comma as much room as a digit. In a headline figure that is a hole. */
function Tight({ children }: { children: string }) {
  return children.split(/(,)/).map((part, i) =>
    part === "," ? (
      <span key={i} className={s.comma}>
        ,
      </span>
    ) : (
      part
    ),
  );
}

/** Noise in place of a value, or with `share` a bar that long. Drawn by TwoViews. */
function Dithered({
  share,
  seed = 0,
  style,
}: {
  share?: number;
  seed?: number;
  style?: React.CSSProperties;
}) {
  return (
    <span className={s.bar} data-bar={seed} data-share={share} style={style} aria-hidden="true">
      <canvas />
    </span>
  );
}

/**
 * The knob is an eyepatch: its tip points at the setting. Drag it, tap it for the next one, or
 * use the three radio buttons under it, which is what keyboards and screen readers get.
 */
function Dial({ setting, onTurn }: { setting: Setting; onTurn: (next: Setting) => void }) {
  const dragged = React.useRef(false);
  const aim = (event: React.PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - (box.left + box.width / 2);
    const y = event.clientY - (box.top + box.height * 0.35);
    if (Math.hypot(x, y) < 14) return;
    // To the left is less, to the right is more.
    const angle = (Math.atan2(-x, y) * 180) / Math.PI;
    onTurn(DIAL[angle > 26 ? 0 : angle < -26 ? 2 : 1]);
  };
  return (
    <fieldset className={s.dial}>
      <legend>Privacy dial</legend>
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className={s.knob}
        onPointerDown={(e) => {
          dragged.current = false;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          if (Math.hypot(e.movementX, e.movementY) > 1) dragged.current = true;
          if (dragged.current) aim(e);
        }}
        onClick={() => {
          if (!dragged.current) onTurn(DIAL[(DIAL.indexOf(setting) + 1) % DIAL.length]!);
        }}
      >
        <svg viewBox="-100 -56 200 160" aria-hidden="true">
          {DIAL.map((d) => {
            const a = (d.angle * Math.PI) / 180;
            return (
              <circle
                key={d.mode}
                cx={-Math.sin(a) * 91}
                cy={Math.cos(a) * 91}
                r={d === setting ? 8 : 5}
                fill={d === setting ? "var(--patch)" : "currentcolor"}
              />
            );
          })}
          <g className={s.needle} style={{ rotate: `${setting.angle}deg` }}>
            {/* A round patch with one tip, sewn on. */}
            <path
              d="M-52 0A52 52 0 1 1 52 0C52 28 24 48 0 72-24 48-52 28-52 0Z"
              fill="var(--patch)"
            />
            <path
              d="M-41 0A41 41 0 1 1 41 0C41 22 19 38 0 56-19 38-41 22-41 0Z"
              fill="none"
              stroke="var(--on-patch)"
              strokeWidth="4"
              strokeDasharray="9 7"
            />
            <path d="M0 0V34" stroke="var(--on-patch)" strokeWidth="11" strokeLinecap="round" />
          </g>
        </svg>
      </button>
      <div className={s.stops}>
        {DIAL.map((d) => (
          <label key={d.mode}>
            <input
              type="radio"
              name="privacy-dial"
              value={d.mode}
              aria-label={`${d.name}, ${d.status}`}
              checked={d === setting}
              onChange={() => onTurn(d)}
            />
            <b className={s.stop}>{d.short}</b>
            <span>{d.status}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
