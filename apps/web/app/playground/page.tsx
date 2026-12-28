import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Studio } from "./studio";

export const metadata: Metadata = {
  title: "Studio · Chartpatch",
  description:
    "Paste your own CSV or JSON in your browser, map fields instantly, and export a validated ChartSpec, React snippet, or install command.",
};

export default function PlaygroundPage() {
  return (
    <main>
      <PageHeader title="Studio" icon="studio" variant="compact">
        Paste your own CSV or JSON — stays 100% in your browser.
      </PageHeader>
      <div className="mx-auto max-w-7xl px-4 py-3">
        <Studio />
      </div>
    </main>
  );
}
