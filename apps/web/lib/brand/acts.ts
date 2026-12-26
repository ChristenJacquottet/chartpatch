/**
 * What Patch can do. A mood is a pose it holds; an act is a short movement on top of whatever
 * mood it is in, written as keyframes per channel ([milliseconds, value]) that end back at 0.
 *
 * Acts come from what Patch is made of: a head that is a bar chart, a strap that is a line chart,
 * an eye that can be a donut, and a patch it never takes off. docs/brand.md lists them.
 */
import type { Mood } from "./art";
import { CHANNELS, type Channel, type Pose, REST } from "./rig";

export const MOOD_POSES: Record<Mood | "asleep", Partial<Pose>> = {
  idle: {},
  loading: { lid: 1, arc: -1, mouthX: 318, mouthY: 540, bendX: 26, bendY: 14, endX: 54, endY: 0 },
  happy: { lid: 1, arc: 1, mouthX: 280, mouthY: 520, bendX: 66, bendY: 74, endX: 138, endY: 4 },
  puzzled: {
    lookX: 46,
    lookY: -48,
    mouthX: 300,
    mouthY: 544,
    bendX: 48,
    bendY: -7,
    endX: 96,
    endY: -14,
  },
  refused: {
    lookX: 12,
    lookY: -4,
    brow: 1,
    mouthX: 292,
    mouthY: 560,
    bendX: 56,
    bendY: -50,
    endX: 112,
    endY: 0,
  },
  "no-peeking": {
    spare: 1,
    mouthX: 298,
    mouthY: 552,
    bendX: 46,
    bendY: -24,
    endX: 96,
    endY: 0,
  },
  asleep: { lid: 1, arc: -1, mouthX: 330, mouthY: 548, bendX: 14, bendY: 4, endX: 30, endY: 0 },
};

type Track = readonly (readonly [ms: number, value: number])[];
export type Act = Partial<Record<Channel, Track>>;

const BLINK: Track = [
  [70, 1],
  [115, 1],
  [220, 0],
];
/** A smile a little wider than usual, from `from` to `to`. */
const beam = (from: number, to: number) => ({
  bendY: [
    [from, 0],
    [from + 140, 26],
    [to - 160, 26],
    [to, 0],
  ] as Track,
  endX: [
    [from, 0],
    [from + 140, 14],
    [to - 160, 14],
    [to, 0],
  ] as Track,
});

const ARRIVAL = 1800;

export const ACTS = {
  blink: { lid: BLINK },
  "double blink": {
    lid: [...BLINK, [300, 0], [370, 1], [415, 1], [530, 0]],
  },
  /** Looks one way, then the other. */
  glance: {
    lookX: [
      [160, -26],
      [800, -26],
      [960, 62],
      [1700, 62],
      [1900, 0],
    ],
    lookY: [
      [160, -20],
      [800, -20],
      [960, -8],
      [1700, -8],
      [1900, 0],
    ],
    lean: [
      [200, -1.6],
      [800, -1.6],
      [1000, 1.6],
      [1700, 1.6],
      [1900, 0],
    ],
  },
  /** The three bars bounce like a level meter, and Patch looks up at them. */
  recount: {
    bar1: [
      [130, 22],
      [290, -26],
      [450, 18],
      [620, -12],
      [800, 10],
      [980, 0],
    ],
    bar2: [
      [60, 0],
      [210, -58],
      [390, 40],
      [570, -44],
      [750, 26],
      [940, -10],
      [1100, 0],
    ],
    bar3: [
      [120, 0],
      [290, 70],
      [480, -46],
      [660, 52],
      [860, -22],
      [1050, 12],
      [1220, 0],
    ],
    lookX: [
      [140, 26],
      [1150, 26],
      [1350, 0],
    ],
    lookY: [
      [140, -54],
      [1150, -54],
      [1350, 0],
    ],
  },
  /** Live data runs along the strap, and the eye follows it. */
  tick: {
    wave: [
      [220, 40],
      [1500, 40],
      [1800, 0],
    ],
    tick: [[1800, 2.5]],
    lookX: [
      [180, -28],
      [1300, 58],
      [1450, 58],
      [1700, 0],
    ],
    lookY: [
      [180, -10],
      [1300, -56],
      [1450, -56],
      [1700, 0],
    ],
  },
  /** The strap goes once around the head, and the eye goes with it. */
  spin: {
    turn: [
      [120, 0],
      [1500, 366],
      [1700, 360],
    ],
    lookX: [
      [160, -20],
      [560, 60],
      [900, 20],
      [1200, -24],
      [1500, 10],
      [1700, 0],
    ],
    lookY: [
      [160, 0],
      [560, -10],
      [900, -56],
      [1200, -10],
      [1500, 22],
      [1700, 0],
    ],
    lean: [
      [160, -2],
      [800, 2.6],
      [1500, -1],
      [1700, 0],
    ],
    lid: [[1700, 0], ...BLINK.map(([ms, v]) => [ms + 1700, v] as const)],
  },
  wink: {
    lid: [
      [100, 1],
      [560, 1],
      [700, 0],
    ],
    arc: [
      [0, 1],
      [700, 1],
      [701, 0],
    ],
    hop: [
      [120, 6],
      [270, -30],
      [430, 0],
    ],
    stretch: [
      [120, -0.03],
      [270, 0.03],
      [430, -0.02],
      [560, 0],
    ],
    ...beam(60, 900),
  },
  /** The eye fills up like a donut chart. */
  donut: {
    donut: [
      [250, 0],
      [1500, 1],
      [1900, 1],
      [2150, 0],
    ],
    pupil: [
      [250, 0.34],
      [1900, 0.34],
      [2150, 0],
    ],
    lookX: [
      [250, 20],
      [1900, 20],
      [2150, 0],
    ],
    lookY: [
      [250, -14],
      [1900, -14],
      [2150, 0],
    ],
    lid: [[1900, 0], ...BLINK.map(([ms, v]) => [ms + 1900, v] as const)],
  },
  /** Seen it. */
  "eye roll": {
    lookX: [
      [150, 0],
      [300, 54],
      [600, -54],
      [750, 0],
    ],
    lookY: [
      [150, -54],
      [450, 54],
      [750, -54],
      [950, 0],
    ],
    lid: [
      [120, 0.2],
      [780, 0.2],
      [950, 0],
    ],
  },
  /** Suspicious, first of one side and then of the other. */
  squint: {
    lid: [
      [120, 0.5],
      [1450, 0.5],
      [1650, 0],
    ],
    lookX: [
      [200, -60],
      [720, -60],
      [900, 60],
      [1420, 60],
      [1650, 0],
    ],
    lookY: [
      [200, 26],
      [1420, 26],
      [1650, 0],
    ],
    lean: [
      [240, -1.6],
      [720, -1.6],
      [950, 1.6],
      [1420, 1.6],
      [1650, 0],
    ],
  },
  /** Eyes closed, on the beat. */
  dance: {
    lean: [
      [110, -3],
      [330, 3],
      [550, -3],
      [770, 3],
      [990, -3],
      [1210, 3],
      [1340, 0],
    ],
    hop: [
      [110, -14],
      [220, 0],
      [330, -14],
      [440, 0],
      [550, -14],
      [660, 0],
      [770, -14],
      [880, 0],
      [990, -14],
      [1100, 0],
      [1210, -14],
      [1340, 0],
    ],
    bar1: [
      [110, -30],
      [330, 12],
      [550, -30],
      [770, 12],
      [990, -30],
      [1210, 12],
      [1340, 0],
    ],
    bar2: [
      [110, 16],
      [330, -34],
      [550, 16],
      [770, -34],
      [990, 16],
      [1210, -34],
      [1340, 0],
    ],
    lid: [
      [100, 1],
      [1260, 1],
      [1420, 0],
    ],
    arc: [
      [0, 1],
      [1420, 1],
      [1421, 0],
    ],
    ...beam(60, 1420),
  },
  /** Drops out of sight, peeks over the edge both ways, and pops back up. */
  duck: {
    hop: [
      [120, -22],
      [380, 440],
      [640, 440],
      [860, 112],
      [1760, 112],
      [1840, 130],
      [2010, -34],
      [2180, 0],
    ],
    lookX: [
      [860, 0],
      [980, -56],
      [1280, -56],
      [1420, 60],
      [1700, 60],
      [1900, 0],
    ],
    lookY: [
      [860, -20],
      [1700, -20],
      [1900, 0],
    ],
    stretch: [
      [1840, -0.04],
      [2010, 0.04],
      [2180, 0],
    ],
  },
  /** Two jumps for joy. */
  hooray: {
    hop: [
      [90, 12],
      [240, -46],
      [390, 0],
      [450, 10],
      [590, -40],
      [740, 0],
      [800, 6],
      [900, 0],
    ],
    stretch: [
      [90, -0.06],
      [240, 0.05],
      [400, -0.05],
      [450, -0.04],
      [590, 0.045],
      [750, -0.04],
      [900, 0],
    ],
    bar3: [
      [240, -36],
      [400, 0],
      [590, -36],
      [750, 0],
    ],
    lid: [
      [80, 1],
      [840, 1],
      [980, 0],
    ],
    arc: [
      [0, 1],
      [980, 1],
      [981, 0],
    ],
    ...beam(40, 1000),
  },
  /** Flips the eyepatch up. There is another one under it. */
  flap: {
    flap: [
      [90, 0],
      [330, 1.06],
      [430, 1],
      [1500, 1],
      [1700, 0],
    ],
    lookX: [
      [200, -30],
      [900, -30],
      [1050, 20],
      [1500, 20],
      [1700, 0],
    ],
    lookY: [
      [200, -20],
      [900, -20],
      [1050, -14],
      [1500, -14],
      [1700, 0],
    ],
    hop: [
      [330, -10],
      [430, 0],
      [1700, 0],
      [1760, 8],
      [1900, 0],
    ],
  },
  /** Yes. */
  nod: {
    hop: [
      [90, 10],
      [250, -34],
      [410, 0],
      [470, 6],
      [600, 0],
    ],
    stretch: [
      [90, -0.05],
      [250, 0.04],
      [430, -0.035],
      [600, 0],
    ],
  },
  /** No. */
  nope: {
    shift: [
      [70, -20],
      [180, 20],
      [290, -16],
      [400, 12],
      [520, 0],
    ],
    lean: [
      [70, -2],
      [180, 2],
      [290, -1.6],
      [400, 1.2],
      [520, 0],
    ],
    brow: [
      [80, 0.9],
      [520, 0.9],
      [720, 0],
    ],
  },
  /** Woken up. */
  startle: {
    pupil: [
      [80, -0.42],
      [650, -0.42],
      [900, 0],
    ],
    gape: [
      [80, 0.7],
      [520, 0.7],
      [760, 0],
    ],
    hop: [
      [130, -42],
      [300, 0],
    ],
    bar1: [
      [130, -24],
      [380, 0],
    ],
    bar2: [
      [150, -52],
      [430, 0],
    ],
    bar3: [
      [170, -40],
      [480, 0],
    ],
    lid: [[900, 0], ...BLINK.map(([ms, v]) => [ms + 900, v] as const)],
  },
  /** Poked in the eye. */
  ow: {
    lid: [
      [40, 1],
      [620, 1],
      [820, 0],
    ],
    lean: [
      [70, -4],
      [260, -3],
      [500, -3],
      [820, 0],
    ],
    shift: [
      [70, -22],
      [500, -14],
      [820, 0],
    ],
    gape: [
      [60, 0.55],
      [380, 0.55],
      [620, 0],
    ],
  },
  /** Someone turned the lights on. */
  dazzled: {
    lid: [
      [70, 0.72],
      [700, 0.72],
      [960, 0],
    ],
    lean: [
      [90, -2.4],
      [700, -2.4],
      [960, 0],
    ],
    pupil: [
      [90, -0.4],
      [700, -0.4],
      [1300, 0],
    ],
  },
  /** Someone turned them off. */
  "lights out": {
    pupil: [
      [260, 0.42],
      [1300, 0.42],
      [1700, 0],
    ],
    lookX: [
      [350, -20],
      [750, -20],
      [900, 50],
      [1300, 50],
      [1500, 0],
    ],
  },
  /** One slow breath, on a loop while asleep. */
  breathe: {
    stretch: [
      [1500, 0.018],
      [3200, 0],
    ],
    gape: [
      [1500, 0.22],
      [3200, 0],
    ],
  },
  /** On a loop while something loads. */
  compute: {
    bar1: [
      [260, -34],
      [560, 22],
      [820, 0],
      [1320, 0],
    ],
    bar2: [
      [140, 0],
      [400, -52],
      [700, 34],
      [960, 0],
      [1320, 0],
    ],
    bar3: [
      [280, 0],
      [540, 72],
      [840, -34],
      [1100, 0],
      [1320, 0],
    ],
    wave: [
      [300, 24],
      [1000, 24],
      [1320, 0],
    ],
    tick: [[1320, 2]],
  },
  /** Comes up from below the edge. */
  rise: {
    hop: [
      [0, 430],
      [250, 430],
      [900, -18],
      [1080, 0],
    ],
    lookY: [
      [0, -30],
      [1300, -30],
      [1500, 0],
    ],
    lookX: [
      [0, -30],
      [1100, -30],
      [1300, 50],
      [1800, 50],
      [2000, 0],
    ],
  },
  /**
   * The entrance. The strap comes around from behind: first the chart, climbing across the face,
   * then the eyepatch it pulls along. Patch hears it coming, watches, and shakes it into place.
   */
  arrive: {
    turn: [
      [0, -180],
      [ARRIVAL * 0.88, 4],
      [ARRIVAL, 0],
    ],
    lookX: [
      [0, 16],
      [270, -26],
      [980, -26],
      [1370, 44],
      [1600, 44],
      [1800, 0],
    ],
    lookY: [
      [0, -10],
      [270, 0],
      [700, 0],
      [1370, -44],
      [1600, -44],
      [1800, 0],
    ],
    lean: [
      [270, 0],
      [860, -1.6],
      [1580, 1.8],
      [1800, 0],
    ],
    stretch: [
      [1550, 0],
      [1630, -0.03],
      [1740, 0.02],
      [1840, 0],
    ],
    lid: [[1840, 0], ...BLINK.map(([ms, v]) => [ms + 1840, v] as const)],
    ...beam(1560, 2500),
  },
} satisfies Record<string, Act>;
export type ActName = keyof typeof ACTS;

/** Channels that move at an even pace instead of easing between keyframes. */
const EVEN = new Set<Channel>(["tick", "donut"]);
const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;

export const duration = (act: Act) =>
  Math.max(...Object.values(act).map((track) => track.at(-1)![0]));

/** An act's contribution to the pose at `ms`. */
export function sample(act: Act, ms: number): Partial<Pose> {
  const out: Partial<Pose> = {};
  for (const [name, track] of Object.entries(act) as [Channel, Track][]) {
    let [from, value]: readonly [number, number] = track[0]![0] === 0 ? track[0]! : [0, 0];
    for (const [at, next] of track) {
      if (ms >= at) {
        [from, value] = [at, next];
        continue;
      }
      const t = (ms - from) / (at - from);
      value += (next - value) * (EVEN.has(name) ? t : ease(t));
      break;
    }
    out[name] = value;
  }
  return out;
}

export function pose(...layers: Partial<Pose>[]): Pose {
  const [mood = {}, ...rest] = layers;
  const out = { ...REST, ...mood };
  for (const layer of rest) for (const name of CHANNELS) if (layer[name]) out[name] += layer[name];
  return out;
}

/* ---------- When it does what ---------- */

/** Played once when a mood begins. */
export const ON_MOOD: Partial<Record<Mood, ActName>> = {
  happy: "nod",
  refused: "nope",
  puzzled: "glance",
};
/** Repeated for as long as a mood lasts. */
export const DURING: Partial<Record<Mood | "asleep", ActName>> = {
  loading: "compute",
  asleep: "breathe",
};
/** Between blinks, Patch picks one of these. */
export const PASTIMES: Record<Mood, readonly ActName[]> = {
  idle: [
    "glance",
    "recount",
    "tick",
    "spin",
    "wink",
    "donut",
    "flap",
    "eye roll",
    "squint",
    "dance",
  ],
  happy: ["nod", "recount"],
  loading: [],
  puzzled: ["glance", "double blink", "donut"],
  refused: ["nope", "double blink"],
  "no-peeking": ["nope", "tick", "recount"],
};
/**
 * The logo sits beside things people read, so its strap and patch stay put: that show belongs to
 * the big Patch. Its eye and its bars do the acting, in moves that show at 36 px.
 */
export const FACE_PASTIMES: readonly ActName[] = [
  "glance",
  "recount",
  "wink",
  "donut",
  "eye roll",
  "squint",
];
/** What the logo does when someone points at it: a different one every time. */
export const FACE_FIDGETS: readonly ActName[] = [
  "duck",
  "dance",
  "eye roll",
  "recount",
  "donut",
  "squint",
  "wink",
];

/** Deals every act once, in random order, before any comes around again. Never the same twice. */
export function dealer(acts: readonly ActName[]) {
  let bag: ActName[] = [];
  let last: ActName | undefined;
  return () => {
    if (!bag.length) {
      bag = [...acts].sort(() => Math.random() - 0.5);
      if (bag.length > 1 && bag.at(-1) === last) bag.reverse();
    }
    last = bag.pop();
    return last;
  };
}
