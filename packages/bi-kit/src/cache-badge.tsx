"use client";

import type { CSSProperties, ReactElement } from "react";
import { useBiFeatures } from "./features.js";

export type CacheBadgeStatus = "hit" | "stale" | "miss" | "bypass";

export interface CacheBadgeMetadata {
  status: CacheBadgeStatus;
  ageMs: number;
  coalesced?: boolean;
  revalidating?: boolean;
  revalidationError?: string;
  staleErrorCode?: string;
  keyHash?: string;
}

export interface CacheFreshnessBadgeProps {
  metadata: CacheBadgeMetadata | null | undefined;
  onRefresh?: () => void;
  refreshing?: boolean;
  enabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

/**
 * Formats cache age in milliseconds as a concise relative duration.
 */
export function formatCacheAge(ageMs: number): string {
  if (!Number.isFinite(ageMs) || ageMs < 1000) return "just now";
  const seconds = Math.floor(ageMs / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function describeStatus(metadata: CacheBadgeMetadata, refreshing: boolean): string {
  if (metadata.coalesced) {
    return metadata.status === "hit"
      ? `Coalesced (${formatCacheAge(metadata.ageMs)})`
      : "Coalesced · Live";
  }
  switch (metadata.status) {
    case "hit":
      return `Cached (${formatCacheAge(metadata.ageMs)})`;
    case "stale":
      return metadata.revalidating || refreshing
        ? "Stale · Refreshing"
        : `Stale (${formatCacheAge(metadata.ageMs)})`;
    case "miss":
    case "bypass":
      return "Live";
  }
}

function indicatorColor(metadata: CacheBadgeMetadata): string {
  if (metadata.revalidationError || metadata.staleErrorCode) return "var(--destructive, #b91c1c)";
  if (metadata.coalesced) return "var(--primary, #111827)";
  switch (metadata.status) {
    case "hit":
      return "#15803d";
    case "stale":
      return "#b45309";
    case "miss":
    case "bypass":
      return "#1d4ed8";
  }
}

const badgeStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "2px 8px",
  borderRadius: "9999px",
  border: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--muted, #f3f4f6)",
  color: "var(--card-foreground, #111827)",
  fontSize: "12px",
  fontWeight: 500,
  lineHeight: 1.4,
};

const dotBaseStyle: CSSProperties = {
  width: "7px",
  height: "7px",
  borderRadius: "9999px",
  flexShrink: 0,
};

const refreshButtonStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "2px",
  marginLeft: "2px",
  borderRadius: "4px",
  border: "1px solid transparent",
  backgroundColor: "transparent",
  color: "var(--card-foreground, #111827)",
  cursor: "pointer",
  lineHeight: 1,
};

/**
 * Displays cache freshness status (`Live`, `Cached`, `Stale`, `Coalesced`) with an optional
 * manual refresh trigger. Automatically hides when the `cacheStatus` feature flag is disabled.
 */
export function CacheFreshnessBadge({
  metadata,
  onRefresh,
  refreshing = false,
  enabled,
  className,
  style,
}: CacheFreshnessBadgeProps): ReactElement | null {
  const features = useBiFeatures();
  const isEnabled = enabled ?? features.cacheStatus;

  if (!isEnabled || !metadata) return null;

  const statusText = describeStatus(metadata, refreshing);
  const titleText = metadata.revalidationError
    ? `Revalidation issue: ${metadata.revalidationError}`
    : metadata.staleErrorCode
      ? `Revalidation issue (${metadata.staleErrorCode})`
      : undefined;

  return (
    <div
      className={className}
      data-cache-status={metadata.status}
      title={titleText}
      style={{ ...badgeStyle, ...style }}
    >
      <span
        aria-hidden="true"
        style={{ ...dotBaseStyle, backgroundColor: indicatorColor(metadata) }}
      />
      <span>{statusText}</span>
      {onRefresh ? (
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Refresh cached data"
          style={{
            ...refreshButtonStyle,
            opacity: refreshing ? 0.55 : 1,
            cursor: refreshing ? "not-allowed" : "pointer",
          }}
        >
          <svg
            aria-hidden="true"
            focusable="false"
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.65" />
            <path d="M13.5 2.5v3h-3" />
          </svg>
        </button>
      ) : null}
    </div>
  );
}
