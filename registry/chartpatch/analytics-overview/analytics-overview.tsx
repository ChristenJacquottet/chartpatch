"use client";

import { type ChartDataset, type ChartSpec, validateDataset } from "@chartpatch/core";
import * as React from "react";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import { cn } from "@/lib/utils";

/** A spec without `datasetId`: the panel binds it to whatever dataset its query returns. */
export type PanelSpec = ChartSpec extends infer S
  ? S extends ChartSpec
    ? Omit<S, "datasetId">
    : never
  : never;

export interface OverviewPanel {
  id: string;
  /** Application resource key, resolved and authorized by your server. */
  resource: string;
  spec: PanelSpec;
  className?: string;
}

export interface OverviewFilters {
  region?: string;
}

export type OverviewQuery = (
  resource: string,
  filters: OverviewFilters,
  signal: AbortSignal,
) => Promise<ChartDataset>;

export interface AnalyticsOverviewProps {
  title?: string;
  panels: OverviewPanel[];
  /** Values for the server-side region filter. Omit to hide the filter. */
  regions?: string[];
  /** Defaults to POST /api/chartpatch/query. Every result is validated before it renders. */
  query?: OverviewQuery;
  /**
   * Authorization or tenant scope key. Changing it immediately clears prior rows and resets
   * filters before fetching fresh authorized data so rows never flash across viewers.
   */
  scopeKey?: string;
  /**
   * Pause queries and clear visible rows to loading skeletons while an upstream session or
   * scope transition is in flight.
   */
  suspended?: boolean;
  /** Optional left-aligned toolbar content (for example, a viewer or scope switcher). */
  toolbarStart?: React.ReactNode;
  /** Optional single-line status notice displayed on the board (for example, server-applied scope). */
  notice?: React.ReactNode;
  /** Tooltip explaining how the region filter runs. */
  filterHint?: string;
  /** Visually hide the section title when a parent page header already names the board. */
  hideTitle?: boolean;
  className?: string;
}

type PanelState = {
  dataset?: ChartDataset;
  status: "loading" | "ready" | "error";
  error?: string;
  stale?: boolean;
};

type BoardState = {
  scopeKey: string;
  panels: Record<string, PanelState>;
};

/** Calls the reference gateway. Replace it with your own data access. */
export const gatewayQuery: OverviewQuery = async (resource, filters, signal) => {
  const response = await fetch("/api/chartpatch/query", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ resource, filters }),
    signal,
  });
  const body = (await response.json()) as { dataset?: unknown; error?: { message?: string } };
  if (!response.ok) throw new Error(body.error?.message ?? `Request failed (${response.status}).`);
  const result = validateDataset(body.dataset);
  if (!result.ok) throw new Error("The server returned data that did not pass validation.");
  return result.value;
};

/**
 * Dashboard of KPI cards, a trend, a breakdown, and a table. The region filter is a governed
 * server query: changing it requests new data. Presentation changes inside cards never do.
 */
export function AnalyticsOverview({
  title = "Overview",
  panels,
  regions,
  query = gatewayQuery,
  scopeKey = "default",
  suspended = false,
  toolbarStart,
  notice,
  filterHint = "Filters run on the server and request fresh data.",
  hideTitle = false,
  className,
}: AnalyticsOverviewProps) {
  const [region, setRegion] = React.useState<string>("");
  const [board, setBoard] = React.useState<BoardState>({ scopeKey, panels: {} });
  const [reload, setReload] = React.useState(0);
  const titleId = React.useId();

  // Reset selected region whenever viewer/scope changes so restricted viewers never start on a denied filter.
  const prevScopeRef = React.useRef(scopeKey);
  if (prevScopeRef.current !== scopeKey) {
    prevScopeRef.current = scopeKey;
    if (region !== "") setRegion("");
  }

  React.useEffect(() => {
    void reload;
    if (suspended) {
      setBoard({ scopeKey, panels: {} });
      return;
    }

    const controller = new AbortController();
    const filters = region ? { region } : {};

    setBoard((prev) => {
      const sameScope = prev.scopeKey === scopeKey;
      return {
        scopeKey,
        panels: Object.fromEntries(
          panels.map((p) => {
            const existing = sameScope ? prev.panels[p.id] : undefined;
            return [
              p.id,
              existing?.dataset
                ? { ...existing, status: "loading" as const }
                : { status: "loading" as const },
            ];
          }),
        ),
      };
    });

    for (const p of panels) {
      query(p.resource, filters, controller.signal).then(
        (dataset) => {
          if (controller.signal.aborted) return;
          setBoard((prev) => {
            if (prev.scopeKey !== scopeKey) return prev;
            return {
              scopeKey,
              panels: {
                ...prev.panels,
                [p.id]: { dataset, status: "ready" },
              },
            };
          });
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setBoard((prev) => {
            if (prev.scopeKey !== scopeKey) return prev;
            const existing = prev.panels[p.id];
            return {
              scopeKey,
              panels: {
                ...prev.panels,
                [p.id]: {
                  ...(existing?.dataset ? { dataset: existing.dataset, stale: true } : {}),
                  status: "error",
                  error: error instanceof Error ? error.message : "The request failed.",
                },
              },
            };
          });
        },
      );
    }
    return () => controller.abort();
  }, [panels, query, region, reload, scopeKey, suspended]);

  // Synchronously hide previous scope's rows on the very first render of a scope switch or suspension.
  const visiblePanels = suspended || board.scopeKey !== scopeKey ? {} : board.panels;
  const busy =
    suspended ||
    board.scopeKey !== scopeKey ||
    panels.some((p) => (visiblePanels[p.id]?.status ?? "loading") === "loading");
  const hasFixtureSource = Object.values(visiblePanels).some(
    (s) => s.dataset?.source.provider === "fixture",
  );

  return (
    <section
      className={cn("flex flex-col gap-4", className)}
      aria-labelledby={titleId}
      aria-busy={busy}
    >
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
          {toolbarStart}
          {notice ? (
            <div
              data-testid="overview-scope-notice"
              className="text-xs font-medium text-muted-foreground"
            >
              {notice}
            </div>
          ) : null}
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
                disabled={suspended}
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
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-6">
        {panels.map((p) => {
          const s = visiblePanels[p.id] ?? { status: "loading" as const };
          const dataset = s.dataset ?? placeholder(p);
          return (
            <ChartView
              key={p.id}
              dataset={dataset}
              spec={{ ...p.spec, datasetId: dataset.id } as ChartSpec}
              size={p.spec.type === "kpi" ? "sm" : "md"}
              status={
                s.status === "loading" && !s.dataset
                  ? "loading"
                  : s.status === "error"
                    ? "error"
                    : "ready"
              }
              error={s.error ? { message: s.error, retryable: true } : undefined}
              stale={s.stale ?? false}
              onRetry={() => setReload((n) => n + 1)}
              className={cn(
                "min-w-0 [&_[data-slot=card-title]]:line-clamp-2 [&_[data-slot=card-title]]:whitespace-normal [&_[data-slot=card-footer]_[data-slot=badge][data-variant=secondary]]:hidden",
                p.className,
              )}
            />
          );
        })}
      </div>
    </section>
  );
}

function placeholder(p: OverviewPanel): ChartDataset {
  return {
    schemaVersion: "1",
    id: `${p.resource}-pending`,
    fields: [{ id: "pending", label: "Pending", type: "string", role: "unknown", nullable: true }],
    rows: [],
    grain: "unknown",
    completeness: { status: "unknown", returnedRows: 0 },
    source: { provider: "custom", retrievedAt: "1970-01-01T00:00:00Z" },
    warnings: [],
  };
}
