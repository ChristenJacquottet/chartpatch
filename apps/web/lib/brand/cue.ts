import type { ActName } from "./acts";

const CUE = "patch:cue";

/** Tells every Patch in view that something happened, for example a copy or a refusal. */
export const cue = (act: ActName) =>
  window.dispatchEvent(new CustomEvent<ActName>(CUE, { detail: act }));

export function onCue(play: (act: ActName) => void) {
  const listen = (event: Event) => play((event as CustomEvent<ActName>).detail);
  window.addEventListener(CUE, listen);
  return () => window.removeEventListener(CUE, listen);
}

/* ---------- Is anyone there? ---------- */

const STIRS = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart", "scroll"] as const;
/** Without a sign of life for this long, Patch dozes off. */
export const PATIENCE = 28_000;

/** Calls back on any sign of life. Returns how to ask for the time since the last one, and stop. */
export function onStir(stir: () => void) {
  let last = Date.now();
  const listen = () => {
    last = Date.now();
    stir();
  };
  for (const name of STIRS) window.addEventListener(name, listen, { passive: true });
  return {
    quietFor: () => Date.now() - last,
    stop: () => {
      for (const name of STIRS) window.removeEventListener(name, listen);
    },
  };
}
