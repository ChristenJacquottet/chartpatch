import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { LiveboardDemo } from "./liveboard-demo";

export const metadata: Metadata = {
  title: "BI Liveboard · Chartpatch",
  description:
    "Interactive native BI Liveboard with tenant-scoped SWR caching, drill-down, " +
    "cross-filtering, pinning, underlying data inspection, goal lines, and formula-safe exports.",
};

export default function LiveboardPage() {
  return (
    <main>
      <PageHeader title="BI Liveboard" icon="dashboard">
        Sample data · fixture mode. Tenant-scoped caching and toggleable BI primitives run in the
        browser with zero signup.
      </PageHeader>
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8">
        <LiveboardDemo />
      </div>
    </main>
  );
}
