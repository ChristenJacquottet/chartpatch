import { ACTS, type Act, type ActName, duration, pose, sample } from "./acts";
import { CHANNELS, type Pose } from "./rig";

/** Lands a little past the goal and comes back. */
const settle = (t: number) => 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2;

interface Playing {
  name: ActName;
  act: Act;
  length: number;
  loop: boolean;
  began?: number;
  /** Called once the act is this far along. */
  mark?: { at: number; call: () => void } | undefined;
}

/**
 * Runs one Patch: the mood it is in, the act it is playing, and where it looks. It draws only
 * while something moves. With `still` it changes poses at once and plays nothing.
 */
export class Performer {
  private mood: Partial<Pose>;
  /** What is left of the last pose, fading out, so nothing ever jumps. */
  private carry: { from: Partial<Pose>; ms: number; began?: number } | undefined;
  private playing: Playing | undefined;
  private next: ActName | undefined;
  private gaze = { x: 0, y: 0, weight: 0 };
  private aim = { x: 0, y: 0, weight: 0 };
  private now = 0;
  /** When the last frame was drawn, while frames are coming. */
  private drawn: number | undefined;
  private frame = 0;

  constructor(
    mood: Partial<Pose>,
    private paint: (pose: Pose) => void,
    private still: boolean,
  ) {
    this.mood = mood;
  }

  get act() {
    return this.playing?.name;
  }

  setMood(mood: Partial<Pose>) {
    if (mood === this.mood) return;
    const was = pose(this.mood, this.left());
    const next = pose(mood);
    this.mood = mood;
    this.fade(Object.fromEntries(CHANNELS.map((c) => [c, was[c] - next[c]])), 420);
    this.run();
  }

  play(name: ActName, { loop = false, mark }: { loop?: boolean; mark?: Playing["mark"] } = {}) {
    if (this.still) {
      mark?.call();
      this.run();
      return;
    }
    // A strap on its way around finishes the trip first.
    if ((this.acted().turn ?? 0) % 360 !== 0) {
      this.next = name;
      return;
    }
    if (this.playing) this.fade(pose({}, this.left(), this.acted(), negativeRest), 260);
    const act: Act = ACTS[name];
    this.playing = { name, act, length: duration(act), loop, mark };
    this.run();
  }

  /** Stops a looping act where it is. */
  rest() {
    if (!this.playing) return;
    this.fade(pose({}, this.left(), this.acted(), negativeRest), 260);
    this.playing = undefined;
    this.run();
  }

  /** Looks at a point, given from the middle of the eye, in the units of the big drawing. */
  look(x: number, y: number) {
    this.aim = { x, y, weight: 1 };
    this.run();
  }

  /** Goes back to looking wherever the mood looks. */
  lookAway() {
    if (this.aim.weight === 0) return;
    this.aim = { ...this.aim, weight: 0 };
    this.run();
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.drawn = undefined;
  }

  private fade(from: Partial<Pose>, ms: number) {
    this.carry = { from, ms };
  }

  private left(): Partial<Pose> {
    if (!this.carry) return {};
    const { from, ms, began = this.now } = this.carry;
    const rest = 1 - settle(Math.min(1, (this.now - began) / ms));
    return Object.fromEntries(CHANNELS.map((c) => [c, (from[c] ?? 0) * rest]));
  }

  private acted(): Partial<Pose> {
    if (!this.playing) return {};
    return sample(this.playing.act, this.now - (this.playing.began ?? this.now));
  }

  private run() {
    if (this.still) {
      this.carry = undefined;
      this.gaze = this.aim;
      this.paint(this.compose());
      return;
    }
    if (!this.frame) this.frame = requestAnimationFrame(this.step);
  }

  private step = (now: number) => {
    this.now = now;
    // A busy page holds frames back. Pick up where the last one left off, so nothing is skipped.
    const late = this.drawn === undefined ? 0 : now - this.drawn - 100;
    if (late > 0) {
      if (this.playing?.began !== undefined) this.playing.began += late;
      if (this.carry?.began !== undefined) this.carry.began += late;
    }
    this.drawn = now;
    if (this.carry) {
      this.carry.began ??= now;
      if (now - this.carry.began >= this.carry.ms) this.carry = undefined;
    }
    const p = this.playing;
    if (p) {
      p.began ??= now;
      const ms = now - p.began;
      if (p.mark && ms >= p.mark.at) {
        p.mark.call();
        p.mark = undefined;
      }
      if (ms >= p.length) {
        if (p.loop) p.began = now;
        else if (this.playing === p) this.playing = undefined;
      }
    }
    if (this.next && (this.acted().turn ?? 0) % 360 === 0) {
      const name = this.next;
      this.next = undefined;
      this.play(name);
    }
    // The eye eases toward what it looks at instead of snapping to it.
    const { gaze, aim } = this;
    const pull = (from: number, to: number) => from + (to - from) * 0.24;
    this.gaze = {
      x: pull(gaze.x, aim.x),
      y: pull(gaze.y, aim.y),
      weight: pull(gaze.weight, aim.weight),
    };
    const settled =
      Math.hypot(this.gaze.x - aim.x, this.gaze.y - aim.y) < 0.3 &&
      Math.abs(this.gaze.weight - aim.weight) < 0.01;
    if (settled) this.gaze = aim;
    this.paint(this.compose());
    this.frame = this.carry || this.playing || !settled ? requestAnimationFrame(this.step) : 0;
    if (!this.frame) this.drawn = undefined;
  };

  private compose(): Pose {
    const { x, y, weight } = this.gaze;
    const mood = pose(this.mood);
    return pose(
      {
        ...this.mood,
        lookX: mood.lookX * (1 - weight) + x * weight,
        lookY: mood.lookY * (1 - weight) + y * weight,
      },
      this.left(),
      this.acted(),
    );
  }
}

/** `pose` starts from the resting mouth; what an act leaves behind is only its own movement. */
const negativeRest: Partial<Pose> = Object.fromEntries(
  Object.entries(pose({})).map(([name, value]) => [name, -value]),
);
