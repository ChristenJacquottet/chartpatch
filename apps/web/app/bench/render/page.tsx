import { RenderBench } from "./bench";

/** Render and cleanup benchmark harness (SPEC.md §18). Fixture data only. */
export default function RenderBenchPage() {
  return (
    <main className="mx-auto max-w-3xl p-4">
      <RenderBench />
    </main>
  );
}
