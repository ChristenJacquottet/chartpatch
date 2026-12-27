import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { AnalyticsWorkbenchDemo } from "./demo";

export const metadata: Metadata = {
  title: "Analytics workbench · Chartpatch",
  description:
    "Interactive AI + BI split-view workbench: governed dashboard panels, deterministic insights, zero-refetch presentation edits with 10-step Undo, Prompt Inspector (rows sent to model: 0), and 5 live Chart Crimes.",
};

export default function WorkbenchPage() {
  return (
    <main>
      <PageHeader title="Analytics workbench" icon="dashboard">
        Sample data · fixture mode. Presentation edits update the focused chart in place with zero
        refetch and zero rows sent to the model; Region filters run governed server queries.
      </PageHeader>
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8">
        <AnalyticsWorkbenchDemo />
      </div>
    </main>
  );
}
