import type { Metadata } from "next";
import { Gallery } from "./gallery";

export const metadata: Metadata = {
  title: "Gallery · Chartpatch",
  description: "Ten chart presentations with variants, each installable as editable source.",
};

export default function ChartsPage() {
  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Gallery</h1>
        <p className="max-w-2xl text-muted-foreground">
          Ten presentations over synthetic retail data. Each card is the registry block you install,
          rendering a validated dataset and ChartSpec.
        </p>
      </div>
      <Gallery />
    </main>
  );
}
