"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import s from "./home.module.css";

export interface Band {
  name: string;
  values: number[];
}

/** Part of a sentence: plain text, or a customer the model knows only by its token. */
export type Said = string | { token: string; name: string };

type Mode = "strict" | "vault" | "aggregated";

/**
 * The privacy dial: `PRIVACY_MODES` in `@chartpatch/agent`. The page opens on the vault because it
 * shows both sides best; the badge says which mode you get without asking.
 */
const DIAL: {
  mode: Mode;
  /** Phones drop the words around the short name. */
  name: [before: string, short: string, after: string];
  status: string;
  what: string;
  never: string;
}[] = [
  {
    mode: "strict",
    name: ["Strict ", "Zero-Row", ""],
    status: "Default",
    what: "The floor, where HIPAA and PCI teams start. The model gets the schema, a row count, and structural tags. Exact figures are worked out without it and shown in the browser.",
    never: "Your model will never see",
  },
  {
    mode: "vault",
    name: ["Pseudonymized ", "Vault", ""],
    status: "New",
    what: "Smart and private. Names turn into tokens and dollars into percentages before the model reads them. Your server puts the names back while the answer streams.",
    never: "Your model will never meet",
  },
  {
    mode: "aggregated",
    name: ["", "Aggregated", " Only"],
    status: "New",
    what: "For a model inside your warehouse or under zero data retention: Cortex, Genie, Spotter, or your own VPC. It gets totals the viewer may see, with PII columns dropped.",
    never: "Your model gets totals, never",
  },
];

/** One dithered pixel, in CSS px. */
const PX = 4;
const LAND = 0.42;
/** Bayer 8×8 ordered-dither thresholds. */
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28,
  52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7,
  39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => (v + 0.5) / 64);
const threshold = (x: number, y: number) => BAYER[(y % 8) * 8 + (x % 8)]!;

/** Back to front: where each band sits, its color, and its grey ramp for the model's side. */
const LOOKS = [
  { top: 40, fill: "var(--patch)", from: 0.54, to: 0.93 },
  { top: 130, fill: "var(--paper)", from: 0.36, to: 0.81 },
  { top: 230, fill: "var(--slab)", from: 0.08, to: 0.42 },
];

function bandPath(values: number[], top: number) {
  const step = 1100 / (values.length - 1);
  const points = values.map((n, i) => [i * step, top + (1 - (n - 95_000) / 60_000) * 130] as const);
  let d = `M${points[0]!.join(" ")}`;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i]!;
    const mid = x - step / 2;
    d += `C${mid} ${points[i - 1]![1]} ${mid} ${y} ${x} ${y}`;
  }
  return `${d}L1100 400L0 400Z`;
}

/**
 * The user's screen on the left, the model's on the right, and a patch to drag between them. The
 * dial on top sets how much the model gets, and both sides follow.
 */
export function TwoViews({
  total,
  bands,
  sees,
}: {
  total: string;
  bands: Band[];
  /** What the model is given in each mode. */
  sees: { strict: string[]; vault: Said[]; aggregated: string[] };
}) {
  const [mode, setMode] = React.useState<Mode>("vault");
  const setting = DIAL.find((d) => d.mode === mode)!;
  const vaulted = sees.vault.find((part) => typeof part !== "string");
  /** The big text: what this mode keeps from the model. */
  const kept = { strict: total, vault: vaulted?.name ?? "", aggregated: "raw rows" }[mode];
  const root = React.useRef<HTMLElement>(null);
  const land = React.useRef<HTMLCanvasElement>(null);
  const redacted = React.useRef<HTMLCanvasElement>(null);
  const number = React.useRef<HTMLDivElement>(null);
  const note = React.useRef<HTMLParagraphElement>(null);
  const touched = React.useRef(false);
  const repaint = React.useRef(() => {});
  const [position, setPosition] = React.useState(58);
  const paths = React.useMemo(
    () => bands.map((band, i) => bandPath(band.values, LOOKS[i]!.top)),
    [bands],
  );

  const slide = React.useCallback((next: number) => {
    setPosition(Math.max(4, Math.min(96, next)));
  }, []);
  const follow = (clientX: number) => {
    const box = root.current!.getBoundingClientRect();
    touched.current = true;
    slide(((clientX - box.left) / box.width) * 100);
  };

  React.useEffect(() => {
    const section = root.current!;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const css = (name: string) => getComputedStyle(section).getPropertyValue(name).trim();
    // The build may shorten #ffffff to #fff, so let the canvas normalize colors to #rrggbb.
    const rgb = (color: string) => {
      const probe = document.createElement("canvas").getContext("2d");
      if (!probe) return [0, 0, 0];
      probe.fillStyle = color;
      const hex = String(probe.fillStyle);
      return [1, 3, 5].map((n) => Number.parseInt(hex.slice(n, n + 2), 16));
    };

    function drawLand() {
      const canvas = land.current!;
      const w = Math.ceil(section.clientWidth / PX);
      const h = Math.ceil((section.clientHeight * LAND) / PX);
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.scale(w / 1100, h / 400);
      for (const [i, d] of paths.entries()) {
        const look = LOOKS[i]!;
        const ramp = ctx.createLinearGradient(0, look.top, 0, 400);
        const grey = (v: number) => `rgb(${v * 255} ${v * 255} ${v * 255})`;
        ramp.addColorStop(0, grey(look.from));
        ramp.addColorStop(1, grey(look.to));
        ctx.fillStyle = ramp;
        ctx.fill(new Path2D(d));
      }
      ctx.restore();
      const [ink, paper] = [rgb(css("--on-paper")), rgb(css("--paper"))];
      const image = ctx.getImageData(0, 0, w, h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 4;
          const color = image.data[o]! / 255 > threshold(x, y) ? paper : ink;
          for (let c = 0; c < 3; c++) image.data[o + c] = color[c]!;
        }
      ctx.putImageData(image, 0, 0);
    }

    let phase = 0;
    function drawNumber() {
      const canvas = redacted.current!;
      const text = number.current!;
      const range = document.createRange();
      range.selectNodeContents(text);
      const size = Number.parseFloat(getComputedStyle(text).fontSize);
      const w = Math.ceil(range.getBoundingClientRect().width / PX / 2);
      const h = Math.ceil((size * 0.78) / PX / 2);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        canvas.style.width = `${w * PX * 2}px`;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = css("--on-paper");
      const digits = text.textContent?.length ?? 1;
      for (let i = 0; i < digits; i++)
        for (
          let x = Math.round((i * w) / digits) + 1;
          x < Math.round(((i + 1) * w) / digits) - 1;
          x++
        )
          for (let y = 0; y < h; y++) {
            const v =
              0.55 + 0.42 * Math.sin(x * 0.13 + phase * 0.9 + i) * Math.cos(y * 0.16 - phase * 0.6);
            if (v > threshold(x, y)) ctx.fillRect(x, y, 1, 1);
          }
    }

    const draw = () => {
      drawLand();
      drawNumber();
    };

    // On arrival the divider drifts and the noise shimmers for under five seconds, then both
    // rest. Moving over the section wakes the noise again; motion never runs unattended.
    let frame = 0;
    let started = 0;
    let last = 0;
    let awakeUntil = 0;
    // Never drift over the model's note, so its text is not cut off.
    const limit = () => (note.current!.offsetLeft / section.clientWidth) * 100 - 1.5;
    const rest = () => (innerWidth < 900 ? 52 : Math.min(58, limit()));
    function tick(now: number) {
      started ||= now;
      const age = now - started;
      if (now - last > 90) {
        last = now;
        phase += 0.12;
        drawNumber();
      }
      if (!touched.current && age < 4600) {
        const reach = innerWidth < 900 ? 4 : Math.min(14, limit() - rest());
        slide(rest() + reach * Math.sin((age / 4600) * 2 * Math.PI) * (1 - age / 4600));
      }
      frame = age < 4600 || now < awakeUntil ? requestAnimationFrame(tick) : 0;
    }
    const wake = () => {
      if (calm) return;
      awakeUntil = performance.now() + 900;
      if (!frame) frame = requestAnimationFrame(tick);
    };

    repaint.current = () => {
      drawNumber();
      wake();
    };
    slide(rest());
    draw();
    document.fonts.ready.then(draw);
    const arrival = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        arrival.disconnect();
        wake();
      },
      { threshold: 0.4 },
    );
    arrival.observe(section);
    const resized = new ResizeObserver(draw);
    resized.observe(section);
    // Canvas pixels do not follow CSS variables, so repaint when the theme changes.
    const themed = new MutationObserver(draw);
    themed.observe(document.documentElement, { attributeFilter: ["class"] });
    section.addEventListener("pointermove", wake);
    return () => {
      cancelAnimationFrame(frame);
      arrival.disconnect();
      resized.disconnect();
      themed.disconnect();
      section.removeEventListener("pointermove", wake);
    };
  }, [paths, slide]);

  // Another mode keeps something else from the model, so the noise needs a new shape.
  React.useLayoutEffect(() => repaint.current(), [kept]);

  return (
    <section
      ref={root}
      id="how"
      className={s.views}
      style={{ "--x": `${position}%` } as React.CSSProperties}
      aria-label="What your user sees next to what the model sees"
      onPointerMove={(e) => {
        // The divider holds still while someone reaches for the dial.
        if (e.pointerType === "mouse" && !(e.target as Element).closest("fieldset"))
          follow(e.clientX);
      }}
    >
      <fieldset className={s.dial}>
        <legend className="sr-only">Privacy dial</legend>
        <div>
          {DIAL.map((d) => (
            <label key={d.mode}>
              <input
                type="radio"
                name="privacy-dial"
                value={d.mode}
                checked={d.mode === mode}
                onChange={() => setMode(d.mode)}
              />
              <b>
                <i className={s.extra}>{d.name[0]}</i>
                {d.name[1]}
                <i className={s.extra}>{d.name[2]}</i>
              </b>
              <span>{d.status}</span>
            </label>
          ))}
        </div>
        <p aria-live="polite">{setting.what}</p>
      </fieldset>
      <div className={s.lay}>
        <div className={s.t}>
          <h2 className={s.q}>{setting.never}</h2>
          <div className={cn(s.num, mode === "vault" && s.name)} ref={number}>
            {kept}
          </div>
        </div>
        <svg
          className={s.land}
          preserveAspectRatio="none"
          viewBox="0 0 1100 400"
          aria-hidden="true"
        >
          {paths.map((d, i) => (
            <path key={bands[i]!.name} d={d} fill={LOOKS[i]!.fill} />
          ))}
        </svg>
        <p className={s.note}>
          {mode === "strict" ? (
            "Your user sees a year of revenue in three regions, down to the dollar."
          ) : mode === "vault" ? (
            <>
              <b className={s.noteTitle}>Your user sees</b>
              {sees.vault.map((part, i) =>
                typeof part === "string" ? part : <mark key={i}>{part.name}</mark>,
              )}
            </>
          ) : (
            "Your user still sees every row they are allowed to, down to the dollar."
          )}
        </p>
      </div>
      <div className={cn(s.lay, s.it)}>
        <div className={s.t} aria-hidden="true">
          <p className={s.q}>{setting.never}</p>
          <div className={cn(s.num, mode === "vault" && s.name)}>
            {kept}
            <canvas className={s.redacted} ref={redacted} />
          </div>
        </div>
        <div aria-hidden="true">
          <canvas className={cn(s.land, s.pixels)} ref={land} />
        </div>
        <p className={s.note} ref={note}>
          <b className={s.noteTitle}>The model sees</b>
          {mode === "vault"
            ? sees.vault.map((part, i) =>
                typeof part === "string" ? part : <mark key={i}>{part.token}</mark>,
              )
            : sees[mode].map((text) => (
                <span className={s.noteLine} key={text}>
                  {text}
                </span>
              ))}
        </p>
      </div>
      <div className={s.cut}>
        <div
          className={s.grip}
          role="slider"
          tabIndex={0}
          aria-label="Slide between your user’s view and the model’s view"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(position)}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && follow(e.clientX)}
          onKeyDown={(e) => {
            const step = { ArrowLeft: -4, ArrowRight: 4 }[e.key];
            if (!step) return;
            e.preventDefault();
            touched.current = true;
            slide(position + step);
          }}
        >
          <svg viewBox="0 0 108 104" width="108" height="104" aria-hidden="true">
            <path d="M4 6h100c6 56-14 86-50 96C18 92-2 62 4 6Z" fill="var(--slab)" />
            <g fill="none">
              <path
                d="M15 17h78c3 42-10 64-39 74C25 81 12 59 15 17Z"
                stroke="var(--patch)"
                strokeWidth="4"
                strokeDasharray="9 7"
              />
              <path
                d="M42 38 28 50l14 12M66 38l14 12-14 12"
                stroke="#fff"
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          </svg>
        </div>
      </div>
    </section>
  );
}
