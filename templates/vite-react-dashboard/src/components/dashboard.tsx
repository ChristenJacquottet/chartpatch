import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { useChartModel } from "@chartpatch/react";
import { ChartRenderer } from "@chartpatch/react/renderer";
import { Database, ShieldCheck, Sparkles, Table2, Terminal } from "lucide-react";
import { useState } from "react";
import { ChartCard } from "@/components/chart-card";
import {
  accountAverageOrderBarSpec,
  accountAverageOrderDataset,
  DASHBOARD_CHARTS,
  DASHBOARD_KPIS,
} from "@/data/fixtures";

export function Dashboard() {
  const [presentationEdits, setPresentationEdits] = useState(0);
  const queriesRunOnEdits = 0;

  return (
    <div className="space-y-6">
      <section
        aria-label="Dashboard status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-[var(--surface)] px-4 py-3 text-sm"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--surface-muted)] px-2.5 py-1 font-medium">
            <ShieldCheck className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            Zero-backend fixture mode · synthetic data
          </span>
          <span className="text-[var(--muted-foreground)]">
            Every dataset validated via <code>parseDataset</code>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
          <output
            aria-label="Queries run on presentation edits"
            className="inline-flex items-center gap-1.5 rounded-full border bg-[var(--background)] px-3 py-1 tabular-nums"
          >
            <Database className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            Queries run on presentation edits: <strong>{queriesRunOnEdits}</strong>
          </output>
          <output
            aria-label="Local presentation edits"
            className="inline-flex items-center gap-1.5 rounded-full border bg-[var(--background)] px-3 py-1 tabular-nums"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            Local presentation edits: <strong>{presentationEdits}</strong>
          </output>
        </div>
      </section>

      <section aria-label="Key metrics" className="grid gap-4 md:grid-cols-3">
        {DASHBOARD_KPIS.map((panel) => (
          <KpiCard key={panel.id} dataset={panel.dataset} spec={panel.spec} />
        ))}
      </section>

      <section aria-label="Executive charts" className="grid gap-6 lg:grid-cols-2">
        {DASHBOARD_CHARTS.map((panel) => (
          <ChartCard
            key={panel.id}
            dataset={panel.dataset}
            initialSpec={panel.spec}
            onPresentationEdit={() => setPresentationEdits((count) => count + 1)}
          />
        ))}
      </section>

      <section aria-label="Semantic guard example">
        <ChartCard
          dataset={accountAverageOrderDataset}
          initialSpec={accountAverageOrderBarSpec}
          height={240}
          onPresentationEdit={() => setPresentationEdits((count) => count + 1)}
        />
      </section>

      <aside className="rounded-xl border bg-[var(--surface)] p-5 text-sm">
        <div className="flex items-start gap-3">
          <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <div className="min-w-0 space-y-2">
            <h2 className="font-semibold">Add copy-and-own Chartpatch shadcn blocks</h2>
            <p className="text-[var(--muted-foreground)]">
              <code>components.json</code> is pre-wired with the <code>@chartpatch</code> registry
              namespace pointing to <code>https://chartpatch.dev/r/&#123;name&#125;.json</code>.
              Copy full block source into your project whenever you want custom card chrome,
              tooltips, or themes:
            </p>
            <pre className="overflow-x-auto rounded-lg bg-[var(--surface-muted)] px-3 py-2 font-mono text-xs">
              npx shadcn@4.23.0 add @chartpatch/bar-basic
            </pre>
          </div>
        </div>
      </aside>
    </div>
  );
}

function KpiCard({ dataset, spec }: { dataset: ChartDataset; spec: ChartSpec }) {
  const model = useChartModel(dataset, spec);
  const [showTable, setShowTable] = useState(false);

  return (
    <article
      aria-label={model.title}
      className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border bg-[var(--surface)] p-5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-xs font-medium text-[var(--muted-foreground)]">{model.title}</p>
          <p className="text-3xl font-bold tracking-tight tabular-nums">{model.kpi?.text ?? "—"}</p>
        </div>
        <button
          type="button"
          aria-pressed={showTable}
          onClick={() => setShowTable((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-md border bg-[var(--background)] px-2 py-1 text-xs font-medium transition hover:bg-[var(--surface-muted)]"
        >
          <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
          {showTable ? "Summary" : "Table"}
        </button>
      </div>

      {showTable ? (
        <div className="max-h-40 overflow-auto rounded-lg border bg-[var(--background)]">
          <table className="w-full border-collapse text-xs tabular-nums">
            <caption className="sr-only">Exact values for {model.title}</caption>
            <thead className="bg-[var(--surface-muted)]">
              <tr>
                {model.table.columns.map((column) => (
                  <th
                    key={column.id}
                    scope="col"
                    className={`border-b px-2.5 py-1.5 font-semibold ${
                      column.align === "right" ? "text-right" : "text-left"
                    }`}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {model.table.rows.map((row) => (
                <tr key={row.key} className="border-b last:border-b-0">
                  {row.cells.map((cell, index) => (
                    <td
                      key={model.table.columns[index]?.id ?? index}
                      className={`px-2.5 py-1.5 ${
                        model.table.columns[index]?.align === "right" ? "text-right" : "text-left"
                      }`}
                    >
                      {cell.text}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : model.kpi?.trend ? (
        <div className="space-y-1">
          <p className="text-xs text-[var(--muted-foreground)]">{model.kpi.qualifier}</p>
          <div className="rounded-md border bg-[var(--background)] px-2 py-1">
            <ChartRenderer
              dataset={dataset}
              spec={{
                schemaVersion: "1",
                id: `${spec.id}-sparkline`,
                datasetId: dataset.id,
                title: model.title,
                type: "area",
                x: "month",
                measures: ["revenue"],
                presentation: { variant: "gradient", legend: "hide", showGrid: false },
              }}
              height={120}
            />
          </div>
        </div>
      ) : (
        <p className="text-xs text-[var(--muted-foreground)]">
          {spec.description ?? "Synthetic fixture snapshot."}
        </p>
      )}
    </article>
  );
}
