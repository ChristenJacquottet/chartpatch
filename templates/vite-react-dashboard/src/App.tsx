import { Dashboard } from "@/components/dashboard";

export function App() {
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-10 sm:px-6">
      <header className="space-y-2">
        <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
          Chartpatch · Vite + React 19 + Tailwind v4
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Executive revenue dashboard</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--muted-foreground)]">
          Every dataset is validated at the boundary with <code>parseDataset</code>, rendered with{" "}
          <code>useChartModel</code> + <code>ChartRenderer</code>, and edited in place with{" "}
          <code>useChartEditor</code> and 10-step Undo without refetching rows.
        </p>
      </header>
      <Dashboard />
    </main>
  );
}
