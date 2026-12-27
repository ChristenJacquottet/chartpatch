/**
 * Patch's voice, sound effects, and music, for scripts/render-patch-videos.ts.
 *
 * ElevenLabs is asked once for each sound. The answer is kept in .release/gtm-pack/audio-cache/
 * (ignored by git) under a hash of the request, so the same script always gives the same film, and
 * a changed line is the only one paid for again. Raise a `take` to hear another reading.
 *
 * The key is read from ELEVENLABS_API_KEY, or from the .env of this checkout or the main one. It is
 * sent to ElevenLabs and nowhere else, and never printed.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { parseEnv } from "node:util";
import { type Shape, shapesOf } from "./patch-mouth.ts";

const root = path.resolve(import.meta.dirname, "..");
const CACHE =
  process.env.PATCH_AUDIO_CACHE ?? path.join(root, ".release", "gtm-pack", "audio-cache");
/** Samples per second, everywhere. */
export const RATE = 48_000;

/* ---------- ElevenLabs ---------- */

function apiKey() {
  const git = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: root,
    encoding: "utf8",
  });
  const files = [root, path.dirname(git.stdout.trim())].map((dir) => path.join(dir, ".env"));
  const found =
    process.env.ELEVENLABS_API_KEY ??
    files
      .filter((file) => existsSync(file))
      .map((file) => parseEnv(readFileSync(file, "utf8")).ELEVENLABS_API_KEY)
      .find(Boolean);
  if (!found) throw new Error("This sound is not in the cache, and ELEVENLABS_API_KEY is not set.");
  return found;
}

async function post(endpoint: string, body: object): Promise<Response> {
  for (let tries = 0; ; tries++) {
    const response = await fetch(`https://api.elevenlabs.io/v1/${endpoint}`, {
      method: "POST",
      headers: { "xi-api-key": apiKey(), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.ok) return response;
    const why = (await response.text()).slice(0, 600);
    if (tries === 4 || (response.status !== 429 && response.status < 500))
      throw new Error(`ElevenLabs answered ${response.status} for ${endpoint}: ${why}`);
    await wait(1500 * 2 ** tries);
  }
}

/** Where the answer to a request is kept, asking for it the first time. */
async function kept(
  name: string,
  endpoint: string,
  body: object,
  type: string,
  take: number,
): Promise<string> {
  const asked = createHash("sha256")
    .update(JSON.stringify([endpoint, body, take]))
    .digest("hex");
  const file = path.join(CACHE, `${name}-${asked.slice(0, 12)}.${type}`);
  if (!existsSync(file)) {
    const response = await post(endpoint, body);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  return file;
}

/**
 * Any audio file as samples between -1 and 1, played `tempo` times as fast at the same pitch. Two
 * channels are interleaved.
 */
export function decode(input: string | Buffer, channels: 1 | 2, tempo = 1): Float32Array {
  const file = typeof input === "string";
  const done = spawnSync(
    "ffmpeg",
    [
      ...["-v", "error", "-i", file ? input : "-"],
      ...(tempo === 1 ? [] : ["-af", `rubberband=tempo=${tempo}:formant=preserved`]),
      ...["-f", "f32le", "-ar", String(RATE), "-ac", String(channels), "-"],
    ],
    { maxBuffer: 1 << 29, ...(file ? {} : { input }) },
  );
  if (done.status !== 0) throw new Error(`ffmpeg could not read a sound: ${done.stderr}`);
  return new Float32Array(new Uint8Array(done.stdout).buffer);
}

/* ---------- Speech ---------- */

/** Patch: made with ElevenLabs Voice Design for these films. */
export interface Voice {
  id: string;
  model: string;
  settings: { stability: number; similarity_boost?: number; style?: number; speed?: number };
}

export interface Line {
  id: string;
  /**
   * The words. [Cues] in brackets direct the delivery, {shown=spoken} spells out what the captions
   * abbreviate, and | marks a place where the recording may be cut to meet the picture.
   */
  say: string;
  /** When each part between the | marks starts, or when one of its words does: ["zero", 6.1]. */
  at: readonly (number | readonly [word: string, at: number])[];
  take?: number;
  /** Plays the recording a little faster or slower, at the same pitch. */
  tempo?: number;
}
export interface Word {
  text: string;
  from: number;
  to: number;
}
/** Something Patch says in one go, in seconds of the film. */
export interface Phrase {
  line: string;
  text: string;
  words: Word[];
  shapes: Shape[];
  from: number;
  to: number;
  /** When the first sample plays. */
  start: number;
  audio: Float32Array;
}

/** Loudness of every hundredth of a second. */
export function levels(audio: Float32Array, every = RATE / 100): number[] {
  return Array.from({ length: Math.ceil(audio.length / every) }, (_, i) => {
    let sum = 0;
    const part = audio.subarray(i * every, (i + 1) * every);
    for (const v of part) sum += v * v;
    return Math.sqrt(sum / part.length);
  });
}

interface Spoken {
  shown: string;
  spoken: string;
  part: number;
}
/** The words of a line, without its cues, and which side of the | marks they are on. */
function wordsOf(say: string): Spoken[] {
  let part = 0;
  return [...say.matchAll(/\[[^\]]*\]|\{([^=}]+)=([^}]+)\}([^\s|{[]*)|(\|)|([^\s|{[]+)/g)].flatMap(
    ([, shown, spoken, tail = "", cut, plain]) => {
      if (cut) part++;
      if (shown && spoken) return [{ shown: shown + tail, spoken: spoken + tail, part }];
      return plain ? [{ shown: plain, spoken: plain, part }] : [];
    },
  );
}

interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

/** Has a line read, and places its parts on the film's clock. */
export async function speak(voice: Voice, line: Line): Promise<Phrase[]> {
  const text = line.say
    .replaceAll(/\{[^=}]+=([^}]+)\}/g, "$1")
    .replaceAll("|", " ")
    .replaceAll(/\s+/g, " ")
    .trim();
  const file = await kept(
    `voice/${line.id}`,
    `text-to-speech/${voice.id}/with-timestamps?output_format=mp3_44100_192`,
    { text, model_id: voice.model, voice_settings: voice.settings },
    "json",
    line.take ?? 1,
  );
  const answer = JSON.parse(readFileSync(file, "utf8")) as {
    audio_base64: string;
    alignment: Alignment;
  };
  const tempo = line.tempo ?? 1;
  const audio = decode(Buffer.from(answer.audio_base64, "base64"), 1, tempo);

  // The time of every letter, leaving out spaces and the [cues].
  const letters: { from: number; to: number; letter: string }[] = [];
  let cue = false;
  answer.alignment.characters.forEach((letter, i) => {
    if (letter === "[") cue = true;
    else if (letter === "]") cue = false;
    else if (!cue && letter.trim())
      letters.push({
        letter,
        from: answer.alignment.character_start_times_seconds[i]! / tempo,
        to: answer.alignment.character_end_times_seconds[i]! / tempo,
      });
  });
  const spoken = wordsOf(line.say);
  const wanted = spoken.map((w) => w.spoken.replaceAll(/\s/g, "")).join("");
  if (letters.map((l) => l.letter).join("") !== wanted)
    throw new Error(`${line.id}: the timing does not match the words "${wanted}".`);
  let next = 0;
  const words = spoken.map((word) => {
    const size = word.spoken.replaceAll(/\s/g, "").length;
    const own = letters.slice(next, next + size);
    next += size;
    return { ...word, letters: own, from: own[0]!.from, to: own.at(-1)!.to };
  });

  // Speech starts and stops where the sound does; the letters can be a few hundredths off.
  const level = levels(audio);
  const quiet = Math.max(...level) * 0.04;
  const parts = Math.max(...words.map((w) => w.part)) + 1;
  if (parts !== line.at.length)
    throw new Error(`${line.id} has ${parts} parts and ${line.at.length} times.`);
  const cuts = Array.from({ length: parts - 1 }, (_, i) => {
    const before = words.filter((w) => w.part === i).at(-1)!;
    const after = words.find((w) => w.part === i + 1)!;
    const [low, high] = [
      Math.round(((before.from + before.to) / 2) * 100),
      Math.max(
        Math.round(((before.from + before.to) / 2) * 100) + 1,
        Math.round(after.from * 100) + 6,
      ),
    ];
    // The middle of the quietest stretch between the two.
    const lowest = Math.min(...level.slice(low, high)) * 1.5 + 1e-5;
    const silent = Array.from({ length: high - low }, (_, k) => low + k).filter(
      (k) => level[k]! <= lowest,
    );
    return silent[Math.floor(silent.length / 2)]! / 100;
  });

  return line.at.map((when, part) => {
    const [low, high] = [cuts[part - 1] ?? 0, cuts[part] ?? audio.length / RATE];
    const heard = level
      .map((v, i) => [i / 100, v] as const)
      .filter(([at, v]) => at >= low && at < high && v > quiet)
      .map(([at]) => at);
    const [begins, ends] = [heard[0] ?? low, (heard.at(-1) ?? high) + 0.01];
    const own = words.filter((w) => w.part === part);
    const anchor =
      typeof when === "number"
        ? begins
        : own.find((w) => plain(w.shown) === plain(when[0]) || plain(w.spoken) === plain(when[0]))
            ?.from;
    if (anchor === undefined) throw new Error(`${line.id} never says "${String(when)}".`);
    const shift = (typeof when === "number" ? when : when[1]) - anchor;
    // A soft first consonant, like the F of "four", starts well before the sound is loud.
    const [first, last] = [
      Math.max(low, Math.min(begins, own[0]!.from) - 0.07),
      Math.min(high, ends + 0.09),
    ];
    return {
      line: line.id,
      text: own.map((w) => w.shown).join(" "),
      words: own.map((w, i) => ({
        text: w.shown,
        from: (i ? w.from : Math.max(begins, w.from)) + shift,
        to: Math.min(w.to, ends) + shift,
      })),
      shapes: own
        .flatMap((w) => shapesOf(w.spoken, w.letters))
        .map((s) => ({ ...s, from: s.from + shift, to: s.to + shift })),
      from: begins + shift,
      to: ends + shift,
      start: first + shift,
      audio: faded(audio.slice(Math.round(first * RATE), Math.round(last * RATE)), 0.006, 0.03),
    };
  });
}
const plain = (word: string) => word.toLowerCase().replaceAll(/[^a-z0-9]/g, "");

/** Eases both ends of a mono sound to silence, so a cut never clicks. */
function faded(audio: Float32Array, rise: number, fall: number) {
  const [a, b] = [rise * RATE, fall * RATE];
  for (let i = 0; i < audio.length; i++)
    audio[i]! *= Math.min(1, i / a) * Math.min(1, (audio.length - 1 - i) / b);
  return audio;
}

/* ---------- Effects and music ---------- */

export interface Effect {
  prompt: string;
  seconds: number;
  /** How loud, in decibels below full scale at its loudest moment. */
  gain: number;
  /** What a cue's time means: the loudest moment of the sound, or its first. */
  lands: "peak" | "start";
  /** How captions name it, where the sound matters to the story. */
  caption?: string;
  influence?: number;
  take?: number;
}

/** A sound effect as stereo samples. */
export async function effect(name: string, e: Effect): Promise<Float32Array> {
  const file = await kept(
    `effects/${name}`,
    "sound-generation?output_format=mp3_44100_192",
    {
      text: e.prompt,
      model_id: "eleven_text_to_sound_v3",
      duration_seconds: e.seconds,
      prompt_influence: e.influence ?? 0.6,
    },
    "mp3",
    e.take ?? 1,
  );
  return decode(file, 2);
}

export interface Music {
  prompt: string;
  /** Beats a minute. The recording is stretched to hold to it exactly. */
  bpm: number;
  /** Seconds to ask for. The band plays whole bars and stops, so the last hit comes earlier. */
  length: number;
  /** Plays this bar twice (the first is 0), to move the last hit to where the film ends. */
  again?: number;
  take?: number;
}

/** An instrumental as stereo samples, played `tempo` times as fast. */
export async function music(name: string, m: Music, tempo = 1): Promise<Float32Array> {
  const file = await kept(
    `music/${name}`,
    "music?output_format=mp3_48000_192",
    {
      prompt: m.prompt,
      music_length_ms: Math.round(m.length * 1000),
      model_id: "music_v2_5",
      force_instrumental: true,
    },
    "mp3",
    m.take ?? 1,
  );
  return decode(file, 2, tempo);
}
