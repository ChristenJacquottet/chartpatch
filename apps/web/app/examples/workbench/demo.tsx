"use client";

import type { ChartDataset } from "@chartpatch/core";
import Link from "next/link";
import { AnalyticsWorkbench } from "@/components/chartpatch/analytics-workbench/analytics-workbench";
import { WorkbenchCrimeTracker } from "@/components/workbench-crime-tracker";
import { WORKBENCH_PANELS } from "@/lib/workbench-panels";

export interface AnalyticsWorkbenchDemoProps {
  initialDatasets: Record<string, ChartDataset>;
}

export function AnalyticsWorkbenchDemo({ initialDatasets }: AnalyticsWorkbenchDemoProps) {
  return (
    <WorkbenchCrimeTracker>
      <AnalyticsWorkbench
        title="Marketing growth workbench"
        hideTitle
        layout="contained"
        panels={WORKBENCH_PANELS}
        initialDatasets={initialDatasets}
        regions={["East", "West", "Central"]}
        initialFocusedPanelId="funnel"
        wireInspectorSlot={
          <p className="text-xs text-muted-foreground">
            Want the raw model wire log?{" "}
            <Link
              href="/examples/ai-sdk-starter"
              className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
            >
              Open AI SDK starter
            </Link>
          </p>
        }
      />
    </WorkbenchCrimeTracker>
  );
}
