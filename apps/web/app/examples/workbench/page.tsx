import type { ChartDataset } from "@chartpatch/core";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { WORKBENCH_PANELS } from "@/lib/workbench-panels";
import { type ResourceKey, resolveFixtureResource } from "@/server/resources";
import { AnalyticsWorkbenchDemo } from "./demo";

export const metadata: Metadata = {
  title: "Workbench · Chartpatch",
  description:
    "Edit a B2B marketing funnel, dual-axis combo, ARR bridge waterfall, and channel growth heatmap by asking — zero refetches, zero rows sent to the model.",
};

function preloadInitialDatasets(): Record<string, ChartDataset> {
  return Object.fromEntries(
    WORKBENCH_PANELS.map((panel) => [
      panel.id,
      resolveFixtureResource(panel.resource as ResourceKey, {}),
    ]),
  );
}

export default function WorkbenchPage() {
  const initialDatasets = preloadInitialDatasets();
  return (
    <main>
      <PageHeader title="Workbench" icon="restyle" variant="compact">
        Edit a board by asking — zero refetches, zero rows to the model.
      </PageHeader>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4">
        <AnalyticsWorkbenchDemo initialDatasets={initialDatasets} />
      </div>
    </main>
  );
}
