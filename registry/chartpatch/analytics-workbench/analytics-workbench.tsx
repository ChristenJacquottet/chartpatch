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
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Filter,
  RotateCcw,
  Sparkles,
  Undo2,
} from "lucide-react";
import * as React from "react";
import { ChartCrimesSandbox } from "@/components/chartpatch/analytics-workbench/workbench-crimes";
import { ChartInsightsStrip } from "@/components/chartpatch/chart-insights/chart-insights";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  /** Render the interactive "Try 5 Chart Crimes" validator sandbox below the split view. */
  showCrimeSandbox?: boolean;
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

const QUICK_PROMPTS = [
  "Switch to horizontal bars",
  "Toggle gradient",
  "Sort descending",
  "Show as donut",
  "Show as line",
  "Switch to table",
  "Switch to KPI",
] as const;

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
 * Split-view AI + BI Dashboard Workbench: governed multi-chart dashboard with deterministic
 * insights on the left, zero-row presentation assistant with 10-step Undo and Prompt Inspector
 * on the right, and an interactive 5 Chart Crimes validator sandbox below.
 */
export function AnalyticsWorkbench({
  title = "Executive workbench",
  subtitle = "Click any card to focus it. Presentation edits stay local with zero refetch; global filters run governed queries.",
  panels,
  regions,
  channels,
  initialFocusedPanelId,
  query = workbenchQuery,
  initialDatasets,
  showCrimeSandbox = true,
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
  const [log, setLog] = React.useState<AssistantEntry[]>([]);
  const [announcement, setAnnouncement] = React.useState("");

  const historiesRef = React.useRef<Map<string, ChartHistory>>(new Map());
  const skipInitialFetchRef = React.useRef(
    Boolean(initialDatasets && panels.every((p) => initialDatasets[p.id])),
  );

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
  const focusedPanel = panels.find((p) => p.id === focusedId) ?? panels[0];
  const focusedRuntime = focusedPanel ? state[focusedPanel.id] : undefined;
  const focusedDataset = focusedRuntime?.dataset;
  const focusedSpec = focusedRuntime?.spec;

  const focusedInsights = React.useMemo(() => {
    if (!focusedDataset || !focusedSpec) return null;
    return summarizeInsights(focusedDataset, focusedSpec);
  }, [focusedDataset, focusedSpec]);

  const modelPayload = React.useMemo(() => {
    if (!focusedDataset || !focusedSpec || !focusedInsights) return null;
    return buildWorkbenchModelPayload(focusedDataset, focusedSpec, focusedInsights);
  }, [focusedDataset, focusedSpec, focusedInsights]);

  const inspectorId = React.useId();
  const titleId = React.useId();

  const appendLog = React.useCallback((entry: Omit<AssistantEntry, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setLog((prev) => [{ ...entry, id }, ...prev].slice(0, 8));
    setAnnouncement(entry.message);
  }, []);

  const handleFocusPanel = React.useCallback((id: string) => {
    setFocusedId(id);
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
            'Try "Switch to horizontal bars", "Toggle gradient", "Sort descending", "Show as donut", "Show as line", "Switch to table", "Switch to KPI", or "Undo". Data filters run via the Region control.',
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

  return (
    <section
      className={cn("flex min-w-0 flex-col gap-6", className)}
      aria-labelledby={titleId}
      aria-busy={busy}
    >
      {/* Top governed toolbar */}
      <div className="flex flex-col gap-4 rounded-xl border bg-card p-4 text-card-foreground">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id={titleId} className="text-xl font-semibold tracking-tight">
              {title}
            </h2>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              data-testid="governed-query-count"
              className="font-mono text-xs"
            >
              Governed queries: {governedQueries}
            </Badge>
            <Badge variant="secondary" data-testid="local-edit-count" className="font-mono text-xs">
              Local edits (0 refetch): {localEdits}
            </Badge>
          </div>
        </div>

        {regions || channels ? (
          <div className="flex flex-wrap items-center gap-3 border-t pt-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Filter aria-hidden="true" className="size-3.5" />
              Governed server filters
            </span>
            {regions ? (
              <label className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Region</span>
                <select
                  className="h-9 rounded-md border bg-background px-2.5 text-sm text-foreground"
                  value={region}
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
              <label className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Channel</span>
                <select
                  className="h-9 rounded-md border bg-background px-2.5 text-sm text-foreground"
                  value={channel}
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
        ) : null}
      </div>

      {/* Main split view: left executive dashboard, right zero-row assistant + prompt inspector */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
        <section
          aria-label="Executive dashboard"
          className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-6"
        >
          {panels.map((panel) => {
            const runtime = state[panel.id] ?? {
              spec: bindSpec(panel, `${panel.resource}-pending`),
              historySize: 0,
              status: "loading" as const,
            };
            return (
              <WorkbenchPanelCard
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
          className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-20"
        >
          <Card className="min-w-0 gap-4 py-5">
            <CardHeader className="px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles aria-hidden="true" className="size-4" />
                  Zero-row assistant
                </CardTitle>
                <Badge variant="secondary" className="font-mono text-[11px]">
                  rows sent to model: 0
                </Badge>
              </div>
              <CardDescription>
                Edits run locally through <code className="font-mono text-xs">ChartHistory</code>{" "}
                with {LIMITS.undoRevisions}-step Undo and zero data refetch.
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4 px-5">
              {/* Focused panel banner + Undo/Reset */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    Focused card
                  </p>
                  <p
                    data-testid="focused-card-title"
                    className="truncate text-sm font-semibold text-foreground"
                  >
                    {focusedSpec?.title ?? "Select a card"}
                  </p>
                  {focusedSpec ? (
                    <p className="font-mono text-[11px] text-muted-foreground">
                      type: {focusedSpec.type}
                      {focusedSpec.type === "bar" ? ` (${focusedSpec.orientation})` : ""} · variant:{" "}
                      {focusedSpec.presentation?.variant ?? "default"}
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!focusedRuntime || focusedRuntime.historySize === 0}
                    onClick={() => runUndo()}
                  >
                    <Undo2 aria-hidden="true" />
                    Undo
                    {focusedRuntime && focusedRuntime.historySize > 0
                      ? ` (${focusedRuntime.historySize})`
                      : ""}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={!focusedRuntime || focusedRuntime.historySize === 0}
                    onClick={() => runReset()}
                    aria-label="Reset focused card"
                  >
                    <RotateCcw aria-hidden="true" />
                  </Button>
                </div>
              </div>

              {/* Quick prompt chips */}
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Quick presentation edits
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((chip) => (
                    <Button
                      key={chip}
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-auto whitespace-normal py-1 text-left"
                      disabled={focusedRuntime?.status !== "ready"}
                      onClick={() => runPrompt(chip)}
                    >
                      {chip}
                    </Button>
                  ))}
                </div>
              </div>

              {/* Natural-language prompt input */}
              <form onSubmit={handleSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  aria-label="Presentation edit prompt"
                  placeholder="Switch to horizontal bars, Toggle gradient…"
                  className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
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

              <p role="status" aria-live="polite" className="sr-only">
                {announcement}
              </p>

              {/* Activity feed */}
              {log.length > 0 ? (
                <ul
                  aria-label="Assistant edit history"
                  data-testid="assistant-log"
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be keyboard reachable
                  tabIndex={0}
                  className="flex max-h-56 flex-col gap-2 overflow-y-auto pr-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
                  Pick a prompt chip or type an edit above to restyle{" "}
                  <span className="font-medium text-foreground">
                    {focusedSpec?.title ?? "the focused card"}
                  </span>{" "}
                  without querying the server.
                </p>
              )}

              {/* Built-in Prompt Inspector drawer */}
              <div className="flex flex-col gap-2 border-t pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-expanded={inspectorOpen}
                  aria-controls={inspectorId}
                  onClick={() => setInspectorOpen((open) => !open)}
                  className="w-full justify-between"
                >
                  <span className="inline-flex items-center gap-2">
                    <EyeOff aria-hidden="true" />
                    Prompt Inspector
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      rows sent to model: 0
                    </Badge>
                    {inspectorOpen ? (
                      <ChevronUp aria-hidden="true" className="size-4" />
                    ) : (
                      <ChevronDown aria-hidden="true" className="size-4" />
                    )}
                  </span>
                </Button>

                {inspectorOpen ? (
                  <div
                    id={inspectorId}
                    data-testid="prompt-inspector"
                    className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3"
                  >
                    <p className="text-xs text-muted-foreground">
                      Exact JSON context an LLM sees for{" "}
                      <span className="font-medium text-foreground">
                        {focusedSpec?.title ?? "this card"}
                      </span>
                      : schema metadata, row count, completeness, spec, and row-free descriptors.
                      Zero cell values.
                    </p>
                    <pre
                      data-testid="prompt-inspector-json"
                      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be keyboard reachable
                      tabIndex={0}
                      className="max-h-72 overflow-auto rounded-md border bg-card p-3 font-mono text-[11px] leading-5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <code>
                        {modelPayload
                          ? JSON.stringify(modelPayload, null, 2)
                          : "// Loading focused dataset metadata…"}
                      </code>
                    </pre>
                  </div>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>

      {showCrimeSandbox ? <ChartCrimesSandbox /> : null}
    </section>
  );
}

const WorkbenchPanelCard = React.memo(function WorkbenchPanelCard({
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
  const ready = runtime.status === "ready" && Boolean(runtime.dataset);

  const insights = React.useMemo(() => {
    if (!ready || !runtime.dataset) return null;
    return summarizeInsights(runtime.dataset, runtime.spec);
  }, [ready, runtime.dataset, runtime.spec]);

  return (
    <div
      data-panel-id={panel.id}
      data-focused={isFocused ? "true" : "false"}
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-xl border p-2 transition-colors",
        isFocused
          ? "border-primary bg-primary/[0.03] ring-2 ring-primary/25"
          : "border-transparent hover:border-border",
        panel.className,
      )}
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <Button
          type="button"
          size="xs"
          variant={isFocused ? "default" : "ghost"}
          aria-pressed={isFocused}
          onClick={() => onFocus(panel.id)}
          className="h-6 text-xs"
        >
          <Sparkles aria-hidden="true" />
          {isFocused ? (
            <>
              Focused in assistant
              <span className="sr-only"> ({runtime.spec.title})</span>
            </>
          ) : (
            <>
              Focus
              <span className="sr-only"> {runtime.spec.title} in assistant</span>
            </>
          )}
        </Button>
        {runtime.historySize > 0 ? (
          <Badge variant="outline" className="font-mono text-[10px]">
            {runtime.historySize} {runtime.historySize === 1 ? "edit" : "edits"}
          </Badge>
        ) : null}
      </div>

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
        className="min-w-0"
      />

      {insights ? <ChartInsightsStrip insights={insights} compact className="px-1" /> : null}
    </div>
  );
});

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
  const text = prompt.trim();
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
  if (current.type === "donut") {
    return {
      ...baseFields(current, dataset.id, "bar"),
      type: "bar",
      category: current.category,
      measures: [current.value],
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
    targetType === "scatter"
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
  if (current.type === "bar" || current.type === "donut" || current.type === "waterfall") {
    const found = dataset.fields.find((f) => f.id === current.category);
    if (found) return found;
  }
  if (current.type === "line" || current.type === "area") {
    const found = dataset.fields.find((f) => f.id === current.x);
    if (found) return found;
  }
  return dataset.fields.find((f) => f.role === "dimension") ?? dataset.fields[0]!;
}

function pickMeasure(dataset: ChartDataset, current: ChartSpec): Field {
  if (current.type === "bar" || current.type === "line" || current.type === "area") {
    const found = dataset.fields.find((f) => f.id === current.measures[0]);
    if (found) return found;
  }
  if (current.type === "donut" || current.type === "kpi" || current.type === "waterfall") {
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
