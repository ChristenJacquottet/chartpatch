"use client";

import { AnalyticsOverview } from "@/components/chartpatch/analytics-overview/analytics-overview";
import { PREVIEW_PANELS, PREVIEW_REGIONS, previewQuery } from "@/lib/overview-preview";

/** The block itself, with its `query` prop answered from bundled sample data in the browser. */
export function AnalyticsOverviewPreview() {
  return (
    <AnalyticsOverview
      title="Retail overview"
      panels={PREVIEW_PANELS}
      regions={PREVIEW_REGIONS}
      query={previewQuery}
    />
  );
}
