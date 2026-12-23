"use client";

import type { ChartToolResult } from "@chartpatch/agent";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { useChartEditor } from "@chartpatch/react";
import { SlidersHorizontal } from "lucide-react";
import * as React from "react";
import type { ChartCardSize } from "@/components/chartpatch/chart-card/chart-card";
import { ChartErrorState, ChartSkeleton } from "@/components/chartpatch/chart-card/chart-states";
import { ChartToolbar } from "@/components/chartpatch/chart-toolbar/chart-toolbar";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import { FieldMappingPanel } from "@/components/chartpatch/field-mapping/field-mapping";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface AnswerCardProps {
  /** A validated ChartToolResult, or undefined while the answer's data is still loading. */
  result?: ChartToolResult;
  /** Short narrative answer. Rendered as plain text, never as HTML. */
  narrative?: string;
  /** Status label shown while loading, for example "Loading chart data". */
  pendingLabel?: string;
  size?: ChartCardSize;
  /** Show the spec for developers. Keep it off for end users. */
  developer?: boolean;
  onRetry?: () => void;
  className?: string;
}

/**
 * An answer with its chart: narrative, chart/table switch, safe presentation controls with
 * Undo, source, and retrieval time. Presentation edits reuse the same rows; data changes are a
 * new governed question.
 */
export function AnswerCard({
  result,
  narrative,
  pendingLabel = "Loading chart data",
  size = "md",
  developer = false,
  onRetry,
  className,
}: AnswerCardProps) {
  return (
    <article className={cn("flex flex-col gap-3", className)} aria-label="Answer">
      {narrative ? <p className="whitespace-pre-wrap text-sm leading-6">{narrative}</p> : null}
      {!result ? (
        <div className="flex flex-col gap-2 rounded-xl border p-4">
          <p role="status" className="text-xs text-muted-foreground">
            {pendingLabel}…
          </p>
          <div className="h-44">
            <ChartSkeleton shape="bar" />
          </div>
        </div>
      ) : result.status === "error" ? (
        <div className="rounded-xl border p-4">
          <ChartErrorState
            title="No chart for this answer"
            message={result.error.message}
            onRetry={result.error.retryable ? onRetry : undefined}
          />
        </div>
      ) : result.status === "needs-mapping" ? (
        <MappingAnswer dataset={result.dataset} initial={result.suggestions[0]?.spec} size={size} />
      ) : (
        <CompleteAnswer
          dataset={result.dataset}
          initial={result.spec}
          size={size}
          developer={developer}
        />
      )}
    </article>
  );
}

function CompleteAnswer({
  dataset,
  initial,
  size,
  developer,
}: {
  dataset: ChartDataset;
  initial: ChartSpec;
  size: ChartCardSize;
  developer: boolean;
}) {
  const editor = useChartEditor(dataset, initial);
  const [editing, setEditing] = React.useState(false);
  return (
    <div className="flex flex-col gap-2">
      <ChartView
        dataset={dataset}
        spec={editor.spec}
        size={size}
        actions={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Customize chart"
            aria-expanded={editing}
            onClick={() => setEditing((v) => !v)}
          >
            <SlidersHorizontal aria-hidden="true" />
          </Button>
        }
      />
      {editing ? (
        <ChartToolbar
          spec={editor.spec}
          typeOptions={editor.typeOptions}
          onEdit={editor.apply}
          canUndo={editor.canUndo}
          onUndo={editor.undo}
          issues={editor.issues}
          className="rounded-lg border p-3"
        />
      ) : null}
      {developer ? (
        <details className="rounded-lg border p-3 text-xs">
          <summary className="cursor-pointer font-medium">ChartSpec (developer)</summary>
          <pre className="mt-2 overflow-x-auto">
            <code>{JSON.stringify(editor.spec, null, 2)}</code>
          </pre>
        </details>
      ) : null}
    </div>
  );
}

function MappingAnswer({
  dataset,
  initial,
  size,
}: {
  dataset: ChartDataset;
  initial?: ChartSpec;
  size: ChartCardSize;
}) {
  const fallback: ChartSpec = {
    schemaVersion: "1",
    id: `${dataset.id}-table`,
    datasetId: dataset.id,
    title: dataset.source.resourceLabel ?? "Result",
    type: "table",
    columns: dataset.fields.map((f) => f.id),
  };
  const [spec, setSpec] = React.useState<ChartSpec>(initial ?? fallback);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        The fields in this result are ambiguous, so it is shown as a table. Choose a mapping to
        chart it.
      </p>
      <ChartView dataset={dataset} spec={spec} size={size} />
      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">Map fields</summary>
        <FieldMappingPanel
          dataset={dataset}
          spec={spec.type === "table" ? { ...fallback, type: "table" } : spec}
          onApply={setSpec}
          className="mt-3"
        />
      </details>
    </div>
  );
}
