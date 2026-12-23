import { useCallback, useState, useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mql = window.matchMedia(QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/** True when the user asks for reduced motion. Server render assumes reduced motion. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribe,
    () =>
      typeof window !== "undefined" && window.matchMedia ? window.matchMedia(QUERY).matches : false,
    () => true,
  );
}

/**
 * Animate at most once per chart: the first reveal plays, later data updates do not.
 * Returns props to spread on a Recharts series.
 */
export function useRevealOnce(duration = 240) {
  const reduced = usePrefersReducedMotion();
  const [done, setDone] = useState(false);
  const onAnimationEnd = useCallback(() => setDone(true), []);
  return {
    isAnimationActive: !reduced && !done,
    animationDuration: duration,
    animationEasing: "ease-out" as const,
    onAnimationEnd,
  };
}
