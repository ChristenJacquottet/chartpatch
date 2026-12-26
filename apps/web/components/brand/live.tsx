"use client";

import * as React from "react";
import {
  ACTS,
  type ActName,
  DURING,
  dealer,
  FACE_PASTIMES,
  MOOD_POSES,
  ON_MOOD,
  PASTIMES,
  pose,
  sample,
} from "@/lib/brand/acts";
import type { Mood } from "@/lib/brand/art";
import { onCue, onStir, PATIENCE } from "@/lib/brand/cue";
import { Performer } from "@/lib/brand/performer";
import {
  type Drawing,
  draw,
  FIGURES,
  type Figure,
  type FigureName,
  type Part,
} from "@/lib/brand/rig";

export interface Stage {
  play: (act: ActName, mark?: { at: number; call: () => void }) => void;
}

type Props = Omit<React.ComponentProps<"svg">, "viewBox" | "children" | "ref"> & {
  figure?: FigureName;
  mood?: Mood;
  /** `arrive`: the strap comes around on load. `rise`: comes up when scrolled to. */
  enter?: "arrive" | "rise";
  /** Called when the entrance is nearly done. */
  onEnter?: () => void;
  /** Look at the pointer. */
  watch?: boolean;
  /** Blink and pass the time while nothing else happens. */
  idle?: boolean;
  /** React to things that happen on the page (lib/brand/cue.ts). */
  cues?: boolean;
  /** Called when Patch dozes off or wakes up. */
  onDoze?: (asleep: boolean) => void;
  stage?: React.Ref<Stage>;
};

/**
 * Patch, or its logo face, alive. It is drawn on the server exactly as in the artwork, so it is
 * right before scripts load and stays still when someone prefers reduced motion.
 */
export function Live({
  figure: name = "patch",
  mood = "idle",
  enter,
  onEnter,
  watch = false,
  idle = false,
  cues = false,
  onDoze,
  stage,
  style,
  ...props
}: Props) {
  const figure: Figure = FIGURES[name];
  const svg = React.useRef<SVGSVGElement>(null);
  const moving = React.useRef<SVGGElement>(null);
  const performer = React.useRef<Performer>(null);
  const callbacks = React.useRef({ onEnter, onDoze });
  callbacks.current = { onEnter, onDoze };
  const [first] = React.useState(() =>
    draw(figure, pose(MOOD_POSES[mood], enter === "arrive" ? sample(ACTS.arrive, 0) : {})),
  );

  React.useEffect(() => {
    const group = moving.current!;
    const spots = new Map<Part, Element[]>();
    for (const el of group.querySelectorAll("[data-part]")) {
      const part = el.getAttribute("data-part") as Part;
      spots.set(part, [...(spots.get(part) ?? []), el]);
    }
    let shown: Drawing = first;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const p = new Performer(
      MOOD_POSES[mood],
      (next) => {
        const drawing = draw(figure, next);
        for (const [part, els] of spots)
          if (drawing[part] !== shown[part])
            for (const el of els) el.setAttribute(ATTRIBUTE[part] ?? "d", drawing[part]);
        shown = drawing;
      },
      still,
    );
    performer.current = p;
    group.removeAttribute("data-waiting");
    if (enter === "arrive")
      p.play("arrive", { mark: { at: 1250, call: () => callbacks.current.onEnter?.() } });
    return () => {
      p.stop();
      // A remount (React runs effects twice in development) starts from the server's drawing.
      for (const [part, els] of spots)
        for (const el of els) el.setAttribute(ATTRIBUTE[part] ?? "d", first[part]);
    };
    // `mood` is left out on purpose: a new one must not start Patch over. Its effect is below.
  }, [figure, enter, first]);

  // A new mood: change the face, then act it out.
  React.useEffect(() => {
    const p = performer.current;
    if (!p) return;
    p.setMood(MOOD_POSES[mood]);
    const during = DURING[mood];
    const act = ON_MOOD[mood];
    if (during) p.play(during, { loop: true });
    else if (act) p.play(act);
    return () => {
      if (during) p.rest();
    };
  }, [mood]);

  React.useImperativeHandle(
    stage,
    () => ({ play: (act, mark) => performer.current?.play(act, mark ? { mark } : {}) }),
    [],
  );

  const onScreen = React.useRef(false);
  React.useEffect(() => {
    const seen = new IntersectionObserver(
      ([entry]) => {
        onScreen.current = entry!.isIntersecting;
      },
      { rootMargin: "40px" },
    );
    seen.observe(svg.current!);
    return () => seen.disconnect();
  }, []);

  // Comes up from below the first time someone scrolls to it.
  React.useEffect(() => {
    if (enter !== "rise") return;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry!.isIntersecting) return;
        performer.current?.play("rise");
        seen.disconnect();
      },
      { threshold: 0.12 },
    );
    seen.observe(svg.current!);
    return () => seen.disconnect();
  }, [enter]);

  React.useEffect(() => {
    if (!cues) return;
    return onCue((act) => {
      if (onScreen.current) performer.current?.play(act);
    });
  }, [cues]);

  React.useEffect(() => {
    if (!watch) return;
    let bored = 0;
    const onMove = (event: PointerEvent) => {
      const el = svg.current;
      if (!el || !onScreen.current || event.pointerType === "touch") return;
      const box = el.getBoundingClientRect();
      const scale = el.viewBox.baseVal.width / box.width / (figure.eye.r / 92);
      const from = figure.viewBox.split(" ").map(Number);
      const unit = box.width / from[2]!;
      const x = (event.clientX - box.left - figure.eye.x * unit) * scale;
      const y = (event.clientY - box.top - figure.eye.y * unit) * scale;
      const far = Math.hypot(x, y) || 1;
      const reach = Math.min(42, far / 5) / far;
      const k = figure.eye.r / 92;
      performer.current?.look(x * reach - figure.pupil.x / k, y * reach - figure.pupil.y / k);
      // When the pointer stops, Patch loses interest and looks around by itself.
      clearTimeout(bored);
      bored = window.setTimeout(() => performer.current?.lookAway(), 2600);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      clearTimeout(bored);
      window.removeEventListener("pointermove", onMove);
    };
  }, [watch, figure]);

  // Passing the time: a blink every few seconds, and now and then something better.
  React.useEffect(() => {
    if (!idle || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const next = dealer(figure.detailed ? PASTIMES[mood] : FACE_PASTIMES);
    const calm = figure.detailed ? 1 : 1.7;
    let beats = 0;
    let asleep = false;
    let timer = 0;
    const wake = () => {
      if (!asleep) return;
      asleep = false;
      performer.current?.rest();
      performer.current?.setMood(MOOD_POSES[mood]);
      performer.current?.play("startle");
      callbacks.current.onDoze?.(false);
    };
    const life = onStir(wake);
    const beat = () => {
      timer = window.setTimeout(beat, (1900 + Math.random() * 1900) * calm);
      const p = performer.current;
      if (!p || p.act || asleep || document.hidden || !onScreen.current) return;
      if (mood === "idle" && life.quietFor() > PATIENCE) {
        asleep = true;
        p.setMood(MOOD_POSES.asleep);
        p.play("breathe", { loop: true });
        callbacks.current.onDoze?.(true);
        return;
      }
      beats += 1;
      p.play((beats % 2 ? undefined : next()) ?? "blink");
    };
    timer = window.setTimeout(beat, (1600 + Math.random() * 1600) * calm);
    return () => {
      clearTimeout(timer);
      life.stop();
    };
  }, [idle, mood, figure]);

  return (
    <svg
      ref={svg}
      viewBox={figure.viewBox}
      aria-hidden="true"
      focusable="false"
      {...props}
      style={{
        overflow: "visible",
        // Free to jump and lean, but cut off where the picture ends.
        clipPath: "inset(-40% -40% 0)",
        ["--patch-inside" as string]:
          "color-mix(in srgb, var(--patch) 62%, var(--mascot-line, #241a4a))",
        ...style,
      }}
    >
      <g ref={moving} data-waiting={enter === "arrive" ? "" : undefined}>
        <Parts figure={figure} d={first} />
      </g>
      {enter === "arrive" ? (
        // Shown until the page is ready when motion or scripts are off (app/brand.css).
        <g data-still>
          <Parts figure={figure} d={draw(figure, pose(MOOD_POSES[mood]))} />
        </g>
      ) : null}
    </svg>
  );
}

/** Which attribute each part changes; the rest change their path. */
const ATTRIBUTE: Partial<Record<Part, string>> = {
  root: "transform",
  flap: "transform",
  pupil: "transform",
  donut: "stroke-dasharray",
};

function Parts({ figure: f, d }: { figure: Figure; d: Drawing }) {
  const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const;
  const patch = {
    stroke: "var(--mascot-line)",
    strokeLinejoin: "round",
    paintOrder: "stroke",
  } as const;
  const stitch = {
    fill: "none",
    stroke: "var(--mascot-line)",
    strokeWidth: 6,
    strokeDasharray: "14 10",
    strokeLinejoin: "round",
  } as const;
  const band = { fill: "none", strokeWidth: f.strapWidth, strokeLinejoin: "round" } as const;
  const lines = { fill: "none", stroke: "var(--mascot-mouth)", ...round } as const;
  const [a, b] = f.patch.match(/-?[\d.]+ -?[\d.]+/g)!.map((p) => p.split(" ").map(Number));
  const edge = [(a![0]! + b![0]!) / 2, (a![1]! + b![1]!) / 2] as const;
  return (
    <g data-part="root" transform={d.root}>
      {/* Behind the head: the inside of the strap, and the backs of the patches. */}
      <path
        data-part="spareBack"
        d={d.spareBack}
        {...patch}
        strokeWidth={10}
        fill="var(--patch-inside)"
      />
      <path data-part="strapBack" d={d.strapBack} {...band} stroke="var(--patch-inside)" />
      <path
        data-part="patchBack"
        d={d.patchBack}
        {...patch}
        strokeWidth={f.patchOutline}
        fill="var(--patch-inside)"
      />

      <path data-part="body" d={d.body} fill="var(--mascot)" />
      <circle cx={f.eye.x} cy={f.eye.y} r={f.eye.r} fill="#fff" />
      <g data-part="pupil" transform={d.pupil}>
        <circle r={f.pupil.r} fill="var(--on-patch)" />
        <circle
          data-part="donut"
          r={f.pupil.r * 0.62}
          fill="none"
          stroke="#c9f26b"
          strokeWidth={f.pupil.r * 0.42}
          pathLength={1}
          strokeDasharray={d.donut}
          transform="rotate(-90)"
        />
        {f.detailed ? <circle cx={16} cy={-18} r={14} fill="#fff" /> : null}
      </g>
      <path data-part="lid" d={d.lid} fill="var(--mascot)" />
      <path
        data-part="arc"
        d={d.arc}
        {...lines}
        strokeWidth={(16 * f.eye.r) / 92 + (f.detailed ? 0 : 1.6)}
      />
      {f.detailed ? (
        <>
          <path data-part="mouth" d={d.mouth} {...lines} strokeWidth={16} />
          <path data-part="gape" d={d.gape} fill="var(--mascot-mouth)" />
          <path data-part="spare" d={d.spare} {...patch} strokeWidth={10} fill="var(--patch)" />
          <path data-part="spareStitch" d={d.spareStitch} {...stitch} />
        </>
      ) : null}

      <path data-part="strap" d={d.strap} {...band} stroke="var(--patch)" />
      <g
        transform={`translate(${edge.join(" ")}) scale(0.58) translate(${edge.map((v) => -v).join(" ")})`}
      >
        <path
          data-part="under"
          d={d.under}
          {...patch}
          strokeWidth={f.patchOutline}
          fill="var(--patch)"
        />
        {f.stitch ? <path data-part="underStitch" d={d.underStitch} {...stitch} /> : null}
      </g>
      <g data-part="flap" transform={d.flap}>
        <path
          data-part="patch"
          d={d.patch}
          {...patch}
          strokeWidth={f.patchOutline}
          fill="var(--patch)"
        />
        {f.stitch ? <path data-part="stitch" d={d.stitch} {...stitch} /> : null}
        <path data-part="lining" d={d.lining} fill="var(--patch-inside)" />
      </g>
    </g>
  );
}
