/**
 * Strictly cookieless, zero-dependency PostHog Capture API client for chartpatch.dev (`apps/web`)
 * only. Never imported by `@chartpatch/*` packages or `registry/` blocks.
 *
 * Guarantees:
 * - Complete no-op when `NEXT_PUBLIC_POSTHOG_KEY` is unset (local dev, CI, tests).
 * - Zero cookies, zero localStorage/sessionStorage, zero session replay, zero autocapture.
 * - Sends `$process_person_profile: false` on every event with an ephemeral in-memory distinct_id.
 * - Honors Do Not Track (`navigator.doNotTrack`) and Global Privacy Control.
 * - Strips URL hashes (`#s=...`) and all query params except UTM/ref; referrer reduced to domain.
 */

export const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";

export const ALLOWED_CAMPAIGN_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "ref",
] as const;

export type CampaignParam = (typeof ALLOWED_CAMPAIGN_PARAMS)[number];

export type AnalyticsEventMap = {
  $pageview: {
    $pathname: string;
    $current_url: string;
    $referring_domain?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    utm_content?: string;
    utm_term?: string;
    ref?: string;
  };
  install_command_copied: { item: string; surface: string };
  video_played: { videoId: string };
  video_downloaded: { videoId: string };
  workbench_crime_triggered: { crimeId: string };
  github_clicked: { location: string };
};

export type AnalyticsEventName = keyof AnalyticsEventMap;

const MAX_PARAM_LENGTH = 128;

let sessionDistinctId: string | null = null;

function getSessionDistinctId(): string {
  if (sessionDistinctId) return sessionDistinctId;
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  sessionDistinctId = `anon_${random}`;
  return sessionDistinctId;
}

/** Validates and normalizes the PostHog host to an HTTPS origin (+ optional proxy path). */
export function resolvePostHogHost(raw?: string): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return DEFAULT_POSTHOG_HOST;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    const basePath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${basePath}`;
  } catch {
    return null;
  }
}

/** Returns true when running outside a browser or when DNT / GPC privacy signals are enabled. */
export function isPrivacySignalActive(): boolean {
  if (typeof navigator === "undefined") return true;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  const win =
    typeof window !== "undefined" ? (window as Window & { doNotTrack?: string }) : undefined;
  return (
    nav.doNotTrack === "1" ||
    nav.doNotTrack === "yes" ||
    win?.doNotTrack === "1" ||
    nav.globalPrivacyControl === true
  );
}

/** Strips hashes and every query param except standard UTM/ref campaign parameters. */
export function sanitizePageUrl(rawUrl: string): {
  pathname: string;
  currentUrl: string;
  campaign: Partial<Record<CampaignParam, string>>;
} | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const kept = new URLSearchParams();
    const campaign: Partial<Record<CampaignParam, string>> = {};
    for (const key of ALLOWED_CAMPAIGN_PARAMS) {
      const value = parsed.searchParams.get(key)?.trim();
      if (!value) continue;
      const clean = value.slice(0, MAX_PARAM_LENGTH);
      kept.set(key, clean);
      campaign[key] = clean;
    }
    const query = kept.toString();
    return {
      pathname: parsed.pathname,
      currentUrl: `${parsed.origin}${parsed.pathname}${query ? `?${query}` : ""}`,
      campaign,
    };
  } catch {
    return null;
  }
}

/** Reduces a referrer URL to its external hostname only, omitting paths, queries, and same-host. */
export function sanitizeReferringDomain(
  referrer: string,
  currentHost?: string,
): string | undefined {
  if (!referrer) return undefined;
  try {
    const parsed = new URL(referrer);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    const host = parsed.hostname.toLowerCase();
    if (!host || (currentHost && host === currentHost.toLowerCase())) return undefined;
    return host;
  } catch {
    return undefined;
  }
}

function getAnalyticsConfig(): { apiKey: string; endpoint: string } | null {
  // Static `process.env.NEXT_PUBLIC_*` reads are required for Next.js client bundle inlining.
  const apiKey = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
  if (!apiKey) return null;
  const host = resolvePostHogHost(process.env.NEXT_PUBLIC_POSTHOG_HOST);
  if (!host) return null;
  return { apiKey, endpoint: `${host}/capture/` };
}

/** Emits one strictly cookieless event to PostHog's Capture API. Never throws or logs. */
export function captureEvent<E extends AnalyticsEventName>(
  event: E,
  properties: AnalyticsEventMap[E],
): boolean {
  if (typeof window === "undefined") return false;
  const config = getAnalyticsConfig();
  if (!config || isPrivacySignalActive()) return false;

  const payload = JSON.stringify({
    api_key: config.apiKey,
    event,
    distinct_id: getSessionDistinctId(),
    properties: {
      ...properties,
      $process_person_profile: false,
    },
    timestamp: new Date().toISOString(),
  });

  try {
    if (
      typeof navigator.sendBeacon === "function" &&
      navigator.sendBeacon(config.endpoint, payload)
    ) {
      return true;
    }
    if (typeof fetch === "function") {
      void fetch(config.endpoint, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: payload,
        keepalive: true,
        credentials: "omit",
      }).catch(() => {});
      return true;
    }
  } catch {
    // Analytics failures must never disrupt the UI or emit console noise.
  }
  return false;
}

/** Captures a sanitized `$pageview` for the current browser URL. */
export function capturePageview(): boolean {
  if (typeof window === "undefined") return false;
  if (!getAnalyticsConfig() || isPrivacySignalActive()) return false;
  const sanitized = sanitizePageUrl(window.location.href);
  if (!sanitized) return false;
  const referringDomain =
    typeof document !== "undefined"
      ? sanitizeReferringDomain(document.referrer, window.location.hostname)
      : undefined;
  return captureEvent("$pageview", {
    $pathname: sanitized.pathname,
    $current_url: sanitized.currentUrl,
    ...(referringDomain ? { $referring_domain: referringDomain } : {}),
    ...sanitized.campaign,
  });
}
