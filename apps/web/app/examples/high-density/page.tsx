import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { HighDensityDemo } from "./demo";

export const metadata: Metadata = {
  title: "High-density Canvas · Chartpatch",
  description:
    "Interactive 50,000-point showcase running the opt-in @chartpatch/echarts Canvas and SVG engine over deterministic synthetic telemetry.",
};

export default function HighDensityPage() {
  return (
    <main>
      <PageHeader title="High-density Canvas" icon="line">
        Opt-in <code className="font-mono text-[0.92em]">@chartpatch/echarts</code> Canvas and SVG
        engine over deterministic synthetic telemetry (up to 50,000 points), compiling the same
        validated <code className="font-mono text-[0.92em]">ChartSpec</code> contract with
        zero-remount theme syncing and an exact-value table.
      </PageHeader>
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8">
        <HighDensityDemo />
      </div>
    </main>
  );
}
