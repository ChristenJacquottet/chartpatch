import type { Metadata } from "next";
import { AnalyticsOverviewDemo } from "./demo";
import { PersonaSwitch } from "./persona";

export const metadata: Metadata = {
  title: "Dashboard example · Chartpatch",
  description:
    "A complete, responsive analytics overview over synthetic data, loaded through a governed query gateway.",
};

export default function DashboardPage() {
  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-10">
      <h1 className="text-3xl font-semibold tracking-tight">Dashboard example</h1>
      <p className="text-sm text-muted-foreground">
        Sample data · fixture mode. Filters run on the server, not in the browser.
      </p>
      <PersonaSwitch />
      <AnalyticsOverviewDemo />
    </main>
  );
}
