"use client";

import { AnalyticsOverview } from "@/components/chartpatch/analytics-overview/analytics-overview";
import { OVERVIEW_PANELS } from "@/lib/overview-panels";

export function AnalyticsOverviewDemo() {
  return (
    <AnalyticsOverview
      title="Retail overview"
      panels={OVERVIEW_PANELS}
      regions={["East", "West", "Central"]}
    />
  );
}
