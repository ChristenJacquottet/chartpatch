/**
 * Lip-sync for Patch. The letters of a word, with the time ElevenLabs gives each one, become mouth
 * shapes; the loudness of the recording decides how far each shape opens. The result is a pure
 * function of time, like everything else in a frame.
 */

/** How far the jaw drops (0 to 1) and how the lips sit: -1 is round, 1 is spread. */
type Lips = readonly [open: number, wide: number];
const LIPS = {
  /** m, b, p: the lips meet. */
  shut: [0, 0.05],
  /** f, v: teeth on the lower lip. */
  bite: [0.14, 0.3],
  /** t, d, n, l, s, z, k, g: the tongue works behind a small gap. */
  thin: [0.24, 0.35],
  /** sh, ch, j, r: small, and pushed forward. */
  push: [0.26, -0.5],
  /** w, oo: a small circle. */
  pout: [0.3, -1],
  /** oh, aw: a tall circle. */
  round: [0.72, -0.65],
  /** ah, a: the widest open. */
  ah: [1, 0.1],
  eh: [0.66, 0.45],
  uh: [0.52, 0],
  /** ee, i: spread, nearly closed. */
  smile: [0.36, 1],
} satisfies Record<string, Lips>;
type LipsName = keyof typeof LIPS;

export interface Shape {
  lips: LipsName;
  from: number;
  to: number;
}

/** English spelling to lips, longest match first. A vowel that glides gets two shapes. */
const SOUNDS: readonly (readonly [letters: string, lips: readonly LipsName[]])[] = [
  ["igh", ["ah", "smile"]],
  ["tch", ["push"]],
  ["ear", ["smile", "push"]],
  ["our", ["round", "push"]],
  ["th", ["thin"]],
  ["sh", ["push"]],
  ["ch", ["push"]],
  ["ph", ["bite"]],
  ["wh", ["pout"]],
  ["qu", ["thin", "pout"]],
  ["ng", ["thin"]],
  ["ck", ["thin"]],
  ["oo", ["pout"]],
  ["ou", ["ah", "pout"]],
  ["ow", ["ah", "pout"]],
  ["oa", ["round"]],
  ["oy", ["round", "smile"]],
  ["oi", ["round", "smile"]],
  ["ee", ["smile"]],
  ["ea", ["smile"]],
  ["ie", ["smile"]],
  ["ai", ["eh", "smile"]],
  ["ay", ["eh", "smile"]],
  ["au", ["round"]],
  ["aw", ["round"]],
  ["ar", ["ah", "push"]],
  ["or", ["round", "push"]],
  ["er", ["push"]],
  ["ir", ["push"]],
  ["ur", ["push"]],
  ["a", ["ah"]],
  ["e", ["eh"]],
  ["i", ["smile"]],
  ["o", ["ah"]],
  ["u", ["uh"]],
  ["y", ["smile"]],
  ["m", ["shut"]],
  ["b", ["shut"]],
  ["p", ["shut"]],
  ["f", ["bite"]],
  ["v", ["bite"]],
  ["w", ["pout"]],
  ["r", ["push"]],
  ["j", ["push"]],
];
/** Words that are not said the way they are spelled, spelled the way they are said. */
const SAID: Record<string, string> = {
  add: "ad",
  any: "enny",
  averages: "avrijiz",
  c: "see",
  change: "chaynj",
  code: "cohd",
  counted: "cownted",
  crime: "crighm",
  crimes: "crighmz",
  database: "daytabays",
  dataset: "daytaset",
  donut: "dohnut",
  excellent: "exelent",
  exactly: "exactlee",
  eye: "igh",
  five: "fighv",
  hi: "high",
  i: "igh",
  "i'll": "ighl",
  "i'm": "ighm",
  lied: "lighd",
  lie: "ligh",
  mind: "mighnd",
  n: "en",
  names: "naymz",
  nope: "nohp",
  of: "uv",
  one: "wun",
  only: "ohnlee",
  p: "pee",
  phone: "fohn",
  revenue: "revenoo",
  row: "roh",
  rows: "rohz",
  slice: "slighs",
  sure: "shoor",
  the: "thu",
  those: "thohz",
  to: "too",
  two: "too",
  twice: "twighs",
  user: "yoozer",
  what: "wut",
  whoa: "woh",
  whole: "hohl",
  x: "ex",
  you: "yoo",
  your: "yor",
  "you're": "yor",
  zero: "zeeroh",
};

/** The mouth shapes of a word, over the time its letters take. */
export function shapesOf(
  spoken: string,
  letters: readonly { from: number; to: number }[],
): Shape[] {
  let next = 0;
  return spoken.split(/\s+/).flatMap((word) => {
    const own = letters.slice(next, next + word.length);
    next += word.length;
    const bare = word.toLowerCase().replaceAll("’", "'");
    const start = bare.search(/[a-z0-9]/);
    if (start < 0) return [];
    // Punctuation after a word is a pause, not part of it.
    const end = bare.search(/[^a-z0-9]*$/);
    const [from, to] = [own[start]!.from, own[end - 1]!.to];
    const key = bare.slice(start, end);
    let sounds = SAID[key] ?? key.replaceAll("'", "");
    // A final e is silent, and makes the vowel before it say its name.
    if (!SAID[key]) {
      sounds = sounds.replace(
        /([aiou])([^aeiouwy])e(s?)$/,
        (_, v: string, c: string, s: string) =>
          `${{ a: "ay", i: "igh", o: "oh", u: "oo" }[v] ?? v}${c}${s}`,
      );
    }
    const found: LipsName[] = [];
    for (let i = 0; i < sounds.length; ) {
      const [match, lips] = SOUNDS.find(([s]) => sounds.startsWith(s, i)) ?? [sounds[i]!, ["thin"]];
      // An h after a vowel only lengthens it: "oh".
      if (sounds[i] === "h") {
        i++;
        continue;
      }
      if (match === "o" && sounds[i + 1] === "h") found.push("round", "pout");
      else found.push(...(lips as LipsName[]));
      i += match.length;
    }
    // Vowels take longer than consonants.
    const weight = (lips: LipsName) => (LIPS[lips][0] > 0.35 || lips === "smile" ? 1.7 : 1);
    const whole = found.reduce((sum, lips) => sum + weight(lips), 0);
    let at = from;
    return found.map((lips) => {
      const long = ((to - from) * weight(lips)) / whole;
      at += long;
      return { lips, from: at - long, to: at };
    });
  });
}

/** Patch's mouth at one moment. All 0 is the mood's own mouth, at rest. */
export interface Mouth {
  open: number;
  wide: number;
  /** 1 while Patch is talking, easing to 0 when it stops. */
  talking: number;
  /** Loudness over about a syllable, for the body. */
  energy: number;
}
export const SILENT: Mouth = { open: 0, wide: 0, talking: 0, energy: 0 };

interface Said {
  from: number;
  to: number;
  start: number;
  shapes: readonly Shape[];
  /** Loudness of every hundredth of a second from `start`. */
  level: readonly number[];
}
/** Steps a second. Fine enough that a "p" still closes the lips for a frame. */
const STEPS = 200;
/** Lips move a little before the sound they make. */
const LEAD = 0.03;

export function lipSync(said: readonly Said[], seconds: number): (t: number) => Mouth {
  const size = Math.ceil(seconds * STEPS) + 2;
  const [open, wide, talking, energy, shut] = Array.from(
    { length: 5 },
    () => new Float32Array(size),
  ) as [Float32Array, Float32Array, Float32Array, Float32Array, Float32Array];
  for (const phrase of said) {
    // Loud is what is loud for this phrase, so a whisper still moves the lips.
    const loud = [...phrase.level].sort((a, b) => a - b)[Math.floor(phrase.level.length * 0.9)]!;
    const [first, last] = [phrase.from, phrase.to].map((t) => Math.round(t * STEPS)) as [
      number,
      number,
    ];
    for (let i = Math.max(0, first - 6); i < Math.min(size, last + 12); i++) {
      const t = i / STEPS;
      const shape =
        phrase.shapes.find((s) => t >= s.from && t < s.to) ??
        // A gap shorter than a breath keeps the shape before it.
        phrase.shapes.filter((s) => s.to <= t && t - s.to < 0.06).at(-1);
      const level = phrase.level[Math.round((t - phrase.start) * 100)] ?? 0;
      const heard = Math.min(1, (level / Math.max(1e-6, loud)) ** 0.6);
      const [o, w] = shape ? LIPS[shape.lips] : [0, 0];
      open[i] = o * (heard < 0.12 ? 0 : 0.25 + 0.85 * heard);
      wide[i] = w;
      energy[i] = heard;
      talking[i] = 1;
      shut[i] = shape?.lips === "shut" ? 1 : 0;
    }
  }
  const eased = {
    open: smooth(open, 7),
    wide: smooth(wide, 11),
    talking: smooth(talking, 16),
    energy: smooth(energy, 26),
  };
  // Lips that meet, meet: smoothing must not keep them apart.
  const closed = smooth(shut, 4);
  for (let i = 0; i < size; i++) eased.open[i]! *= 1 - Math.min(1, closed[i]! * 1.6);
  const at = (values: Float32Array, t: number) => {
    const x = Math.max(0, Math.min(size - 2, t * STEPS));
    const i = Math.floor(x);
    return values[i]! + (values[i + 1]! - values[i]!) * (x - i);
  };
  return (t) => ({
    open: Math.min(1, at(eased.open, t + LEAD)),
    wide: at(eased.wide, t + LEAD),
    talking: at(eased.talking, t + LEAD),
    energy: at(eased.energy, t),
  });
}

/** A bell-shaped average over `reach` steps to each side. */
function smooth(values: Float32Array, reach: number) {
  const bell = Array.from(
    { length: reach * 2 + 1 },
    (_, i) => (1 + Math.cos((Math.PI * (i - reach)) / (reach + 1))) / 2,
  );
  const whole = bell.reduce((sum, b) => sum + b, 0);
  return values.map((_, i) => {
    let sum = 0;
    for (let k = -reach; k <= reach; k++) sum += (values[i + k] ?? 0) * bell[k + reach]!;
    return sum / whole;
  });
}
