/** One dithered pixel, in CSS px. */
export const PX = 4;

/** Bayer 8×8 ordered-dither thresholds. */
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28,
  52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7,
  39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
].map((v) => (v + 0.5) / 64);

/** Whether a pixel is ink, for a darkness from 0 (paper) to 1 (ink). */
export const isInk = (dark: number, x: number, y: number) => dark > BAYER[(y % 8) * 8 + (x % 8)]!;

/** Fills a canvas with ink pixels, each exactly `PX` wide so the edges stay sharp. */
export function paint(
  canvas: HTMLCanvasElement,
  w: number,
  h: number,
  ink: string,
  dark: (x: number, y: number) => number,
) {
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${w * PX}px`;
    canvas.style.height = `${h * PX}px`;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx || !w || !h) return;
  const image = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (isInk(dark(x, y), x, y)) image.data[(y * w + x) * 4 + 3] = 255;
  ctx.putImageData(image, 0, 0);
  // Any CSS color works this way, without reading it apart.
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
}

/** Pixels per withheld letter, and the gap after it. */
const LETTER = 5;
/** The most pixels that whole letters fill, so none is cut off at the end. */
export const wholeLetters = (w: number) => Math.floor((w + 1) / (LETTER + 1)) * (LETTER + 1) - 1;

/** Text the model does not get: a block of noise per letter. `phase` moves the noise. */
export function withheld(h: number, phase: number) {
  return (x: number, y: number) => {
    if (x % (LETTER + 1) === LETTER) return 0;
    const letter = Math.floor(x / (LETTER + 1));
    return (
      0.68 + 0.3 * Math.sin(x * 0.21 + phase + letter * 1.7) * Math.cos((y / h) * 2.6 - phase * 0.7)
    );
  };
}

/** A bar that is solid where it leaves Patch and thins out toward its end. */
export function bar(w: number, share: number) {
  const end = Math.round(w * share);
  return (x: number) => (x < end ? 0.96 - 0.62 * (x / end) : 0);
}

/** The hills are drawn in a box this big, then stretched. */
export const LAND = { w: 1100, h: 400 };
/**
 * Back to front: where each hill sits, its color for the user, and for the model how dark it is
 * at the ridge and further down. Dark ridges on lighter slopes keep the hills apart in one ink.
 */
export const HILLS = [
  { top: 20, fill: "var(--patch)", ridge: 0.66, slope: 0.08 },
  { top: 135, fill: "var(--paper)", ridge: 0.84, slope: 0.16 },
  { top: 255, fill: "var(--slab)", ridge: 1, slope: 0.5 },
];

export function hillPath(values: number[], top: number) {
  const step = LAND.w / (values.length - 1);
  const points = values.map((n, i) => [i * step, top + (1 - (n - 95_000) / 60_000) * 130] as const);
  let d = `M${points[0]!.join(" ")}`;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i]!;
    const mid = x - step / 2;
    d += `C${mid} ${points[i - 1]![1]} ${mid} ${y} ${x} ${y}`;
  }
  return `${d}L${LAND.w} ${LAND.h}L0 ${LAND.h}Z`;
}

export interface Shades {
  w: number;
  h: number;
  /** Darkness per pixel, row by row. */
  dark: Float32Array;
}

/**
 * The model's half: the user's hills as greys at the bottom, and grain that comes in from the
 * edges and is gone before the text starts. All sizes are in CSS px.
 */
export function shade(
  size: { width: number; height: number },
  land: { paths: string[]; height: number; width: number; from: number },
  fade: { left: number; right: number; top: number },
): Shades {
  const w = Math.ceil(size.width / PX);
  const h = Math.ceil(size.height / PX);
  const dark = new Float32Array(w * h);
  const falloff = (at: number, reach: number) => (at < reach ? 0.94 * (1 - at / reach) ** 1.25 : 0);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      dark[y * w + x] = Math.max(
        falloff(x * PX, fade.left),
        0.7 * falloff((w - 1 - x) * PX, fade.right),
        falloff(y * PX, fade.top),
      );

  const rows = Math.min(h, Math.ceil(land.height / PX));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = rows;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || !w || !rows) return { w, h, dark };
  ctx.scale(land.width / PX / LAND.w, rows / LAND.h);
  ctx.translate(-land.from * LAND.w, 0);
  for (const [i, d] of land.paths.entries()) {
    const hill = HILLS[i]!;
    const ramp = ctx.createLinearGradient(0, hill.top + 30, 0, hill.top + 240);
    const grey = (v: number) => `rgb(${v * 255} 0 0)`;
    ramp.addColorStop(0, grey(hill.ridge));
    ramp.addColorStop(1, grey(hill.slope));
    ctx.fillStyle = ramp;
    ctx.fill(new Path2D(d));
  }
  const { data } = ctx.getImageData(0, 0, w, rows);
  for (let i = 0; i < w * rows; i++)
    if (data[i * 4 + 3]! > 127) dark[(h - rows) * w + i] = data[i * 4]! / 255;
  return { w, h, dark };
}
