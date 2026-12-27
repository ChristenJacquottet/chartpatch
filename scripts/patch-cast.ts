/** Who and what is heard in the launch films: Patch's voice, the effects, and the music. */
import type { Effect, Music, Voice } from "./patch-sound.ts";

/**
 * Patch's own voice, made with ElevenLabs Voice Design (eleven_ttv_v3, seed 12, guidance 5) from
 * this brief: "A tiny one-eyed mascot, a bar chart with an eyepatch, who is far too clever for his
 * size. Bright, playful adult male tenor pitched up like an animated film sidekick, a light rasp on
 * the edges, neutral American accent, roguish grin. Talks fast with precise diction and tight comic
 * timing: dry deadpan jokes, gleeful bursts, conspiratorial whispers. Charismatic, warm, never
 * cute-baby, never announcer. Perfect studio audio quality, close-mic, dry."
 */
export const VOICE: Voice = {
  id: "ppDW09jmSH9iNUV1Dn16",
  model: "eleven_v3",
  settings: { stability: 0.5 },
};

/** Close and dry, so nothing rings on under the next word. */
const DRY = "Close-mic, dry, clean studio recording, no reverb, no music, no voices.";
const STAMP = `One single heavy rubber stamp slammed down hard on a thick wooden desk: a deep satisfying thump with a crisp papery slap on top. ${DRY}`;
export const EFFECTS = {
  stamp: {
    prompt: STAMP,
    seconds: 0.8,
    gain: -3,
    lands: "peak",
    caption: "stamp slams",
    take: 3,
  },
  /** The same stamp, another take: its papery edge on top of the thump. */
  slap: {
    prompt: STAMP,
    seconds: 0.8,
    gain: -8,
    lands: "peak",
    take: 2,
  },
  denied: {
    prompt:
      "Short comic denied sting for a cartoon: two quick descending muted brass notes, wah-wah, playful and cheeky, dry, very short, no voices.",
    seconds: 0.9,
    gain: -13,
    lands: "start",
    take: 3,
  },
  whoosh: {
    prompt: `One quick playful cartoon whoosh, a springy upward swish of air with a light rubbery bounce at the end. ${DRY}`,
    seconds: 0.6,
    gain: -13,
    lands: "peak",
    take: 3,
  },
  chime: {
    prompt:
      "Bright clean success chime: three quick rising glassy bell notes, cheerful modern app sound, sparkling, short decay, no voices.",
    seconds: 1.1,
    gain: -11,
    lands: "start",
    caption: "bright chime",
    take: 2,
  },
  reveal: {
    prompt:
      "Magical reveal hit: one warm deep bass drop note together with a sparkling glass bell shimmer on top, short, satisfying, modern, no voices.",
    seconds: 1.4,
    gain: -8,
    lands: "peak",
  },
  keys: {
    prompt: `Fast steady typing on a soft laptop keyboard, crisp light even key clicks, no pauses, no spacebar thumps. ${DRY}`,
    seconds: 3,
    gain: -21,
    lands: "start",
    take: 3,
  },
  pop: {
    prompt: `One tiny round bubble pop, a cute cartoon mouth pop, high and short. ${DRY}`,
    seconds: 0.5,
    gain: -15,
    lands: "peak",
  },
  boing: {
    prompt: `One small springy cartoon boing, a light bouncy jump, cute and quick, rising in pitch. ${DRY}`,
    seconds: 0.7,
    gain: -15,
    lands: "start",
    take: 3,
  },
  flap: {
    prompt: `A small leather eyepatch flipped up and snapping back: two soft quick leather flaps, then one elastic snap. ${DRY}`,
    seconds: 0.8,
    gain: -11,
    lands: "start",
    take: 3,
  },
  slide: {
    prompt: `A smooth heavy panel sliding quickly across a track and stopping with one soft precise click. ${DRY}`,
    seconds: 0.9,
    gain: -11,
    lands: "peak",
    take: 3,
  },
  bars: {
    prompt:
      "Four quick rising plucked marimba notes, light and playful, like small bars popping up one after another, dry, short, no voices.",
    seconds: 0.8,
    gain: -14,
    lands: "start",
  },
  swarm: {
    prompt:
      "A fast rising digital shimmer made of thousands of tiny soft ticks sweeping from low to high, granular, futuristic, light, ending cleanly, no voices.",
    seconds: 1.5,
    gain: -15,
    lands: "start",
    take: 3,
  },
} satisfies Record<string, Effect>;
export type EffectName = keyof typeof EFFECTS;

/** One band for all four films: a small, sly heist crew that leaves the middle free for a voice. */
const BAND =
  "Playful modern instrumental for a witty animated mascot: sly heist-comedy groove, plucky round electric bass riff, tight dry drums with finger snaps and rimshots, staccato marimba and muted guitar stabs, tiny synth blips. Bright, bouncy, mischievous, confident. Sparse in the middle so a voice can sit on top. Instrumental only: no vocals, no humming, no vocal chops. Starts on the first beat at full groove with no intro, and ends on one clean final hit.";
export const MUSIC = {
  donut: { bpm: 112, length: 20, again: 3, prompt: `${BAND} 112 BPM, D minor.` },
  rows: {
    bpm: 116,
    length: 18.4,
    again: 4,
    prompt: `${BAND} 116 BPM, E minor, a little more nervous and tiptoeing.`,
  },
  launch: {
    bpm: 108,
    length: 29.5,
    take: 2,
    prompt: `${BAND} 108 BPM, G minor, builds through the middle to a big happy finish.`,
  },
  crimes: {
    bpm: 110,
    length: 20.1,
    again: 5,
    prompt: `${BAND} 110 BPM, A minor, a driving countdown feel.`,
  },
} satisfies Record<string, Music>;
