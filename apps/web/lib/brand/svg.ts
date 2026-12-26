import { FACE, ICONS, MOODS, mascot, type Paint, type Shape, WORDMARK } from "./art.ts";

/** Fixed colors for files used outside the site, where CSS variables do not exist. */
type Paints = Record<Paint, string>;

const INK = "#241a4a";
const LIME = "#c9f26b";

export const ON_LIGHT: Paints = {
  ink: INK,
  patch: LIME,
  paper: "#ffffff",
  body: INK,
  line: INK,
  eye: "#ffffff",
  pupil: INK,
  mouth: "#ffffff",
};
export const ON_DARK: Paints = {
  ink: "#f1ecff",
  patch: LIME,
  paper: "#1a113d",
  body: "#7d63f2",
  line: "#1a1238",
  eye: "#ffffff",
  pupil: INK,
  mouth: "#1a1238",
};
/** On dark surfaces solid icons turn lilac, so the lime piece still stands out. */
const ICON_ON_DARK: Paints = { ...ON_DARK, ink: "#a996ff" };

function paths(shapes: readonly Shape[], paints: Paints): string {
  return shapes
    .map((s) => {
      const attributes = [
        `d="${s.d}"`,
        `fill="${s.fill ? paints[s.fill] : "none"}"`,
        s.stroke &&
          `stroke="${paints[s.stroke]}" stroke-width="${s.width}" stroke-linejoin="round" stroke-linecap="${s.dash || s.flat ? "butt" : "round"}"`,
        s.dash && `stroke-dasharray="${s.dash}"`,
        s.outline && 'paint-order="stroke"',
      ];
      return `<path ${attributes.filter(Boolean).join(" ")}/>`;
    })
    .join("\n");
}

function file(viewBox: string, title: string, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${title}">\n${body}\n</svg>\n`;
}

const lockup = (p: Paints) =>
  `<g>\n${paths(FACE, p)}\n</g>\n<g transform="translate(114 26) scale(.52)">\n${paths(WORDMARK, p)}\n</g>`;

/** The README banner: the lockup on the poster ground, with Patch looking in from the right. */
const banner = (p: Paints, ground: string) =>
  file(
    "0 0 1280 320",
    "Chartpatch",
    `<rect width="1280" height="320" rx="24" fill="${ground}"/>\n<g transform="translate(72 98) scale(1.3)">\n${lockup(p)}\n</g>\n<svg aria-hidden="true" x="850" y="35" width="360" height="285" viewBox="0 0 640 507">\n${paths(mascot("idle"), p)}\n</svg>`,
  );

/** Every exported brand file, by path under docs/brand/. */
export function brandFiles(): Record<string, string> {
  const out: Record<string, string> = {
    "mark.svg": file("0 0 96 96", "Chartpatch", paths(FACE, ON_LIGHT)),
    "mark-on-dark.svg": file("0 0 96 96", "Chartpatch", paths(FACE, ON_DARK)),
    "logo.svg": file("0 0 450 96", "Chartpatch", lockup(ON_LIGHT)),
    "logo-on-dark.svg": file("0 0 450 96", "Chartpatch", lockup(ON_DARK)),
    "banner.svg": banner(ON_LIGHT, "#dcd3ff"),
    "banner-on-dark.svg": banner(ON_DARK, "#1a113d"),
  };
  for (const [name, shapes] of Object.entries(ICONS)) {
    out[`icons/${name}.svg`] = file("0 0 48 48", name, paths(shapes, ON_LIGHT));
    out[`icons-on-dark/${name}.svg`] = file("0 0 48 48", name, paths(shapes, ICON_ON_DARK));
  }
  for (const mood of MOODS) {
    out[`moods/${mood}.svg`] = file("0 0 640 640", mood, paths(mascot(mood), ON_LIGHT));
  }
  return out;
}

/** The face on a lilac tile: the browser tab and home-screen icon, legible on any background. */
export function appIcon(corner: number): string {
  return file(
    "0 0 96 96",
    "Chartpatch",
    `<rect width="96" height="96" rx="${corner}" fill="#dcd3ff"/>\n<g transform="translate(9 9) scale(.81)">\n${paths(FACE, ON_LIGHT)}\n</g>`,
  );
}
