"use client";

import * as React from "react";
import type { Suspect } from "@/lib/line-up";
import { cn } from "@/lib/utils";
import s from "./home.module.css";

const INK = "var(--on-patch)";
const SKIN = "var(--suspect)";

const Eye = ({ x, y, r = 13, look = 3 }: { x: number; y: number; r?: number; look?: number }) => (
  <>
    <circle cx={x} cy={y} r={r} fill="#fff" />
    <circle cx={x + look} cy={y + 2} r={r * 0.48} fill={INK} />
  </>
);
const Leg = ({ x, y }: { x: number; y: number }) => <Ink d={`M${x} ${y}V448h16`} w={9} />;
const Ink = ({ d, w, solid }: { d: string; w?: number; solid?: boolean }) => (
  <path
    d={d}
    fill={solid ? INK : "none"}
    {...(w ? { stroke: INK, strokeWidth: w, strokeLinecap: "round", strokeLinejoin: "round" } : {})}
  />
);
/** A flat fill with a halftone printed slightly out of register. */
const Skin = ({ d }: { d: string }) => (
  <>
    <path d={d} fill={SKIN} />
    <path d={d} fill="url(#halftone)" transform="translate(7 6)" />
  </>
);
const Word = (p: { x: number; y: number; size: number; fill?: string; children: string }) => (
  <text
    x={p.x}
    y={p.y}
    textAnchor="middle"
    fontFamily="var(--font-dela)"
    fontSize={p.size}
    fill={p.fill ?? "#fff"}
  >
    {p.children}
  </text>
);

/** Lines of the height chart, a mark on every second one. */
const RULES = Array.from({ length: 9 }, (_, i) => 52 + i * 48);

/** Bodies in the order of `lineUp()`. */
const BODIES: React.ReactNode[] = [
  <React.Fragment key="coat">
    <Leg x={100} y={410} />
    <Leg x={140} y={410} />
    <Skin d="M52 160 66 126Q120 104 176 126L190 160 206 424H36Z" />
    <Ink d="M120 124v296M74 128l46 52 46-52" w={7} />
    <Ink
      d="M120 208 96 232v26h48v-26ZM120 304 96 326v24h48v-24ZM94 52h52a14 14 0 0 1 14 14v46a14 14 0 0 1-14 14H94a14 14 0 0 1-14-14V66a14 14 0 0 1 14-14Z"
      solid
    />
    <Eye x={108} y={244} r={8} look={2} />
    <Eye x={132} y={244} r={8} look={2} />
    <Eye x={108} y={338} r={8} look={-2} />
    <Eye x={132} y={338} r={8} look={-2} />
    <Eye x={105} y={92} />
    <Eye x={136} y={92} />
    <Ink d="M54 60h132M78 58l8-44h68l8 44" w={13} solid />
  </React.Fragment>,
  <React.Fragment key="donut">
    <Leg x={96} y={330} />
    <Leg x={150} y={330} />
    <Skin d="M8 226a112 112 0 1 0 224 0a112 112 0 1 0 -224 0ZM74 226a46 46 0 1 1 92 0a46 46 0 1 1 -92 0Z" />
    <Eye x={78} y={152} r={17} look={5} />
    <Eye x={150} y={146} r={17} look={5} />
    <Ink d="M82 306q40-28 78 2" w={9} />
    <Word x={120} y={238} size={29} fill="var(--on-wall)">
      AVG
    </Word>
  </React.Fragment>,
  <React.Fragment key="twins">
    {[0, 122].map((x) => (
      <g key={x} transform={`translate(${x})`}>
        <Leg x={36} y={410} />
        <Leg x={74} y={410} />
        <Skin d="M8 424V150q0-22 22-22h54q22 0 22 22v274Z" />
        <Eye x={38} y={190} r={15} look={x ? -5 : 5} />
        <Eye x={76} y={190} r={15} look={x ? -5 : 5} />
        <Ink d="M40 232h34" w={8} />
        <Ink d="M15 280h84v40H15Z" solid />
        <Word x={57} y={309} size={24}>
          EAST
        </Word>
      </g>
    ))}
  </React.Fragment>,
  <React.Fragment key="profit">
    <path
      d="M62 424V160q0-30 30-30h56q30 0 30 30v264Z"
      fill="none"
      stroke={INK}
      strokeWidth="6"
      strokeDasharray="4 15"
      strokeLinecap="round"
    />
    <Ink d="M40 122h160M72 120V44q0-12 12-12h72q12 0 12 12v76" w={14} solid />
    <path d="M66 92h108" stroke={SKIN} strokeWidth="16" />
    <circle cx="94" cy="180" r="23" fill={INK} />
    <circle cx="148" cy="180" r="23" fill={INK} />
    <Ink d="M94 180h54M86 246q36 22 68 0" w={7} />
    <path d="M80 172q8-10 18-8M134 172q8-10 18-8" stroke="#fff" strokeWidth="4" fill="none" />
    <Ink d="M84 448h28M134 448h28" w={15} />
  </React.Fragment>,
  <React.Fragment key="half">
    <Leg x={98} y={328} />
    <Leg x={142} y={328} />
    <Skin d="M120 110A112 112 0 1 1 43.330 303.640L88.510 255.530A46 46 0 1 0 120 176Z" />
    <Eye x={176} y={150} r={16} look={-6} />
    <Eye x={204} y={204} r={16} look={-6} />
    <circle cx="38" cy="336" r="6" fill={INK} />
    <circle cx="16" cy="372" r="4" fill={INK} />
    <circle cx="58" cy="374" r="5" fill={INK} />
  </React.Fragment>,
  <React.Fragment key="rows">
    <Leg x={74} y={410} />
    <Leg x={112} y={410} />
    <Skin d="M44 424V96q0-24 24-24h52q24 0 24 24v328Z" />
    <Eye x={76} y={138} r={16} look={7} />
    <Eye x={114} y={138} r={16} look={7} />
    <circle cx="95" cy="184" r="9" fill={INK} />
    <Ink d="M142 256q52 6 60 62" w={10} />
    <Ink d="M184 336v-14q0-10 10-10h26q10 0 10 10v14" w={8} />
    <Ink
      d="M165 334h86a9 9 0 0 1 9 9v62a9 9 0 0 1-9 9h-86a9 9 0 0 1-9-9v-62a9 9 0 0 1 9-9Z"
      solid
    />
    <Word x={208} y={384} size={27}>
      ROWS
    </Word>
  </React.Fragment>,
];

/** Bad charts against the height chart. Picking one shows the validator's own words. */
export function LineUp({ suspects }: { suspects: Suspect[] }) {
  const [picked, setPicked] = React.useState(0);
  const suspect = suspects[picked]!;
  return (
    <section id="line-up" className={s.lineup}>
      <div className={s.in}>
        <h2>Charts that lie get caught.</h2>
        <p className={s.sub}>
          Models make bad charts. Every request is checked against the real data first, and a
          refusal tells the model what to fix. Pick a suspect to read its actual error.
        </p>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrolls sideways on narrow screens, so keyboards must reach it */}
      <section className={s.wall} tabIndex={0} aria-label="A police line-up of six bad charts">
        {/* biome-ignore lint/a11y/noSvgWithoutTitle: each suspect inside is a labelled button */}
        <svg viewBox="0 0 1440 470" preserveAspectRatio="xMidYMax meet">
          <defs>
            <pattern
              id="halftone"
              width="9"
              height="9"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(32)"
            >
              <circle cx="4.5" cy="4.5" r="2.2" fill={INK} />
            </pattern>
          </defs>
          {/* The height chart. Its lines run past both sides of the drawing to fill a wide wall. */}
          <path
            d={RULES.map((y) => `M-1500 ${y}H3000`).join("")}
            stroke="var(--on-patch)"
            strokeOpacity="0.14"
            strokeWidth="2"
          />
          <g fontFamily="var(--font-dela)" fontSize="19" fill="var(--wall-mark)">
            {["$160K", "$120K", "$80K", "$40K"].map((mark, i) => (
              <text key={mark} x="14" y={RULES[i * 2 + 1]! - 9}>
                {mark}
              </text>
            ))}
          </g>
          {suspects.map((x, i) => (
            <g
              key={x.name}
              className={cn(s.sus, i === picked && s.on)}
              transform={`translate(${82 + i * 217} 14) scale(.96)`}
            >
              <path className={s.spot} d="M-2 474 62 -400h114l64 874Z" fill="var(--patch)" />
              {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: a drawing; the button over it has the name */}
              <g className={s.bod} aria-hidden="true">
                {BODIES[i]}
              </g>
              {/* biome-ignore lint/a11y/useSemanticElements: SVG has no button element */}
              <rect
                role="button"
                tabIndex={0}
                aria-label={x.name}
                aria-pressed={i === picked}
                width="222"
                height="460"
                fill="transparent"
                onClick={() => setPicked(i)}
                onPointerEnter={(e) => e.pointerType === "mouse" && setPicked(i)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== " ") return;
                  e.preventDefault();
                  setPicked(i);
                }}
              />
            </g>
          ))}
        </svg>
      </section>
      <div className={cn(s.in, s.case)} aria-live="polite">
        <h3>{suspect.name}</h3>
        <p>
          <small>{suspect.charge}</small>
          {suspect.message} <code>{suspect.code}</code>
        </p>
        <div className={s.stamp} key={suspect.name} aria-hidden="true">
          Refused
        </div>
      </div>
    </section>
  );
}
