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

export interface Starter {
  item: string;
  label: string;
  command: string;
}

/** Patch works the door: it knows good charts, turns away bad ones, and keeps raw rows inside. */
const LINES = [
  "3 fields, 36 rows. I’d draw a line.",
  "Donut of averages? Blocked.",
  "Vault on: Kestrel Studio became [[E01]].",
  "14 chart blocks, zero iframes.",
];
const NOPE = "Raw rows? Not past this door.";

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
  { act: "wink", says: "14 chart blocks, zero iframes." },
  { act: "squint", says: "Does that axis start at zero?" },
  { act: "dance", says: "Stacked percentages? Not on the list." },
  { act: "eye roll", says: "Another 3D pie. Lovely." },
  POKES.patch,
];

/**
 * Patch guards a table of raw rows. On load its strap comes around its head from behind: the
 * chart line climbs across the face and pulls the eyepatch into place. Point at the table and a
 * spare patch comes around the other side. Poke Patch and it does something.
 */
export function Hero({
  rows,
  starters,
  bookingUrl,
}: {
  rows: HeroRow[];
  starters: Starter[];
  /** The founder's booking page, once there is one. */
  bookingUrl: string | null;
}) {
  const [starter, setStarter] = React.useState(starters[0]!);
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
            The shadcn/ui <br />
            for AI analytics <br />
            &amp; embedded BI.
          </h1>
          <p className={s.sub}>
            Copy-and-own charts, right-click Patchboards, and AI analyst UI for Postgres, Snowflake
            Cortex, Databricks Genie, ThoughtSpot Spotter, and the Vercel AI SDK. Every chart is
            validated, and a privacy dial sets what the model reads: Zero-Row, Pseudonymized Vault,
            or Aggregated.
          </p>
          <div className={s.btns}>
            <Link className={s.btn} href="/docs">
              Get started
            </Link>
            <Link className={cn(s.btn, s.ghost)} href="/examples/patchboard">
              Try Patchboard
            </Link>
            {bookingUrl ? (
              <a className={s.talk} href={bookingUrl}>
                Talk to the founder
              </a>
            ) : (
              <Link className={s.talk} href="/cloud">
                Cloud &amp; talk to the founder
              </Link>
            )}
          </div>
          <div className={s.quick}>
            <fieldset>
              <legend className="sr-only">Start with</legend>
              {starters.map((option) => (
                <button
                  key={option.item}
                  type="button"
                  className={s.pick}
                  aria-pressed={option === starter}
                  onClick={() => setStarter(option)}
                >
                  {option.label}
                </button>
              ))}
            </fieldset>
            <div>
              <code>{starter.command}</code>
              <CopyButton
                text={starter.command}
                label="Copy install command"
                compact
                trackInstallCopy={{ item: starter.item, surface: "home-hero" }}
              />
            </div>
          </div>
          <p className={s.small}>
            Open source, MIT, v0.1 preview.{" "}
            <GitHubLink
              location="hero"
              className="font-semibold whitespace-nowrap underline underline-offset-4 max-[359px]:hidden"
            >
              <span aria-hidden="true">★ </span>Star on GitHub
            </GitHubLink>
            <br />
            In development: the vault, aggregated mode, and the Cortex, Genie, and Spotter
            connectors.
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
          aria-label="Patch, a bar chart character wearing an eyepatch, guarding a table of raw data"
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
