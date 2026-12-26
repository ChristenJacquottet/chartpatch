import { describe, expect, it } from "vitest";
import {
  ACTS,
  type ActName,
  dealer,
  duration,
  FACE_FIDGETS,
  FACE_PASTIMES,
  MOOD_POSES,
  ON_MOOD,
  PASTIMES,
  pose,
  sample,
} from "../lib/brand/acts";
import { BODY, EYE, FACE, MOODS, mascot, PATCH, SPARE, STRAP } from "../lib/brand/art";
import { type Drawing, draw, FIGURES, type Figure, REST } from "../lib/brand/rig";
import { drawShape, fasten, trace } from "../lib/brand/strap";

const names = Object.keys(ACTS) as ActName[];
const figures = Object.entries(FIGURES) as [string, Figure][];
const points = (d: string) =>
  [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
const xs = (d: string) => points(d).map((p) => p.x);
const steps = (act: ActName, count = 60) =>
  Array.from({ length: count + 1 }, (_, i) => (duration(ACTS[act]) * i) / count);
const at = (figure: Figure, act: ActName, ms: number) =>
  draw(figure, pose({}, sample(ACTS[act], ms)));

describe("Patch at rest", () => {
  it("is the artwork, in every mood", () => {
    for (const mood of MOODS) {
      const d = draw({ ...FIGURES.patch, below: 0, body: BODY }, pose(MOOD_POSES[mood]));
      const drawn = new Set<string>(Object.values(d));
      for (const shape of mascot(mood)) {
        // The eye is a circle that moves, checked below. The rest must match to the letter.
        if (shape.fill === "eye" || shape.fill === "pupil") continue;
        const same =
          drawn.has(shape.d) ||
          [...drawn].some((x) => String(points(x)) === String(points(shape.d)));
        // A straight mouth is written as a bend that does not bend.
        if (mood === "puzzled" && shape.stroke === "mouth")
          expect(d.mouth).toMatch(/^M300 544q48 -7 96 -14$/);
        else expect(same, `${mood}: ${shape.d}`).toBe(true);
      }
      const pupil = mascot(mood).find((s) => s.fill === "pupil");
      if (pupil) {
        const [x, y] = d.pupil.match(/-?[\d.]+/g)!.map(Number);
        expect(pupil.d, mood).toContain(`M${x! - 45} ${y}a45`);
      }
    }
  });

  it("is the logo, for the small face", () => {
    const d = draw(FIGURES.face, REST);
    expect([d.body, d.strap, d.patch]).toEqual([FACE[0]!.d, FACE[1]!.d, FACE[2]!.d]);
    expect(d.pupil).toBe("translate(67.5 63.5)");
  });

  it("builds the same three bars it was drawn with", () => {
    // Two units short of a whole bar, so the shape is built rather than looked up.
    const built = draw({ ...FIGURES.patch, below: 0 }, REST).body;
    for (const [x, y] of [
      [82, 268],
      [200, 268],
      [262, 120],
      [400, 120],
      [462, 10],
      [558, 10],
    ])
      expect(built).toMatch(new RegExp(`(${x} ${y}|H${x})(?![\\d.])`));
  });
});

describe("the head stays flat", () => {
  it("never changes shape or turns while the strap goes around it", () => {
    for (const act of ["arrive", "spin"] as const)
      for (const [name, figure] of figures) {
        const rest = draw(figure, REST);
        for (const ms of steps(act)) {
          const d = at(figure, act, ms);
          expect(d.body, `${name} ${act} ${ms}`).toBe(rest.body);
          // It may tilt and stretch in the plane of the page, by a little. Nothing else.
          expect(d.root).not.toMatch(/matrix|skew/);
          const [, sx = "1", sy = "1"] = d.root.match(/scale\(([\d.]+) ([\d.]+)\)/) ?? [];
          expect(Math.abs(Number(sx) - 1)).toBeLessThan(0.05);
          expect(Math.abs(Number(sy) - 1)).toBeLessThan(0.05);
        }
      }
  });
});

describe("the strap", () => {
  const figure = FIGURES.patch;
  const widest = (d: string) => (d ? Math.max(...xs(d)) - Math.min(...xs(d)) : 0);

  it("comes from behind: the chart first, then the eyepatch, around the left edge", () => {
    const frames = steps("arrive", 230).map((ms) => at(figure, "arrive", ms));
    expect(frames[0]!.strap).toBe("");
    expect(frames[0]!.patch).toBe("");
    const chart = frames.findIndex((d) => d.strap);
    const behind = frames.findIndex((d) => d.patchBack && Math.min(...xs(d.patchBack)) < 20);
    const front = frames.findIndex((d) => d.patch);
    // The patch shows past the edge of the head from behind before any of it is in front.
    expect(chart).toBeLessThan(behind);
    expect(behind).toBeLessThan(front);
    expect(Math.max(...xs(frames[front]!.patch))).toBeLessThan(60);
    // It widens as it comes to face the viewer, and ends exactly on the artwork.
    const widths = frames.slice(front, front + 40).map((d) => widest(d.patch));
    for (let i = 1; i < widths.length; i++)
      expect(widths[i]!).toBeGreaterThanOrEqual(widths[i - 1]! - 1);
    expect(frames.at(-1)!.patch).toBe(PATCH);
    expect(frames.at(-1)!.strap).toBe(STRAP);
  });

  it("makes things smaller at the edge than in front", () => {
    const shape = fasten(figure.head, trace(PATCH), true);
    const tall = (turn: number) => {
      const ys = points(drawShape(figure.head, shape, turn).front).map((p) => p.y);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(tall(-50)).toBeLessThan(tall(0) * 0.95);
  });

  it("is a closed loop when it spins: it never leaves the face bare", () => {
    for (const ms of steps("spin")) {
      const reach = xs(at(figure, "spin", ms).strap);
      expect(Math.min(...reach), `${ms}`).toBeLessThan(25);
      expect(Math.max(...reach), `${ms}`).toBeGreaterThan(615);
    }
  });

  it("brings the spare around the right edge", () => {
    const half = draw(figure, pose({ spare: 0.45 }));
    expect(Math.min(...xs(half.spare))).toBeGreaterThan(Math.min(...xs(SPARE)) + 60);
    expect(draw(figure, pose({ spare: 1 })).spare).toBe(SPARE);
  });
});

describe("the logo", () => {
  it("never moves its strap or its patch, whatever it does", () => {
    const rest = draw(FIGURES.face, REST);
    const cues = ["wink", "nod", "nope", "dazzled", "lights out", "hooray", "recount"] as const;
    for (const act of new Set<ActName>([...FACE_PASTIMES, ...FACE_FIDGETS, ...cues]))
      for (const ms of steps(act, 24)) {
        const d = at(FIGURES.face, act, ms);
        for (const part of ["strap", "strapBack", "patch", "patchBack", "flap", "under"] as const)
          expect(d[part], `${act} ${ms} ${part}`).toBe(rest[part]);
      }
  });

  it("does something else every time, and everything before anything twice", () => {
    const next = dealer(FACE_FIDGETS);
    const dealt = Array.from({ length: FACE_FIDGETS.length * 40 }, next);
    for (let i = 1; i < dealt.length; i++) expect(dealt[i]).not.toBe(dealt[i - 1]);
    for (let i = 0; i < dealt.length; i += FACE_FIDGETS.length)
      expect(new Set(dealt.slice(i, i + FACE_FIDGETS.length)).size).toBe(FACE_FIDGETS.length);
    expect(dealer([])()).toBeUndefined();
  });
});

describe("acts", () => {
  it("end where they began, so nothing jumps", () => {
    for (const [name, figure] of figures) {
      const rest = draw(figure, REST);
      for (const act of names) {
        const end = at(figure, act, duration(ACTS[act]));
        for (const part of Object.keys(rest) as (keyof Drawing)[])
          expect(end[part], `${name} ${act} ${part}`).toBe(rest[part]);
      }
    }
  });

  it("keep the pupil inside the eye, whatever the mood", () => {
    const reach = EYE.r - 45 * 0.3;
    for (const mood of MOODS)
      for (const act of names)
        for (const ms of steps(act, 24)) {
          const d = draw(FIGURES.patch, pose(MOOD_POSES[mood], sample(ACTS[act], ms)));
          const [x, y, scale = 1] = d.pupil.match(/-?[\d.]+/g)!.map(Number) as [
            number,
            number,
            number?,
          ];
          const out = Math.hypot(x - EYE.x, y - EYE.y);
          expect(out + 45 * scale, `${mood} ${act} ${ms}`).toBeLessThanOrEqual(EYE.r + 0.2);
          expect(out).toBeLessThan(reach);
        }
  });

  it("never uncover the eye: under the eyepatch is another eyepatch", () => {
    for (const ms of steps("flap")) {
      const d = at(FIGURES.patch, "flap", ms);
      const flipped = Number(d.flap.match(/matrix\(([-\d.]+)/)![1]) < 1;
      if (flipped) expect(d.under, `${ms}`).toBe(PATCH);
    }
  });

  it("are short enough to need no pause button, and every mood has valid ones", () => {
    for (const act of names) expect(duration(ACTS[act]), act).toBeLessThan(5000);
    for (const act of [...Object.values(PASTIMES).flat(), ...Object.values(ON_MOOD)])
      expect(names).toContain(act);
  });
});
