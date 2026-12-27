"use client";

import {
  type ChartDataset,
  type ChartSpec,
  type DataWarning,
  type Field,
  type Issue,
  type Palette,
  suggestCharts,
  type Variant,
  validateChart,
} from "@chartpatch/core";
import { useChartEditor } from "@chartpatch/react";
import { Check, Link2, ShieldAlert, ShieldCheck, Upload } from "lucide-react";
import * as React from "react";
import { ChartToolbar } from "@/components/chartpatch/chart-toolbar/chart-toolbar";
import {
  ChartView as BlockView,
  defaultBlock,
} from "@/components/chartpatch/chart-view/chart-view";
import { FieldMappingPanel } from "@/components/chartpatch/field-mapping/field-mapping";
import { CodeBlock } from "@/components/code-block";
import { CopyButton } from "@/components/copy-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cue } from "@/lib/brand/cue";
import { DATASETS } from "@/lib/datasets";
import { EXAMPLES } from "@/lib/examples";
import {
  auditDatasetChartTypes,
  buildPastedDataset,
  type DeclaredAggregation,
  type DeclaredCompleteness,
  type DeclaredCurrency,
  type DeclaredRole,
  type DeclaredUnit,
  type FieldSemanticOverride,
  MAX_TABULAR_BYTES,
  PASTE_PRESETS,
  type ParsedTabular,
  type PastedDatasetOverrides,
  parseTabular,
  type ValidatorAuditEntry,
} from "@/lib/parse-tabular";
import {
  buildCliInstallCommand,
  buildSharedSchemaDataset,
  componentNameFromBlock,
  decodeShareHash,
  encodeShareState,
  generateReactComponentCode,
  MAX_PASTED_ROWS_BYTES,
  type StudioSize,
} from "./share";

type PreviewState = "ready" | "loading" | "empty" | "error" | "stale";
type StudioMode = "sample" | "paste";

const AUDIT_TYPE_LABELS: Record<ValidatorAuditEntry["type"], string> = {
  bar: "Bar",
  line: "Line",
  area: "Area",
  donut: "Donut",
  scatter: "Scatter",
  kpi: "KPI",
  combo: "Combo",
  funnel: "Funnel",
  waterfall: "Waterfall",
  heatmap: "Heatmap",
};

const DEFAULT_PRESET = PASTE_PRESETS[0]!;

function initialSpec(datasetId: string): ChartSpec {
  const example = Object.values(EXAMPLES).find((e) => e.dataset.id === datasetId);
  if (example) return example.spec;
  const ds = DATASETS[datasetId]!;
  return suggestCharts(ds)[0]!.spec;
}

const DECLARED_AGGREGATIONS = new Set<string>(["sum", "avg", "count", "none"]);
const DECLARED_CURRENCIES = new Set<string>(["USD", "EUR", "GBP"]);

function overridesFromFields(
  fields: readonly Field[],
  completeness: "complete" | "partial" | "unknown",
  datasetId?: string,
): PastedDatasetOverrides {
  const fieldOverrides: Record<string, FieldSemanticOverride> = {};
  for (const field of fields) {
    const ov: FieldSemanticOverride = {
      role:
        field.type === "date" || field.type === "datetime"
          ? "time"
          : field.role === "measure"
            ? "measure"
            : "dimension",
    };
    if (field.aggregation && DECLARED_AGGREGATIONS.has(field.aggregation)) {
      ov.aggregation = field.aggregation as DeclaredAggregation;
    }
    if (field.unit === "currency") {
      ov.unit = "currency";
      ov.currency =
        field.currency && DECLARED_CURRENCIES.has(field.currency)
          ? (field.currency as DeclaredCurrency)
          : "USD";
    } else if (field.unit === "percent") {
      ov.unit = "percent";
      if (field.percentScale) ov.percentScale = field.percentScale;
    }
    fieldOverrides[field.id] = ov;
  }
  return {
    ...(datasetId ? { datasetId } : {}),
    completeness: completeness === "partial" ? "partial" : "complete",
    fields: fieldOverrides,
  };
}

export function Studio() {
  const [mode, setMode] = React.useState<StudioMode>("sample");
  const [datasetId, setDatasetId] = React.useState("retail-monthly-revenue-by-region");
  const [sampleStart, setSampleStart] = React.useState(() => initialSpec(datasetId));
  const [initialSize, setInitialSize] = React.useState<StudioSize>("md");
  const [hydrationRevision, setHydrationRevision] = React.useState(0);

  // Paste mode state (100% browser-local memory; zero network, zero localStorage).
  const [activePresetId, setActivePresetId] = React.useState<string | null>(DEFAULT_PRESET.id);
  const [rawInput, setRawInput] = React.useState<string>(DEFAULT_PRESET.input);
  const [overrides, setOverrides] = React.useState<PastedDatasetOverrides>(
    DEFAULT_PRESET.overrides,
  );
  const [hydratedPastedSpec, setHydratedPastedSpec] = React.useState<ChartSpec | null>(null);
  const [sharedSchemaOnly, setSharedSchemaOnly] = React.useState<{
    dataset: ChartDataset;
    spec: ChartSpec;
  } | null>(null);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  // Separate, explicit opt-in flags — both reset synchronously whenever data or mode changes.
  const [includePastedRowsInShare, setIncludePastedRowsInShare] = React.useState(false);
  const [includePastedRowsInReact, setIncludePastedRowsInReact] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const resetPastedRowConsent = React.useCallback(() => {
    setIncludePastedRowsInShare(false);
    setIncludePastedRowsInReact(false);
  }, []);

  React.useEffect(() => {
    const hydrateFromHash = () => {
      const hash = window.location.hash;
      if (!hash.startsWith("#s=")) return;
      const decoded = decodeShareHash(hash);
      if (!decoded) return;

      if (decoded.source === "sample") {
        const ds = Object.hasOwn(DATASETS, decoded.fixtureId)
          ? DATASETS[decoded.fixtureId]
          : undefined;
        if (!ds) return;
        const checked = validateChart(ds, decoded.spec);
        if (!checked.ok) return;
        resetPastedRowConsent();
        setMode("sample");
        setDatasetId(decoded.fixtureId);
        setSampleStart(checked.value);
        setInitialSize(decoded.size);
        setSharedSchemaOnly(null);
        setHydratedPastedSpec(null);
        setHydrationRevision((n) => n + 1);
        return;
      }

      const restoredOverrides = overridesFromFields(
        decoded.fields,
        decoded.completeness,
        decoded.spec.datasetId,
      );
      resetPastedRowConsent();
      setFileError(null);
      setActivePresetId(null);
      setMode("paste");
      setInitialSize(decoded.size);
      setOverrides(restoredOverrides);

      if (decoded.rows && decoded.rows.length > 0) {
        setRawInput(JSON.stringify(decoded.rows, null, 2));
        setSharedSchemaOnly(null);
        setHydratedPastedSpec(decoded.spec);
        setHydrationRevision((n) => n + 1);
        return;
      }

      const schemaDataset = buildSharedSchemaDataset(decoded);
      if (!schemaDataset) return;
      setRawInput("");
      setSharedSchemaOnly({ dataset: schemaDataset, spec: decoded.spec });
      setHydratedPastedSpec(null);
      setHydrationRevision((n) => n + 1);
    };

    hydrateFromHash();
    window.addEventListener("hashchange", hydrateFromHash);
    return () => window.removeEventListener("hashchange", hydrateFromHash);
  }, [resetPastedRowConsent]);

  const parsedTabular = React.useMemo(() => parseTabular(rawInput), [rawInput]);

  const builtPasted = React.useMemo(() => {
    if (!parsedTabular.ok) return null;
    return buildPastedDataset(parsedTabular.value, overrides);
  }, [parsedTabular, overrides]);

  const pastedStart = React.useMemo(() => {
    if (!builtPasted?.ok) return null;
    return suggestCharts(builtPasted.dataset)[0]?.spec ?? null;
  }, [builtPasted]);

  const applyManualInput = React.useCallback(
    (nextText: string) => {
      resetPastedRowConsent();
      setFileError(null);
      setSharedSchemaOnly(null);
      setHydratedPastedSpec(null);
      setRawInput(nextText);
      if (activePresetId !== null) {
        setActivePresetId(null);
        setOverrides({ completeness: "complete", fields: {} });
        return;
      }
      const nextParsed = parseTabular(nextText);
      if (!nextParsed.ok) return;
      const validIds = new Set(nextParsed.value.fields.map((f) => f.id));
      setOverrides((prev) => {
        const nextFields: Record<string, FieldSemanticOverride> = {};
        for (const [id, ov] of Object.entries(prev.fields ?? {})) {
          if (validIds.has(id)) nextFields[id] = ov;
        }
        return { ...prev, fields: nextFields };
      });
    },
    [activePresetId, resetPastedRowConsent],
  );

  const handleLoadLocalFile = React.useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      resetPastedRowConsent();
      if (file.size > MAX_TABULAR_BYTES) {
        setFileError(
          `File "${file.name}" exceeds the ${Math.round(MAX_TABULAR_BYTES / (1024 * 1024))} MB browser limit.`,
        );
        return;
      }
      try {
        const text = await file.text();
        applyManualInput(text);
      } catch {
        setFileError(`Could not read local file "${file.name}".`);
      }
    },
    [applyManualInput, resetPastedRowConsent],
  );

  const handleSelectPreset = React.useCallback(
    (preset: (typeof PASTE_PRESETS)[number]) => {
      resetPastedRowConsent();
      setFileError(null);
      setSharedSchemaOnly(null);
      setHydratedPastedSpec(null);
      setActivePresetId(preset.id);
      setRawInput(preset.input);
      setOverrides(preset.overrides);
    },
    [resetPastedRowConsent],
  );

  const handleSwitchMode = React.useCallback(
    (nextMode: StudioMode) => {
      resetPastedRowConsent();
      setMode(nextMode);
    },
    [resetPastedRowConsent],
  );

  const updateFieldOverride = React.useCallback(
    (fieldId: string, patch: Partial<FieldSemanticOverride>) => {
      setActivePresetId(null);
      setSharedSchemaOnly(null);
      setHydratedPastedSpec(null);
      setOverrides((prev) => {
        const current = prev.fields?.[fieldId] ?? {};
        const merged: FieldSemanticOverride = { ...current, ...patch };
        if (patch.unit === "none") {
          delete merged.currency;
          delete merged.percentScale;
        } else if (patch.unit === "currency" && !merged.currency) {
          merged.currency = "USD";
        }
        return {
          ...prev,
          fields: {
            ...(prev.fields ?? {}),
            [fieldId]: merged,
          },
        };
      });
    },
    [],
  );

  const updateCompleteness = React.useCallback((status: DeclaredCompleteness) => {
    setActivePresetId(null);
    setSharedSchemaOnly(null);
    setHydratedPastedSpec(null);
    setOverrides((prev) => ({ ...prev, completeness: status }));
  }, []);

  const pasteIssues: Issue[] = React.useMemo(() => {
    if (sharedSchemaOnly) return [];
    const out: Issue[] = [];
    if (fileError) {
      out.push({ code: "file-read-error", message: fileError, severity: "error" });
    }
    if (!parsedTabular.ok) {
      out.push(...parsedTabular.issues);
    } else if (builtPasted && !builtPasted.ok) {
      out.push(...builtPasted.issues);
    }
    return out;
  }, [sharedSchemaOnly, fileError, parsedTabular, builtPasted]);

  const activeDataset: ChartDataset | null =
    mode === "sample"
      ? DATASETS[datasetId]!
      : sharedSchemaOnly
        ? sharedSchemaOnly.dataset
        : builtPasted?.ok
          ? builtPasted.dataset
          : null;

  const activeStart: ChartSpec | null = React.useMemo(() => {
    if (mode === "sample") return sampleStart;
    if (sharedSchemaOnly) return sharedSchemaOnly.spec;
    if (!builtPasted?.ok) return null;
    if (hydratedPastedSpec && validateChart(builtPasted.dataset, hydratedPastedSpec).ok) {
      return hydratedPastedSpec;
    }
    return pastedStart;
  }, [mode, sampleStart, sharedSchemaOnly, builtPasted, hydratedPastedSpec, pastedStart]);

  const leftSidebarContent = (
    <>
      {mode === "sample" ? (
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Sample dataset</span>
          <select
            className="h-9 w-full min-w-0 rounded-md border bg-background px-2"
            value={datasetId}
            onChange={(e) => {
              resetPastedRowConsent();
              setDatasetId(e.target.value);
              setSampleStart(initialSpec(e.target.value));
            }}
          >
            {Object.values(DATASETS).map((d) => (
              <option key={d.id} value={d.id}>
                {d.source.resourceLabel ?? d.id}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="flex min-w-0 flex-col gap-4">
          <section className="flex min-w-0 flex-col gap-2" aria-label="Synthetic paste presets">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium">Synthetic presets</h2>
              <Button type="button" size="xs" variant="ghost" onClick={() => applyManualInput("")}>
                Clear
              </Button>
            </div>
            <div className="flex flex-col gap-1.5">
              {PASTE_PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  type="button"
                  size="sm"
                  variant={activePresetId === preset.id ? "secondary" : "outline"}
                  aria-pressed={activePresetId === preset.id}
                  className="h-auto justify-start whitespace-normal px-2.5 py-1.5 text-left text-xs"
                  onClick={() => handleSelectPreset(preset)}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </section>

          <section
            className={`flex min-w-0 flex-col gap-2 rounded-md border p-2.5 transition-colors ${
              isDragging ? "border-primary bg-accent/40" : "border-border bg-card"
            }`}
            aria-label="Paste or load local data"
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void handleLoadLocalFile(e.dataTransfer.files?.[0]);
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Paste CSV, TSV, or JSON</span>
              <textarea
                rows={6}
                spellCheck={false}
                className="w-full min-w-0 max-w-full resize-y rounded-md border bg-background p-2 font-mono text-xs text-foreground"
                placeholder={"account,avg_order_value\nNorthwind,412.50\nContoso,285.00"}
                value={rawInput}
                onChange={(e) => applyManualInput(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                ref={fileInputRef}
                id="studio-local-file"
                type="file"
                aria-label="Load local CSV, TSV, or JSON file"
                accept=".csv,.tsv,.json,text/csv,text/tab-separated-values,application/json"
                className="hidden"
                onChange={(e) => {
                  void handleLoadLocalFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload aria-hidden="true" />
                Load local file
              </Button>
              <span className="text-xs text-muted-foreground">.csv, .tsv, or .json</span>
            </div>
          </section>

          {parsedTabular.ok ? (
            <SemanticsPanel
              parsed={parsedTabular.value}
              overrides={overrides}
              onUpdateField={updateFieldOverride}
              onUpdateCompleteness={updateCompleteness}
            />
          ) : null}

          {pasteIssues.length > 0 ? (
            <div
              role="alert"
              className="flex flex-col gap-1 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive"
            >
              <p className="font-medium">Could not build a validated dataset</p>
              <ul className="flex flex-col gap-1">
                {pasteIssues.slice(0, 4).map((iss, idx) => (
                  <li key={`${iss.code}-${idx}`} className="break-words">
                    <code className="mr-1.5 rounded bg-destructive/10 px-1 py-0.5 font-mono text-[11px]">
                      {iss.code}
                    </code>
                    {iss.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </>
  );

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2.5">
        <fieldset className="m-0 flex flex-wrap items-center gap-1.5 border-0 p-0">
          <legend className="sr-only">Data source</legend>
          <Button
            type="button"
            size="sm"
            variant={mode === "sample" ? "secondary" : "ghost"}
            aria-pressed={mode === "sample"}
            onClick={() => handleSwitchMode("sample")}
          >
            Sample datasets
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "paste" ? "secondary" : "ghost"}
            aria-pressed={mode === "paste"}
            onClick={() => handleSwitchMode("paste")}
          >
            Paste your data (browser only)
          </Button>
        </fieldset>
        <p className="text-xs text-muted-foreground">
          Parsed locally in your browser. Nothing is uploaded or stored.
        </p>
      </div>

      {activeDataset && activeStart ? (
        <StudioWorkspace
          key={`workspace-${hydrationRevision}`}
          mode={mode}
          datasetId={datasetId}
          dataset={activeDataset}
          start={activeStart}
          initialSize={initialSize}
          sidebar={leftSidebarContent}
          warnings={
            mode === "paste" && !sharedSchemaOnly && builtPasted?.ok ? builtPasted.warnings : []
          }
          sharedSchemaNotice={sharedSchemaOnly !== null}
          includePastedRowsInShare={includePastedRowsInShare}
          onIncludePastedRowsInShareChange={setIncludePastedRowsInShare}
          includePastedRowsInReact={includePastedRowsInReact}
          onIncludePastedRowsInReactChange={setIncludePastedRowsInReact}
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[290px_minmax(0,1fr)_minmax(0,320px)]">
          <aside className="flex min-w-0 flex-col gap-6" aria-label="Data and mapping">
            {leftSidebarContent}
          </aside>
          <section
            className="flex min-w-0 flex-col items-start justify-center gap-2 rounded-lg border border-dashed p-6 text-sm"
            aria-label="Preview"
          >
            <h2 className="font-medium">No validated dataset yet</h2>
            <p className="text-muted-foreground">
              Paste CSV, TSV, or a flat JSON array — or choose one of the synthetic presets — to
              validate your data and preview charts locally.
            </p>
          </section>
          <aside className="flex min-w-0 flex-col gap-4" aria-label="Export">
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">Export</h2>
              <p className="text-xs text-muted-foreground">
                Fix the input issues to generate a validated ChartSpec and ChartDataset.
              </p>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

function SemanticsPanel({
  parsed,
  overrides,
  onUpdateField,
  onUpdateCompleteness,
}: {
  parsed: ParsedTabular;
  overrides: PastedDatasetOverrides;
  onUpdateField: (fieldId: string, patch: Partial<FieldSemanticOverride>) => void;
  onUpdateCompleteness: (status: DeclaredCompleteness) => void;
}) {
  const completeness = overrides.completeness ?? "complete";

  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label="Semantics declarations">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Semantics declarations</h2>
        <span className="text-xs text-muted-foreground">
          {parsed.rows.length} {parsed.rows.length === 1 ? "row" : "rows"} ·{" "}
          {parsed.format.toUpperCase()}
        </span>
      </div>

      <label className="flex flex-col gap-1 text-xs">
        <span className="text-muted-foreground">Dataset completeness</span>
        <select
          className="h-8 w-full min-w-0 rounded-md border bg-background px-2 text-xs"
          value={completeness}
          onChange={(e) => onUpdateCompleteness(e.target.value as DeclaredCompleteness)}
        >
          <option value="complete">Complete (all rows)</option>
          <option value="partial">Partial (sampled or truncated)</option>
        </select>
      </label>

      <div className="flex min-w-0 flex-col gap-2.5">
        {parsed.fields.map((field) => {
          const ov = overrides.fields?.[field.id];
          const role: DeclaredRole = ov?.role ?? field.role;
          const aggregation = ov?.aggregation ?? "";
          const unit: DeclaredUnit = ov?.unit ?? "none";
          const currency: DeclaredCurrency =
            ov?.currency ?? parsed.inferredHints[field.id]?.suggestedCurrency ?? "USD";
          const hint = parsed.inferredHints[field.id];
          const isNumericField = field.type === "number" && role !== "time";

          return (
            <div
              key={field.id}
              className="flex min-w-0 flex-col gap-2 rounded-md border bg-card p-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="truncate font-medium" title={field.label}>
                  {field.label}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {field.type}
                  {field.nullable ? " · nullable" : ""}
                </span>
              </div>

              {hint?.currencySymbol ? (
                <p className="text-[11px] text-muted-foreground">
                  Detected &ldquo;{hint.currencySymbol}&rdquo; — currency is never guessed; declare
                  below if applicable.
                </p>
              ) : null}
              {hint?.detectedPercent ? (
                <p className="text-[11px] text-muted-foreground">
                  Detected &ldquo;%&rdquo; — unit is never guessed; declare percent below if
                  applicable.
                </p>
              ) : null}

              <div className="grid grid-cols-2 gap-2">
                <label className="flex min-w-0 flex-col gap-1">
                  <span className="text-muted-foreground">Role</span>
                  <select
                    aria-label={`Role for ${field.label}`}
                    className="h-8 w-full min-w-0 rounded-md border bg-background px-1.5 text-xs"
                    value={role}
                    onChange={(e) =>
                      onUpdateField(field.id, { role: e.target.value as DeclaredRole })
                    }
                  >
                    <option value="dimension">dimension</option>
                    <option value="measure">measure</option>
                    <option value="time">time</option>
                  </select>
                </label>

                {role === "measure" ? (
                  <label className="flex min-w-0 flex-col gap-1">
                    <span className="text-muted-foreground">Aggregation</span>
                    <select
                      aria-label={`Aggregation for ${field.label}`}
                      className="h-8 w-full min-w-0 rounded-md border bg-background px-1.5 text-xs"
                      value={aggregation}
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdateField(field.id, {
                          aggregation: val === "" ? undefined : (val as DeclaredAggregation),
                        });
                      }}
                    >
                      <option value="">unspecified</option>
                      <option value="sum">sum</option>
                      <option value="avg">avg</option>
                      <option value="count">count</option>
                      <option value="none">none</option>
                    </select>
                  </label>
                ) : null}

                {isNumericField ? (
                  <label className="flex min-w-0 flex-col gap-1">
                    <span className="text-muted-foreground">Unit</span>
                    <select
                      aria-label={`Unit for ${field.label}`}
                      className="h-8 w-full min-w-0 rounded-md border bg-background px-1.5 text-xs"
                      value={unit}
                      onChange={(e) =>
                        onUpdateField(field.id, { unit: e.target.value as DeclaredUnit })
                      }
                    >
                      <option value="none">none</option>
                      <option value="currency">currency</option>
                      <option value="percent">percent</option>
                    </select>
                  </label>
                ) : null}

                {isNumericField && unit === "currency" ? (
                  <label className="flex min-w-0 flex-col gap-1">
                    <span className="text-muted-foreground">Currency</span>
                    <select
                      aria-label={`Currency for ${field.label}`}
                      className="h-8 w-full min-w-0 rounded-md border bg-background px-1.5 text-xs"
                      value={currency}
                      onChange={(e) =>
                        onUpdateField(field.id, { currency: e.target.value as DeclaredCurrency })
                      }
                    >
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                    </select>
                  </label>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function StudioWorkspace({
  mode,
  datasetId,
  dataset,
  start,
  initialSize,
  sidebar,
  warnings,
  sharedSchemaNotice,
  includePastedRowsInShare,
  onIncludePastedRowsInShareChange,
  includePastedRowsInReact,
  onIncludePastedRowsInReactChange,
}: {
  mode: StudioMode;
  datasetId: string;
  dataset: ChartDataset;
  start: ChartSpec;
  initialSize: StudioSize;
  sidebar: React.ReactNode;
  warnings: DataWarning[];
  sharedSchemaNotice: boolean;
  includePastedRowsInShare: boolean;
  onIncludePastedRowsInShareChange: (checked: boolean) => void;
  includePastedRowsInReact: boolean;
  onIncludePastedRowsInReactChange: (checked: boolean) => void;
}) {
  const editor = useChartEditor(dataset, start);
  const [size, setSize] = React.useState<StudioSize>(initialSize);
  const [state, setState] = React.useState<PreviewState>("ready");
  const [shareStatus, setShareStatus] = React.useState<"idle" | "copied" | "error">("idle");
  const shareTimerRef = React.useRef<number | null>(null);

  React.useEffect(
    () => () => {
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    },
    [],
  );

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
  const specJson = JSON.stringify(spec, null, 2);
  const datasetJson = React.useMemo(
    () => (mode === "paste" ? JSON.stringify(dataset, null, 2) : ""),
    [mode, dataset],
  );
  const cliCommand = buildCliInstallCommand(block);
  const activeVariant: Variant = spec.presentation?.variant ?? "default";
  const activePalette: Palette = spec.presentation?.palette ?? "default";

  const reactComponentCode = React.useMemo(
    () =>
      generateReactComponentCode(block, dataset, spec, {
        source: mode === "paste" ? "pasted" : "sample",
        size,
        includePastedRows: mode === "paste" ? includePastedRowsInReact : true,
      }),
    [block, dataset, spec, mode, size, includePastedRowsInReact],
  );

  const shareResult = React.useMemo(() => {
    if (mode === "sample") {
      return encodeShareState({
        source: "sample",
        fixtureId: datasetId,
        spec,
        variant: activeVariant,
        palette: activePalette,
        size,
      });
    }
    return encodeShareState(
      {
        source: "pasted",
        spec,
        fields: dataset.fields,
        completeness: dataset.completeness.status,
        rows: dataset.rows,
        variant: activeVariant,
        palette: activePalette,
        size,
      },
      { includePastedRows: includePastedRowsInShare },
    );
  }, [
    mode,
    datasetId,
    spec,
    dataset,
    activeVariant,
    activePalette,
    size,
    includePastedRowsInShare,
  ]);

  const handleCopyShareLink = async () => {
    if (!shareResult.hash || shareResult.tooLarge) {
      setShareStatus("error");
      return;
    }
    const shareUrl = `${window.location.origin}${window.location.pathname}${shareResult.hash}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareStatus("copied");
      cue("wink");
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareStatus("idle"), 2000);
    } catch {
      setShareStatus("error");
    }
  };

  const auditEntries = React.useMemo(
    () => auditDatasetChartTypes(dataset, editor.typeOptions),
    [dataset, editor.typeOptions],
  );

  return (
    <div
      className={
        mode === "paste"
          ? "grid grid-cols-1 gap-6 lg:grid-cols-[290px_minmax(0,1fr)_minmax(0,320px)]"
          : "grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)_minmax(0,340px)]"
      }
    >
      <aside className="flex min-w-0 flex-col gap-6" aria-label="Data and mapping">
        {sidebar}
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className="text-sm font-medium">Field mapping</h2>
          <FieldMappingPanel
            dataset={dataset}
            spec={spec}
            onApply={(next) => editor.apply({ op: "replaceSpec", value: next })}
          />
        </section>
      </aside>

      <section className="flex min-w-0 flex-col gap-4" aria-label="Preview">
        {sharedSchemaNotice ? (
          <div
            role="status"
            data-testid="shared-schema-notice"
            className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-xs text-foreground"
          >
            <ShieldCheck
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            />
            <p className="leading-relaxed">
              Opened a privacy-safe shared link (ChartSpec &amp; field structure only — 0 rows).
              Paste matching CSV, TSV, or JSON rows in the sidebar to plot your own data locally.
            </p>
          </div>
        ) : null}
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
              onChange={(e) => setSize(e.target.value as StudioSize)}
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
          key={`${dataset.id}-${block}`}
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

        {warnings.length > 0 ? (
          <section
            aria-label="Parsing notes"
            className="flex min-w-0 flex-col gap-1.5 rounded-lg border bg-muted/40 p-3 text-xs"
          >
            <h2 className="font-medium">Parsing notes</h2>
            <ul className="flex flex-col gap-1 text-muted-foreground">
              {warnings.map((w, idx) => (
                <li key={`${w.code}-${idx}`} className="break-words">
                  <code className="mr-1.5 rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                    {w.code}
                  </code>
                  {w.message}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <ValidatorAudit entries={auditEntries} />
      </section>

      <aside className="flex min-w-0 flex-col gap-4" aria-label="Export">
        <section
          className="flex min-w-0 flex-col gap-2.5 rounded-lg border bg-card p-3"
          aria-label="Share link"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium">Share link</h2>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={shareResult.tooLarge || !shareResult.hash}
              onClick={() => void handleCopyShareLink()}
            >
              {shareStatus === "copied" ? (
                <Check aria-hidden="true" />
              ) : (
                <Link2 aria-hidden="true" />
              )}
              <span>{shareStatus === "copied" ? "Link copied" : "Copy Share Link"}</span>
            </Button>
          </div>
          {mode === "paste" ? (
            <div className="flex min-w-0 flex-col gap-2">
              <label className="flex min-w-0 cursor-pointer items-start gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 rounded border border-input accent-primary"
                  checked={includePastedRowsInShare}
                  onChange={(e) => onIncludePastedRowsInShareChange(e.target.checked)}
                />
                <span className="min-w-0 break-words leading-relaxed">
                  Include pasted rows in share link{" "}
                  <span className="text-muted-foreground">
                    (off by default — rows stay in your browser; turning this on embeds your rows
                    into the URL)
                  </span>
                </span>
              </label>
              {!includePastedRowsInShare ? (
                <Badge
                  variant="outline"
                  data-testid="share-privacy-badge"
                  className="h-auto max-w-full whitespace-normal rounded-md px-2 py-1 text-left text-[11px] font-normal"
                >
                  Share link contains spec &amp; structure only — 0 rows
                </Badge>
              ) : shareResult.rowsOmittedForSize ? (
                <Badge
                  variant="outline"
                  data-testid="share-privacy-badge"
                  className="h-auto max-w-full whitespace-normal rounded-md px-2 py-1 text-left text-[11px] font-normal"
                >
                  Pasted rows exceed the {Math.round(MAX_PASTED_ROWS_BYTES / 1024)} KB URL limit —
                  share link contains spec &amp; structure only (0 rows)
                </Badge>
              ) : shareResult.rowsIncluded > 0 ? (
                <Badge
                  variant="secondary"
                  data-testid="share-privacy-badge"
                  className="h-auto max-w-full whitespace-normal rounded-md px-2 py-1 text-left text-[11px] font-normal"
                >
                  Share link embeds {shareResult.rowsIncluded} pasted{" "}
                  {shareResult.rowsIncluded === 1 ? "row" : "rows"} in the URL
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  data-testid="share-privacy-badge"
                  className="h-auto max-w-full whitespace-normal rounded-md px-2 py-1 text-left text-[11px] font-normal"
                >
                  Share link contains spec &amp; structure only — 0 rows
                </Badge>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Shares this sample dataset, ChartSpec, variant, palette, and size in the URL hash.
            </p>
          )}
          <p
            role="status"
            aria-live="polite"
            className={shareStatus === "idle" ? "sr-only" : "text-xs text-muted-foreground"}
          >
            {shareStatus === "copied"
              ? "Share link copied to clipboard."
              : shareStatus === "error"
                ? "Could not copy share link to clipboard."
                : ""}
          </p>
        </section>

        <section className="flex min-w-0 flex-col gap-2" aria-label="React component">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium">React component</h2>
            <CopyButton text={reactComponentCode} label="Copy React Component" />
          </div>
          {mode === "paste" ? (
            <label className="flex min-w-0 cursor-pointer items-start gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 rounded border border-input accent-primary"
                checked={includePastedRowsInReact}
                onChange={(e) => onIncludePastedRowsInReactChange(e.target.checked)}
              />
              <span className="min-w-0 break-words leading-relaxed">
                Include pasted rows in React snippet{" "}
                <span className="text-muted-foreground">
                  (off by default — snippet keeps only the typed schema until you opt in)
                </span>
              </span>
            </label>
          ) : null}
          <details className="min-w-0 rounded-md border bg-card">
            <summary className="cursor-pointer select-none rounded-md px-3 py-2 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Preview {componentNameFromBlock(block)}.tsx
            </summary>
            <div className="border-t p-2">
              <CodeBlock
                className="max-h-[320px] overflow-auto rounded-md bg-muted p-3 text-xs"
                data-testid="react-component-code"
              >
                <code>{reactComponentCode}</code>
              </CodeBlock>
            </div>
          </details>
        </section>

        <section className="flex min-w-0 flex-col gap-2" aria-label="Install CLI">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium">Install CLI</h2>
            <CopyButton
              text={cliCommand}
              label="Copy shadcn add CLI"
              trackInstallCopy={{ item: block, surface: "studio" }}
            />
          </div>
          <CodeBlock
            className="overflow-x-auto rounded-md border bg-muted p-3 text-xs"
            data-testid="cli-install-command"
          >
            <code>{cliCommand}</code>
          </CodeBlock>
        </section>

        <section className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium">ChartSpec</h2>
            <CopyButton text={specJson} label="Copy ChartSpec" />
          </div>
          <CodeBlock
            className="max-h-[420px] overflow-auto rounded-md border bg-muted p-3 text-xs"
            data-testid="spec-json"
          >
            <code>{specJson}</code>
          </CodeBlock>
        </section>
        {mode === "paste" ? (
          <section className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium">ChartDataset</h2>
              <CopyButton text={datasetJson} label="Copy ChartDataset" />
            </div>
            <CodeBlock
              className="max-h-[320px] overflow-auto rounded-md border bg-muted p-3 text-xs"
              data-testid="dataset-json"
            >
              <code>{datasetJson}</code>
            </CodeBlock>
          </section>
        ) : null}
      </aside>
    </div>
  );
}

function ValidatorAudit({ entries }: { entries: ValidatorAuditEntry[] }) {
  return (
    <section
      aria-label="Validator audit"
      data-testid="validator-audit"
      className="flex min-w-0 flex-col gap-2.5 rounded-lg border bg-card p-3.5"
    >
      <div className="flex items-center gap-2">
        <ShieldAlert aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="text-sm font-medium">Validator audit — what your data rules out</h2>
      </div>
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Every chart type passes validation for this dataset.
        </p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-2">
          {entries.map((entry) => (
            <li
              key={entry.type}
              className="flex min-w-0 flex-col gap-1 rounded-md border bg-muted/30 px-2.5 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-foreground">{AUDIT_TYPE_LABELS[entry.type]}</span>
                <Badge variant="outline" className="font-mono text-[11px]">
                  <code>{entry.code}</code>
                </Badge>
              </div>
              <p className="break-words text-muted-foreground">{entry.message}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
