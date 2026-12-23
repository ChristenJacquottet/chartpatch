"use client";

import {
  type ChartDataset,
  type ChartSpec,
  canBeDimension,
  canBeMeasure,
  type Field,
  validateChart,
} from "@chartpatch/core";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type MappableType = "bar" | "line" | "area" | "donut" | "scatter";
const TYPES: MappableType[] = ["bar", "line", "area", "donut", "scatter"];

interface Draft {
  type: MappableType;
  dimension: string;
  measure: string;
  series: string;
}

export interface FieldMappingPanelProps {
  dataset: ChartDataset;
  /** Current spec; its assignments stay visible and are never remapped silently. */
  spec: ChartSpec;
  onApply: (spec: ChartSpec) => void;
  className?: string;
}

/**
 * Explicit field mapping. Choose a type and assign fields; incompatible fields are disabled
 * with the reason, and the complete spec is validated before it can be applied.
 */
export function FieldMappingPanel({ dataset, spec, onApply, className }: FieldMappingPanelProps) {
  const [draft, setDraft] = React.useState<Draft>(() => fromSpec(spec, dataset));
  React.useEffect(() => setDraft(fromSpec(spec, dataset)), [spec, dataset]);
  const candidate = toSpec(draft, spec, dataset);
  const result = candidate ? validateChart(dataset, candidate) : null;
  const dimensionLabel =
    draft.type === "scatter"
      ? "X measure"
      : draft.type === "line" || draft.type === "area"
        ? "X (date)"
        : "Category";
  const measureLabel =
    draft.type === "scatter" ? "Y measure" : draft.type === "donut" ? "Value" : "Measure";

  return (
    <form
      aria-label="Field mapping"
      className={cn("flex flex-col gap-3 text-sm", className)}
      onSubmit={(e) => {
        e.preventDefault();
        if (candidate && result?.ok) onApply(result.value);
      }}
    >
      <FieldSelect
        label="Chart type"
        value={draft.type}
        onChange={(v) => setDraft({ ...draft, type: v as MappableType })}
      >
        {TYPES.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </FieldSelect>
      <FieldSelect
        label={dimensionLabel}
        value={draft.dimension}
        onChange={(v) => setDraft({ ...draft, dimension: v })}
      >
        {dataset.fields.map((f) => {
          const why = dimensionProblem(f, draft.type);
          return (
            <option key={f.id} value={f.id} disabled={!!why}>
              {f.label}
              {why ? ` — ${why}` : ""}
            </option>
          );
        })}
      </FieldSelect>
      <FieldSelect
        label={measureLabel}
        value={draft.measure}
        onChange={(v) => setDraft({ ...draft, measure: v })}
      >
        {dataset.fields.map((f) => (
          <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
            {f.label}
            {canBeMeasure(f) ? "" : " — not a measure"}
          </option>
        ))}
      </FieldSelect>
      {draft.type === "bar" || draft.type === "line" || draft.type === "area" ? (
        <FieldSelect
          label="Series (optional)"
          value={draft.series}
          onChange={(v) => setDraft({ ...draft, series: v })}
        >
          <option value="">None</option>
          {dataset.fields.map((f) => (
            <option
              key={f.id}
              value={f.id}
              disabled={!canBeDimension(f) || f.id === draft.dimension}
            >
              {f.label}
            </option>
          ))}
        </FieldSelect>
      ) : null}
      <div aria-live="polite" className="min-h-5">
        {result && !result.ok ? (
          <p className="text-destructive">{result.issues[0]?.message}</p>
        ) : null}
        {result?.ok && result.warnings.length > 0 ? (
          <p className="text-muted-foreground">{result.warnings[0]?.message}</p>
        ) : null}
      </div>
      <Button type="submit" size="sm" disabled={!result?.ok} className="self-start">
        Apply mapping
      </Button>
    </form>
  );
}

function FieldSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-muted-foreground">{label}</span>
      <select
        className="h-8 w-full min-w-0 rounded-md border bg-background px-2"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
    </label>
  );
}

function dimensionProblem(f: Field, type: MappableType): string | null {
  if (type === "scatter") return canBeMeasure(f) ? null : "not a measure";
  if (!canBeDimension(f)) return "a measure";
  if ((type === "line" || type === "area") && f.type !== "date" && f.type !== "datetime")
    return "not a date";
  return null;
}

function fromSpec(spec: ChartSpec, dataset: ChartDataset): Draft {
  const firstMeasure = dataset.fields.find(canBeMeasure)?.id ?? "";
  const firstDim = dataset.fields.find(canBeDimension)?.id ?? "";
  switch (spec.type) {
    case "bar":
      return {
        type: "bar",
        dimension: spec.category,
        measure: spec.measures[0] ?? firstMeasure,
        series: spec.series ?? "",
      };
    case "line":
    case "area":
      return {
        type: spec.type,
        dimension: spec.x,
        measure: spec.measures[0] ?? firstMeasure,
        series: spec.series ?? "",
      };
    case "donut":
      return { type: "donut", dimension: spec.category, measure: spec.value, series: "" };
    case "scatter":
      return { type: "scatter", dimension: spec.x, measure: spec.y, series: "" };
    default:
      return { type: "bar", dimension: firstDim, measure: firstMeasure, series: "" };
  }
}

function toSpec(d: Draft, current: ChartSpec, dataset: ChartDataset): ChartSpec | null {
  if (!d.dimension || !d.measure) return null;
  const base = {
    schemaVersion: "1" as const,
    id: current.id,
    datasetId: dataset.id,
    title: current.title,
    ...(current.description ? { description: current.description } : {}),
  };
  switch (d.type) {
    case "bar":
      return {
        ...base,
        type: "bar",
        category: d.dimension,
        measures: [d.measure],
        ...(d.series ? { series: d.series } : {}),
        orientation: "vertical",
        stacking: "none",
      };
    case "line":
    case "area":
      return {
        ...base,
        type: d.type,
        x: d.dimension,
        measures: [d.measure],
        ...(d.series ? { series: d.series } : {}),
      };
    case "donut":
      return { ...base, type: "donut", category: d.dimension, value: d.measure };
    case "scatter":
      return { ...base, type: "scatter", x: d.dimension, y: d.measure };
  }
}
