import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  DEFAULT_DARK_THEME_TOKENS,
  DEFAULT_LIGHT_THEME_TOKENS,
  mergeThemeTokens,
  PALETTE_ORDER,
  selectPaletteColor,
} from "./theme-defaults.js";
import type { EChartsThemeTokens } from "./types.js";

export {
  DEFAULT_DARK_THEME_TOKENS,
  DEFAULT_LIGHT_THEME_TOKENS,
  mergeThemeTokens,
  PALETTE_ORDER,
  selectPaletteColor,
};

const DIRECT_COLOR_RE =
  /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgba?|hsla?)\([^()]+\))$/i;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface CachedColorContext {
  ctx: CanvasRenderingContext2D;
  getContextFn: typeof HTMLCanvasElement.prototype.getContext;
}

let cachedColorContext: CachedColorContext | null = null;

function getColorCanvasContext(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined" || typeof HTMLCanvasElement === "undefined") {
    return null;
  }
  const currentGetContext = HTMLCanvasElement.prototype.getContext;
  if (cachedColorContext && cachedColorContext.getContextFn === currentGetContext) {
    return cachedColorContext.ctx;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      return null;
    }
    cachedColorContext = { ctx, getContextFn: currentGetContext };
    return ctx;
  } catch {
    return null;
  }
}

function toHexChannel(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0");
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
}

/**
 * Resolve any CSS color string (including CSS Color 4 values like `oklch(...)`,
 * `lab(...)`, or `color-mix(...)`) into an sRGB hex or `rgb`/`rgba`/`hsl`/`hsla`
 * string that Apache ECharts / zrender Canvas gradients and alpha blending can
 * parse safely without choking.
 */
export function resolveCssColor(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return fallback;
  }
  if (trimmed.toLowerCase() === "transparent") {
    return "transparent";
  }
  if (DIRECT_COLOR_RE.test(trimmed) && !/\bfrom\b/i.test(trimmed)) {
    return trimmed;
  }

  const ctx = getColorCanvasContext();
  if (!ctx) {
    return fallback;
  }

  try {
    ctx.fillStyle = "#010203";
    ctx.fillStyle = trimmed;
    const first = typeof ctx.fillStyle === "string" ? ctx.fillStyle : "";

    if (first === "#010203") {
      ctx.fillStyle = "#040506";
      ctx.fillStyle = trimmed;
      const second = typeof ctx.fillStyle === "string" ? ctx.fillStyle : "";
      if (second === "#040506") {
        return fallback;
      }
    }

    const normalized = typeof ctx.fillStyle === "string" ? ctx.fillStyle.trim() : "";
    if (normalized && DIRECT_COLOR_RE.test(normalized)) {
      return normalized;
    }

    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = trimmed;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    const r = data[0] ?? 0;
    const g = data[1] ?? 0;
    const b = data[2] ?? 0;
    const a = data[3] ?? 255;

    if (a === 255) {
      return rgbToHex(r, g, b);
    }
    const alpha = Math.round((a / 255) * 1000) / 1000;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  } catch {
    return fallback;
  }
}

function readCustomProperty(
  sourceStyle: CSSStyleDeclaration,
  rootStyle: CSSStyleDeclaration | null,
  name: string,
): string {
  const value = sourceStyle.getPropertyValue(name).trim();
  if (value) {
    return value;
  }
  return rootStyle ? rootStyle.getPropertyValue(name).trim() : "";
}

/**
 * Read resolved Chartpatch / shadcn theme tokens from computed CSS custom properties
 * on `target` (or `document.documentElement`). Safe to call in Node/SSR.
 */
export function readDocumentThemeTokens(target?: Element | null): EChartsThemeTokens {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return DEFAULT_LIGHT_THEME_TOKENS;
  }

  const root = document.documentElement;
  const dark =
    (target?.closest(".dark") ?? null) !== null ||
    root.classList.contains("dark") ||
    root.getAttribute("data-theme") === "dark";

  const base = dark ? DEFAULT_DARK_THEME_TOKENS : DEFAULT_LIGHT_THEME_TOKENS;
  const sourceEl = target ?? root;
  const sourceStyle = window.getComputedStyle(sourceEl);
  const rootStyle = sourceEl !== root ? window.getComputedStyle(root) : null;

  const chartColors = base.chartColors.map((fallback, index) => {
    const raw = readCustomProperty(sourceStyle, rootStyle, `--chart-${index + 1}`);
    return resolveCssColor(raw, fallback);
  });

  const fontFamily =
    sourceStyle.fontFamily?.trim() || rootStyle?.fontFamily?.trim() || base.fontFamily;

  return {
    chartColors,
    background: resolveCssColor(
      readCustomProperty(sourceStyle, rootStyle, "--background"),
      base.background,
    ),
    card: resolveCssColor(readCustomProperty(sourceStyle, rootStyle, "--card"), base.card),
    foreground: resolveCssColor(
      readCustomProperty(sourceStyle, rootStyle, "--foreground"),
      base.foreground,
    ),
    mutedForeground: resolveCssColor(
      readCustomProperty(sourceStyle, rootStyle, "--muted-foreground"),
      base.mutedForeground,
    ),
    border: resolveCssColor(readCustomProperty(sourceStyle, rootStyle, "--border"), base.border),
    popover: resolveCssColor(readCustomProperty(sourceStyle, rootStyle, "--popover"), base.popover),
    popoverForeground: resolveCssColor(
      readCustomProperty(sourceStyle, rootStyle, "--popover-foreground"),
      base.popoverForeground,
    ),
    fontFamily,
    dark,
  };
}

function serializeThemeTokens(tokens: EChartsThemeTokens): string {
  return JSON.stringify(tokens);
}

/**
 * Observe document / container CSS theme tokens (`class`, `style`, `data-theme`, and
 * `prefers-color-scheme`) and return resolved `EChartsThemeTokens`. Only triggers a
 * React re-render when the resolved token values actually change.
 */
export function useEChartsThemeTokens(
  containerRef?: RefObject<HTMLElement | null>,
): EChartsThemeTokens {
  const [tokens, setTokens] = useState<EChartsThemeTokens>(DEFAULT_LIGHT_THEME_TOKENS);
  const signatureRef = useRef<string>(serializeThemeTokens(DEFAULT_LIGHT_THEME_TOKENS));

  useIsomorphicLayoutEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return;
    }

    const sync = () => {
      const next = readDocumentThemeTokens(containerRef?.current ?? null);
      const nextSignature = serializeThemeTokens(next);
      if (nextSignature !== signatureRef.current) {
        signatureRef.current = nextSignature;
        setTokens(next);
      }
    };

    sync();

    const observers: MutationObserver[] = [];
    if (typeof MutationObserver !== "undefined") {
      const rootObserver = new MutationObserver(sync);
      rootObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "style", "data-theme"],
      });
      observers.push(rootObserver);

      const targetEl = containerRef?.current;
      if (targetEl && targetEl !== document.documentElement) {
        const targetObserver = new MutationObserver(sync);
        targetObserver.observe(targetEl, {
          attributes: true,
          attributeFilter: ["class", "style", "data-theme"],
        });
        observers.push(targetObserver);
      }
    }

    let mediaQuery: MediaQueryList | null = null;
    if (typeof window.matchMedia === "function") {
      mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      if (mediaQuery && typeof mediaQuery.addEventListener === "function") {
        mediaQuery.addEventListener("change", sync);
      }
    }

    return () => {
      for (const observer of observers) {
        observer.disconnect();
      }
      if (mediaQuery && typeof mediaQuery.removeEventListener === "function") {
        mediaQuery.removeEventListener("change", sync);
      }
    };
  }, [containerRef]);

  return tokens;
}

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(REDUCED_MOTION_QUERY);
  if (!mql || typeof mql.addEventListener !== "function") {
    return () => {};
  }
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return Boolean(window.matchMedia(REDUCED_MOTION_QUERY)?.matches);
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

/** True when the user prefers reduced motion. Safe in SSR and jsdom. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );
}
