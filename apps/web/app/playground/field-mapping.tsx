"use client";

import {
  type ChartDataset,
  type ChartSpec,
  canBeDimension,
  canBeMeasure,
  type Field,
  isTemporal,
  validateChart,
} from "@chartpatch/core";
import * as React from "react";

function fieldUnitKey(field: Field): string {
  return `${field.unit ?? "none"}:${field.currency ?? ""}:${field.percentScale ?? ""}`;
}

export interface StudioFieldMappingProps {
  dataset: ChartDataset;
  spec: ChartSpec;
  onApply: (next: ChartSpec) => void;
}

/**
 * Instant field mapping for Studio.
 * Unlike the standalone FieldMappingPanel, chart type is chosen once in the unified picker above
 * the plot, and every field selection validates and applies immediately (with Undo).
 */
export function StudioFieldMapping({ dataset, spec, onApply }: StudioFieldMappingProps) {
  const [error, setError] = React.useState<string | null>(null);
  const [warning, setWarning] = React.useState<string | null>(null);

  React.useEffect(() => {
    setError(null);
    setWarning(null);
  }, [spec, dataset]);

  const tryApply = (candidate: ChartSpec) => {
    const result = validateChart(dataset, candidate);
    if (!result.ok) {
      setError(result.issues[0]?.message ?? "This mapping is not valid for the dataset.");
      setWarning(null);
      return;
    }
    setError(null);
    setWarning(result.warnings[0]?.message ?? null);
    onApply(result.value);
  };

  const fields = dataset.fields;
  const fieldById = new Map(fields.map((f) => [f.id, f]));

  if (spec.type === "table") {
    return (
      <p className="text-xs text-muted-foreground">
        Showing all {spec.columns.length} columns verbatim with unrounded values.
      </p>
    );
  }

  const renderSelects = () => {
    switch (spec.type) {
      case "bar":
        return (
          <>
            <FieldSelect
              label="Category"
              value={spec.category}
              onChange={(category) => tryApply({ ...spec, category })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeDimension(f)}>
                  {f.label}
                  {canBeDimension(f) ? "" : " — a measure"}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Measure"
              value={spec.measures[0] ?? ""}
              onChange={(measure) => tryApply({ ...spec, measures: [measure] })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
                  {f.label}
                  {canBeMeasure(f) ? "" : " — not a measure"}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Series (optional)"
              value={spec.series ?? ""}
              onChange={(series) => {
                const next = { ...spec };
                if (series) next.series = series;
                else delete next.series;
                tryApply(next);
              }}
            >
              <option value="">None</option>
              {fields.map((f) => (
                <option
                  key={f.id}
                  value={f.id}
                  disabled={!canBeDimension(f) || f.id === spec.category}
                >
                  {f.label}
                </option>
              ))}
            </FieldSelect>
          </>
        );

      case "line":
      case "area":
        return (
          <>
            <FieldSelect label="X (date)" value={spec.x} onChange={(x) => tryApply({ ...spec, x })}>
              {fields.map((f) => {
                const disabled = !canBeDimension(f) || !isTemporal(f);
                return (
                  <option key={f.id} value={f.id} disabled={disabled}>
                    {f.label}
                    {disabled ? " — not a date" : ""}
                  </option>
                );
              })}
            </FieldSelect>
            <FieldSelect
              label="Measure"
              value={spec.measures[0] ?? ""}
              onChange={(measure) => tryApply({ ...spec, measures: [measure] })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
                  {f.label}
                  {canBeMeasure(f) ? "" : " — not a measure"}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Series (optional)"
              value={spec.series ?? ""}
              onChange={(series) => {
                const next = { ...spec };
                if (series) next.series = series;
                else delete next.series;
                tryApply(next);
              }}
            >
              <option value="">None</option>
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeDimension(f) || f.id === spec.x}>
                  {f.label}
                </option>
              ))}
            </FieldSelect>
          </>
        );

      case "donut":
        return (
          <>
            <FieldSelect
              label="Category"
              value={spec.category}
              onChange={(category) => tryApply({ ...spec, category })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeDimension(f)}>
                  {f.label}
                  {canBeDimension(f) ? "" : " — a measure"}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Value"
              value={spec.value}
              onChange={(value) => tryApply({ ...spec, value })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
                  {f.label}
                  {canBeMeasure(f) ? "" : " — not a measure"}
                </option>
              ))}
            </FieldSelect>
          </>
        );

      case "scatter":
        return (
          <>
            <FieldSelect
              label="X measure"
              value={spec.x}
              onChange={(x) => tryApply({ ...spec, x })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
                  {f.label}
                  {canBeMeasure(f) ? "" : " — not a measure"}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Y measure"
              value={spec.y}
              onChange={(y) => tryApply({ ...spec, y })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
                  {f.label}
                  {canBeMeasure(f) ? "" : " — not a measure"}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Color (optional)"
              value={spec.color ?? ""}
              onChange={(color) => {
                const next = { ...spec };
                if (color) next.color = color;
                else delete next.color;
                tryApply(next);
              }}
            >
              <option value="">None</option>
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeDimension(f)}>
                  {f.label}
                </option>
              ))}
            </FieldSelect>
          </>
        );

      case "combo": {
        const updateCombo = (barId: string, lineId: string, category: string) => {
          const barField = fieldById.get(barId);
          const lineField = fieldById.get(lineId);
          const differentUnits =
            barField && lineField && fieldUnitKey(barField) !== fieldUnitKey(lineField);
          const next: ChartSpec = {
            ...spec,
            category,
            barMeasures: [barId],
            lineMeasures: [lineId],
            ...(differentUnits
              ? {
                  dualAxis: true,
                  barAxisLabel: barField.label,
                  lineAxisLabel: lineField.label,
                }
              : {
                  dualAxis: undefined,
                  barAxisLabel: undefined,
                  lineAxisLabel: undefined,
                }),
          };
          tryApply(next);
        };
        const barMeasure = spec.barMeasures[0] ?? "";
        const lineMeasure = spec.lineMeasures[0] ?? "";
        return (
          <>
            <FieldSelect
              label="Category"
              value={spec.category}
              onChange={(category) => updateCombo(barMeasure, lineMeasure, category)}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeDimension(f)}>
                  {f.label}
                  {canBeDimension(f) ? "" : " — a measure"}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Bar measure"
              value={barMeasure}
              onChange={(nextBar) => updateCombo(nextBar, lineMeasure, spec.category)}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
                  {f.label}
                  {canBeMeasure(f) ? "" : " — not a measure"}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Line measure"
              value={lineMeasure}
              onChange={(nextLine) => updateCombo(barMeasure, nextLine, spec.category)}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
                  {f.label}
                  {canBeMeasure(f) ? "" : " — not a measure"}
                </option>
              ))}
            </FieldSelect>
          </>
        );
      }

      case "funnel":
        return (
          <>
            <FieldSelect
              label="Stage"
              value={spec.stage}
              onChange={(stage) => tryApply({ ...spec, stage })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeDimension(f)}>
                  {f.label}
                  {canBeDimension(f) ? "" : " — a measure"}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Value"
              value={spec.value}
              onChange={(value) => tryApply({ ...spec, value })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
                  {f.label}
                  {canBeMeasure(f) ? "" : " — not a measure"}
                </option>
              ))}
            </FieldSelect>
          </>
        );

      case "waterfall":
        return (
          <>
            <FieldSelect
              label="Category"
              value={spec.category}
              onChange={(category) => tryApply({ ...spec, category })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeDimension(f)}>
                  {f.label}
                  {canBeDimension(f) ? "" : " — a measure"}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Value"
              value={spec.value}
              onChange={(value) => tryApply({ ...spec, value })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
                  {f.label}
                  {canBeMeasure(f) ? "" : " — not a measure"}
                </option>
              ))}
            </FieldSelect>
          </>
        );

      case "heatmap":
        return (
          <>
            <FieldSelect
              label="X dimension"
              value={spec.x}
              onChange={(x) => tryApply({ ...spec, x })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeDimension(f) || f.id === spec.y}>
                  {f.label}
                  {dimensionSuffix(f, spec.y)}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Y dimension"
              value={spec.y}
              onChange={(y) => tryApply({ ...spec, y })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeDimension(f) || f.id === spec.x}>
                  {f.label}
                  {dimensionSuffix(f, spec.x)}
                </option>
              ))}
            </FieldSelect>
            <FieldSelect
              label="Value"
              value={spec.value}
              onChange={(value) => tryApply({ ...spec, value })}
            >
              {fields.map((f) => (
                <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
                  {f.label}
                  {canBeMeasure(f) ? "" : " — not a measure"}
                </option>
              ))}
            </FieldSelect>
          </>
        );

      case "kpi":
        return (
          <FieldSelect
            label="Value"
            value={spec.value}
            onChange={(value) => tryApply({ ...spec, value })}
          >
            {fields.map((f) => (
              <option key={f.id} value={f.id} disabled={!canBeMeasure(f)}>
                {f.label}
                {canBeMeasure(f) ? "" : " — not a measure"}
              </option>
            ))}
          </FieldSelect>
        );
    }
  };

  return (
    <div className="flex flex-col gap-2.5 text-sm">
      {renderSelects()}
      <div aria-live="polite" className="empty:hidden">
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
        {!error && warning ? <p className="text-xs text-muted-foreground">{warning}</p> : null}
      </div>
    </div>
  );
}

function dimensionSuffix(f: Field, otherId: string): string {
  if (!canBeDimension(f)) return " — a measure";
  if (f.id === otherId) return " — already assigned";
  return "";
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
      <span className="text-xs text-muted-foreground">{label}</span>
      <select
        className="h-8 w-full min-w-0 rounded-md border bg-background px-2 text-xs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
    </label>
  );
}
