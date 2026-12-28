import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { AnalyticsOverviewDemo } from "./demo";

export const metadata: Metadata = {
  title: "Dashboard · Chartpatch",
  description:
    "Multi-tenant support operations dashboard over synthetic data with server-enforced viewer access and governed region filters.",
};

export default function DashboardPage() {
  return (
    <main>
      <PageHeader title="Dashboard" icon="dashboard" variant="compact">
        Switch viewer. The server decides what they see.
      </PageHeader>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4">
        <AnalyticsOverviewDemo />
      </div>
    </main>
  );
}
