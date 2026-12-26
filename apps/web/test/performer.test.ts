import { beforeEach, describe, expect, it, vi } from "vitest";
import { MOOD_POSES } from "../lib/brand/acts";
import { Performer } from "../lib/brand/performer";
import type { Pose } from "../lib/brand/rig";

let frames: ((now: number) => void)[] = [];
let now = 0;
const shown: Pose[] = [];
const last = () => shown.at(-1)!;

/** Runs the page's clock, one frame every 16 ms. */
function run(ms: number) {
  for (const end = now + ms; now < end; now += 16) {
    const due = frames;
    frames = [];
    for (const frame of due) frame(now);
  }
}
const start = (still = false) => new Performer(MOOD_POSES.idle, (p) => shown.push(p), still);

beforeEach(() => {
  frames = [];
  now = 1000;
  shown.length = 0;
  vi.stubGlobal("requestAnimationFrame", (f: (now: number) => void) => frames.push(f));
  vi.stubGlobal("cancelAnimationFrame", () => {
    frames = [];
  });
});

describe("Performer", () => {
  it("draws only while something moves", () => {
    const p = start();
    p.play("blink");
    run(600);
    expect(shown.some((s) => s.lid > 0.99)).toBe(true);
    expect(last().lid).toBe(0);
    expect(frames).toHaveLength(0);
  });

  it("lets the strap finish its trip, then does what it was asked", () => {
    const p = start();
    p.play("spin");
    run(700);
    p.play("wink");
    expect(p.act).toBe("spin");
    run(1300);
    expect(p.act).toBe("wink");
    expect(Math.max(...shown.map((s) => s.turn))).toBeGreaterThan(359);
  });

  it("waits for a busy page instead of skipping ahead", () => {
    const p = start();
    p.play("arrive");
    run(500);
    const before = last().turn;
    // Nothing gets drawn for three seconds, longer than the whole entrance.
    now += 3000;
    run(16);
    expect(p.act).toBe("arrive");
    expect(Math.abs(last().turn - before)).toBeLessThan(25);
    run(2600);
    expect(last().turn).toBe(0);
  });

  it("is interrupted by anything else without a jump", () => {
    const p = start();
    p.play("recount");
    run(300);
    const before = last().bar2;
    expect(Math.abs(before)).toBeGreaterThan(5);
    p.play("blink");
    run(32);
    expect(Math.abs(last().bar2 - before)).toBeLessThan(20);
    run(900);
    expect(last().bar2).toBeCloseTo(0);
  });

  it("changes mood smoothly, or at once and with no acts when motion is off", () => {
    const p = start();
    p.setMood(MOOD_POSES.refused);
    run(100);
    expect(last().brow).toBeGreaterThan(0);
    expect(last().brow).toBeLessThan(1);
    run(600);
    expect(last().brow).toBe(1);

    shown.length = 0;
    const quiet = start(true);
    quiet.setMood(MOOD_POSES.happy);
    expect(last().arc).toBe(1);
    quiet.play("spin");
    run(2000);
    expect(shown.every((s) => s.turn === 0)).toBe(true);
  });

  it("looks where it is told, and looks away again", () => {
    const p = start();
    p.look(30, -20);
    run(800);
    expect(last().lookX).toBeCloseTo(30, 0);
    p.lookAway();
    run(800);
    expect(last().lookX).toBeCloseTo(0, 0);
    expect(frames).toHaveLength(0);
  });
});
