"use client";

import { createContext, type ReactElement, type ReactNode, useContext, useMemo } from "react";

export interface BiFeatureFlags {
  drillDown: boolean;
  pinToBoard: boolean;
  crossFilter: boolean;
  underlyingData: boolean;
  exportData: boolean;
  referenceLines: boolean;
  cacheStatus: boolean;
}

export type PartialBiFeatureFlags = Partial<BiFeatureFlags>;

export const DEFAULT_BI_FEATURES: BiFeatureFlags = {
  drillDown: true,
  pinToBoard: true,
  crossFilter: true,
  underlyingData: true,
  exportData: true,
  referenceLines: true,
  cacheStatus: true,
};

export const BI_FEATURE_LABELS: Record<
  keyof BiFeatureFlags,
  { label: string; description: string }
> = {
  drillDown: {
    label: "Drill-down",
    description: "Step through dimension hierarchies with breadcrumb navigation.",
  },
  pinToBoard: {
    label: "Pin to board",
    description: "Save and arrange charts on a persistent Liveboard.",
  },
  crossFilter: {
    label: "Cross-filter",
    description: "Filter sibling charts interactively by selecting dimension values.",
  },
  underlyingData: {
    label: "Underlying data",
    description: "Inspect the exact rows behind any chart or selected mark.",
  },
  exportData: {
    label: "Export data",
    description: "Download exact CSV, JSON, and Markdown tables with formula protection.",
  },
  referenceLines: {
    label: "Reference lines",
    description: "Evaluate measures against goal, threshold, or target lines.",
  },
  cacheStatus: {
    label: "Cache status",
    description: "Display cache freshness badges and manual refresh controls.",
  },
};

const BiFeaturesContext = createContext<BiFeatureFlags>(DEFAULT_BI_FEATURES);

export interface BiFeaturesProviderProps {
  features?: PartialBiFeatureFlags;
  children: ReactNode;
}

/**
 * Provides BI feature flags to descendant hooks and components.
 * Providers can be nested: inner overrides merge on top of outer flags.
 */
export function BiFeaturesProvider({ features, children }: BiFeaturesProviderProps): ReactElement {
  const parent = useContext(BiFeaturesContext);
  const drillDown = features?.drillDown ?? parent.drillDown;
  const pinToBoard = features?.pinToBoard ?? parent.pinToBoard;
  const crossFilter = features?.crossFilter ?? parent.crossFilter;
  const underlyingData = features?.underlyingData ?? parent.underlyingData;
  const exportData = features?.exportData ?? parent.exportData;
  const referenceLines = features?.referenceLines ?? parent.referenceLines;
  const cacheStatus = features?.cacheStatus ?? parent.cacheStatus;

  const value = useMemo<BiFeatureFlags>(
    () => ({
      drillDown,
      pinToBoard,
      crossFilter,
      underlyingData,
      exportData,
      referenceLines,
      cacheStatus,
    }),
    [drillDown, pinToBoard, crossFilter, underlyingData, exportData, referenceLines, cacheStatus],
  );

  return <BiFeaturesContext.Provider value={value}>{children}</BiFeaturesContext.Provider>;
}

/**
 * Reads active BI feature flags from context, merged with optional per-chart overrides.
 */
export function useBiFeatures(overrides?: PartialBiFeatureFlags): BiFeatureFlags {
  const context = useContext(BiFeaturesContext);
  const drillDown = overrides?.drillDown ?? context.drillDown;
  const pinToBoard = overrides?.pinToBoard ?? context.pinToBoard;
  const crossFilter = overrides?.crossFilter ?? context.crossFilter;
  const underlyingData = overrides?.underlyingData ?? context.underlyingData;
  const exportData = overrides?.exportData ?? context.exportData;
  const referenceLines = overrides?.referenceLines ?? context.referenceLines;
  const cacheStatus = overrides?.cacheStatus ?? context.cacheStatus;

  return useMemo<BiFeatureFlags>(
    () => ({
      drillDown,
      pinToBoard,
      crossFilter,
      underlyingData,
      exportData,
      referenceLines,
      cacheStatus,
    }),
    [drillDown, pinToBoard, crossFilter, underlyingData, exportData, referenceLines, cacheStatus],
  );
}
