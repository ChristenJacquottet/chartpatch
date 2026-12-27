import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Gallery } from "./gallery";

export const metadata: Metadata = {
  title: "Gallery · Chartpatch",
  description: "Fourteen chart presentations with variants, each installable as editable source.",
};

export default function ChartsPage() {
  return (
    <main>
      <PageHeader title="Gallery" icon="gallery">
        Fourteen presentations over synthetic retail data. Each card is the registry block you
        install, rendering a validated dataset and ChartSpec.
      </PageHeader>
      <div className="mx-auto max-w-7xl px-4 py-10">
        <Gallery />
      </div>
    </main>
  );
}
