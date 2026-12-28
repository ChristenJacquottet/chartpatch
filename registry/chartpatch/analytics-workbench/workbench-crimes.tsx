"use client";

import {
  type ChartDataset,
  type ChartSpec,
  validateChart,
  validateDataset,
} from "@chartpatch/core";
import { CheckCircle2, RotateCcw, ShieldAlert, Wrench } from "lucide-react";
import * as React from "react";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface ChartCrime {
  id: string;
  label: string;
  title: string;
  charge: string;
  fixSummary: string;
  dataset: ChartDataset;
  badSpec: ChartSpec;
  safeSpec: ChartSpec;
}

const RETRIEVED_AT = "2026-10-31T12:00:00Z";

function syntheticDataset(input: ChartDataset): ChartDataset {
  const checked = validateDataset(input);
  return checked.ok ? checked.value : input;
}

const STACK_AVERAGES_DATASET = syntheticDataset({
  schemaVersion: "1",
  id: "synthetic-crime-stack-averages",
  fields: [
    { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
    { id: "channel", label: "Channel", type: "string", role: "dimension", nullable: false },
    {
      id: "win_rate",
      label: "Win rate",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "percent",
      percentScale: "whole",
      aggregation: "avg",
    },
  ],
  rows: [
    { region: "East", channel: "Online", win_rate: 42 },
    { region: "East", channel: "Retail", win_rate: 38 },
    { region: "West", channel: "Online", win_rate: 46 },
    { region: "West", channel: "Retail", win_rate: 35 },
    { region: "Central", channel: "Online", win_rate: 39 },
    { region: "Central", channel: "Retail", win_rate: 41 },
  ],
  grain: "aggregated",
  primaryKey: ["region", "channel"],
  completeness: { status: "complete", returnedRows: 6, totalRows: 6 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic win-rate fixture",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

const PARTIAL_DONUT_DATASET = syntheticDataset({
  schemaVersion: "1",
  id: "synthetic-crime-partial-donut",
  fields: [
    { id: "channel", label: "Channel", type: "string", role: "dimension", nullable: false },
    {
      id: "revenue",
      label: "Revenue",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "sum",
    },
  ],
  rows: [
    { channel: "Online", revenue: 612000 },
    { channel: "Retail", revenue: 498000 },
    { channel: "Partner", revenue: 315000 },
  ],
  grain: "aggregated",
  primaryKey: ["channel"],
  completeness: { status: "partial", returnedRows: 3, totalRows: 12, reason: "limit" },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic top-3 channel fixture",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

const MULTI_ROW_KPI_DATASET = syntheticDataset({
  schemaVersion: "1",
  id: "synthetic-crime-multi-row-kpi",
  fields: [
    { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
    {
      id: "revenue",
      label: "Revenue",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "sum",
    },
  ],
  rows: [
    { region: "East", revenue: 1620000 },
    { region: "West", revenue: 1495000 },
    { region: "Central", revenue: 1291860 },
  ],
  grain: "aggregated",
  primaryKey: ["region"],
  completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic regional revenue fixture",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

const UNLABELED_COMBO_DATASET = syntheticDataset({
  schemaVersion: "1",
  id: "synthetic-crime-unlabeled-combo",
  fields: [
    {
      id: "month",
      label: "Month",
      type: "date",
      role: "dimension",
      nullable: false,
      timeGrain: "month",
    },
    {
      id: "revenue",
      label: "Revenue",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "sum",
    },
    {
      id: "margin_pct",
      label: "Gross margin",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "percent",
      percentScale: "whole",
      aggregation: "avg",
    },
  ],
  rows: [
    { month: "2026-01-01", revenue: 340000, margin_pct: 61.5 },
    { month: "2026-02-01", revenue: 365000, margin_pct: 63.2 },
    { month: "2026-03-01", revenue: 392000, margin_pct: 64.8 },
    { month: "2026-04-01", revenue: 418000, margin_pct: 62.4 },
  ],
  grain: "aggregated",
  primaryKey: ["month"],
  completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic revenue & margin fixture",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

const UNMARKED_WATERFALL_DATASET = syntheticDataset({
  schemaVersion: "1",
  id: "synthetic-crime-waterfall",
  fields: [
    { id: "step", label: "Bridge step", type: "string", role: "dimension", nullable: false },
    { id: "step_role", label: "Step role", type: "string", role: "dimension", nullable: false },
    {
      id: "amount",
      label: "ARR change",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "sum",
    },
  ],
  rows: [
    { step: "Starting ARR", step_role: "start", amount: 1000000 },
    { step: "New logos", step_role: "delta", amount: 280000 },
    { step: "Expansion", step_role: "delta", amount: 140000 },
    { step: "Churn", step_role: "delta", amount: -90000 },
    { step: "Total", step_role: "total", amount: 1330000 },
  ],
  grain: "aggregated",
  primaryKey: ["step"],
  completeness: { status: "complete", returnedRows: 5, totalRows: 5 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic ARR bridge fixture",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

/**
 * Five real chart crimes evaluated live through `validateChart` from `@chartpatch/core`.
 * Every dataset is synthetic; every rejection comes directly from the validator.
 */
export const CHART_CRIMES: readonly ChartCrime[] = [
  {
    id: "stack-averages",
    label: "Stack percentages / averages",
    title: "Stacking non-additive percentages",
    charge: "Win-rate averages stacked into a single bar height as if percentages summed cleanly.",
    fixSummary:
      "Change stacking to none so win rates compare side by side as grouped bars on one axis.",
    dataset: STACK_AVERAGES_DATASET,
    badSpec: {
      schemaVersion: "1",
      id: "crime-stack-averages",
      datasetId: STACK_AVERAGES_DATASET.id,
      title: "Win rate by region and channel",
      type: "bar",
      category: "region",
      measures: ["win_rate"],
      series: "channel",
      orientation: "vertical",
      stacking: "normal",
    },
    safeSpec: {
      schemaVersion: "1",
      id: "crime-stack-averages-safe",
      datasetId: STACK_AVERAGES_DATASET.id,
      title: "Win rate by region and channel (grouped)",
      type: "bar",
      category: "region",
      measures: ["win_rate"],
      series: "channel",
      orientation: "vertical",
      stacking: "none",
    },
  },
  {
    id: "partial-donut",
    label: "Partial donut",
    title: "Donut chart over truncated rows",
    charge: "Part-to-whole shares requested on a partial result (3 of 12 rows returned).",
    fixSummary:
      "Replace the donut with horizontal bars so partial top-N totals compare without claiming 100%.",
    dataset: PARTIAL_DONUT_DATASET,
    badSpec: {
      schemaVersion: "1",
      id: "crime-partial-donut",
      datasetId: PARTIAL_DONUT_DATASET.id,
      title: "Revenue share by channel",
      type: "donut",
      category: "channel",
      value: "revenue",
    },
    safeSpec: {
      schemaVersion: "1",
      id: "crime-partial-donut-safe",
      datasetId: PARTIAL_DONUT_DATASET.id,
      title: "Top 3 channels by revenue",
      type: "bar",
      category: "channel",
      measures: ["revenue"],
      orientation: "horizontal",
      stacking: "none",
    },
  },
  {
    id: "multi-row-kpi",
    label: "Multi-row KPI",
    title: "Single-value KPI over multiple rows",
    charge: "A KPI requested on a 3-row breakdown where the browser would have to invent a sum.",
    fixSummary: "Plot the 3 rows as a bar chart instead of silently aggregating in the client.",
    dataset: MULTI_ROW_KPI_DATASET,
    badSpec: {
      schemaVersion: "1",
      id: "crime-multi-row-kpi",
      datasetId: MULTI_ROW_KPI_DATASET.id,
      title: "Total revenue",
      type: "kpi",
      value: "revenue",
    },
    safeSpec: {
      schemaVersion: "1",
      id: "crime-multi-row-kpi-safe",
      datasetId: MULTI_ROW_KPI_DATASET.id,
      title: "Revenue by region",
      type: "bar",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    },
  },
  {
    id: "unlabeled-combo",
    label: "Unlabeled dual-axis combo",
    title: "Mixed-unit dual axis without axis labels",
    charge: "USD revenue bars and % margin line combined with dualAxis on and unlabeled scales.",
    fixSummary:
      "Set explicit barAxisLabel and lineAxisLabel so both scales are unmistakably labeled.",
    dataset: UNLABELED_COMBO_DATASET,
    badSpec: {
      schemaVersion: "1",
      id: "crime-unlabeled-combo",
      datasetId: UNLABELED_COMBO_DATASET.id,
      title: "Revenue and gross margin",
      type: "combo",
      category: "month",
      barMeasures: ["revenue"],
      lineMeasures: ["margin_pct"],
      dualAxis: true,
    },
    safeSpec: {
      schemaVersion: "1",
      id: "crime-unlabeled-combo-safe",
      datasetId: UNLABELED_COMBO_DATASET.id,
      title: "Revenue and gross margin (labeled dual axes)",
      type: "combo",
      category: "month",
      barMeasures: ["revenue"],
      lineMeasures: ["margin_pct"],
      dualAxis: true,
      barAxisLabel: "Revenue (USD)",
      lineAxisLabel: "Gross margin (%)",
    },
  },
  {
    id: "unmarked-waterfall",
    label: "Unmarked waterfall total",
    title: "Waterfall bridge with an unmarked Total row",
    charge:
      "A variance bridge includes a Total row without roleField, which would double-count ARR.",
    fixSummary:
      "Bind roleField to step_role so start, delta, and total rows reconcile cleanly without double-counting.",
    dataset: UNMARKED_WATERFALL_DATASET,
    badSpec: {
      schemaVersion: "1",
      id: "crime-unmarked-waterfall",
      datasetId: UNMARKED_WATERFALL_DATASET.id,
      title: "ARR bridge (unmarked total)",
      type: "waterfall",
      category: "step",
      value: "amount",
    },
    safeSpec: {
      schemaVersion: "1",
      id: "crime-unmarked-waterfall-safe",
      datasetId: UNMARKED_WATERFALL_DATASET.id,
      title: "ARR bridge (explicit step roles)",
      type: "waterfall",
      category: "step",
      value: "amount",
      roleField: "step_role",
    },
  },
];

export interface ChartCrimesSandboxProps {
  /** "card" wraps in a standalone Card; "embedded" renders flat inside a parent rail or tab. */
  variant?: "card" | "embedded";
  /** Optional footer slot (for example, a link to a wire inspector). */
  footer?: React.ReactNode;
  className?: string;
}

/**
 * Interactive "Try 5 Chart Crimes" validator sandbox. Every click executes the real
 * `validateChart()` from `@chartpatch/core` and lets visitors apply the validated safe repair.
 */
export function ChartCrimesSandbox({
  variant = "card",
  footer,
  className,
}: ChartCrimesSandboxProps) {
  const [selectedId, setSelectedId] = React.useState<string>(CHART_CRIMES[0]!.id);
  const [repaired, setRepaired] = React.useState(false);

  const crime = CHART_CRIMES.find((c) => c.id === selectedId) ?? CHART_CRIMES[0]!;
  const badResult = React.useMemo(
    () => validateChart(crime.dataset, crime.badSpec),
    [crime.dataset, crime.badSpec],
  );
  const safeResult = React.useMemo(
    () => validateChart(crime.dataset, crime.safeSpec),
    [crime.dataset, crime.safeSpec],
  );

  const activeResult = repaired ? safeResult : badResult;
  const firstIssue = activeResult.ok ? undefined : activeResult.issues[0];
  const embedded = variant === "embedded";

  const body = (
    <>
      <fieldset aria-label="Chart crimes" className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
        {CHART_CRIMES.map((item, idx) => {
          const active = item.id === crime.id;
          return (
            <Button
              key={item.id}
              type="button"
              size={embedded ? "xs" : "sm"}
              variant={active ? "default" : "outline"}
              aria-pressed={active}
              className={embedded ? "h-auto whitespace-normal py-1 text-left" : undefined}
              onClick={() => {
                setSelectedId(item.id);
                setRepaired(false);
              }}
            >
              <span className="font-mono text-xs opacity-75">{idx + 1}.</span>
              {item.label}
            </Button>
          );
        })}
      </fieldset>

      <div
        className={cn("grid grid-cols-1 gap-3", !embedded && "lg:grid-cols-2 lg:gap-4")}
        aria-live="polite"
      >
        <div
          data-testid="crime-verdict"
          className={cn(
            "flex min-w-0 flex-col justify-between gap-3 rounded-lg border p-3.5",
            activeResult.ok ? "border-border bg-muted/40" : "border-destructive/50 bg-background",
          )}
        >
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {activeResult.ok ? (
                <Badge variant="secondary" className="font-mono text-xs">
                  <CheckCircle2 aria-hidden="true" className="size-3" />
                  CHART_VALID
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="border-destructive/60 font-mono text-xs text-destructive"
                >
                  CHART_INVALID
                </Badge>
              )}
              {firstIssue ? (
                <code
                  data-testid="crime-issue-code"
                  className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground"
                >
                  {firstIssue.code}
                </code>
              ) : null}
            </div>

            <h3 className="text-sm font-semibold text-foreground">{crime.title}</h3>
            <p className="text-xs text-muted-foreground">{crime.charge}</p>

            {firstIssue ? (
              <p
                role="alert"
                data-testid="crime-issue-message"
                className="rounded-md border border-destructive/40 bg-card px-3 py-2 text-xs leading-5 text-destructive"
              >
                {firstIssue.message}
              </p>
            ) : (
              <p
                data-testid="crime-repair-note"
                className="rounded-md border bg-card px-3 py-2 text-xs leading-5 text-foreground"
              >
                {repaired
                  ? crime.fixSummary
                  : "validateChart() passed this spec in the current package build."}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {!repaired ? (
              <Button type="button" size="sm" variant="secondary" onClick={() => setRepaired(true)}>
                <Wrench aria-hidden="true" />
                Apply safe fix
              </Button>
            ) : (
              <Button type="button" size="sm" variant="outline" onClick={() => setRepaired(false)}>
                <RotateCcw aria-hidden="true" />
                Re-test chart crime
              </Button>
            )}
          </div>
        </div>

        <div className="min-w-0">
          {repaired ? (
            <ChartView
              key={`${crime.id}-repaired`}
              dataset={crime.dataset}
              spec={crime.safeSpec}
              size="sm"
              className="[&_[data-slot=card-footer]_[data-slot=badge][data-variant=secondary]]:hidden"
            />
          ) : (
            <div className="flex h-full flex-col justify-between gap-2.5 rounded-lg border bg-muted/30 p-3.5">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Rejected ChartSpec input (never rendered)
                </span>
                <pre
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable regions must be keyboard reachable
                  tabIndex={0}
                  className="max-h-44 overflow-auto rounded-md border bg-card p-2.5 font-mono text-[11px] leading-5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <code>{JSON.stringify(crime.badSpec, null, 2)}</code>
                </pre>
              </div>
              <p className="text-xs text-muted-foreground">
                The board stays untouched. Choose{" "}
                <span className="font-medium text-foreground">Apply safe fix</span> to validate and
                preview the repaired chart.
              </p>
            </div>
          )}
        </div>
      </div>

      {footer ? <div className="border-t pt-2.5">{footer}</div> : null}
    </>
  );

  if (embedded) {
    return (
      <div
        className={cn("flex min-w-0 flex-col gap-3", className)}
        data-testid="chart-crimes-sandbox"
      >
        <div className="flex flex-col gap-1">
          <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <ShieldAlert aria-hidden="true" className="size-3.5 text-destructive" />
            Live validator · 0 network calls
          </p>
          <p className="text-xs text-muted-foreground">
            Each case runs real <code className="font-mono text-[11px]">validateChart()</code>{" "}
            against synthetic data before a single pixel renders.
          </p>
        </div>
        {body}
      </div>
    );
  }

  return (
    <Card className={cn("min-w-0 gap-4 py-5", className)} data-testid="chart-crimes-sandbox">
      <CardHeader className="px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert aria-hidden="true" className="size-4 text-destructive" />
              Try 5 Chart Crimes
            </CardTitle>
            <CardDescription>
              Each button runs real <code className="font-mono text-xs">validateChart()</code>{" "}
              against a synthetic dataset. Refusals happen before a chart renders.
            </CardDescription>
          </div>
          <Badge variant="outline" className="font-mono text-xs">
            live validator · 0 network calls
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4 px-5">{body}</CardContent>
    </Card>
  );
}
