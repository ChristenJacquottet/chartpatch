import type { Metadata } from "next";
import { Studio } from "./studio";

export const metadata: Metadata = {
  title: "Studio · Chartpatch",
  description:
    "Map fields, switch chart types and variants, and export a validated ChartSpec or an install command.",
};

export default function PlaygroundPage() {
  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Studio</h1>
        <p className="max-w-2xl text-muted-foreground">
          Edit a validated configuration over sample data. Nothing here runs code; every change is a
          ChartSpec that is validated before it renders.
        </p>
      </div>
      <Studio />
    </main>
  );
}
