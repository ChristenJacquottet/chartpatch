/**
 * The sound mix for scripts/render-patch-videos.ts: puts every phrase, effect, and bar of music on
 * the film's clock, keeps Patch in front, and masters for phones and social feeds.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { decode, type Effect, levels, type Phrase, RATE } from "./patch-sound.ts";

/** Speech and music before the mix, in decibels below full scale while they sound. */
const SPEECH = -19;
const BED = -22;
/** Integrated loudness, and the ceiling for the true peak of the finished file. */
const LOUDNESS = -14;
const CEILING = -1.5;

export interface Hit {
  at: number;
  audio: Float32Array;
  effect: Effect;
  /** Louder or softer than the effect usually is, in decibels. */
  gain?: number;
  /** Plays only this long. */
  length?: number;
  /** -1 is left, 1 is right. */
  pan?: number;
}
export interface Score {
  audio: Float32Array;
  /** Skips this much of the recording, so its first beat meets the first frame. */
  skip: number;
  gain: number;
}

const decibels = (gain: number) => 10 ** (gain / 20);
const peak = (audio: Float32Array) => audio.reduce((max, v) => Math.max(max, Math.abs(v)), 0);

/** How loud a sound is while it sounds: pauses do not count. */
function speechLevel(audio: Float32Array) {
  const level = levels(audio);
  const loud = Math.max(...level);
  const talking = level.filter((v) => v > loud * 0.12);
  return Math.sqrt(talking.reduce((sum, v) => sum + v * v, 0) / Math.max(1, talking.length));
}

/** Where a stereo sound is loudest, in seconds. */
function landing(audio: Float32Array, lands: Effect["lands"]) {
  const level = levels(audio, RATE / 100);
  // Two samples make one moment of stereo, so a step here is a two-hundredth of a second.
  const loud = Math.max(...level);
  const step = lands === "peak" ? level.indexOf(loud) : level.findIndex((v) => v > loud * 0.1);
  return Math.max(0, step) / 200;
}

/** Adds a sound to a stereo track. `channels` is how the sound is stored. */
function place(
  onto: Float32Array,
  audio: Float32Array,
  channels: 1 | 2,
  at: number,
  gain: number,
  pan = 0,
) {
  const from = Math.round(at * RATE);
  const sides = [gain * Math.min(1, 1 - pan), gain * Math.min(1, 1 + pan)] as const;
  for (let i = Math.max(0, -from); i < audio.length / channels; i++) {
    const to = (from + i) * 2;
    if (to + 1 >= onto.length) break;
    onto[to]! += audio[i * channels]! * sides[0];
    onto[to + 1]! += audio[i * channels + channels - 1]! * sides[1];
  }
}

function ffmpeg(args: readonly string[]) {
  const done = spawnSync("ffmpeg", ["-y", "-hide_banner", ...args], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (done.status !== 0) throw new Error(`ffmpeg could not mix: ${done.stderr.slice(-1200)}`);
  return done.stderr;
}

export interface Loudness {
  integrated: number;
  truePeak: number;
  range: number;
}
export interface Mix extends Loudness {
  /** How far the voice stands above everything else while Patch talks, in decibels. */
  clear: number;
}
/** What a player will measure, by EBU R128. */
export function loudness(file: string): Loudness {
  const log = ffmpeg(["-i", file, "-map", "0:a:0", "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const summary = log.slice(log.lastIndexOf("Summary:"));
  const read = (name: RegExp) => Number(name.exec(summary)?.[1] ?? Number.NaN);
  return {
    integrated: read(/I:\s+(-?[\d.]+) LUFS/),
    truePeak: read(/Peak:\s+(-?[\d.]+|-inf) dBFS/),
    range: read(/LRA:\s+(-?[\d.]+) LU/),
  };
}

function clearance(phrases: readonly Phrase[], voice: Float32Array, rest: Float32Array[]) {
  const energy = (audio: Float32Array) =>
    phrases.reduce((sum, { from, to }) => {
      const part = audio.subarray(Math.round(from * RATE) * 2, Math.round(to * RATE) * 2);
      return part.reduce((all, v) => all + v * v, sum);
    }, 0);
  return 10 * Math.log10(energy(voice) / rest.reduce((sum, audio) => sum + energy(audio), 1e-9));
}

/** Silence to put sounds on, a second longer than the film: FFmpeg's ducking drops its last moments. */
const track = (seconds: number) => new Float32Array(Math.round((seconds + 1) * RATE) * 2);
const raw = (file: string) => ["-f", "f32le", "-ar", String(RATE), "-ac", "2", "-i", file];

/**
 * Mixes a film's sound and joins it to its picture. The stems stay in `work` so the balance can be
 * checked by ear.
 */
export function mix(
  picture: string,
  out: string,
  work: string,
  seconds: number,
  {
    phrases,
    hits,
    score,
  }: { phrases: readonly Phrase[]; hits: readonly Hit[]; score?: Score | undefined },
): Mix {
  mkdirSync(work, { recursive: true });
  const stem = (name: string, audio: Float32Array) => {
    const file = path.join(work, `${name}.f32`);
    writeFileSync(file, new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength));
    return file;
  };

  // Every phrase as loud as the next: a punch line must not vanish after a shout.
  const voice = track(seconds);
  for (const phrase of phrases)
    place(voice, phrase.audio, 1, phrase.start, decibels(SPEECH) / speechLevel(phrase.audio));

  const effects = track(seconds);
  for (const { at, audio, effect, gain = 0, length, pan = 0 } of hits) {
    const cut = length ? audio.slice(0, Math.round(length * RATE) * 2) : audio;
    const fall = Math.min(cut.length, RATE * 0.12);
    if (length)
      for (let i = 0; i < fall; i++) cut[cut.length - 1 - i]! *= Math.floor(i / 2) / (fall / 2);
    const start = at - landing(audio, effect.lands);
    place(effects, cut, 2, start, decibels(effect.gain + gain) / peak(audio), pan);
  }

  const music = track(seconds);
  if (score)
    place(
      music,
      score.audio,
      2,
      -score.skip,
      decibels(BED + score.gain) / speechLevel(score.audio),
    );

  const inputs = [
    ...raw(stem("voice", voice)),
    ...raw(stem("effects", effects)),
    ...raw(stem("music", music)),
  ];
  const graph = [
    // The voice: no rumble, less box, more edge, softer s, and an even level.
    "[0]highpass=f=95,equalizer=f=260:t=q:w=1:g=-2,equalizer=f=3400:t=q:w=1.1:g=2.5,deesser=i=0.25,acompressor=threshold=-21dB:ratio=3:attack=4:release=90:makeup=3dB,asplit=3[voice][duck][dip]",
    // The effects step back a little when they land on a word.
    "[1][dip]sidechaincompress=threshold=-26dB:ratio=1.8:attack=4:release=110[effects]",
    // The music leaves room where consonants live, and dives under every phrase.
    `[2]equalizer=f=2400:t=q:w=1.2:g=-4,acopy[bed]`,
    "[bed][duck]sidechaincompress=threshold=-36dB:ratio=5:attack=18:release=320:knee=6[low]",
    `[low]afade=t=in:d=0.04,afade=t=out:st=${(seconds - 0.45).toFixed(3)}:d=0.45[music]`,
    "[voice]asplit[v1][v2];[effects]asplit[e1][e2];[music]asplit[m1][m2]",
    "[v1][e1][m1]amix=inputs=3:normalize=0[mix]",
  ].join(";");
  const wav = (name: string) => path.join(work, `${name}.wav`);
  const save = (from: string, name: string) => [
    ...["-map", `[${from}]`, "-c:a", "pcm_f32le", "-ar", String(RATE)],
    ...["-t", seconds.toFixed(3), wav(name)],
  ];
  const rough = wav("mix");
  ffmpeg([
    ...inputs,
    ...["-filter_complex", graph, ...save("mix", "mix"), ...save("v2", "voice")],
    ...[...save("e2", "effects"), ...save("m2", "music")],
  ]);

  const clear = clearance(phrases, decode(wav("voice"), 2), [
    decode(wav("effects"), 2),
    decode(wav("music"), 2),
  ]);

  // Limiting lowers the loudness and AAC raises the peak, so measure the finished file and adjust.
  let gain = LOUDNESS - loudness(rough).integrated;
  let ceiling = CEILING - 0.7;
  let measured: Loudness | undefined;
  for (let round = 0; round < 6; round++) {
    ffmpeg([
      ...["-i", picture, "-i", rough, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy"],
      "-af",
      `volume=${gain.toFixed(2)}dB,aresample=192000,alimiter=limit=${decibels(ceiling).toFixed(4)}:attack=4:release=60:level=false:latency=true,aresample=${RATE},apad`,
      ...["-c:a", "aac", "-b:a", "192k", "-ar", String(RATE), "-ac", "2"],
      ...["-t", seconds.toFixed(3), "-movflags", "+faststart", out],
    ]);
    measured = loudness(out);
    const [short, over] = [LOUDNESS - measured.integrated, measured.truePeak - CEILING];
    if (Math.abs(short) <= 0.25 && over <= 0) return { ...measured, clear };
    if (Math.abs(short) > 0.25) gain += short;
    if (over > 0) ceiling -= over + 0.1;
  }
  throw new Error(`${path.basename(out)} would not master: ${JSON.stringify(measured)}`);
}

/**
 * How music sits against a tempo: when its first beat falls, and how fast it really is. Listens for
 * the pulse that explains the most of the recording's attacks, near the tempo that was asked for.
 */
export function pulse(audio: Float32Array, bpm: number) {
  // Attacks: how much louder each two-hundredth of a second is than the one before.
  const level = levels(audio, RATE / 100).map((v) => Math.log(1e-4 + v));
  const attack = level.map((v, i) => Math.max(0, v - (level[i - 1] ?? v)));
  // The band starts on a beat, so the first beat is near the first sound.
  const loud = Math.max(...levels(audio, RATE / 100));
  const enters = levels(audio, RATE / 100).findIndex((v) => v > loud * 0.12);
  let best = { bpm, first: 0, strength: 0 };
  for (let tempo = bpm * 0.96; tempo <= bpm * 1.04; tempo += 0.05) {
    const beat = (60 / tempo) * 200;
    for (let first = Math.max(0, enters - 12); first <= enters + 12; first++) {
      let sum = 0;
      let beats = 0;
      for (let at = first; at < attack.length; at += beat, beats++) {
        const i = Math.round(at);
        sum += (attack[i] ?? 0) + 0.6 * ((attack[i - 1] ?? 0) + (attack[i + 1] ?? 0));
      }
      if (sum / beats > best.strength)
        best = { bpm: tempo, first: first / 200, strength: sum / beats };
    }
  }
  return best;
}

/** Plays one bar of four beats twice. The seams fall on beats and are eased over a few milliseconds. */
export function repeatBar(audio: Float32Array, first: number, bpm: number, bar: number) {
  const long = Math.round((240 / bpm) * RATE);
  // Just before the beat, so its attack stays whole.
  const seam = Math.round((first + (240 / bpm) * (bar + 1) - 0.008) * RATE);
  const out = new Float32Array(audio.length + long * 2);
  out.set(audio.subarray(0, seam * 2));
  out.set(audio.subarray((seam - long) * 2), seam * 2);
  const ease = Math.round(0.006 * RATE);
  for (let i = -ease; i < 0; i++)
    for (const side of [0, 1]) {
      const at = (seam + i) * 2 + side;
      const k = (i + ease) / ease;
      out[at] = audio[at]! * (1 - k) + audio[at - long * 2]! * k;
    }
  return out;
}
