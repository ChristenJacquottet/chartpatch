"use client";

import { type ChartSpec, suggestCharts } from "@chartpatch/core";
import { useChartEditor } from "@chartpatch/react";
import * as React from "react";
import { ChartToolbar } from "@/components/chartpatch/chart-toolbar/chart-toolbar";
import {
  ChartView as BlockView,
  defaultBlock,
} from "@/components/chartpatch/chart-view/chart-view";
import { FieldMappingPanel } from "@/components/chartpatch/field-mapping/field-mapping";
import { CodeBlock } from "@/components/code-block";
import { CopyButton } from "@/components/copy-button";
import { DATASETS } from "@/lib/datasets";
import { EXAMPLES } from "@/lib/examples";
import { urlInstallCommand } from "@/lib/install";

type PreviewState = "ready" | "loading" | "empty" | "error" | "stale";

function initialSpec(datasetId: string): ChartSpec {
  const example = Object.values(EXAMPLES).find((e) => e.dataset.id === datasetId);
  if (example) return example.spec;
  const ds = DATASETS[datasetId]!;
  return suggestCharts(ds)[0]!.spec;
}

export function Studio() {
  const [datasetId, setDatasetId] = React.useState("retail-monthly-revenue-by-region");
  const dataset = DATASETS[datasetId]!;
  const [start, setStart] = React.useState(() => initialSpec(datasetId));
  const editor = useChartEditor(dataset, start);
  const [size, setSize] = React.useState<"sm" | "md" | "lg">("md");
  const [state, setState] = React.useState<PreviewState>("ready");
  const spec = editor.spec;
  const block = defaultBlock(spec);
  const shown =
    state === "empty"
      ? {
          ...dataset,
          rows: [],
          completeness: { status: "complete" as const, returnedRows: 0, totalRows: 0 },
        }
      : dataset;
  const json = JSON.stringify(spec, null, 2);
  const usage = `import { ${componentName(block)} } from "@/components/chartpatch/${block}/${block}";\n\n<${componentName(block)} dataset={dataset} spec={spec} />`;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)_minmax(0,340px)]">
      <aside className="flex min-w-0 flex-col gap-6" aria-label="Data and mapping">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Sample dataset</span>
          <select
            className="h-9 w-full min-w-0 rounded-md border bg-background px-2"
            value={datasetId}
            onChange={(e) => {
              setDatasetId(e.target.value);
              setStart(initialSpec(e.target.value));
            }}
          >
            {Object.values(DATASETS).map((d) => (
              <option key={d.id} value={d.id}>
                {d.source.resourceLabel ?? d.id}
              </option>
            ))}
          </select>
        </label>
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">Field mapping</h2>
          <FieldMappingPanel
            dataset={dataset}
            spec={spec}
            onApply={(next) => editor.apply({ op: "replaceSpec", value: next })}
          />
        </section>
      </aside>

      <section className="flex min-w-0 flex-col gap-4" aria-label="Preview">
        <ChartToolbar
          spec={spec}
          typeOptions={editor.typeOptions}
          onEdit={editor.apply}
          canUndo={editor.canUndo}
          onUndo={editor.undo}
          onReset={() => editor.reset(start)}
          issues={editor.issues}
        />
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">Size</span>
            <select
              className="h-8 rounded-md border bg-background px-2"
              value={size}
              onChange={(e) => setSize(e.target.value as typeof size)}
            >
              <option value="sm">sm (chat)</option>
              <option value="md">md (dashboard)</option>
              <option value="lg">lg (detail)</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">State</span>
            <select
              className="h-8 rounded-md border bg-background px-2"
              value={state}
              onChange={(e) => setState(e.target.value as PreviewState)}
            >
              <option value="ready">Ready</option>
              <option value="loading">Loading</option>
              <option value="empty">No rows</option>
              <option value="error">Failed</option>
              <option value="stale">Stale after failed refresh</option>
            </select>
          </label>
        </div>
        <BlockView
          key={`${datasetId}-${block}`}
          dataset={shown}
          spec={spec}
          size={size}
          {...(state === "loading" ? { status: "loading" as const } : {})}
          {...(state === "error"
            ? {
                status: "error" as const,
                error: { message: "The data source timed out.", retryable: true },
                onRetry: () => setState("ready"),
              }
            : {})}
          {...(state === "stale"
            ? {
                status: "error" as const,
                stale: true,
                error: { message: "The data source timed out." },
              }
            : {})}
        />
      </section>

      <aside className="flex min-w-0 flex-col gap-4" aria-label="Export">
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium">Install</h2>
            <CopyButton text={urlInstallCommand(block)} label="Copy install command" />
          </div>
          <CodeBlock className="overflow-x-auto rounded-md border bg-muted p-3 text-xs">
            <code>{urlInstallCommand(block)}</code>
          </CodeBlock>
          <CodeBlock className="overflow-x-auto rounded-md border bg-muted p-3 text-xs">
            <code>{usage}</code>
          </CodeBlock>
        </section>
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium">ChartSpec</h2>
            <CopyButton text={json} label="Copy ChartSpec" />
          </div>
          <CodeBlock
            className="max-h-[420px] overflow-auto rounded-md border bg-muted p-3 text-xs"
            data-testid="spec-json"
          >
            <code>{json}</code>
          </CodeBlock>
        </section>
      </aside>
    </div>
  );
}

function componentName(block: string) {
  return block
    .split("-")
    .map((p) => (p === "kpi" ? "Kpi" : p[0]!.toUpperCase() + p.slice(1)))
    .join("");
}
