import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Studio } from "./studio";

export const metadata: Metadata = {
  title: "Studio · Chartpatch",
  description:
    "Map fields, switch chart types and variants, and export a validated ChartSpec or an install command.",
};

export default function PlaygroundPage() {
  return (
    <main>
      <PageHeader title="Studio" icon="studio">
        Edit a validated configuration over sample data. Nothing here runs code; every change is a
        ChartSpec that is validated before it renders.
      </PageHeader>
      <div className="mx-auto max-w-7xl px-4 py-8">
        <Studio />
      </div>
    </main>
  );
}
