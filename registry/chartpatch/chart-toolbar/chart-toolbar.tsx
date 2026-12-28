"use client";

import { type ChartSpec, type Issue, PALETTES, SUPPORTED_VARIANTS } from "@chartpatch/core";
import type { TypeOption } from "@chartpatch/react";
import { RotateCcw, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const TYPE_LABELS: Record<ChartSpec["type"], string> = {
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

export interface ChartTypePickerProps {
  value: ChartSpec["type"];
  options: TypeOption[];
  onChange: (spec: ChartSpec) => void;
  className?: string;
}

/** Explicit type switch. Incompatible types stay visible, disabled, with the reason. */
export function ChartTypePicker({ value, options, onChange, className }: ChartTypePickerProps) {
  return (
    <fieldset className={cn("m-0 flex flex-wrap gap-1 border-0 p-0", className)}>
      <legend className="sr-only">Chart type</legend>
      {options.map((o) => (
        <Button
          key={o.type}
          type="button"
          size="sm"
          variant={o.type === value ? "secondary" : "ghost"}
          aria-pressed={o.type === value}
          disabled={!o.spec}
          title={o.spec ? undefined : o.reason}
          aria-describedby={o.spec ? undefined : `type-reason-${o.type}`}
          onClick={() => o.spec && onChange(o.spec)}
        >
          {TYPE_LABELS[o.type] ?? o.type}
          {o.spec ? null : (
            <span id={`type-reason-${o.type}`} className="sr-only">
              Unavailable: {o.reason}
            </span>
          )}
        </Button>
      ))}
    </fieldset>
  );
}

export interface ChartToolbarProps {
  spec: ChartSpec;
  typeOptions: TypeOption[];
  /** Applies a ChartEdit; the editor validates the complete spec before committing. */
  onEdit: (edit: unknown) => void;
  canUndo: boolean;
  onUndo: () => void;
  onReset?: () => void;
  issues?: Issue[];
  className?: string;
}

/**
 * Safe presentation controls: type, palette, variant, Undo, reset. None of them requests data;
 * changing filters, aggregation, or date ranges is a governed query, not a toolbar edit.
 */
export function ChartToolbar({
  spec,
  typeOptions,
  onEdit,
  canUndo,
  onUndo,
  onReset,
  issues = [],
  className,
}: ChartToolbarProps) {
  const variants = SUPPORTED_VARIANTS[spec.type];
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ChartTypePicker
          value={spec.type}
          options={typeOptions}
          onChange={(next) => onEdit({ op: "replaceSpec", value: next })}
        />
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Palette</span>
          <select
            className="h-8 rounded-md border bg-background px-2 text-sm"
            value={spec.presentation?.palette ?? "default"}
            onChange={(e) => onEdit({ op: "setPalette", value: e.target.value })}
          >
            {PALETTES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Variant</span>
          <select
            className="h-8 rounded-md border bg-background px-2 text-sm"
            value={spec.presentation?.variant ?? "default"}
            onChange={(e) => onEdit({ op: "setVariant", value: e.target.value })}
            disabled={variants.length < 2}
          >
            {variants.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-1">
          <Button type="button" size="sm" variant="outline" onClick={onUndo} disabled={!canUndo}>
            <Undo2 aria-hidden="true" />
            Undo
          </Button>
          {onReset ? (
            <Button type="button" size="sm" variant="ghost" onClick={onReset}>
              <RotateCcw aria-hidden="true" />
              Reset
            </Button>
          ) : null}
        </div>
      </div>
      {issues.length > 0 ? (
        <p role="alert" className="text-sm text-destructive">
          {issues[0]?.message} The previous chart is unchanged.
        </p>
      ) : null}
    </div>
  );
}
