"use client";

import {
  type ChartDataset,
  type ChartEdit,
  ChartHistory,
  type ChartInsights,
  type ChartSpec,
  type Field,
  LIMITS,
  SUPPORTED_VARIANTS,
  summarizeInsights,
  type Variant,
  validateChart,
  validateDataset,
} from "@chartpatch/core";
import { chartTypeOptions } from "@chartpatch/react";
import { ArrowUp, ChevronDown, ChevronUp, EyeOff, RotateCcw, Sparkles, Undo2 } from "lucide-react";
import * as React from "react";
import { ChartCrimesSandbox } from "@/components/chartpatch/analytics-workbench/workbench-crimes";
import { ChartInsightsStrip } from "@/components/chartpatch/chart-insights/chart-insights";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A spec without `datasetId`: the workbench binds it to whatever dataset its query returns. */
export type WorkbenchPanelSpec = ChartSpec extends infer S
  ? S extends ChartSpec
    ? Omit<S, "datasetId">
    : never
  : never;

export interface WorkbenchPanel {
  id: string;
  /** Application resource key, resolved and authorized by your server. */
  resource: string;
  spec: WorkbenchPanelSpec;
  className?: string;
}

export interface WorkbenchFilters {
  region?: string;
  channel?: string;
}

export type WorkbenchQuery = (
  resource: string,
  filters: WorkbenchFilters,
  signal: AbortSignal,
) => Promise<ChartDataset>;

/** Strictly row-free payload visible to an LLM for the focused dashboard card. */
export interface WorkbenchModelPayload {
  rowsSentToModel: 0;
  dataset: {
    id: string;
    fields: ChartDataset["fields"];
    rowCount: number;
    grain: ChartDataset["grain"];
    completeness: ChartDataset["completeness"];
    warnings: ChartDataset["warnings"];
  };
  currentSpec: ChartSpec;
  insights: {
    modelDescriptors: ChartInsights["modelDescriptors"];
  };
}

export interface AnalyticsWorkbenchProps {
  title?: string;
  subtitle?: string;
  panels: WorkbenchPanel[];
  /** Values for the server-side region filter. Omit to hide the region control. */
  regions?: string[];
  /** Values for the server-side channel filter. Omit to hide the channel control. */
  channels?: string[];
  /** Panel focused on initial render. Defaults to the first non-KPI chart panel. */
  initialFocusedPanelId?: string;
  /** Defaults to POST /api/chartpatch/query. Every result is validated before it renders. */
  query?: WorkbenchQuery;
  /** Optional preloaded datasets keyed by panel id. */
  initialDatasets?: Record<string, ChartDataset>;
  /** Include the interactive "Try to break it" 5 Chart Crimes tab inside the assistant rail. */
  showCrimeSandbox?: boolean;
  /**
   * "contained" pins the assistant rail to viewport height (full-page workbench);
   * "inline" bounds the rail naturally when embedded inside a scrolling page.
   */
  layout?: "contained" | "inline";
  /** Visually hide the section heading when a parent compact header already names the page. */
  hideTitle?: boolean;
  /** Optional footer slot inside the assistant rail (for example, a link to a wire inspector). */
  wireInspectorSlot?: React.ReactNode;
  className?: string;
}

interface PanelRuntime {
  dataset?: ChartDataset;
  spec: ChartSpec;
  historySize: number;
  status: "loading" | "ready" | "error";
  error?: string;
  stale?: boolean;
}

interface AssistantEntry {
  id: string;
  prompt: string;
  panelTitle: string;
  status: "applied" | "refused" | "info";
  message: string;
  code?: string;
}

interface ContextualChip {
  label: string;
  prompt: string;
  invalidDemo?: boolean;
}

/** Calls the reference governed gateway. Replace with your own authorized server query. */
export const workbenchQuery: WorkbenchQuery = async (resource, filters, signal) => {
  const cleanFilters: WorkbenchFilters = {};
  if (filters.region) cleanFilters.region = filters.region;
  if (filters.channel) cleanFilters.channel = filters.channel;
  const response = await fetch("/api/chartpatch/query", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ resource, filters: cleanFilters }),
    signal,
  });
  const body = (await response.json()) as { dataset?: unknown; error?: { message?: string } };
  if (!response.ok) {
    throw new Error(body.error?.message ?? `Request failed (${response.status}).`);
  }
  const result = validateDataset(body.dataset);
  if (!result.ok) throw new Error("The server returned data that did not pass validation.");
  return result.value;
};

/**
 * Construct the strictly row-free payload an LLM receives for a focused card.
 * Never includes `dataset.rows` or browser-only `insights.uiInsights`.
 */
export function buildWorkbenchModelPayload(
  dataset: ChartDataset,
  spec: ChartSpec,
  insights: ChartInsights,
): WorkbenchModelPayload {
  return {
    rowsSentToModel: 0,
    dataset: {
      id: dataset.id,
      fields: dataset.fields,
      rowCount: dataset.rows.length,
      grain: dataset.grain,
      completeness: dataset.completeness,
      warnings: dataset.warnings,
    },
    currentSpec: spec,
    insights: {
      modelDescriptors: insights.modelDescriptors,
    },
  };
}

/**
 * Split-view AI + BI Dashboard Workbench: click any chart tile to select it, edit presentation
 * locally with 10-step Undo and zero refetches from a sticky contained rail, inspect the exact
 * zero-row payload, or switch tabs to test 5 live Chart Crimes.
 */
export function AnalyticsWorkbench({
  title = "Executive workbench",
  panels,
  regions,
  channels,
  initialFocusedPanelId,
  query = workbenchQuery,
  initialDatasets,
  showCrimeSandbox = true,
  layout = "inline",
  hideTitle = false,
  wireInspectorSlot,
  className,
}: AnalyticsWorkbenchProps) {
  const defaultFocus = React.useMemo(
    () =>
      initialFocusedPanelId ?? panels.find((p) => p.spec.type !== "kpi")?.id ?? panels[0]?.id ?? "",
    [initialFocusedPanelId, panels],
  );

  const [focusedId, setFocusedId] = React.useState<string>(defaultFocus);
  const [region, setRegion] = React.useState<string>("");
  const [channel, setChannel] = React.useState<string>("");
  const [reload, setReload] = React.useState(0);
  const [governedQueries, setGovernedQueries] = React.useState(0);
  const [localEdits, setLocalEdits] = React.useState(0);
  const [promptInput, setPromptInput] = React.useState("");
  const [inspectorOpen, setInspectorOpen] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<"edit" | "crimes">("edit");
  const [log, setLog] = React.useState<AssistantEntry[]>([]);
  const [announcement, setAnnouncement] = React.useState("");

  const historiesRef = React.useRef<Map<string, ChartHistory>>(new Map());
  const skipInitialFetchRef = React.useRef(
    Boolean(initialDatasets && panels.every((p) => initialDatasets[p.id])),
  );
  const editTabRef = React.useRef<HTMLButtonElement>(null);
  const crimesTabRef = React.useRef<HTMLButtonElement>(null);

  const [state, setState] = React.useState<Record<string, PanelRuntime>>(() => {
    const out: Record<string, PanelRuntime> = {};
    for (const panel of panels) {
      const ds = initialDatasets?.[panel.id];
      const baseSpec = bindSpec(panel, ds?.id ?? `${panel.resource}-pending`);
      historiesRef.current.set(panel.id, new ChartHistory(baseSpec, LIMITS.undoRevisions));
      out[panel.id] = ds
        ? { dataset: ds, spec: baseSpec, historySize: 0, status: "ready" }
        : { spec: baseSpec, historySize: 0, status: "loading" };
    }
    return out;
  });

  React.useEffect(() => {
    void reload;
    if (skipInitialFetchRef.current && !region && !channel && reload === 0) {
      skipInitialFetchRef.current = false;
      return;
    }
    skipInitialFetchRef.current = false;

    const controller = new AbortController();
    const filters: WorkbenchFilters = {};
    if (region) filters.region = region;
    if (channel) filters.channel = channel;

    setState((prev) =>
      Object.fromEntries(
        panels.map((p) => {
          const existing = prev[p.id];
          const baseSpec = existing?.spec ?? bindSpec(p, `${p.resource}-pending`);
          return [
            p.id,
            existing?.dataset
              ? { ...existing, status: "loading" as const }
              : { spec: baseSpec, historySize: 0, status: "loading" as const },
          ];
        }),
      ),
    );
    setGovernedQueries((n) => n + panels.length);

    for (const panel of panels) {
      query(panel.resource, filters, controller.signal).then(
        (dataset) => {
          if (controller.signal.aborted) return;
          setState((prev) => {
            const current = prev[panel.id];
            const reconciled = reconcileSpec(panel, current?.spec, dataset);
            const history = historiesRef.current.get(panel.id);
            if (history) {
              history.reset(reconciled);
            } else {
              historiesRef.current.set(
                panel.id,
                new ChartHistory(reconciled, LIMITS.undoRevisions),
              );
            }
            return {
              ...prev,
              [panel.id]: {
                dataset,
                spec: reconciled,
                historySize: 0,
                status: "ready",
              },
            };
          });
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setState((prev) => {
            const existing = prev[panel.id];
            const baseSpec = existing?.spec ?? bindSpec(panel, `${panel.resource}-pending`);
            return {
              ...prev,
              [panel.id]: {
                ...(existing?.dataset ? { dataset: existing.dataset, stale: true } : {}),
                spec: baseSpec,
                historySize: existing?.historySize ?? 0,
                status: "error",
                error: error instanceof Error ? error.message : "The request failed.",
              },
            };
          });
        },
      );
    }
    return () => controller.abort();
  }, [panels, query, region, channel, reload]);

  const busy = Object.values(state).some((s) => s.status === "loading");
  const hasFixtureSource = Object.values(state).some(
    (s) => s.dataset?.source.provider === "fixture",
  );
  const focusedPanel = panels.find((p) => p.id === focusedId) ?? panels[0];
  const focusedRuntime = focusedPanel ? state[focusedPanel.id] : undefined;
  const focusedDataset = focusedRuntime?.dataset;
  const focusedSpec = focusedRuntime?.spec;

  const focusedInsights = React.useMemo(() => {
    if (!focusedDataset || !focusedSpec) return null;
    return summarizeInsights(focusedDataset, focusedSpec, { maxInsights: 1 });
  }, [focusedDataset, focusedSpec]);

  const modelPayload = React.useMemo(() => {
    if (!focusedDataset || !focusedSpec || !focusedInsights) return null;
    return buildWorkbenchModelPayload(focusedDataset, focusedSpec, focusedInsights);
  }, [focusedDataset, focusedSpec, focusedInsights]);

  const rowsSentToModel = React.useMemo(() => {
    if (!modelPayload) return 0;
    const raw = modelPayload.dataset as Record<string, unknown>;
    return "rows" in raw && Array.isArray(raw.rows)
      ? raw.rows.length
      : modelPayload.rowsSentToModel;
  }, [modelPayload]);

  const contextualChips = React.useMemo(
    () => getContextualChips(focusedSpec, focusedDataset),
    [focusedSpec, focusedDataset],
  );

  const inspectorId = React.useId();
  const titleId = React.useId();
  const editTabId = React.useId();
  const crimesTabId = React.useId();
  const editPanelId = React.useId();
  const crimesPanelId = React.useId();

  const appendLog = React.useCallback((entry: Omit<AssistantEntry, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setLog((prev) => [{ ...entry, id }, ...prev].slice(0, 12));
    setAnnouncement(entry.message);
  }, []);

  const handleFocusPanel = React.useCallback((id: string) => {
    setFocusedId(id);
    setActiveTab("edit");
  }, []);

  const handleRetry = React.useCallback(() => {
    setReload((n) => n + 1);
  }, []);

  const runUndo = React.useCallback(
    (promptLabel = "Undo") => {
      if (!focusedPanel || !focusedRuntime) return;
      const history = historiesRef.current.get(focusedPanel.id);
      if (!history?.canUndo) {
        appendLog({
          prompt: promptLabel,
          panelTitle: focusedRuntime.spec.title,
          status: "info",
          message: "Nothing to undo on this card.",
        });
        return;
      }
      const reverted = history.undo();
      setState((prev) => ({
        ...prev,
        [focusedPanel.id]: {
          ...prev[focusedPanel.id]!,
          spec: reverted,
          historySize: history.size,
        },
      }));
      setLocalEdits((n) => n + 1);
      appendLog({
        prompt: promptLabel,
        panelTitle: reverted.title,
        status: "applied",
        message: `Reverted ${reverted.title} to the previous valid spec. Same rows, zero refetch.`,
      });
    },
    [appendLog, focusedPanel, focusedRuntime],
  );

  const runReset = React.useCallback(
    (promptLabel = "Reset") => {
      if (!focusedPanel || !focusedRuntime?.dataset) return;
      const baseSpec = bindSpec(focusedPanel, focusedRuntime.dataset.id);
      const history = historiesRef.current.get(focusedPanel.id);
      if (history) {
        history.reset(baseSpec);
      } else {
        historiesRef.current.set(focusedPanel.id, new ChartHistory(baseSpec, LIMITS.undoRevisions));
      }
      setState((prev) => ({
        ...prev,
        [focusedPanel.id]: {
          ...prev[focusedPanel.id]!,
          spec: baseSpec,
          historySize: 0,
        },
      }));
      setLocalEdits((n) => n + 1);
      appendLog({
        prompt: promptLabel,
        panelTitle: baseSpec.title,
        status: "applied",
        message: `Reset ${baseSpec.title} to its default presentation. Zero refetch.`,
      });
    },
    [appendLog, focusedPanel, focusedRuntime],
  );

  const runPrompt = React.useCallback(
    (rawPrompt: string) => {
      const prompt = rawPrompt.trim();
      if (!prompt || !focusedPanel || !focusedRuntime) return;
      if (!focusedRuntime.dataset || focusedRuntime.status !== "ready") {
        appendLog({
          prompt,
          panelTitle: focusedRuntime.spec.title,
          status: "info",
          message: "Wait for this card's governed dataset to finish loading before editing.",
        });
        return;
      }

      const dataset = focusedRuntime.dataset;
      const currentSpec = focusedRuntime.spec;
      const action = resolvePromptAction(prompt, dataset, currentSpec);

      if (action.kind === "undo") {
        runUndo(prompt);
        return;
      }
      if (action.kind === "reset") {
        runReset(prompt);
        return;
      }
      if (action.kind === "unknown") {
        appendLog({
          prompt,
          panelTitle: currentSpec.title,
          status: "info",
          message:
            'Try "make it a line", "Switch to horizontal bars", "Toggle gradient", "Switch to table", "Switch to KPI", or "Undo". Region filters run on the server.',
        });
        return;
      }

      let history = historiesRef.current.get(focusedPanel.id);
      if (!history) {
        history = new ChartHistory(currentSpec, LIMITS.undoRevisions);
        historiesRef.current.set(focusedPanel.id, history);
      }

      const applied = history.apply(dataset, action.edit);
      if (!applied.ok) {
        const first = applied.issues[0];
        appendLog({
          prompt,
          panelTitle: currentSpec.title,
          status: "refused",
          ...(first?.code ? { code: first.code } : {}),
          message: first?.message ?? "The chart validator refused this edit.",
        });
        return;
      }

      setState((prev) => ({
        ...prev,
        [focusedPanel.id]: {
          ...prev[focusedPanel.id]!,
          spec: applied.spec,
          historySize: history.size,
        },
      }));
      setLocalEdits((n) => n + 1);
      appendLog({
        prompt,
        panelTitle: applied.spec.title,
        status: "applied",
        message: `${action.summary} on ${applied.spec.title}. Same rows, zero refetch.`,
      });
    },
    [appendLog, focusedPanel, focusedRuntime, runReset, runUndo],
  );

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!promptInput.trim()) return;
    runPrompt(promptInput);
    setPromptInput("");
  };

  const canUndo = Boolean(focusedRuntime && focusedRuntime.historySize > 0);
  const filterHint = "Filters run on the server and request fresh data.";

  return (
    <section
      className={cn("flex min-w-0 flex-col gap-4", className)}
      aria-labelledby={titleId}
      aria-busy={busy}
    >
      {/* Single compact 48px toolbar row */}
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <h2
            id={titleId}
            className={cn(
              hideTitle ? "sr-only" : "text-xl font-semibold tracking-tight text-foreground",
            )}
          >
            {title}
          </h2>
          <div
            data-testid="workbench-counters"
            className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
          >
            <span
              data-testid="governed-query-count"
              className="font-mono text-xs text-foreground tabular-nums"
              title="Server data requests triggered by governed filters since load"
            >
              {governedQueries} data {governedQueries === 1 ? "request" : "requests"}
            </span>
            <span aria-hidden="true">·</span>
            <span
              data-testid="local-edit-count"
              className="font-mono text-xs text-foreground tabular-nums"
            >
              {localEdits} {localEdits === 1 ? "edit" : "edits"}
            </span>
            <span aria-hidden="true">·</span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={!canUndo}
              onClick={() => runUndo()}
              className="h-7 px-2 text-xs"
            >
              <Undo2 aria-hidden="true" />
              Undo
              {focusedRuntime && focusedRuntime.historySize > 0
                ? ` (${focusedRuntime.historySize})`
                : ""}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {hasFixtureSource ? (
            <span className="text-xs text-muted-foreground">Sample data</span>
          ) : null}
          {regions ? (
            <label className="flex items-center gap-2 text-sm" title={filterHint}>
              <span className="text-muted-foreground">Region</span>
              <select
                className="h-9 rounded-md border bg-background px-2.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                value={region}
                aria-label="Region"
                title={filterHint}
                onChange={(e) => setRegion(e.target.value)}
              >
                <option value="">All regions</option>
                {regions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {channels ? (
            <label className="flex items-center gap-2 text-sm" title={filterHint}>
              <span className="text-muted-foreground">Channel</span>
              <select
                className="h-9 rounded-md border bg-background px-2.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                value={channel}
                aria-label="Channel"
                title={filterHint}
                onChange={(e) => setChannel(e.target.value)}
              >
                <option value="">All channels</option>
                {channels.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      </div>

      {/* Main split view: left board tiles, right sticky contained assistant rail */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_390px]">
        <section
          aria-label="Workbench dashboard"
          className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-6"
        >
          {panels.map((panel) => {
            const runtime = state[panel.id] ?? {
              spec: bindSpec(panel, `${panel.resource}-pending`),
              historySize: 0,
              status: "loading" as const,
            };
            return (
              <WorkbenchPanelTile
                key={panel.id}
                panel={panel}
                runtime={runtime}
                isFocused={panel.id === focusedPanel?.id}
                onFocus={handleFocusPanel}
                onRetry={handleRetry}
              />
            );
          })}
        </section>

        <aside
          aria-label="Zero-row chart assistant"
          className={cn(
            "flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm",
            layout === "contained"
              ? "h-[580px] xl:sticky xl:top-[calc(var(--header,61px)+16px)] xl:h-[calc(100dvh-var(--header,61px)-56px-32px)] xl:min-h-[520px] xl:max-h-[840px]"
              : "max-h-[760px] xl:sticky xl:top-20",
          )}
        >
          {/* Pinned rail header with single zero-row guarantee + mode tabs */}
          <div className="flex shrink-0 flex-col gap-2.5 border-b px-4 pt-3.5 pb-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <Sparkles aria-hidden="true" className="size-4 text-muted-foreground" />
                <span>Assistant</span>
              </div>
              <Badge
                variant="secondary"
                data-testid="rows-sent-badge"
                title="Verified against the local model payload: dataset rows are omitted by design."
                className="font-mono text-[11px]"
              >
                rows sent to model: {rowsSentToModel}
              </Badge>
            </div>

            {showCrimeSandbox ? (
              <div
                role="tablist"
                aria-label="Assistant mode"
                className="grid grid-cols-2 rounded-lg bg-muted p-0.5"
              >
                <button
                  ref={editTabRef}
                  id={editTabId}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "edit"}
                  aria-controls={editPanelId}
                  tabIndex={activeTab === "edit" ? 0 : -1}
                  onClick={() => setActiveTab("edit")}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight" || e.key === "End") {
                      e.preventDefault();
                      setActiveTab("crimes");
                      crimesTabRef.current?.focus();
                    }
                  }}
                  className={cn(
                    "cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    activeTab === "edit"
                      ? "bg-card text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Edit board
                </button>
                <button
                  ref={crimesTabRef}
                  id={crimesTabId}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "crimes"}
                  aria-controls={crimesPanelId}
                  tabIndex={activeTab === "crimes" ? 0 : -1}
                  onClick={() => setActiveTab("crimes")}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft" || e.key === "Home") {
                      e.preventDefault();
                      setActiveTab("edit");
                      editTabRef.current?.focus();
                    }
                  }}
                  className={cn(
                    "cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    activeTab === "crimes"
                      ? "bg-card text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Try to break it
                </button>
              </div>
            ) : null}
          </div>

          {/* Tab 1: Edit board (contained scrollable thread + pinned composer) */}
          <div
            id={editPanelId}
            role="tabpanel"
            aria-labelledby={editTabId}
            hidden={showCrimeSandbox && activeTab !== "edit"}
            className={cn(
              "min-h-0 flex-1 flex-col",
              showCrimeSandbox && activeTab !== "edit" ? "hidden" : "flex",
            )}
          >
            {/* Selected card header + deterministic browser insights */}
            <div className="flex shrink-0 flex-col gap-2 border-b bg-muted/25 px-4 py-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">
                    Editing:{" "}
                    <span data-testid="focused-card-title">
                      {focusedSpec?.title ?? "Select a card"}
                    </span>
                  </p>
                  {focusedSpec ? (
                    <p
                      data-testid="focused-card-meta"
                      className="font-mono text-[11px] text-muted-foreground"
                    >
                      type: {focusedSpec.type}
                      {focusedSpec.type === "bar" ? ` (${focusedSpec.orientation})` : ""} · variant:{" "}
                      {focusedSpec.presentation?.variant ?? "default"}
                    </p>
                  ) : null}
                </div>
                {canUndo ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => runReset()}
                    aria-label="Reset selected card"
                    title="Reset to default presentation"
                  >
                    <RotateCcw aria-hidden="true" />
                  </Button>
                ) : null}
              </div>

              {focusedInsights ? <ChartInsightsStrip insights={focusedInsights} compact /> : null}
            </div>

            {/* Scrollable conversation / edit history + prompt payload inspector */}
            <div
              // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable thread must be keyboard reachable
              tabIndex={0}
              className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-y-contain px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <p role="status" aria-live="polite" className="sr-only">
                {announcement}
              </p>

              {log.length > 0 ? (
                <ul
                  aria-label="Assistant edit history"
                  data-testid="assistant-log"
                  className="flex flex-col gap-2"
                >
                  {log.map((entry) => (
                    <li
                      key={entry.id}
                      className={cn(
                        "flex flex-col gap-1 rounded-lg border p-2.5 text-xs",
                        entry.status === "refused"
                          ? "border-destructive/50 bg-background"
                          : "border-border bg-muted/40",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-medium text-foreground">“{entry.prompt}”</span>
                        {entry.status === "refused" ? (
                          <Badge
                            variant="outline"
                            className="border-destructive/60 font-mono text-[10px] text-destructive"
                          >
                            {entry.code ?? "CHART_INVALID"}
                          </Badge>
                        ) : entry.status === "applied" ? (
                          <Badge variant="secondary" className="font-mono text-[10px]">
                            0 refetch
                          </Badge>
                        ) : null}
                      </div>
                      <p
                        className={cn(
                          "leading-5",
                          entry.status === "refused" ? "text-destructive" : "text-muted-foreground",
                        )}
                      >
                        {entry.status === "refused"
                          ? `Refused. ${entry.message} Kept the last valid chart.`
                          : entry.message}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs leading-5 text-muted-foreground">
                  Click any chart tile to select it, then pick a quick edit or type a presentation
                  change below. Local parser · schema metadata only.
                </p>
              )}

              {/* Prompt payload inspector (single badge stays in header, never duplicated) */}
              <div className="flex flex-col gap-2 border-t pt-2.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-expanded={inspectorOpen}
                  aria-controls={inspectorId}
                  onClick={() => setInspectorOpen((open) => !open)}
                  className="h-8 w-full justify-between px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <EyeOff aria-hidden="true" className="size-3.5" />
                    Prompt Inspector
                  </span>
                  {inspectorOpen ? (
                    <ChevronUp aria-hidden="true" className="size-3.5" />
                  ) : (
                    <ChevronDown aria-hidden="true" className="size-3.5" />
                  )}
                </Button>

                {inspectorOpen ? (
                  <div
                    id={inspectorId}
                    data-testid="prompt-inspector"
                    className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-2.5"
                  >
                    <p className="text-[11px] leading-4 text-muted-foreground">
                      Local payload built for{" "}
                      <span className="font-medium text-foreground">
                        {focusedSpec?.title ?? "this card"}
                      </span>
                      : schema, row count, completeness, spec, and row-free descriptors. Zero cell
                      values.
                    </p>
                    <pre
                      data-testid="prompt-inspector-json"
                      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be keyboard reachable
                      tabIndex={0}
                      className="max-h-56 overflow-auto rounded-md border bg-card p-2.5 font-mono text-[11px] leading-5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <code>
                        {modelPayload
                          ? JSON.stringify(modelPayload, null, 2)
                          : "// Loading focused dataset metadata…"}
                      </code>
                    </pre>
                    {wireInspectorSlot ? <div className="pt-1">{wireInspectorSlot}</div> : null}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Pinned bottom composer dock: <= 3 contextual quick chips + honest input */}
            <div className="flex shrink-0 flex-col gap-2 border-t bg-card p-3">
              <fieldset
                className="m-0 flex flex-wrap gap-1.5 border-0 p-0"
                aria-label="Contextual quick edits"
              >
                {contextualChips.map((chip) => (
                  <Button
                    key={chip.label}
                    type="button"
                    size="xs"
                    variant="outline"
                    className={cn(
                      "h-auto whitespace-normal py-1 text-left",
                      chip.invalidDemo &&
                        "border-destructive/40 text-destructive hover:text-destructive",
                    )}
                    disabled={focusedRuntime?.status !== "ready"}
                    onClick={() => runPrompt(chip.prompt)}
                  >
                    {chip.label}
                  </Button>
                ))}
              </fieldset>

              <form onSubmit={handleSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  aria-label="Presentation edit prompt"
                  placeholder='Try "make it a line"'
                  className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm"
                />
                <Button
                  type="submit"
                  size="icon-sm"
                  aria-label="Apply edit"
                  disabled={!promptInput.trim() || focusedRuntime?.status !== "ready"}
                >
                  <ArrowUp aria-hidden="true" />
                </Button>
              </form>
            </div>
          </div>

          {/* Tab 2: Try to break it (5 Chart Crimes embedded inside the rail) */}
          {showCrimeSandbox ? (
            <div
              id={crimesPanelId}
              role="tabpanel"
              aria-labelledby={crimesTabId}
              hidden={activeTab !== "crimes"}
              tabIndex={activeTab === "crimes" ? 0 : -1}
              className={cn(
                "min-h-0 flex-1 overflow-y-auto overscroll-y-contain p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                activeTab !== "crimes" && "hidden",
              )}
            >
              <ChartCrimesSandbox variant="embedded" footer={wireInspectorSlot} />
            </div>
          ) : null}
        </aside>
      </div>
    </section>
  );
}

const WorkbenchPanelTile = React.memo(function WorkbenchPanelTile({
  panel,
  runtime,
  isFocused,
  onFocus,
  onRetry,
}: {
  panel: WorkbenchPanel;
  runtime: PanelRuntime;
  isFocused: boolean;
  onFocus: (id: string) => void;
  onRetry: () => void;
}) {
  const dataset = runtime.dataset ?? placeholderDataset(panel);

  const selectButton = (
    <Button
      type="button"
      size="xs"
      variant={isFocused ? "secondary" : "ghost"}
      aria-pressed={isFocused}
      aria-current={isFocused ? "true" : undefined}
      aria-label={
        isFocused
          ? `Editing ${runtime.spec.title} in assistant`
          : `Select ${runtime.spec.title} for editing`
      }
      onClick={(event) => {
        event.stopPropagation();
        onFocus(panel.id);
      }}
      className={cn(
        "h-7 px-2 text-xs",
        !isFocused &&
          "opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 [@media(hover:none)]:opacity-100",
      )}
    >
      {isFocused
        ? runtime.historySize > 0
          ? `Editing · ${runtime.historySize}`
          : "Editing"
        : "Edit"}
    </Button>
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: pointer shortcut mirrors the accessible header Edit button
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard users select via the header Edit button inside CardAction
    <div
      data-panel-id={panel.id}
      data-focused={isFocused ? "true" : "false"}
      onClick={() => onFocus(panel.id)}
      className={cn("group/tile min-w-0", panel.className)}
    >
      <ChartView
        key={viewKey(panel.id, runtime.spec)}
        dataset={dataset}
        spec={runtime.spec}
        size={runtime.spec.type === "kpi" ? "sm" : "md"}
        status={
          runtime.status === "loading" && !runtime.dataset
            ? "loading"
            : runtime.status === "error"
              ? "error"
              : "ready"
        }
        error={runtime.error ? { message: runtime.error, retryable: true } : undefined}
        stale={runtime.stale ?? false}
        onRetry={onRetry}
        actions={selectButton}
        className={cn(
          "min-w-0 transition-[box-shadow,border-color]",
          "[&_[data-slot=card-title]]:line-clamp-2 [&_[data-slot=card-title]]:whitespace-normal",
          "[&_[data-slot=card-footer]_[data-slot=badge][data-variant=secondary]]:hidden",
          isFocused
            ? "border-ring/70 ring-2 ring-ring"
            : "cursor-pointer hover:border-foreground/25",
        )}
      />
    </div>
  );
});

function getContextualChips(
  spec: ChartSpec | undefined,
  dataset: ChartDataset | undefined,
): ContextualChip[] {
  if (!spec) return [];
  const multiRow = (dataset?.rows.length ?? 2) > 1;
  switch (spec.type) {
    case "funnel":
      return [
        { label: "Switch to horizontal bars", prompt: "Switch to horizontal bars" },
        { label: "Toggle gradient", prompt: "Toggle gradient" },
        { label: "Try invalid: Switch to KPI", prompt: "Switch to KPI", invalidDemo: true },
      ];
    case "combo":
      return [
        { label: "Show as line", prompt: "Show as line" },
        { label: "Toggle gradient", prompt: "Toggle gradient" },
        { label: "Try invalid: Switch to KPI", prompt: "Switch to KPI", invalidDemo: true },
      ];
    case "waterfall":
      return [
        { label: "Switch to horizontal bars", prompt: "Switch to horizontal bars" },
        { label: "Toggle hatched", prompt: "Toggle hatched" },
        { label: "Try invalid: Show as donut", prompt: "Show as donut", invalidDemo: true },
      ];
    case "heatmap":
      return [
        { label: "Toggle dotted", prompt: "Toggle dotted" },
        { label: "Switch to table", prompt: "Switch to table" },
        { label: "Try invalid: Switch to KPI", prompt: "Switch to KPI", invalidDemo: true },
      ];
    case "bar":
      return [
        spec.orientation === "vertical"
          ? { label: "Switch to horizontal bars", prompt: "Switch to horizontal bars" }
          : { label: "Switch to vertical bars", prompt: "Switch to vertical bars" },
        { label: "Toggle gradient", prompt: "Toggle gradient" },
        multiRow
          ? { label: "Try invalid: Switch to KPI", prompt: "Switch to KPI", invalidDemo: true }
          : { label: "Switch to table", prompt: "Switch to table" },
      ];
    case "line":
      return [
        { label: "Make it a bar", prompt: "Make it a bar" },
        { label: "Toggle dashed", prompt: "Toggle dashed" },
        { label: "Try invalid: Switch to KPI", prompt: "Switch to KPI", invalidDemo: true },
      ];
    case "area":
      return [
        { label: "Make it a bar", prompt: "Make it a bar" },
        { label: "Toggle gradient", prompt: "Toggle gradient" },
        { label: "Try invalid: Switch to KPI", prompt: "Switch to KPI", invalidDemo: true },
      ];
    case "donut":
      return [
        { label: "Switch to horizontal bars", prompt: "Switch to horizontal bars" },
        { label: "Toggle gradient", prompt: "Toggle gradient" },
        { label: "Try invalid: Switch to KPI", prompt: "Switch to KPI", invalidDemo: true },
      ];
    case "kpi":
      return spec.trend
        ? [
            { label: "Toggle gradient", prompt: "Toggle gradient" },
            { label: "Show as line", prompt: "Show as line" },
            { label: "Switch to table", prompt: "Switch to table" },
          ]
        : [
            { label: "Toggle gradient", prompt: "Toggle gradient" },
            { label: "Switch to table", prompt: "Switch to table" },
            { label: "Reset", prompt: "Reset" },
          ];
    case "table":
      return [
        { label: "Make it a bar", prompt: "Make it a bar" },
        { label: "Reset", prompt: "Reset" },
        { label: "Try invalid: Switch to KPI", prompt: "Switch to KPI", invalidDemo: true },
      ];
    default:
      return [
        { label: "Switch to table", prompt: "Switch to table" },
        { label: "Reset", prompt: "Reset" },
      ];
  }
}

type PromptAction =
  | { kind: "undo" }
  | { kind: "reset" }
  | { kind: "edit"; edit: ChartEdit; summary: string }
  | { kind: "unknown" };

function resolvePromptAction(
  prompt: string,
  dataset: ChartDataset,
  current: ChartSpec,
): PromptAction {
  const text = prompt.trim().replace(/^try\s+invalid:\s*/i, "");
  if (/^\s*undo\b/i.test(text)) return { kind: "undo" };
  if (/^\s*reset\b/i.test(text)) return { kind: "reset" };

  if (/\bhorizontal\b/i.test(text)) {
    return {
      kind: "edit",
      edit: { op: "replaceSpec", value: buildBarSpec(dataset, current, "horizontal") },
      summary: "Switched to horizontal bars",
    };
  }
  if (/\bvertical\b/i.test(text)) {
    return {
      kind: "edit",
      edit: { op: "replaceSpec", value: buildBarSpec(dataset, current, "vertical") },
      summary: "Switched to vertical bars",
    };
  }

  for (const variant of ["gradient", "hatched", "dotted", "dashed", "glow"] as const) {
    if (new RegExp(`\\b${variant}\\b`, "i").test(text)) {
      const next: Variant = current.presentation?.variant === variant ? "default" : variant;
      return {
        kind: "edit",
        edit: { op: "setVariant", value: next },
        summary: next === "default" ? `Cleared ${variant} variant` : `Applied ${variant} variant`,
      };
    }
  }

  if (/\b(clear\s+sort|unsort)\b/i.test(text)) {
    return {
      kind: "edit",
      edit: { op: "setSort", value: null },
      summary: "Cleared custom sort",
    };
  }
  if (/\bsort\b.*\b(asc|ascending|lowest|smallest)\b|\bascending\b/i.test(text)) {
    return {
      kind: "edit",
      edit: { op: "setSort", value: { by: "value", direction: "asc" } },
      summary: "Sorted ascending by value",
    };
  }
  if (/\bsort\b.*\b(category|alpha|alphabetical|name)\b/i.test(text)) {
    return {
      kind: "edit",
      edit: { op: "setSort", value: { by: "category", direction: "asc" } },
      summary: "Sorted alphabetically by category",
    };
  }
  if (/\bsort\b|\bdescending\b|\bhighest\b|\blargest\b/i.test(text)) {
    return {
      kind: "edit",
      edit: { op: "setSort", value: { by: "value", direction: "desc" } },
      summary: "Sorted descending by value",
    };
  }

  const paletteMatch =
    /\b(categorical|sequential|diverging|default)\b.*\bpalette\b|\bpalette\b.*\b(categorical|sequential|diverging|default)\b/i.exec(
      text,
    );
  if (paletteMatch) {
    const value = (paletteMatch[1] ?? paletteMatch[2])!.toLowerCase() as
      | "default"
      | "categorical"
      | "sequential"
      | "diverging";
    return {
      kind: "edit",
      edit: { op: "setPalette", value },
      summary: `Switched palette to ${value}`,
    };
  }

  if (/\bhide\s+legend\b/i.test(text)) {
    return { kind: "edit", edit: { op: "setLegend", value: "hide" }, summary: "Hid legend" };
  }
  if (/\bshow\s+legend\b/i.test(text)) {
    return { kind: "edit", edit: { op: "setLegend", value: "show" }, summary: "Showed legend" };
  }

  if (/\btable\b/i.test(text)) {
    const next: ChartSpec = {
      ...baseFields(current, dataset.id, "table"),
      type: "table",
      columns: dataset.fields.map((f) => f.id),
    };
    return {
      kind: "edit",
      edit: { op: "replaceSpec", value: next },
      summary: "Switched to exact-value table",
    };
  }

  if (/\bfunnel\b/i.test(text)) {
    const option = chartTypeOptions(dataset, current).find((o) => o.type === "funnel")?.spec;
    const candidate: ChartSpec = option ?? {
      ...baseFields(current, dataset.id, "funnel"),
      type: "funnel",
      stage: pickDimension(dataset, current).id,
      value: pickMeasure(dataset, current).id,
      showConversion: true,
    };
    return {
      kind: "edit",
      edit: { op: "replaceSpec", value: candidate },
      summary: "Switched to conversion funnel",
    };
  }

  if (/\b(donut|pie)\b/i.test(text)) {
    const option = chartTypeOptions(dataset, current).find((o) => o.type === "donut")?.spec;
    const candidate: ChartSpec = option ?? {
      ...baseFields(current, dataset.id, "donut"),
      type: "donut",
      category: pickDimension(dataset, current).id,
      value: pickMeasure(dataset, current).id,
    };
    return {
      kind: "edit",
      edit: { op: "replaceSpec", value: candidate },
      summary: "Switched to donut chart",
    };
  }

  if (/\bline\b/i.test(text)) {
    const option = chartTypeOptions(dataset, current).find((o) => o.type === "line")?.spec;
    const candidate: ChartSpec = option ?? {
      ...baseFields(current, dataset.id, "line"),
      type: "line",
      x: pickDimension(dataset, current).id,
      measures: [pickMeasure(dataset, current).id],
    };
    return {
      kind: "edit",
      edit: { op: "replaceSpec", value: candidate },
      summary: "Switched to line chart",
    };
  }

  if (/\barea\b/i.test(text)) {
    const option = chartTypeOptions(dataset, current).find((o) => o.type === "area")?.spec;
    const candidate: ChartSpec = option ?? {
      ...baseFields(current, dataset.id, "area"),
      type: "area",
      x: pickDimension(dataset, current).id,
      measures: [pickMeasure(dataset, current).id],
    };
    return {
      kind: "edit",
      edit: { op: "replaceSpec", value: candidate },
      summary: "Switched to area chart",
    };
  }

  if (/\bwaterfall\b/i.test(text)) {
    const candidate: ChartSpec = {
      ...baseFields(current, dataset.id, "waterfall"),
      type: "waterfall",
      category: pickDimension(dataset, current).id,
      value: pickMeasure(dataset, current).id,
    };
    return {
      kind: "edit",
      edit: { op: "replaceSpec", value: candidate },
      summary: "Switched to waterfall variance bridge",
    };
  }

  if (/\bkpi\b/i.test(text)) {
    const candidate: ChartSpec = {
      ...baseFields(current, dataset.id, "kpi"),
      type: "kpi",
      value: pickMeasure(dataset, current).id,
    };
    return {
      kind: "edit",
      edit: { op: "replaceSpec", value: candidate },
      summary: "Switched to KPI",
    };
  }

  if (/\bbars?\b/i.test(text)) {
    return {
      kind: "edit",
      edit: { op: "replaceSpec", value: buildBarSpec(dataset, current, "vertical") },
      summary: "Switched to bar chart",
    };
  }

  return { kind: "unknown" };
}

function buildBarSpec(
  dataset: ChartDataset,
  current: ChartSpec,
  orientation: "vertical" | "horizontal",
): ChartSpec {
  if (current.type === "bar") {
    return { ...current, orientation };
  }
  if (current.type === "line" || current.type === "area") {
    return {
      ...baseFields(current, dataset.id, "bar"),
      type: "bar",
      category: current.x,
      measures: current.measures,
      ...(current.series ? { series: current.series } : {}),
      orientation,
      stacking: "none",
    };
  }
  if (current.type === "donut" || current.type === "waterfall") {
    return {
      ...baseFields(current, dataset.id, "bar"),
      type: "bar",
      category: current.category,
      measures: [current.value],
      orientation,
      stacking: "none",
    };
  }
  if (current.type === "funnel") {
    return {
      ...baseFields(current, dataset.id, "bar"),
      type: "bar",
      category: current.stage,
      measures: [current.value],
      orientation,
      stacking: "none",
    };
  }
  if (current.type === "combo") {
    return {
      ...baseFields(current, dataset.id, "bar"),
      type: "bar",
      category: current.category,
      measures: current.barMeasures,
      orientation,
      stacking: "none",
    };
  }
  const suggested = chartTypeOptions(dataset, current).find((o) => o.type === "bar")?.spec;
  if (suggested && suggested.type === "bar") {
    return { ...suggested, orientation };
  }
  return {
    ...baseFields(current, dataset.id, "bar"),
    type: "bar",
    category: pickDimension(dataset, current).id,
    measures: [pickMeasure(dataset, current).id],
    orientation,
    stacking: "none",
  };
}

function baseFields(current: ChartSpec, datasetId: string, targetType: ChartSpec["type"]) {
  const presentation = { ...(current.presentation ?? {}) };
  if (presentation.variant && !SUPPORTED_VARIANTS[targetType].includes(presentation.variant)) {
    presentation.variant = "default";
  }
  if (
    targetType === "table" ||
    targetType === "kpi" ||
    targetType === "donut" ||
    targetType === "scatter" ||
    targetType === "funnel" ||
    targetType === "heatmap"
  ) {
    delete presentation.sort;
  }
  return {
    schemaVersion: "1" as const,
    id: current.id,
    datasetId,
    title: current.title,
    ...(current.description ? { description: current.description } : {}),
    ...(Object.keys(presentation).length > 0 ? { presentation } : {}),
  };
}

function pickDimension(dataset: ChartDataset, current: ChartSpec): Field {
  if (
    current.type === "bar" ||
    current.type === "donut" ||
    current.type === "waterfall" ||
    current.type === "combo"
  ) {
    const found = dataset.fields.find((f) => f.id === current.category);
    if (found) return found;
  }
  if (current.type === "funnel") {
    const found = dataset.fields.find((f) => f.id === current.stage);
    if (found) return found;
  }
  if (current.type === "line" || current.type === "area" || current.type === "heatmap") {
    const found = dataset.fields.find((f) => f.id === current.x);
    if (found) return found;
  }
  if (current.type === "kpi" && current.trend) {
    const found = dataset.fields.find((f) => f.id === current.trend?.x);
    if (found) return found;
  }
  return dataset.fields.find((f) => f.role === "dimension") ?? dataset.fields[0]!;
}

function pickMeasure(dataset: ChartDataset, current: ChartSpec): Field {
  if (current.type === "bar" || current.type === "line" || current.type === "area") {
    const found = dataset.fields.find((f) => f.id === current.measures[0]);
    if (found) return found;
  }
  if (current.type === "combo") {
    const found = dataset.fields.find((f) => f.id === current.barMeasures[0]);
    if (found) return found;
  }
  if (
    current.type === "donut" ||
    current.type === "kpi" ||
    current.type === "waterfall" ||
    current.type === "funnel" ||
    current.type === "heatmap"
  ) {
    const found = dataset.fields.find((f) => f.id === current.value);
    if (found) return found;
  }
  return (
    dataset.fields.find((f) => f.role === "measure") ??
    dataset.fields.find((f) => f.type === "number" || f.type === "decimal") ??
    dataset.fields[0]!
  );
}

function bindSpec(panel: WorkbenchPanel, datasetId: string): ChartSpec {
  return { ...panel.spec, datasetId } as ChartSpec;
}

function reconcileSpec(
  panel: WorkbenchPanel,
  previous: ChartSpec | undefined,
  dataset: ChartDataset,
): ChartSpec {
  if (previous) {
    const candidate = { ...previous, datasetId: dataset.id } as ChartSpec;
    if (validateChart(dataset, candidate).ok) return candidate;
  }
  return bindSpec(panel, dataset.id);
}

function viewKey(panelId: string, spec: ChartSpec): string {
  return spec.type === "bar"
    ? `${panelId}-${spec.type}-${spec.orientation}`
    : `${panelId}-${spec.type}`;
}

function placeholderDataset(panel: WorkbenchPanel): ChartDataset {
  return {
    schemaVersion: "1",
    id: `${panel.resource}-pending`,
    fields: [{ id: "pending", label: "Pending", type: "string", role: "unknown", nullable: true }],
    rows: [],
    grain: "unknown",
    completeness: { status: "unknown", returnedRows: 0 },
    source: { provider: "custom", retrievedAt: "1970-01-01T00:00:00Z" },
    warnings: [],
  };
}
