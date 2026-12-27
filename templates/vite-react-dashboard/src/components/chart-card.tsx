import type { ChartDataset, ChartSpec, ChartType } from "@chartpatch/core";
import { useChartEditor, useChartModel } from "@chartpatch/react";
import { ChartRenderer } from "@chartpatch/react/renderer";
import { AlertTriangle, BarChart3, Layers, RotateCcw, Table2, Undo2 } from "lucide-react";
import { useState } from "react";

const SWITCHABLE_TYPES: readonly ChartType[] = ["bar", "line", "area", "donut", "table"];

const TYPE_LABELS: Record<ChartType, string> = {
  bar: "Bar",
  line: "Line",
  area: "Area",
  donut: "Donut",
  scatter: "Scatter",
  kpi: "KPI",
  table: "Table",
  combo: "Combo",
  funnel: "Funnel",
  waterfall: "Waterfall",
  heatmap: "Heatmap",
};

export interface ChartCardProps {
  dataset: ChartDataset;
  initialSpec: ChartSpec;
  height?: number;
  onPresentationEdit?: () => void;
}

export function ChartCard({
  dataset,
  initialSpec,
  height = 280,
  onPresentationEdit,
}: ChartCardProps) {
  const editor = useChartEditor(dataset, initialSpec);
  const model = useChartModel(dataset, editor.spec);
  const [showTable, setShowTable] = useState(false);

  const visibleTypeOptions = editor.typeOptions.filter((option) =>
    SWITCHABLE_TYPES.includes(option.type),
  );

  function handleTypeSwitch(spec: ChartSpec, type: ChartType) {
    if (type === editor.spec.type) {
      setShowTable(type === "table");
      return;
    }
    const result = editor.apply({ op: "replaceSpec", value: spec });
    if (result.ok) {
      setShowTable(type === "table");
      onPresentationEdit?.();
    }
  }

  function handleToggleStacking() {
    if (editor.spec.type !== "bar") return;
    const nextStacking = editor.spec.stacking === "normal" ? "none" : "normal";
    const result = editor.apply({
      op: "replaceSpec",
      value: { ...editor.spec, stacking: nextStacking },
    });
    if (result.ok) {
      setShowTable(false);
      onPresentationEdit?.();
    }
  }

  function handleUndo() {
    if (!editor.canUndo) return;
    editor.undo();
    setShowTable(false);
    onPresentationEdit?.();
  }

  function handleReset() {
    editor.reset(initialSpec);
    setShowTable(false);
    onPresentationEdit?.();
  }

  const canStack =
    editor.spec.type === "bar" &&
    (editor.spec.series !== undefined || editor.spec.measures.length > 1);
  const showingTable = showTable || model.type === "table";

  return (
    <section
      aria-label={model.title}
      className="flex min-w-0 flex-col gap-4 rounded-xl border bg-[var(--surface)] p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-base font-semibold">{model.title}</h2>
            <span className="rounded-md bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)]">
              Sample data
            </span>
          </div>
          {editor.spec.description && (
            <p className="text-xs text-[var(--muted-foreground)]">{editor.spec.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canStack && (
            <button
              type="button"
              onClick={handleToggleStacking}
              className="inline-flex items-center gap-1 rounded-md border bg-[var(--background)] px-2.5 py-1 text-xs font-medium transition hover:bg-[var(--surface-muted)]"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              {editor.spec.type === "bar" && editor.spec.stacking === "normal"
                ? "Grouped"
                : "Stacked"}
            </button>
          )}

          <button
            type="button"
            disabled={!editor.canUndo}
            onClick={handleUndo}
            title="Undo last presentation change (10-step history)"
            className="inline-flex items-center gap-1 rounded-md border bg-[var(--background)] px-2.5 py-1 text-xs font-medium transition hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            Undo
          </button>

          {editor.canUndo && (
            <button
              type="button"
              onClick={handleReset}
              title="Reset chart presentation to initial spec"
              className="inline-flex items-center gap-1 rounded-md border bg-[var(--background)] px-2 py-1 text-xs font-medium text-[var(--muted-foreground)] transition hover:bg-[var(--surface-muted)]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>
          )}

          <button
            type="button"
            aria-pressed={showingTable}
            onClick={() => setShowTable((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-md border bg-[var(--background)] px-2.5 py-1 text-xs font-medium transition hover:bg-[var(--surface-muted)]"
          >
            {showingTable ? (
              <>
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                Show chart
              </>
            ) : (
              <>
                <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                Show table
              </>
            )}
          </button>
        </div>
      </header>

      <fieldset className="flex flex-wrap items-center gap-1.5 border-0 p-0">
        <legend className="sr-only">Chart type options for {model.title}</legend>
        {visibleTypeOptions.map((option) => {
          const active = editor.spec.type === option.type;
          const disabled = option.spec === null;
          return (
            <button
              key={option.type}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              title={disabled ? option.reason : `Switch to ${TYPE_LABELS[option.type]}`}
              onClick={() => option.spec && handleTypeSwitch(option.spec, option.type)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                active
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                  : disabled
                    ? "cursor-not-allowed bg-[var(--surface-muted)]/60 text-[var(--muted-foreground)] opacity-50"
                    : "bg-[var(--background)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              {TYPE_LABELS[option.type]}
            </button>
          );
        })}
      </fieldset>

      {editor.issues.length > 0 && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-2 text-xs text-[var(--destructive)]"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{editor.issues[0]?.message}</span>
        </p>
      )}

      <div className="min-w-0 rounded-lg border bg-[var(--background)] p-4">
        {showingTable ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm tabular-nums">
              <caption className="sr-only">Exact values for {model.title}</caption>
              <thead className="bg-[var(--surface-muted)]">
                <tr>
                  {model.table.columns.map((column) => (
                    <th
                      key={column.id}
                      scope="col"
                      className={`border-b px-3 py-2 font-semibold ${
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
                        className={`px-3 py-2 ${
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
        ) : (
          <ChartRenderer dataset={dataset} spec={editor.spec} height={height} />
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted-foreground)]">
        <span>
          {model.table.rows.length} rows · {dataset.completeness.status} result
        </span>
        <span className="font-mono text-[11px]">{editor.spec.type}</span>
      </footer>
    </section>
  );
}
