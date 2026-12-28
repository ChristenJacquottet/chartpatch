"use client";

import Link from "next/link";
import * as React from "react";
import { Live, type Stage } from "@/components/brand/live";
import { CopyButton } from "@/components/copy-button";
import { GitHubLink } from "@/components/github-link";
import type { ActName } from "@/lib/brand/acts";
import { FIGURES } from "@/lib/brand/rig";
import { cn } from "@/lib/utils";
import s from "./home.module.css";
import { entranceDone } from "./later";

export interface HeroRow {
  month: string;
  region: string;
  revenue: string;
}

const LINES = [
  "3 fields, 36 rows. I’d draw a line.",
  "Split it by region. Trust me.",
  "The numbers? Ask your server.",
  "My strap is a line chart. Obviously.",
];
const NOPE = "Nope. Not allowed to look at that.";

const ZZZ = "Zzz. Wake me when there’s a chart.";

/** Poking Patch gets a reaction, depending on where. */
const POKES = {
  patch: { act: "spin", says: "It’s sewn on. Nice try." },
  eye: { act: "ow", says: "Ow. That’s my only one." },
  bars: { act: "recount", says: "My head is a bar chart. It does that." },
} satisfies Record<string, { act: ActName; says: string }>;
const TRICKS: { act: ActName; says: string }[] = [
  { act: "flap", says: "Under the patch? Another patch." },
  { act: "donut", says: "My eye does donuts, too." },
  { act: "tick", says: "My strap is a line chart. Obviously." },
  POKES.bars,
  { act: "wink", says: "36 rows. Didn’t see a thing." },
  { act: "squint", says: "Does that axis start at zero?" },
  { act: "dance", says: "Good quarter? I wouldn’t know." },
  { act: "eye roll", says: "Another 3D pie. Lovely." },
  POKES.patch,
];

/**
 * Patch holds a table it may not read. On load its strap comes around its head from behind: the
 * chart line climbs across the face and pulls the eyepatch into place. Point at the table and a
 * spare patch comes around the other side. Poke Patch and it does something.
 */
export function Hero({ rows, command }: { rows: HeroRow[]; command: string }) {
  const [hiding, setHiding] = React.useState(false);
  const [landed, setLanded] = React.useState(false);
  const [asleep, setAsleep] = React.useState(false);
  const [line, setLine] = React.useState(0);
  const [said, setSaid] = React.useState<string | null>(null);
  const stage = React.useRef<Stage>(null);
  const trick = React.useRef(0);

  const hide = () => {
    setSaid(null);
    setHiding(true);
    setLanded(true);
  };
  const look = () => {
    setHiding(false);
    setLine((n) => (n + 1) % LINES.length);
  };
  const react = ({ act, says }: { act: ActName; says: string }) => {
    setSaid(says);
    stage.current?.play(act);
  };
  const poke = (event: React.MouseEvent<HTMLButtonElement>) => {
    // From the keyboard there is no "where", so go through the tricks.
    if (event.detail === 0) return react(TRICKS[trick.current++ % TRICKS.length]!);
    const box = event.currentTarget.getBoundingClientRect();
    const scale = 640 / box.width;
    const x = (event.clientX - box.left) * scale;
    const y = (event.clientY - box.top) * scale;
    const { bars, eye } = FIGURES.hero;
    const top = bars.filter(([left]) => x >= left).at(-1)?.[1] ?? Number.POSITIVE_INFINITY;
    if (y < top) return;
    if (Math.hypot(x - eye.x, y - eye.y) < eye.r) react(POKES.eye);
    else if (Math.hypot(x - 206, y - 368) < 118) react(POKES.patch);
    else if (y < top + 90) react(POKES.bars);
    else react(TRICKS[trick.current++ % TRICKS.length]!);
  };

  return (
    <section
      className={cn(s.hero, landed && s.landed, hiding && s.nopeek)}
      aria-label="Introduction"
    >
      <div className={s.in}>
        <div className={s.copy}>
          <h1>
            The model <br />
            wears <br />
            the patch.
          </h1>
          <p className={s.sub}>
            Chart blocks for AI chat and dashboards. The model picks the chart, your server brings
            the numbers, and not one row passes in front of its good eye.
          </p>
          <div className={s.btns}>
            <Link className={s.btn} href="/docs">
              Get started
            </Link>
            <a className={cn(s.btn, s.ghost)} href="#chat">
              Boss a chart around
            </a>
          </div>
          <div className={s.quick}>
            <code>{command}</code>
            <CopyButton
              text={command}
              label="Copy install command"
              compact
              trackInstallCopy={{ item: "bar-basic", surface: "home-hero" }}
            />
          </div>
          <p className={s.small}>
            Open source, MIT, v0.1 preview.{" "}
            <GitHubLink
              location="hero"
              className="font-semibold whitespace-nowrap underline underline-offset-4 max-[359px]:hidden"
            >
              <span aria-hidden="true">★ </span>Star on GitHub
            </GitHubLink>
          </p>
        </div>
      </div>

      <div className={s.stage}>
        <Live
          figure="hero"
          mood={hiding ? "no-peeking" : "idle"}
          enter="arrive"
          onEnter={() => {
            setLanded(true);
            entranceDone();
          }}
          onDoze={setAsleep}
          stage={stage}
          watch
          idle
          cues
          className={s.guy}
          // The section cuts it off, wherever its bottom edge is.
          style={{ clipPath: "none" }}
          role="img"
          aria-hidden={false}
          aria-label="Patch, a bar chart character wearing an eyepatch, holding a data table it cannot read"
        />
        <button type="button" className={s.poke} onClick={poke} aria-label="Poke Patch" />
        <p className={s.say} aria-live="polite">
          {hiding ? NOPE : asleep ? ZZZ : (said ?? LINES[line])}
          {/* The tail opens the bubble's border: a patch of paper, then two sides that meet it. */}
          <svg viewBox="0 0 40 30" aria-hidden="true" focusable="false">
            <path d="M2 -1H26V6H2Z" stroke="none" />
            <path d="M2 2C5 14 18 26 38 28 28 21 25 11 26 2" />
          </svg>
        </p>
      </div>

      <button
        type="button"
        className={s.sheet}
        onPointerEnter={hide}
        onPointerLeave={look}
        onFocus={hide}
        onBlur={look}
        onClick={hide}
      >
        <span className="sr-only">Show Patch the sample data:</span>
        {[26, 63, 100].map((x) => (
          <React.Fragment key={x}>
            <i style={{ left: x }} />
            <i style={{ right: x }} />
          </React.Fragment>
        ))}
        <span className={s.row}>
          <span>month</span>
          <span>region</span>
          <span>revenue</span>
        </span>
        {rows.map((r) => (
          <span className={s.row} key={`${r.month}-${r.region}`}>
            <span>{r.month}</span>
            <span>{r.region}</span>
            <span>{r.revenue}</span>
          </span>
        ))}
      </button>
    </section>
  );
}
