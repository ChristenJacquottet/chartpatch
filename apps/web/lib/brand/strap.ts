/**
 * The strap around Patch's head. The head is flat, always: a drawing, seen from the front. Only
 * the strap has depth. It is a loop around the head, so whatever is fastened to it (the chart
 * line, the eyepatch, the spare) leaves by one edge, passes behind, and comes back by the other:
 * narrow and small at the edge, full size in front, and climbing, because the loop is tilted.
 *
 * Positions on the loop are angles in degrees: 0 faces the viewer, -90 is the left edge of the
 * head, 90 the right edge. With the strap at rest everything lands exactly on the flat artwork.
 */
export interface Point {
  x: number;
  y: number;
}
/** A point fastened to the strap: where around the head, and how far below the strap's middle. */
export interface Fastened {
  a: number;
  v: number;
}
/** The edges of the head, and how high the strap crosses each. */
export interface Head {
  left: number;
  right: number;
  low: number;
  high: number;
}
/** What the head hides, drawn before it, and what lies across it, drawn after. */
export interface Halves {
  front: string;
  back: string;
}

const RAD = Math.PI / 180;
/** Things at the edge of the head are this much further away than in front, so this much smaller. */
const FAR = 0.2;
/** Seen from slightly above, the front of the loop hangs a little lower than its ends. */
const SAG = 0.1;
/** Turning, the strap stands off the head by this much, so it can be seen passing the edge. */
const SLACK = 0.12;

const axis = (h: Head) => (h.left + h.right) / 2;
const half = (h: Head) => (h.right - h.left) / 2;
const middle = (h: Head, x: number) =>
  h.low + ((x - h.left) * (h.high - h.low)) / (h.right - h.left);
const size = (z: number) => 1 - FAR * (1 - z);

/** Fastens points of the flat artwork to the strap, in steps small enough to bend with it. */
export function fasten(head: Head, points: readonly Point[], closed = false): Fastened[] {
  const angle = (x: number) =>
    Math.asin(Math.max(-1, Math.min(1, (x - axis(head)) / half(head)))) / RAD;
  const at = (a: number, x: number, y: number): Fastened => {
    const z = Math.cos(a * RAD);
    return { a, v: (y - middle(head, x) - SAG * half(head) * z) / size(z) };
  };
  return points.flatMap((p, i) => {
    const from = angle(p.x);
    const here = at(from, p.x, p.y);
    const next = points[i + 1] ?? (closed ? points[0] : undefined);
    if (!next) return [here];
    const to = angle(next.x);
    const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 4));
    return Array.from({ length: steps }, (_, n) => {
      if (n === 0) return here;
      const a = from + ((to - from) * n) / steps;
      const x = axis(head) + half(head) * Math.sin(a * RAD);
      return at(a, x, p.y + ((next.y - p.y) * (x - p.x)) / (next.x - p.x || 1));
    });
  });
}

function place(head: Head, p: Fastened, loose: number): Point {
  const z = Math.cos(p.a * RAD);
  const x = axis(head) + half(head) * (1 + SLACK * loose) * Math.sin(p.a * RAD);
  return { x, y: middle(head, x) + p.v * size(z) + SAG * half(head) * z };
}

const n = (value: number) => String(Math.round(value * 10) / 10);
const write = (points: readonly Point[], end = "") =>
  points.length > 1 ? `M${points.map((p) => `${n(p.x)} ${n(p.y)}`).join("L")}${end}` : "";

/** The strap fits snugly at rest and loosens as it starts to turn. */
const looseness = (turn: number) =>
  Math.min(1, Math.min(Math.abs(turn), Math.abs(360 - turn)) / 40);

/** A strap that turns forward is a closed loop: what leaves on the right returns on the left. */
const copies = (turn: number) => (turn > 0 ? [turn, turn - 360] : [turn]);
const FRONT = [-90, 90] as const;
/**
 * What can be seen behind the head: past the left edge, and past the right one. A strap still on
 * its way around has only come as far as the left.
 */
const backs = (turn: number) =>
  turn === 0
    ? []
    : turn < 0
      ? ([[-180, -90]] as const)
      : ([
          [-270, -90],
          [90, 270],
        ] as const);

/** Draws a closed shape, such as the eyepatch, with the strap turned by `turn` degrees. */
export function drawShape(head: Head, shape: readonly Fastened[], turn: number): Halves {
  const loose = looseness(turn);
  const part = ([from, to]: readonly [number, number]) =>
    copies(turn)
      .map((by) => {
        const moved = shape.map((p) => ({ a: p.a + by, v: p.v }));
        const seen = cut(cut(moved, from, 1), to, -1);
        return write(
          seen.map((p) => place(head, p, loose)),
          "Z",
        );
      })
      .join("");
  return { front: part(FRONT), back: backs(turn).map(part).join("") };
}

/** Keeps the part of a closed shape on one side of an edge: past it (1) or before it (-1). */
function cut(shape: readonly Fastened[], edge: number, side: 1 | -1): Fastened[] {
  const kept = (p: Fastened) => (p.a - edge) * side >= 0;
  return shape.flatMap((p, i) => {
    const before = shape.at(i - 1)!;
    return [
      ...(kept(before) === kept(p) ? [] : [between(before, p, edge)]),
      ...(kept(p) ? [p] : []),
    ];
  });
}

const between = (p: Fastened, q: Fastened, a: number): Fastened => ({
  a,
  v: p.v + ((q.v - p.v) * (a - p.a)) / (q.a - p.a),
});

/** Draws the strap: the chart line, then plain band the rest of the way around. */
export function drawStrap(head: Head, chart: readonly Fastened[], turn: number): Halves {
  const loose = looseness(turn);
  const first = chart[0]!;
  const band = Array.from({ length: 45 }, (_, i) => ({ a: first.a - 180 + i * 4, v: first.v }));
  const loop = [...band, ...chart];
  const part = ([from, to]: readonly [number, number]) =>
    copies(turn)
      .map((by) => {
        const line: Fastened[] = [];
        loop.forEach((point, i) => {
          const p = { a: point.a + by, v: point.v };
          const before = loop[i - 1];
          if (before) {
            const b = { a: before.a + by, v: before.v };
            for (const edge of [from, to])
              if (b.a < edge && p.a > edge) line.push(between(b, p, edge));
          }
          if (p.a >= from && p.a <= to) line.push(p);
        });
        return write(line.map((p) => place(head, p, loose)));
      })
      .join("");
  return { front: part(FRONT), back: backs(turn).map(part).join("") };
}

/** Points along a path of M, L, C, and c commands, close enough together to redraw it. */
export function trace(d: string): Point[] {
  const points: Point[] = [];
  for (const [, command, list] of d.matchAll(/([MLCc])([^MLCcZ]*)/g)) {
    const values = (list!.match(/-?[\d.]+/g) ?? []).map(Number);
    if (command === "M" || command === "L") {
      for (let i = 0; i < values.length; i += 2) points.push({ x: values[i]!, y: values[i + 1]! });
      continue;
    }
    for (let i = 0; i < values.length; i += 6) {
      const start = points.at(-1)!;
      const from = command === "c" ? start : { x: 0, y: 0 };
      const control = [0, 2, 4].map((k) => ({
        x: from.x + values[i + k]!,
        y: from.y + values[i + k + 1]!,
      })) as [Point, Point, Point];
      for (let step = 1; step <= 14; step++) {
        const t = step / 14;
        const m = 1 - t;
        const at = (k: "x" | "y") =>
          m ** 3 * start[k] +
          3 * m * m * t * control[0][k] +
          3 * m * t * t * control[1][k] +
          t ** 3 * control[2][k];
        points.push({ x: at("x"), y: at("y") });
      }
    }
  }
  return points;
}
