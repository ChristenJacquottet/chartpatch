"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Figures } from "./figures";
import s from "./split-poster.module.css";
import type { Band, Said } from "./story";

/** One dithered pixel, in CSS px. The big text has pixels twice that size, but not on a phone. */
const PX = 4;
/** How much of the poster's height the landscape takes. */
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

/** A sentence with its customers marked: by name for the user, by token for the model. */
export function Sentence({ said, as }: { said: Said[]; as: "name" | "token" }) {
  return said.map((part, i) =>
    typeof part !== "string" ? (
      <mark key={i}>{part[as]}</mark>
    ) : as === "token" ? (
      <Figures key={i}>{part}</Figures>
    ) : (
      part
    ),
  );
}

/**
 * The home page's split poster without the dial: your user's screen on the left, the model's on
 * the right, and a patch to drag between them. It fills whatever height its parent gives it, and
 * its type scales with that height, so nothing crowds or clips on a short screen.
 */
export function SplitPoster({
  never,
  kept,
  bands,
  user,
  model,
  className,
  wideNotes = false,
  children,
  ...props
}: Omit<React.ComponentProps<"section">, "ref"> & {
  never: string;
  /** The big text: what this setting keeps from the model. */
  kept: string;
  bands: Band[];
  user: React.ReactNode;
  model: React.ReactNode;
  wideNotes?: boolean;
}) {
  const root = React.useRef<HTMLElement>(null);
  const land = React.useRef<HTMLCanvasElement>(null);
  const redacted = React.useRef<HTMLCanvasElement>(null);
  const number = React.useRef<HTMLDivElement>(null);
  const note = React.useRef<HTMLDivElement>(null);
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
      if (!w || !h) return;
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
      const pixel = section.clientWidth <= 900 ? PX : PX * 2;
      const w = Math.ceil(range.getBoundingClientRect().width / pixel);
      const h = Math.ceil((size * 0.78) / pixel);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        canvas.style.width = `${w * pixel}px`;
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
      if (!root.current) return;
      drawLand();
      drawNumber();
    };

    // On arrival the divider drifts and the noise shimmers for under five seconds, then both
    // rest. Moving over the poster wakes the noise again; motion never runs unattended.
    let frame = 0;
    let started = 0;
    let last = 0;
    let awakeUntil = 0;
    // Never drift over the model's note, so its text is not cut off.
    const limit = () => (note.current!.offsetLeft / section.clientWidth) * 100 - 1.5;
    const rest = () => (innerWidth < 900 ? 50 : Math.min(58, limit()));
    function tick(now: number) {
      // Another option took over: one last frame can still arrive before the cleanup below.
      if (!root.current) return;
      started ||= now;
      const age = now - started;
      if (now - last > 90) {
        last = now;
        phase += 0.12;
        drawNumber();
      }
      if (!touched.current && age < 4600) {
        const reach = innerWidth < 900 ? 3 : Math.max(0, Math.min(14, limit() - rest()));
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

  // Another setting keeps something else from the model, so the noise needs a new shape.
  React.useLayoutEffect(() => repaint.current(), [kept]);

  const big = cn(s.kept, kept.length > 11 && s.long);
  return (
    <section
      {...props}
      ref={root}
      className={cn(s.poster, wideNotes && s.wideNotes, className)}
      style={{ "--x": `${position}%` } as React.CSSProperties}
      onPointerMove={(e) => {
        // The divider holds still while someone reaches for a control.
        if (e.pointerType === "mouse" && !(e.target as Element).closest("fieldset"))
          follow(e.clientX);
      }}
    >
      <div className={s.lay}>
        <div className={s.text}>
          <h2 className={s.never}>{never}</h2>
          <div className={big} ref={number}>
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
        <div className={s.note}>{user}</div>
      </div>
      <div className={cn(s.lay, s.model)}>
        <div className={s.text} aria-hidden="true">
          <p className={s.never}>{never}</p>
          <div className={big}>
            {kept}
            <canvas className={s.redacted} ref={redacted} />
          </div>
        </div>
        <div aria-hidden="true">
          <canvas className={cn(s.land, s.pixels)} ref={land} />
        </div>
        <div className={s.note} ref={note}>
          {model}
        </div>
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
      {children}
    </section>
  );
}
