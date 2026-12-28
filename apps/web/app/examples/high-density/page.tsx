import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { HighDensityDemo } from "./demo";

export const metadata: Metadata = {
  title: "High-density · Chartpatch",
  description:
    "50,000 points, still smooth on canvas. Interactive @chartpatch/echarts Canvas and SVG engine with live render timing, side-by-side comparison, and an exact-value table.",
};

export default function HighDensityPage() {
  return (
    <main>
      <PageHeader title="High-density" icon="scatter" variant="compact">
        50,000 points, still smooth on canvas.
      </PageHeader>
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3">
        <HighDensityDemo />
      </div>
    </main>
  );
}
