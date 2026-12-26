"use client";

import type { ChartDataset, ChartSpec, Variant } from "@chartpatch/core";
import * as React from "react";
import type { ChartCardSize } from "@/components/chartpatch/chart-card/chart-card";
import { ChartView as BlockView } from "@/components/chartpatch/chart-view/chart-view";
import { type BlockName, EXAMPLES } from "@/lib/examples";

const STATES = ["ready", "loading", "empty", "error", "stale", "partial"] as const;

/** Live preview with variant, size, and state switches (SPEC.md §16.1, §16.3). */
export function ChartDetail({ name }: { name: BlockName }) {
  const ex = EXAMPLES[name];
  const [variant, setVariant] = React.useState<Variant>("default");
  const [size, setSize] = React.useState<ChartCardSize>("md");
  const [state, setState] = React.useState<(typeof STATES)[number]>("ready");
  const spec = { ...ex.spec, presentation: { ...ex.spec.presentation, variant } } as ChartSpec;
  const dataset: ChartDataset =
    state === "empty"
      ? {
          ...ex.dataset,
          rows: [],
          completeness: { status: "complete", returnedRows: 0, totalRows: 0 },
        }
      : state === "partial"
        ? {
            ...ex.dataset,
            completeness: {
              status: "partial",
              returnedRows: ex.dataset.rows.length,
              reason: "limit",
            },
          }
        : ex.dataset;
  return (
    <section className="flex flex-col gap-4" aria-label="Preview">
      <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
        <Switch label="Variant" options={ex.variants} value={variant} onChange={setVariant} />
        <Switch
          label="Size"
          options={["sm", "md", "lg"] as const}
          value={size}
          onChange={setSize}
        />
        <Switch label="State" options={STATES} value={state} onChange={setState} />
      </div>
      <BlockView
        block={name}
        dataset={dataset}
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
  );
}

function Switch<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="m-0 flex flex-wrap items-center gap-1 border-0 p-0">
      <legend className="mr-2 float-left text-muted-foreground">{label}</legend>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={o === value}
          onClick={() => onChange(o)}
          className="rounded-lg border bg-card px-2.5 py-1 hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
        >
          {o}
        </button>
      ))}
    </fieldset>
  );
}
