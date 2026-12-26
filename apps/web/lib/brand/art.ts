/**
 * The Chartpatch artwork as data: the face, the wordmark, the icon set, and the mascot's moods.
 * React components (`components/brand`) and the exported SVG files (`docs/brand`, written by
 * `pnpm brand:assets`) both draw from here, so there is one copy of every shape.
 *
 * Shapes name a paint, never a color. docs/brand.md explains the rules.
 */

export type Paint = "ink" | "patch" | "paper" | "body" | "line" | "eye" | "pupil" | "mouth";

export interface Shape {
  d: string;
  fill?: Paint;
  stroke?: Paint;
  width?: number;
  dash?: string;
  /** Paint the stroke under the fill, so it reads as an outline around the shape. */
  outline?: boolean;
  /** Square stroke ends, for straps that run off the edge of the body. */
  flat?: boolean;
}

const disc = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

const box = (x: number, y: number, w: number, h: number, r = 2.5) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}Z`;

/** The logo: a three-bar chart with one good eye. viewBox 0 0 96 96. */
export const FACE: Shape[] = [
  {
    d: "M4 92V52a13 13 0 0 1 13-13h17V29a13 13 0 0 1 13-13h15a13 13 0 0 1 13-12h4a13 13 0 0 1 13 13v75Z",
    fill: "body",
  },
  { d: "M4 74 92 26", stroke: "patch", width: 7, flat: true },
  {
    d: "M12 53 47 35c7 21 1 38-14 44-14-3-21-12-21-26Z",
    fill: "patch",
    stroke: "line",
    width: 5,
    outline: true,
  },
  { d: disc(70, 62, 14), fill: "eye" },
  { d: disc(67.5, 63.5, 6.7), fill: "pupil" },
];

/**
 * "chartpatch", outlined from Dela Gothic One (SIL OFL 1.1) so the logo needs no font. The name
 * has two a's, so it has two eyes, and the second one wears the patch. viewBox 0 0 640 106.
 */
export const WORDMARK: Shape[] = [
  {
    d: "M36.6 64Q39.9 64 42.5 62.8Q45.1 61.5 47.3 59Q55.8 62.3 67.2 64.7Q63.9 72.4 56.1 76.7Q48.2 81 35.7 81Q19 81 11 73.2Q3 65.4 3 52.7Q3 40 11 32.2Q19 24.4 35.7 24.4Q48.2 24.4 56.1 28.7Q63.9 33 67.2 40.7Q58.3 42.6 47.3 46.4Q45.1 43.9 42.5 42.6Q39.9 41.4 36.6 41.4Q30.6 41.4 27.6 44.5Q24.5 47.6 24.3 52.7Q24.5 57.8 27.6 60.9Q30.6 64 36.6 64ZM111.2 80Q111.8 65.3 111.8 52.9Q111.8 48.5 109.7 45.9Q107.5 43.3 104.2 43.3Q100.7 43.3 98.2 46.7Q95.8 50.1 95.8 56L95.7 55.8Q95.7 72.1 96.1 80H72.2Q73 65.6 73 41Q73 16.4 72.2 2H96L96.1 32.8L96 38.1Q98.4 31.1 103.2 27.7Q107.9 24.4 113.9 24.4Q119.9 24.4 124.3 27Q128.7 29.7 130.9 34.2Q133.2 38.7 133.2 44.3V58.7Q133.2 72 133.7 80ZM203.3 63.4Q203.3 66.8 204.1 68.2Q204.9 69.6 207.3 70.2L206.9 79.6Q203.7 80.1 201.3 80.3Q199 80.5 195.1 80.5Q186.5 80.5 183.7 76.7Q180.9 72.8 180.9 66.8V64.3Q178 72.5 172.4 76.5Q166.9 80.5 158.3 80.5Q148.3 80.5 143.2 76.5Q138.2 72.5 138.2 64.6Q138.2 58.1 142.5 54.4Q146.8 50.7 155.8 49.3Q148.2 43.9 140.6 39.9Q146.6 32.3 154.3 28.3Q162 24.4 173 24.4Q188.4 24.4 195.8 31Q203.3 37.7 203.3 51.5ZM159.1 48.8Q165.1 48.1 174.1 48.1Q177.8 48.1 179.3 47.2Q180.8 46.3 180.8 44.9Q180.8 43.7 179.3 42.8Q177.8 42 175.1 42Q170 42 166.1 43.7Q162.2 45.4 159.1 48.8ZM180.9 56.4V53.8Q178.5 55 175.6 55.6Q172.7 56.3 168.6 56.9L165 57.5Q159.4 58.6 159.4 61.3Q159.4 64.2 164.6 64.2Q170.2 64.2 174.7 62Q179.2 59.9 180.9 56.4ZM234 40.2Q238.2 25.1 254.9 25.1Q257.8 25.1 260.5 25.5L257.3 47.9Q250.1 45.2 245.5 45.2Q239.8 45.2 237.1 48.6Q234.4 52 234.4 57.7V57.6L234.3 64.2Q234.3 71.3 234.7 80H210.8Q211.6 65.6 211.6 52.8Q211.6 40 210.8 25.4Q217.4 25.7 220.9 25.7Q224.6 25.7 231 25.4ZM311.3 43.3Q302.1 42.7 294.5 42.4L294.4 53Q294.4 58.4 296.8 61.5Q299.1 64.5 305.1 64.5Q307.4 64.5 309.5 64.1Q309.1 67.8 309.1 71.6Q309.1 73.4 309.3 79.8Q304.9 80.6 301.9 80.8Q298.9 81 294.1 81Q282.4 81 277.5 75.3Q272.7 69.7 272.7 59.6L272.8 42.7Q268.1 42.9 263 43.3V25.6Q268.2 25.6 271.8 22.3Q275.4 19 276.1 14.4H303.3Q298.2 21.4 292 25.6H311.3ZM381.2 52.1Q381.2 59.6 378.3 66.2Q375.4 72.9 370.2 77Q364.9 81 358.2 81Q350.4 81 344.9 77.8Q339.3 74.5 336.6 67.7Q336.6 73.4 337 86Q337.4 98.2 337.4 103.2H314.8Q315.4 84.6 315.4 64.3Q315.4 44 314.8 25.4H334L336.9 37.9Q339.7 30.9 345.3 27.6Q350.9 24.4 358.5 24.4Q365 24.4 370.2 28.1Q375.4 31.8 378.3 38.1Q381.2 44.5 381.2 52.1ZM358.4 52.7Q358.4 47.6 355.6 44.4Q352.8 41.2 348 41.2Q342.5 41.2 339.7 43.8Q336.9 46.5 336.9 52.7Q336.9 56.2 338.7 58.5Q340.5 60.9 343 62Q345.5 63 347.8 63Q352.3 63 355.4 60.1Q358.4 57.3 358.4 52.7ZM449.8 63.4Q449.8 66.8 450.6 68.2Q451.4 69.6 453.8 70.2L453.4 79.6Q450.2 80.1 447.9 80.3Q445.5 80.5 441.6 80.5Q433 80.5 430.2 76.7Q427.4 72.8 427.4 66.8V64.3Q424.5 72.5 419 76.5Q413.4 80.5 404.8 80.5Q394.8 80.5 389.8 76.5Q384.7 72.5 384.7 64.6Q384.7 58.1 389 54.4Q393.3 50.7 402.3 49.3Q394.7 43.9 387.1 39.9Q393.1 32.3 400.8 28.3Q408.5 24.4 419.5 24.4Q434.9 24.4 442.4 31Q449.8 37.7 449.8 51.5ZM405.6 48.8Q411.6 48.1 420.6 48.1Q424.3 48.1 425.8 47.2Q427.3 46.3 427.3 44.9Q427.3 43.7 425.8 42.8Q424.3 42 421.6 42Q416.5 42 412.6 43.7Q408.7 45.4 405.6 48.8ZM427.4 56.4V53.8Q425 55 422.1 55.6Q419.2 56.3 415.1 56.9L411.5 57.5Q405.9 58.6 405.9 61.3Q405.9 64.2 411.1 64.2Q416.7 64.2 421.2 62Q425.7 59.9 427.4 56.4ZM502.6 43.3Q493.4 42.7 485.8 42.4L485.7 53Q485.7 58.4 488.1 61.5Q490.4 64.5 496.4 64.5Q498.7 64.5 500.8 64.1Q500.4 67.8 500.4 71.6Q500.4 73.4 500.6 79.8Q496.2 80.6 493.2 80.8Q490.2 81 485.4 81Q473.7 81 468.9 75.3Q464 69.7 464 59.6L464.1 42.7Q459.4 42.9 454.3 43.3V25.6Q459.5 25.6 463.1 22.3Q466.7 19 467.4 14.4H494.6Q489.5 21.4 483.3 25.6H502.6ZM538.7 64Q542 64 544.6 62.8Q547.2 61.5 549.4 59Q557.9 62.3 569.3 64.7Q566 72.4 558.2 76.7Q550.3 81 537.8 81Q521.1 81 513.1 73.2Q505.1 65.4 505.1 52.7Q505.1 40 513.1 32.2Q521.1 24.4 537.8 24.4Q550.3 24.4 558.2 28.7Q566 33 569.3 40.7Q560.4 42.6 549.4 46.4Q547.2 43.9 544.6 42.6Q542 41.4 538.7 41.4Q532.7 41.4 529.7 44.5Q526.6 47.6 526.4 52.7Q526.6 57.8 529.7 60.9Q532.7 64 538.7 64ZM613.3 80Q613.9 65.3 613.9 52.9Q613.9 48.5 611.8 45.9Q609.6 43.3 606.3 43.3Q602.8 43.3 600.4 46.7Q597.9 50.1 597.9 56L597.8 55.8Q597.8 72.1 598.2 80H574.3Q575.1 65.6 575.1 41Q575.1 16.4 574.3 2H598.1L598.2 32.8L598.1 38.1Q600.5 31.1 605.3 27.7Q610 24.4 616 24.4Q622 24.4 626.4 27Q630.8 29.7 633.1 34.2Q635.3 38.7 635.3 44.3V58.7Q635.3 72 635.8 80Z",
    fill: "ink",
  },
  {
    d: "M399 38.8 434.4 35C438.2 53.8 431.9 65 418 69.4 404 65.6 397.7 55 399 38.8Z",
    fill: "patch",
    stroke: "line",
    width: 3.2,
    outline: true,
  },
];

/* ---------- Icons: solid ink, one thing in the patch color. viewBox 0 0 48 48. ---------- */

const solid = (d: string, width = 3): Shape => ({ d, fill: "ink", stroke: "ink", width });
const accent = (d: string, width = 3): Shape => ({ d, fill: "patch", stroke: "ink", width });
const wire = (d: string, width = 5): Shape => ({ d, stroke: "ink", width });
const cut = (d: string, width = 2.5): Shape => ({ d, stroke: "paper", width });

export const ICONS = {
  // Chart types
  bar: [solid(box(5, 26, 9, 16)), accent(box(19.5, 7, 9, 35)), solid(box(34, 18, 9, 24))],
  stacked: [
    solid(box(8, 25, 12, 17)),
    solid(box(28, 30, 12, 12)),
    accent(`${box(8, 8, 12, 17)}${box(28, 17, 12, 13)}`),
  ],
  grouped: [
    solid(box(4, 22, 8, 20)),
    solid(box(27, 28, 8, 14)),
    accent(`${box(14, 10, 8, 32)}${box(37, 17, 8, 25)}`),
  ],
  line: [wire("M5 37 16 23 27 30 39 13"), accent(disc(39, 12, 5.5))],
  area: [solid("M5 42V26L17 14 29 21 43 6V42Z"), accent("M5 42V36L18 28 30 33 43 23V42Z")],
  donut: [
    wire("M37.5 34.5A17 17 0 1 1 24 7", 10),
    accent("M29 2.5A21.5 21.5 0 0 1 43.5 32L34.5 27A11.5 11.5 0 0 0 29 13Z"),
  ],
  scatter: [
    solid(
      [
        [9, 38],
        [18, 29],
        [15, 16],
        [30, 36],
        [40, 24],
      ]
        .map(([x, y]) => disc(x!, y!, 2.5))
        .join(""),
    ),
    accent(disc(31, 14, 6.5)),
  ],
  kpi: [solid(box(4, 8, 40, 32)), accent("M24 14 35 32H13Z", 2)],
  table: [solid(box(4, 7, 40, 34)), cut("M7 25.5h34M7 33h34M18 21v18"), accent(box(4, 7, 40, 11))],

  // Places on the site
  docs: [solid("M8 5h24l9 9v29H8Z"), cut("M15 27h19M15 34h13"), accent("M15 4h9v17l-4.5-4-4.5 4Z")],
  gallery: [
    solid(`${box(5, 5, 16, 16)}${box(5, 27, 16, 16)}${box(27, 27, 16, 16)}`),
    accent(box(27, 5, 16, 16)),
  ],
  blocks: [solid(`${box(4, 28, 18, 14)}${box(26, 28, 18, 14)}`), accent(box(15, 7, 18, 15))],
  studio: [
    wire("M6 13h36M6 24h36M6 35h36", 4),
    solid(`${disc(33, 13, 4)}${disc(28, 35, 4)}`),
    accent(disc(16, 24, 6)),
  ],
  ask: [
    solid("M10 6h28a6 6 0 0 1 6 6v16a6 6 0 0 1-6 6H24L13 43V34h-3a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6Z"),
    { d: "M12 19h6v9h-6zM21 12h6v16h-6zM30 16h6v12h-6z", fill: "patch" },
  ],
  dashboard: [solid(`${box(5, 6, 38, 11)}${box(5, 24, 11, 18)}`), accent(box(23, 24, 20, 18))],
  agents: [
    solid(box(4, 7, 40, 34, 5)),
    { d: "M13 17l8 7-8 7", stroke: "patch", width: 5 },
    cut("M25 32h10", 4),
  ],

  // Things that happen
  "no-peeking": [
    wire("M2 19 46 10", 4),
    accent("M5 19 23 15c3 13 0 21-8 24-8-2-11-10-10-20Z"),
    solid(disc(36, 27, 7)),
  ],
  refused: [solid(disc(24, 24, 18)), { d: box(11, 19, 26, 10), fill: "patch" }],
  undo: [wire("M12 16H28a11 11 0 0 1 0 23H14"), accent("M16 5 3 16 16 27Z")],
  restyle: [accent(box(6, 6, 36, 36)), solid("M8 40V8H40Z", 2)],
  dataset: [
    solid("M6 11V37c0 8 36 8 36 0V11Z"),
    accent("M6 11a18 6.5 0 1 0 36 0a18 6.5 0 1 0 -36 0Z"),
    cut("M7 24c3 6 31 6 34 0"),
  ],
  install: [
    solid("M6 6H42c3 19-4 31-18 37C10 37 3 25 6 6Z"),
    { d: "M20 12h8v10h7L24 34 13 22h7Z", fill: "patch" },
  ],
} satisfies Record<string, Shape[]>;

export type IconName = keyof typeof ICONS;

/* ---------- Patch, the mascot. viewBox 0 0 640 640. ---------- */

export const BODY =
  "M20 640V330a62 62 0 0 1 62-62h118V182a62 62 0 0 1 62-62h138V72a62 62 0 0 1 62-62h96a62 62 0 0 1 62 62v568Z";
/** Twelve months of the sample active-customers series (fixtures/datasets), scaled to the body. */
export const STRAP =
  "M20 498 74 440 129 354 184 376 238 326 293 232 347 220 402 278 456 206 511 131 565 100 620 92";
export const PATCH = "M84 350 314 238C354 352 324 468 222 494 140 478 82 428 84 350Z";
export const PATCH_STITCH = "M106 364 302 268C328 358 302 448 222 470 154 456 106 420 106 364Z";
/** The spare patch, for when there is data to not look at. */
export const SPARE = "M350 286 588 236C616 352 578 466 474 494 388 468 346 400 350 286Z";
export const SPARE_STITCH = "M372 304 570 262C590 354 556 446 474 470 404 446 370 390 372 304Z";
export const EYE = { x: 466, y: 368, r: 92 };

const mouth = (d: string): Shape => ({ d, stroke: "mouth", width: 16 });
const looking = (dx: number, dy: number): Shape[] => [
  { d: disc(EYE.x, EYE.y, EYE.r), fill: "eye" },
  { d: disc(EYE.x + dx, EYE.y + dy, 45), fill: "pupil" },
  { d: disc(EYE.x + 16 + dx, EYE.y - 18 + dy, 14), fill: "eye" },
];

const FACES = {
  idle: [...looking(-20, 14), mouth("M292 536q50 40 108 2")],
  loading: [mouth("M384 372q82 62 164 0"), mouth("M318 540q26 14 54 0")],
  happy: [mouth("M384 392q82 -92 164 0"), mouth("M280 520q66 74 138 4")],
  puzzled: [...looking(26, -34), mouth("M300 544l96 -14")],
  refused: [
    ...looking(-8, 10),
    { d: "M366 250 566 330V240H366Z", fill: "body" },
    mouth("M292 560q56 -50 112 0"),
  ],
  "no-peeking": [
    { d: SPARE, fill: "patch", stroke: "line", width: 10, outline: true },
    { d: SPARE_STITCH, stroke: "line", width: 6, dash: "14 10" },
    mouth("M298 552q46 -24 96 0"),
  ],
} satisfies Record<string, Shape[]>;

export type Mood = keyof typeof FACES;
export const MOODS = Object.keys(FACES) as Mood[];

export function mascot(mood: Mood): Shape[] {
  return [
    { d: BODY, fill: "body" },
    ...FACES[mood],
    { d: STRAP, stroke: "patch", width: 23, flat: true },
    { d: PATCH, fill: "patch", stroke: "line", width: 16, outline: true },
    { d: PATCH_STITCH, stroke: "line", width: 6, dash: "14 10" },
  ];
}
