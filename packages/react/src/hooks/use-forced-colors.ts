import { useSyncExternalStore } from "react";

const QUERY = "(forced-colors: active)";

function subscribe(onChange: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mql = window.matchMedia(QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/** True in Windows high-contrast and other forced-colors modes. Glow and gradient degrade to solid. */
export function useForcedColors(): boolean {
  return useSyncExternalStore(
    subscribe,
    () =>
      typeof window !== "undefined" && window.matchMedia ? window.matchMedia(QUERY).matches : false,
    () => false,
  );
}
