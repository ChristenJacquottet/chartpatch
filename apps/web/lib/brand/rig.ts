/**
 * Patch with movable parts. A pose is a set of numbers, all 0 at rest; `draw` turns it into the
 * paths and transforms of one drawing. At rest a figure is exactly the artwork in art.ts, so the
 * moving character and the still one (logo files, icons, share images) never drift apart.
 *
 * Everything here is flat: parts slide, stretch, and tilt in the plane of the page. The one thing
 * with depth is the strap (strap.ts).
 */
import { BODY, EYE, FACE, PATCH, PATCH_STITCH, SPARE, SPARE_STITCH, STRAP } from "./art";
import { drawShape, drawStrap, type Fastened, fasten, type Head, trace } from "./strap";

export interface Figure {
  viewBox: string;
  /** Left edge and top of each bar. Its head is a bar chart. */
  bars: readonly (readonly [x: number, top: number])[];
  right: number;
  round: number;
  /** Where the figure stands: it leans and squashes around this height. */
  floor: number;
  /** How far the body continues below the floor, for figures cut off by the edge of the picture. */
  below: number;
  /** The body as drawn, when the figure ends at its floor. */
  body?: string;
  head: Head;
  strap: string;
  strapWidth: number;
  patch: string;
  patchOutline: number;
  stitch?: string;
  /** The small logo face has no mouth, no stitches, and no spare. */
  detailed: boolean;
  eye: { x: number; y: number; r: number };
  pupil: { x: number; y: number; r: number };
  /** Size of one unit of movement. */
  unit: number;
  mouthLift: number;
}

const big: Figure = {
  viewBox: "0 0 640 640",
  bars: [
    [20, 268],
    [200, 120],
    [400, 10],
  ],
  right: 620,
  round: 62,
  floor: 640,
  below: 0,
  body: BODY,
  head: { left: 20, right: 620, low: 498, high: 92 },
  strap: STRAP,
  strapWidth: 23,
  patch: PATCH,
  patchOutline: 16,
  stitch: PATCH_STITCH,
  detailed: true,
  eye: EYE,
  pupil: { x: -20, y: 14, r: 45 },
  unit: 1,
  mouthLift: 0,
};
const { body: _, ...cropped } = big;

export const FIGURES = {
  /** The whole mascot. */
  patch: { ...cropped, below: 200 },
  /** Holding a table that covers its chin, so the mouth sits higher. */
  hero: { ...cropped, viewBox: "0 0 640 720", floor: 720, below: 220, mouthLift: -24 },
  /** Looking over an edge. */
  peek: { ...cropped, viewBox: "0 0 640 520", floor: 520, below: 320 },
  /** The logo. It stands on its own, and moves a little more so it reads at 36 px. */
  face: {
    viewBox: "0 0 96 96",
    bars: [
      [4, 39],
      [34, 16],
      [62, 4],
    ],
    right: 92,
    round: 13,
    floor: 92,
    below: 0,
    body: FACE[0]!.d,
    head: { left: 4, right: 92, low: 74, high: 26 },
    strap: FACE[1]!.d,
    strapWidth: 7,
    patch: FACE[2]!.d,
    patchOutline: 5,
    detailed: false,
    eye: { x: 70, y: 62, r: 14 },
    pupil: { x: -2.5, y: 1.5, r: 6.7 },
    unit: 0.22,
    mouthLift: 0,
  },
} satisfies Record<string, Figure>;
export type FigureName = keyof typeof FIGURES;

/* ---------- Pose ---------- */

export const REST = {
  /** The pupil, away from where it rests. */
  lookX: 0,
  lookY: 0,
  /** Pupil size: 0.3 is 30% wider. */
  pupil: 0,
  /** The eye as a donut chart, 0 to 1. */
  donut: 0,
  /** 1 is a closed eye. */
  lid: 0,
  /** The closed eye's curve: 1 is a happy arch, -1 is asleep. */
  arc: 0,
  /** 1 slants the lid into a scowl. */
  brow: 0,
  /** The mouth: start, then the bend and the end measured from the start. */
  mouthX: 292,
  mouthY: 536,
  bendX: 50,
  bendY: 40,
  endX: 108,
  endY: 2,
  /** 1 is an open mouth. */
  gape: 0,
  /** How far each bar has dropped (or grown, below 0). */
  bar1: 0,
  bar2: 0,
  bar3: 0,
  /** New data running along the strap: how much, and how far along. */
  wave: 0,
  tick: 0,
  /** The strap, in degrees. Below 0 it is still on its way from behind; above, it goes around. */
  turn: 0,
  /** 1 has the spare patch over the good eye. */
  spare: 0,
  /** 1 has the eyepatch flipped up. */
  flap: 0,
  /** The whole figure: up (below 0) or down, sideways, tilted in degrees, stretched. */
  hop: 0,
  shift: 0,
  lean: 0,
  stretch: 0,
};
export type Channel = keyof typeof REST;
export type Pose = Record<Channel, number>;
export const CHANNELS = Object.keys(REST) as Channel[];

/* ---------- Drawing ---------- */

const n = (value: number) => String(Math.round(value * 10) / 10);
const mix = (from: number, to: number, t: number) => from + (to - from) * t;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Three bars side by side. A corner is round only where a bar stands above its neighbor. */
function drawBody(f: Figure, pose: Pose) {
  const drop = [pose.bar1, pose.bar2, pose.bar3];
  if (f.body && !f.below && drop.every((d) => d === 0)) return f.body;
  const floor = f.floor + f.below;
  const tops = f.bars.map(([, top], i) => top + drop[i]! * f.unit);
  const corner = (step: number) => clamp(step, 0, f.round);
  let d = `M${n(f.bars[0]![0])} ${n(floor)}`;
  f.bars.forEach(([x], i) => {
    const top = tops[i]!;
    const before = tops[i - 1] ?? floor;
    const up = corner(before - top);
    // Arrive level with the last bar, or down its rounded shoulder.
    d += `V${n(top + up)}`;
    if (up) d += `A${f.round} ${n(up)} 0 0 1 ${n(x + f.round)} ${n(top)}`;
    const end = f.bars[i + 1]?.[0] ?? f.right;
    const after = tops[i + 1] ?? floor;
    const down = corner(after - top);
    d += `H${n(down ? end - f.round : end)}`;
    if (down) d += `A${f.round} ${n(down)} 0 0 1 ${n(end)} ${n(top + down)}`;
  });
  return `${d}V${n(floor)}Z`;
}

interface Parts {
  strap: Fastened[];
  chart: { x: number; y: number }[];
  patch: Fastened[];
  stitch?: Fastened[];
  spare: Fastened[];
  spareStitch: Fastened[];
}
const cache = new Map<Figure, Parts>();
function parts(f: Figure): Parts {
  let made = cache.get(f);
  if (!made) {
    const shape = (d: string) => fasten(f.head, trace(d), true);
    const ends = trace(f.strap);
    // The logo's strap is one straight line; give it points of its own to wave with.
    const chart =
      ends.length > 2
        ? ends
        : Array.from({ length: 7 }, (_, i) => ({
            x: mix(ends[0]!.x, ends[1]!.x, i / 6),
            y: mix(ends[0]!.y, ends[1]!.y, i / 6),
          }));
    made = {
      chart,
      strap: fasten(f.head, chart),
      patch: shape(f.patch),
      spare: shape(SPARE),
      spareStitch: shape(SPARE_STITCH),
      ...(f.stitch ? { stitch: shape(f.stitch) } : {}),
    };
    cache.set(f, made);
  }
  return made;
}

/** Turned this far, the spare is out of sight behind the right side of the head. */
const SPARE_AWAY = 108;

/** What each part of the drawing needs: a path, a transform, or a dash pattern. */
export function draw(f: Figure, pose: Pose) {
  const p = parts(f);
  const k = f.eye.r / 92;
  const { x: ex, y: ey } = f.eye;

  // The strap and everything on it.
  const still = pose.turn === 0 || pose.turn === 360;
  const turn = still ? 0 : pose.turn;
  const last = p.chart.length - 1;
  const line = pose.wave
    ? fasten(
        f.head,
        p.chart.map(({ x, y }, i) => ({
          x,
          y:
            y +
            pose.wave *
              f.unit *
              Math.sin(i * 2.4 + pose.tick * 2 * Math.PI) *
              Math.min(1, i, last - i),
        })),
      )
    : p.strap;
  const strap = still && !pose.wave ? { front: f.strap, back: "" } : drawStrap(f.head, line, turn);
  const fastened = (shape: Fastened[] | undefined, flat: string | undefined, by: number) =>
    shape && flat ? (by === 0 ? { front: flat, back: "" } : drawShape(f.head, shape, by)) : null;
  const patch = fastened(p.patch, f.patch, turn)!;
  const stitch = fastened(p.stitch, f.stitch, turn);
  const away = (1 - pose.spare) * SPARE_AWAY;
  const spare = f.detailed && away < SPARE_AWAY ? fastened(p.spare, SPARE, away) : null;
  const spareStitch = spare ? fastened(p.spareStitch, SPARE_STITCH, away) : null;

  // Flipping the eyepatch up squashes it toward its top edge and out the other side.
  const [a, b] = trace(f.patch) as [{ x: number; y: number }, { x: number; y: number }];
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const [nx, ny] = [(a.y - b.y) / length, (b.x - a.x) / length];
  const flip = 1 - 1.72 * clamp(pose.flap, 0, 1.1);
  const off = a.x * nx + a.y * ny;
  const flap = [
    1 + (flip - 1) * nx * nx,
    (flip - 1) * nx * ny,
    (flip - 1) * nx * ny,
    1 + (flip - 1) * ny * ny,
    -(flip - 1) * off * nx,
    -(flip - 1) * off * ny,
  ].map((v) => Math.round(v * 1000) / 1000);

  // The eye. The pupil never leaves it.
  const grown = Math.max(0.3, 1 + pose.pupil);
  let [px, py] = [f.pupil.x + pose.lookX * k, f.pupil.y + pose.lookY * k];
  const reach = f.eye.r - f.pupil.r * grown - k;
  const far = Math.hypot(px, py);
  if (far > reach) [px, py] = [(px * reach) / far, (py * reach) / far];
  const lid = clamp(pose.lid, 0, 1);
  const lidAt = (slant: number) => n(ey + mix(-118 + slant, 96, lid) * k);
  const arc = clamp(pose.arc, -1, 1);

  // The mouth. Opening, it shrinks to a dot and the dot opens.
  const gape = clamp(pose.gape, 0, 1);
  const shut = 1 - Math.min(1, gape * 5);
  const mx = pose.mouthX + (pose.endX / 2) * (1 - shut);
  const my = pose.mouthY + f.mouthLift + ((pose.bendY + pose.endY) / 2) * (1 - shut);

  const move = [n(pose.shift * f.unit), n(pose.hop * f.unit)].join(" ");
  const pivot = (f.head.left + f.head.right) / 2;
  return {
    root:
      pose.lean || pose.stretch
        ? `translate(${move}) rotate(${n(pose.lean)} ${pivot} ${f.floor}) translate(${pivot} ${f.floor}) scale(${(1 - pose.stretch * 0.6).toFixed(3)} ${(1 + pose.stretch).toFixed(3)}) translate(${-pivot} ${-f.floor})`
        : `translate(${move})`,
    body: drawBody(f, pose),
    strapBack: strap.back,
    strap: strap.front,
    patchBack: patch.back,
    patch: patch.front,
    stitch: flip > 0 ? (stitch?.front ?? "") : "",
    flap: `matrix(${flap.join(" ")})`,
    /** The inside of the eyepatch, once it is flipped far enough to show. */
    lining: flip < 0 ? patch.front : "",
    /** Under the eyepatch there is another eyepatch. */
    under: pose.flap > 0 ? patch.front : "",
    underStitch: pose.flap > 0 ? (stitch?.front ?? "") : "",
    spareBack: spare?.back ?? "",
    spare: spare?.front ?? "",
    spareStitch: spareStitch?.front ?? "",
    pupil: `translate(${n(ex + px)} ${n(ey + py)})${grown === 1 ? "" : ` scale(${grown.toFixed(3)})`}`,
    donut: `${clamp(pose.donut, 0, 1).toFixed(3)} 1`,
    lid: `M${n(ex - 100 * k)} ${lidAt(0)} ${n(ex + 100 * k)} ${lidAt(80 * clamp(pose.brow, 0, 1))}V${n(ey - 128 * k)}H${n(ex - 100 * k)}Z`,
    arc:
      lid >= 0.92
        ? `M${n(ex - 82 * k)} ${n(ey + (14 + 10 * arc) * k)}q${n(82 * k)} ${n((arc > 0 ? -92 : -62) * arc * k)} ${n(164 * k)} 0`
        : "",
    mouth: f.detailed
      ? `M${n(mx)} ${n(my)}q${n(pose.bendX * shut)} ${n(pose.bendY * shut)} ${n(pose.endX * shut)} ${n(pose.endY * shut)}`
      : "",
    gape:
      f.detailed && gape > 0
        ? `M${n(mx - 8 - 18 * gape)} ${n(my)}a${n(8 + 18 * gape)} ${n(8 + 26 * gape)} 0 1 0 ${n(16 + 36 * gape)} 0a${n(8 + 18 * gape)} ${n(8 + 26 * gape)} 0 1 0 ${n(-16 - 36 * gape)} 0Z`
        : "",
  };
}
export type Drawing = ReturnType<typeof draw>;
export type Part = keyof Drawing;
