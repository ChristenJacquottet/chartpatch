"use client";

import * as React from "react";
import { Live, type Stage } from "@/components/brand/live";
import type { ActName } from "@/lib/brand/acts";
import type { Mood } from "@/lib/brand/art";
import { cn } from "@/lib/utils";
import { type PrivacyMode, TIERS } from "./dial";
import s from "./option-d.module.css";
import type { Story } from "./story";

/** The further the dial turns, the more Patch's good eye gets to see. */
const SETTINGS: Record<
  PrivacyMode,
  { mood: Mood; act?: ActName; angle: number; sees: string; how: string }
> = {
  "strict-zero-row": {
    mood: "no-peeking",
    angle: 52,
    sees: "column names.",
    how: "Two column names, their types, and how many rows there are. Not one value.",
  },
  "pseudonymized-vault": {
    mood: "puzzled",
    angle: 0,
    sees: "tokens, not names.",
    how: "Names become tokens, dollars become shares. Your server puts the names back as the answer streams.",
  },
  "aggregated-only": {
    mood: "idle",
    act: "donut",
    angle: -52,
    sees: "one total.",
    how: "Rolled up first, with no customer column. For a model in your warehouse or your VPC.",
  },
};

/**
 * D: Patch is the door. Your table runs in on the left, the model's copy comes out on the right,
 * and the dial on his chest decides what gets past him. The left side never changes.
 */
export function OptionD({ story }: { story: Story }) {
  const [mode, setMode] = React.useState<PrivacyMode>("strict-zero-row");
  const stage = React.useRef<Stage>(null);
  const { door } = story;
  const setting = SETTINGS[mode];

  const turn = (next: PrivacyMode) => {
    if (next === mode) return;
    setMode(next);
    const { act } = SETTINGS[next];
    if (act) stage.current?.play(act);
  };

  return (
    <section id="how" className={s.door} aria-label="Privacy dial">
      <div className={s.yours}>
        <h2>
          Your user sees <br />
          every row.
        </h2>
        <div className={s.columns}>
          <span>customer</span>
          <span>revenue</span>
        </div>
        <ul className={s.rows}>
          {door.rows.map((row) => (
            <li key={row.name}>
              <b>{row.name}</b>
              <b>{row.amount}</b>
            </li>
          ))}
        </ul>
        <p className={s.how}>On every setting. The dial never touches this side.</p>
      </div>

      <div className={s.patch}>
        <Live
          figure="patch"
          mood={setting.mood}
          stage={stage}
          idle
          watch
          cues
          className={s.guy}
          // His body goes on below the picture, behind the panel.
          style={{ clipPath: "none" }}
        />
        <div className={s.belly}>
          <Dial mode={mode} onTurn={turn} />
        </div>
      </div>

      <div className={s.theirs} aria-live="polite">
        <h2>
          Your model sees <br />
          {setting.sees}
        </h2>
        {/* A new key per setting, so the rows come out from behind Patch again. */}
        <Outcome key={mode} mode={mode} door={door} />
        <p className={s.how}>{setting.how}</p>
      </div>
    </section>
  );
}

function Outcome({ mode, door }: { mode: PrivacyMode; door: Story["door"] }) {
  if (mode === "strict-zero-row")
    return (
      <>
        <div className={cn(s.columns, s.through)}>
          <span>
            <mark>customer</mark> {door.customer}
          </span>
          <span>
            <mark>revenue</mark> {door.revenue.split(", ").slice(-2).join(", ")}
          </span>
        </div>
        <ul className={s.rows}>
          {door.rows.map((row, i) => (
            <li key={row.token}>
              <Noise length={9 + ((i * 2) % 3)} seed={i} />
              <Noise length={5} seed={i + 4} />
              <span className="sr-only">Withheld</span>
            </li>
          ))}
        </ul>
      </>
    );
  if (mode === "pseudonymized-vault")
    return (
      <>
        <div className={s.columns}>
          <span>customer</span>
          <span>share of revenue</span>
        </div>
        <ul className={s.rows}>
          {door.rows.map((row) => (
            <li key={row.token}>
              <b className={s.token}>{row.token}</b>
              <b>{row.share}</b>
            </li>
          ))}
        </ul>
      </>
    );
  return (
    <>
      <div className={s.columns}>
        <span>
          <s>customer</s> dropped
        </span>
        <span>sum(revenue)</span>
      </div>
      <div className={s.rolled}>
        <i aria-hidden="true" />
        <b className={s.sum}>{door.total}</b>
      </div>
    </>
  );
}

/** Text the model does not get: one dithered block per letter. */
function Noise({ length, seed }: { length: number; seed: number }) {
  return (
    <span className={s.noise} aria-hidden="true">
      {Array.from({ length }, (_, i) => (
        <i key={i} data-shade={(i * 5 + seed * 3 + (i >> 1)) % 3} />
      ))}
    </span>
  );
}

/**
 * The knob is an eyepatch: its tip points at the setting. Drag it, tap it for the next one, or
 * use the three radio buttons under it, which is what keyboards and screen readers get.
 */
function Dial({ mode, onTurn }: { mode: PrivacyMode; onTurn: (mode: PrivacyMode) => void }) {
  const dragged = React.useRef(false);
  const aim = (event: React.PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - (box.left + box.width / 2);
    const y = event.clientY - (box.top + box.height * 0.35);
    if (Math.hypot(x, y) < 14) return;
    // Straight down is the middle setting; to the left is less, to the right is more.
    const angle = (Math.atan2(-x, y) * 180) / Math.PI;
    onTurn(TIERS[angle > 26 ? 0 : angle < -26 ? 2 : 1].mode);
  };
  return (
    <fieldset className={s.panel}>
      <legend className={s.legend}>Privacy dial</legend>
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
          if (dragged.current) return;
          const now = TIERS.findIndex((t) => t.mode === mode);
          onTurn(TIERS[((now + 1) % 3) as 0 | 1 | 2].mode);
        }}
      >
        <svg viewBox="-100 -56 200 160" aria-hidden="true">
          {TIERS.map((t) => {
            const a = (SETTINGS[t.mode].angle * Math.PI) / 180;
            return (
              <circle
                key={t.mode}
                cx={-Math.sin(a) * 91}
                cy={Math.cos(a) * 91}
                r={t.mode === mode ? 8 : 5}
                fill={t.mode === mode ? "var(--patch)" : "currentcolor"}
              />
            );
          })}
          <g className={s.needle} style={{ rotate: `${SETTINGS[mode].angle}deg` }}>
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
        {TIERS.map((t) => (
          <label key={t.mode}>
            <input
              type="radio"
              name="privacy-dial-d"
              value={t.mode}
              aria-label={t.name}
              checked={t.mode === mode}
              onChange={() => onTurn(t.mode)}
            />
            <b className={s.stop}>{t.short}</b>
            <span>{t.status}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
