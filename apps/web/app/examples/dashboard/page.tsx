import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { AnalyticsOverviewDemo } from "./demo";
import { PersonaSwitch } from "./persona";

export const metadata: Metadata = {
  title: "Dashboard example · Chartpatch",
  description:
    "A complete, responsive analytics overview over synthetic data, loaded through a governed query gateway.",
};

export default function DashboardPage() {
  return (
    <main>
      <PageHeader title="Dashboard example" icon="dashboard">
        Sample data · fixture mode. Filters run on the server, not in the browser. Also explore the{" "}
        <Link href="/examples/liveboard" className="font-medium underline underline-offset-4">
          BI Liveboard showcase
        </Link>{" "}
        for toggleable drill-down, cross-filtering, pinning, and tenant-safe caching, or the{" "}
        <Link href="/examples/high-density" className="font-medium underline underline-offset-4">
          50,000-point ECharts Canvas demo
        </Link>
        .
      </PageHeader>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8">
        <PersonaSwitch />
        <AnalyticsOverviewDemo />
      </div>
    </main>
  );
}
