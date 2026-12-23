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
  className?: string;
}

type PanelState = {
  dataset?: ChartDataset;
  status: "loading" | "ready" | "error";
  error?: string;
  stale?: boolean;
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
  className,
}: AnalyticsOverviewProps) {
  const [region, setRegion] = React.useState<string>("");
  const [state, setState] = React.useState<Record<string, PanelState>>({});
  const [reload, setReload] = React.useState(0);

  React.useEffect(() => {
    void reload;
    const controller = new AbortController();
    const filters = region ? { region } : {};
    setState((prev) =>
      Object.fromEntries(
        panels.map((p) => [
          p.id,
          prev[p.id]?.dataset
            ? { ...prev[p.id]!, status: "loading" as const }
            : { status: "loading" as const },
        ]),
      ),
    );
    for (const p of panels) {
      query(p.resource, filters, controller.signal).then(
        (dataset) => setState((prev) => ({ ...prev, [p.id]: { dataset, status: "ready" } })),
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setState((prev) => ({
            ...prev,
            [p.id]: {
              ...(prev[p.id]?.dataset ? { dataset: prev[p.id]!.dataset, stale: true } : {}),
              status: "error",
              error: error instanceof Error ? error.message : "The request failed.",
            },
          }));
        },
      );
    }
    return () => controller.abort();
  }, [panels, query, region, reload]);

  const busy = Object.values(state).some((s) => s.status === "loading");

  return (
    <section
      className={cn("flex flex-col gap-6", className)}
      aria-labelledby="overview-title"
      aria-busy={busy}
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 id="overview-title" className="text-2xl font-semibold tracking-tight">
          {title}
        </h2>
        {regions ? (
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Region</span>
            <select
              className="h-9 rounded-md border bg-background px-2"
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
            <span className="text-xs text-muted-foreground">server filter</span>
          </label>
        ) : null}
      </div>
      <div className="grid gap-4 md:grid-cols-6">
        {panels.map((p) => {
          const s = state[p.id] ?? { status: "loading" as const };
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
              className={cn("min-w-0", p.className)}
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
