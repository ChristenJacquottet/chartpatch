"use client";

import {
  type ChartDataset,
  type ChartSpec,
  type ChartType,
  type DataWarning,
  type Field,
  type Issue,
  PALETTES,
  type Palette,
  SUPPORTED_VARIANTS,
  suggestCharts,
  type Variant,
  validateChart,
} from "@chartpatch/core";
import { useChartEditor } from "@chartpatch/react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Link2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Star,
  Undo2,
  Upload,
} from "lucide-react";
import * as React from "react";
import {
  ChartView as BlockView,
  defaultBlock,
} from "@/components/chartpatch/chart-view/chart-view";
import { CodeBlock } from "@/components/code-block";
import type { InstallCopyTrack } from "@/components/copy-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { captureEvent } from "@/lib/analytics";
import { cue } from "@/lib/brand/cue";
import { DATASETS } from "@/lib/datasets";
import { EXAMPLES } from "@/lib/examples";
import {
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
} from "@/lib/parse-tabular";
import { GITHUB_URL } from "@/lib/site";
import { cn } from "@/lib/utils";
import { auditAllStudioChartTypes } from "./audit";
import { STUDIO_DEFAULT_DATASET, STUDIO_DEFAULT_SPEC } from "./default-dataset";
import { StudioFieldMapping } from "./field-mapping";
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
type ExportTab = "react" | "cli" | "spec" | "dataset";

const STUDIO_DATASETS: Record<string, ChartDataset> = {
  [STUDIO_DEFAULT_DATASET.id]: STUDIO_DEFAULT_DATASET,
  ...DATASETS,
};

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

const DEFAULT_PRESET = PASTE_PRESETS[0]!;

function initialSpec(datasetId: string): ChartSpec {
  if (datasetId === STUDIO_DEFAULT_DATASET.id) return STUDIO_DEFAULT_SPEC;
  const example = Object.values(EXAMPLES).find((e) => e.dataset.id === datasetId);
  if (example) return example.spec;
  const ds = STUDIO_DATASETS[datasetId]!;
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
  const [datasetId, setDatasetId] = React.useState(STUDIO_DEFAULT_DATASET.id);
  const [sampleStart, setSampleStart] = React.useState(() =>
    initialSpec(STUDIO_DEFAULT_DATASET.id),
  );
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
  const [isDraggingPage, setIsDraggingPage] = React.useState(false);
  const dragDepthRef = React.useRef(0);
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
        const ds = Object.hasOwn(STUDIO_DATASETS, decoded.fixtureId)
          ? STUDIO_DATASETS[decoded.fixtureId]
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
      setMode("paste");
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

  React.useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDraggingPage(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDraggingPage(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingPage(false);
      void handleLoadLocalFile(e.dataTransfer.files[0]);
    };
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [handleLoadLocalFile]);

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
      ? STUDIO_DATASETS[datasetId]!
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
          <span className="text-xs font-medium text-muted-foreground">Sample dataset</span>
          <select
            className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-xs"
            value={datasetId}
            onChange={(e) => {
              resetPastedRowConsent();
              setDatasetId(e.target.value);
              setSampleStart(initialSpec(e.target.value));
            }}
          >
            {Object.values(STUDIO_DATASETS).map((d) => (
              <option key={d.id} value={d.id}>
                {d.source.resourceLabel ?? d.id}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          <section className="flex min-w-0 flex-col gap-1.5" aria-label="Synthetic paste presets">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-medium text-muted-foreground">Synthetic presets</h2>
              <Button type="button" size="xs" variant="ghost" onClick={() => applyManualInput("")}>
                Clear
              </Button>
            </div>
            <div className="flex flex-col gap-1">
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
            className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-2.5"
            aria-label="Paste or load local data"
          >
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-foreground">Paste CSV, TSV, or JSON</span>
              <textarea
                rows={5}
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
              <span className="text-[11px] text-muted-foreground">or drop anywhere</span>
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
    <div className="relative flex min-w-0 flex-col gap-3">
      {isDraggingPage ? (
        <div
          data-testid="studio-drop-overlay"
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/85 p-6 backdrop-blur-xs"
        >
          <div className="flex max-w-md flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-primary bg-card px-8 py-10 text-center shadow-lg">
            <Upload className="size-8 text-primary" aria-hidden="true" />
            <p className="text-base font-semibold text-foreground">Drop file to preview</p>
            <p className="text-xs text-muted-foreground">
              Stays in your browser (0 uploads) · .csv, .tsv, or .json
            </p>
          </div>
        </div>
      ) : null}

      {/* Compact source bar */}
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl border bg-card px-2.5 py-1 sm:min-h-11 sm:px-3">
        <fieldset className="m-0 inline-flex items-center rounded-lg border bg-muted/50 p-0.5">
          <legend className="sr-only">Data source</legend>
          <button
            type="button"
            aria-pressed={mode === "sample"}
            onClick={() => handleSwitchMode("sample")}
            className={cn(
              "min-h-7 cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors sm:min-h-8",
              mode === "sample"
                ? "bg-secondary text-secondary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Sample datasets
          </button>
          <button
            type="button"
            aria-pressed={mode === "paste"}
            onClick={() => handleSwitchMode("paste")}
            className={cn(
              "min-h-7 cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors sm:min-h-8",
              mode === "paste"
                ? "bg-secondary text-secondary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Paste your data (browser only)
          </button>
        </fieldset>
        <p className={cn("text-xs text-muted-foreground", mode === "sample" && "hidden sm:block")}>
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
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)_minmax(0,340px)]">
          <aside className="flex min-w-0 flex-col gap-4" aria-label="Data and mapping">
            {leftSidebarContent}
          </aside>
          <section
            className="flex min-w-0 flex-col items-start justify-center gap-2 rounded-xl border border-dashed p-6 text-sm"
            aria-label="Preview"
          >
            <h2 className="font-medium">No validated dataset yet</h2>
            <p className="text-muted-foreground">
              Paste CSV, TSV, or a flat JSON array — or drop a file anywhere on this page — to
              validate your data and preview charts locally.
            </p>
          </section>
          <aside className="flex min-w-0 flex-col gap-3" aria-label="Export">
            <section className="flex flex-col gap-1.5 rounded-xl border bg-card p-3">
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
    <section className="flex min-w-0 flex-col gap-2.5" aria-label="Semantics declarations">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">Semantics declarations</h2>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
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

      <div className="flex min-w-0 flex-col gap-2">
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
              className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-2.5 text-xs"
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
  const [exportTab, setExportTab] = React.useState<ExportTab>("react");
  const [showStarNudge, setShowStarNudge] = React.useState(false);
  const [unsupportedOpen, setUnsupportedOpen] = React.useState(mode === "paste");
  const shareTimerRef = React.useRef<number | null>(null);
  const exportTabRefs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const exportTabsId = React.useId();

  React.useEffect(() => {
    setUnsupportedOpen(mode === "paste");
    if (mode === "sample" && exportTab === "dataset") {
      setExportTab("react");
    }
  }, [mode, exportTab]);

  React.useEffect(
    () => () => {
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    },
    [],
  );

  const spec = editor.spec;
  const block = defaultBlock(spec);
  const variants = SUPPORTED_VARIANTS[spec.type];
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
      setShowStarNudge(true);
      cue("wink");
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareStatus("idle"), 2000);
    } catch {
      setShareStatus("error");
    }
  };

  const supportedOptions = React.useMemo(
    () => editor.typeOptions.filter((o) => o.spec !== null),
    [editor.typeOptions],
  );
  const unsupportedOptions = React.useMemo(
    () => editor.typeOptions.filter((o) => o.spec === null),
    [editor.typeOptions],
  );
  const auditByType = React.useMemo(
    () => auditAllStudioChartTypes(dataset, editor.typeOptions),
    [dataset, editor.typeOptions],
  );

  const exportTabs: { id: ExportTab; label: string }[] = React.useMemo(
    () => [
      { id: "react", label: "React (.tsx)" },
      { id: "cli", label: "Install CLI" },
      { id: "spec", label: "ChartSpec" },
      ...(mode === "paste" ? [{ id: "dataset" as const, label: "ChartDataset" }] : []),
    ],
    [mode],
  );

  const handleExportTabKeyDown = (event: React.KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + exportTabs.length) % exportTabs.length;
    setExportTab(exportTabs[next]!.id);
    exportTabRefs.current[next]?.focus();
  };

  return (
    <div
      className={
        mode === "paste"
          ? "grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)_minmax(0,340px)]"
          : "grid grid-cols-1 gap-4 lg:grid-cols-[248px_minmax(0,1fr)_minmax(0,340px)]"
      }
    >
      {/* Preview first on mobile (order-1 lg:order-2) so first plot starts <= 420px on mobile & desktop */}
      <section className="order-1 flex min-w-0 flex-col gap-3 lg:order-2" aria-label="Preview">
        {sharedSchemaNotice ? (
          <div
            role="status"
            data-testid="shared-schema-notice"
            className="flex items-start gap-2 rounded-lg border bg-muted/40 p-2.5 text-xs text-foreground"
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

        {/* Unified chart-type picker + inline style controls */}
        <div className="flex flex-col gap-1.5">
          <fieldset
            aria-label="Chart type"
            className="m-0 flex min-w-0 flex-nowrap items-center gap-0.5 overflow-x-auto border-0 p-0"
          >
            <legend className="sr-only">Chart type</legend>
            {supportedOptions.map((o) => {
              const active = o.type === spec.type;
              return (
                <Button
                  key={o.type}
                  type="button"
                  size="sm"
                  variant={active ? "secondary" : "ghost"}
                  aria-pressed={active}
                  onClick={() => o.spec && editor.apply({ op: "replaceSpec", value: o.spec })}
                  className="h-7 shrink-0 px-2 text-xs"
                >
                  {TYPE_LABELS[o.type]}
                </Button>
              );
            })}
          </fieldset>

          <div className="flex flex-nowrap items-center gap-x-2.5 gap-y-1.5 overflow-x-auto text-xs sm:flex-wrap">
            <label className="flex shrink-0 items-center gap-1.5">
              <span className="text-muted-foreground">Palette</span>
              <select
                className="h-7 rounded-md border bg-background px-1.5 text-xs"
                value={activePalette}
                onChange={(e) => editor.apply({ op: "setPalette", value: e.target.value })}
              >
                {PALETTES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex shrink-0 items-center gap-1.5">
              <span className="text-muted-foreground">Variant</span>
              <select
                className="h-7 rounded-md border bg-background px-1.5 text-xs"
                value={activeVariant}
                onChange={(e) => editor.apply({ op: "setVariant", value: e.target.value })}
                disabled={variants.length < 2}
              >
                {variants.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex shrink-0 items-center gap-1.5">
              <span className="text-muted-foreground">Size</span>
              <select
                className="h-7 rounded-md border bg-background px-1.5 text-xs"
                value={size}
                onChange={(e) => setSize(e.target.value as StudioSize)}
              >
                <option value="sm">sm (chat)</option>
                <option value="md">md (dashboard)</option>
                <option value="lg">lg (detail)</option>
              </select>
            </label>
            <label className="flex shrink-0 items-center gap-1.5">
              <span className="text-muted-foreground">State</span>
              <select
                className="h-7 rounded-md border bg-background px-1.5 text-xs"
                value={state}
                onChange={(e) => setState(e.target.value as PreviewState)}
              >
                <option value="ready">Ready</option>
                <option value="loading">Loading</option>
                <option value="empty">No rows</option>
                <option value="error">Failed</option>
                <option value="stale">Stale</option>
              </select>
            </label>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={editor.undo}
                disabled={!editor.canUndo}
                className="h-7 px-2 text-xs"
              >
                <Undo2 className="size-3.5" aria-hidden="true" />
                Undo
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => editor.reset(start)}
                className="h-7 px-2 text-xs"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Reset
              </Button>
            </div>
          </div>

          {editor.issues.length > 0 ? (
            <p role="alert" className="text-xs text-destructive">
              {editor.issues[0]?.message} The previous chart is unchanged.
            </p>
          ) : null}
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

        {/* Single unified disclosure for refused/incompatible chart types (zero duplication!) */}
        <section
          aria-label="Validator audit"
          data-testid="validator-audit"
          className="rounded-xl border bg-card"
        >
          {unsupportedOptions.length === 0 ? (
            <p className="px-3 py-2 text-xs text-muted-foreground">
              Every chart type fits this dataset.
            </p>
          ) : (
            <>
              <button
                type="button"
                aria-expanded={unsupportedOpen}
                onClick={() => setUnsupportedOpen((prev) => !prev)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/40"
              >
                <span className="flex items-center gap-1.5">
                  <ShieldAlert
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                  <span>Doesn&apos;t fit this data ({unsupportedOptions.length})</span>
                </span>
                {unsupportedOpen ? (
                  <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                )}
              </button>

              {unsupportedOpen ? (
                <ul className="flex flex-col gap-1.5 border-t px-3 py-2.5">
                  {unsupportedOptions.map((o) => {
                    const audit = auditByType.get(o.type);
                    const verbatimMessage =
                      audit?.message ?? o.reason ?? "Not valid for this data.";
                    const code = audit?.code ?? "unavailable";
                    return (
                      <li
                        key={o.type}
                        className="flex min-w-0 flex-col gap-1 rounded-md border bg-muted/30 px-2.5 py-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled
                            aria-describedby={`unsupported-reason-${o.type}`}
                            className="cursor-not-allowed font-medium text-muted-foreground"
                          >
                            {TYPE_LABELS[o.type]}
                            <span id={`unsupported-reason-${o.type}`} className="sr-only">
                              {" "}
                              Unavailable: {verbatimMessage}
                            </span>
                          </button>
                          <Badge variant="outline" className="font-mono text-[11px]">
                            <code>{code}</code>
                          </Badge>
                        </div>
                        <p className="break-words text-muted-foreground">{verbatimMessage}</p>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </>
          )}
        </section>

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
      </section>

      {/* Left sidebar: data source + instant field mapping (no duplicate chart-type selector!) */}
      <aside
        className="order-2 flex min-w-0 flex-col gap-4 lg:order-1"
        aria-label="Data and mapping"
      >
        {sidebar}
        <section className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-muted-foreground">Field mapping</h2>
            <span className="text-[11px] text-muted-foreground">Instant · Undoable</span>
          </div>
          <StudioFieldMapping
            dataset={dataset}
            spec={spec}
            onApply={(next) => editor.apply({ op: "replaceSpec", value: next })}
          />
        </section>
      </aside>

      {/* Right rail: pinned Share link + tabbed Code Panel (-65% height!) */}
      <aside className="order-3 flex min-w-0 flex-col gap-3" aria-label="Export">
        <section
          className="flex min-w-0 flex-col gap-2.5 rounded-xl border bg-card p-3"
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
              className="h-8 text-xs"
            >
              {shareStatus === "copied" ? (
                <Check className="size-3.5" aria-hidden="true" />
              ) : (
                <Link2 className="size-3.5" aria-hidden="true" />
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

        {/* Tabbed Code Panel: React (.tsx) | Install CLI | ChartSpec | ChartDataset */}
        <section
          aria-label="Export code"
          className="flex min-w-0 flex-col rounded-xl border bg-card"
        >
          <div
            role="tablist"
            aria-label="Export format"
            className="flex flex-wrap items-center gap-1 border-b p-2"
          >
            {exportTabs.map((tab, index) => {
              const selected = exportTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    exportTabRefs.current[index] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`${exportTabsId}-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`${exportTabsId}-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setExportTab(tab.id)}
                  onKeyDown={(e) => handleExportTabKeyDown(e, index)}
                  className={cn(
                    "cursor-pointer rounded-md px-2 py-1 text-xs font-medium transition-colors",
                    selected
                      ? "bg-secondary text-secondary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex min-w-0 flex-col gap-2.5 p-3">
            {/* React (.tsx) panel */}
            <div
              role="tabpanel"
              id={`${exportTabsId}-panel-react`}
              aria-labelledby={`${exportTabsId}-tab-react`}
              hidden={exportTab !== "react"}
              className="flex min-w-0 flex-col gap-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="truncate font-mono text-xs text-muted-foreground">
                  {componentNameFromBlock(block)}.tsx
                </span>
                <StudioCopyButton
                  text={reactComponentCode}
                  label="Copy React Component"
                  onCopied={() => setShowStarNudge(true)}
                />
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
              <CodeBlock
                className="max-h-[340px] overflow-auto rounded-md border bg-muted p-3 text-xs break-words whitespace-pre-wrap"
                data-testid="react-component-code"
              >
                <code>{reactComponentCode}</code>
              </CodeBlock>
            </div>

            {/* Install CLI panel */}
            <div
              role="tabpanel"
              id={`${exportTabsId}-panel-cli`}
              aria-labelledby={`${exportTabsId}-tab-cli`}
              hidden={exportTab !== "cli"}
              className="flex min-w-0 flex-col gap-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-muted-foreground">shadcn CLI</span>
                <StudioCopyButton
                  text={cliCommand}
                  label="Copy shadcn add CLI"
                  trackInstallCopy={{ item: block, surface: "studio" }}
                  onCopied={() => setShowStarNudge(true)}
                />
              </div>
              <CodeBlock
                className="rounded-md border bg-muted p-3 text-xs break-all whitespace-pre-wrap"
                data-testid="cli-install-command"
              >
                <code>{cliCommand}</code>
              </CodeBlock>
            </div>

            {/* ChartSpec panel */}
            <div
              role="tabpanel"
              id={`${exportTabsId}-panel-spec`}
              aria-labelledby={`${exportTabsId}-tab-spec`}
              hidden={exportTab !== "spec"}
              className="flex min-w-0 flex-col gap-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-muted-foreground">ChartSpec JSON</span>
                <StudioCopyButton
                  text={specJson}
                  label="Copy ChartSpec"
                  onCopied={() => setShowStarNudge(true)}
                />
              </div>
              <CodeBlock
                className="max-h-[360px] overflow-auto rounded-md border bg-muted p-3 text-xs break-words whitespace-pre-wrap"
                data-testid="spec-json"
              >
                <code>{specJson}</code>
              </CodeBlock>
            </div>

            {/* ChartDataset panel (paste mode) */}
            {mode === "paste" ? (
              <div
                role="tabpanel"
                id={`${exportTabsId}-panel-dataset`}
                aria-labelledby={`${exportTabsId}-tab-dataset`}
                hidden={exportTab !== "dataset"}
                className="flex min-w-0 flex-col gap-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-muted-foreground">ChartDataset JSON</span>
                  <StudioCopyButton
                    text={datasetJson}
                    label="Copy ChartDataset"
                    onCopied={() => setShowStarNudge(true)}
                  />
                </div>
                <CodeBlock
                  className="max-h-[360px] overflow-auto rounded-md border bg-muted p-3 text-xs break-words whitespace-pre-wrap"
                  data-testid="dataset-json"
                >
                  <code>{datasetJson}</code>
                </CodeBlock>
              </div>
            ) : null}

            {showStarNudge ? (
              <p
                data-testid="post-copy-star-nudge"
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs text-muted-foreground"
              >
                <span>Like Chartpatch?</span>
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4 hover:no-underline"
                >
                  <Star className="size-3.5" aria-hidden="true" />
                  <span>Star on GitHub</span>
                </a>
              </p>
            ) : null}
          </div>
        </section>
      </aside>
    </div>
  );
}

function StudioCopyButton({
  text,
  label,
  trackInstallCopy,
  onCopied,
}: {
  text: string;
  label: string;
  trackInstallCopy?: InstallCopyTrack;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = React.useState(false);
  const timerRef = React.useRef<number | null>(null);

  React.useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className="h-7 px-2 text-xs"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          cue("wink");
          if (trackInstallCopy) {
            captureEvent("install_command_copied", trackInstallCopy);
          }
          onCopied?.();
          if (timerRef.current !== null) window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(() => setCopied(false), 1800);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? (
        <Check className="size-3.5" aria-hidden="true" />
      ) : (
        <Copy className="size-3.5" aria-hidden="true" />
      )}
      <span>{copied ? "Copied" : label}</span>
    </Button>
  );
}
