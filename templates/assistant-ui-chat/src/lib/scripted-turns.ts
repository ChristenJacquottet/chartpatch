import {
  buildChartToolResult,
  type ChartToolResult,
  type CompleteChartToolResult,
} from "@chartpatch/agent";
import type { PresentationEditIntent, ScriptedStep, ScriptedTurn } from "@chartpatch/assistant-ui";
import { type ChartDataset, type ChartSpec, parseDataset } from "@chartpatch/core";
import { chartTypeOptions } from "@chartpatch/react";

/**
 * Deterministic synthetic conversation turns for zero-key offline demos and contract tests.
 * Every dataset is hand-written synthetic sample data validated with `parseDataset`.
 */

const RETRIEVED_AT = "2026-10-31T12:00:00Z";

export const PROMPTS = {
  revenue: "Show monthly revenue for the last 12 months",
  bars: "Show it as bars",
  west: "Only the West region",
  refusal: "Show average order value by account as a donut",
} as const;

export const STARTER_PROMPTS: readonly string[] = [
  PROMPTS.revenue,
  PROMPTS.bars,
  PROMPTS.west,
  PROMPTS.refusal,
];

export const monthlyRevenueDataset: ChartDataset = parseDataset({
  schemaVersion: "1",
  id: "synthetic-monthly-revenue",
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
  ],
  rows: [
    { month: "2025-11-01", revenue: 359_707 },
    { month: "2025-12-01", revenue: 379_401 },
    { month: "2026-01-01", revenue: 401_283 },
    { month: "2026-02-01", revenue: 388_463 },
    { month: "2026-03-01", revenue: 382_436 },
    { month: "2026-04-01", revenue: 362_055 },
    { month: "2026-05-01", revenue: 351_110 },
    { month: "2026-06-01", revenue: 341_671 },
    { month: "2026-07-01", revenue: 330_937 },
    { month: "2026-08-01", revenue: 335_256 },
    { month: "2026-09-01", revenue: 368_329 },
    { month: "2026-10-01", revenue: 406_212 },
  ],
  grain: "aggregated",
  primaryKey: ["month"],
  completeness: { status: "complete", returnedRows: 12, totalRows: 12 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic monthly revenue (all regions)",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

export const westMonthlyRevenueDataset: ChartDataset = parseDataset({
  schemaVersion: "1",
  id: "synthetic-monthly-revenue-west",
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
  ],
  rows: [
    { month: "2025-11-01", revenue: 108_410 },
    { month: "2025-12-01", revenue: 114_920 },
    { month: "2026-01-01", revenue: 121_550 },
    { month: "2026-02-01", revenue: 117_320 },
    { month: "2026-03-01", revenue: 115_890 },
    { month: "2026-04-01", revenue: 109_440 },
    { month: "2026-05-01", revenue: 106_180 },
    { month: "2026-06-01", revenue: 103_290 },
    { month: "2026-07-01", revenue: 99_810 },
    { month: "2026-08-01", revenue: 101_450 },
    { month: "2026-09-01", revenue: 111_760 },
    { month: "2026-10-01", revenue: 125_607 },
  ],
  grain: "aggregated",
  primaryKey: ["month"],
  completeness: { status: "complete", returnedRows: 12, totalRows: 12 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic monthly revenue (West region)",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

export const accountAverageOrderDataset: ChartDataset = parseDataset({
  schemaVersion: "1",
  id: "synthetic-account-aov",
  fields: [
    { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
    {
      id: "average_order",
      label: "Average order value",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
      currency: "USD",
      aggregation: "avg",
    },
  ],
  rows: [
    { account: "Kestrel Studio", average_order: 160.77 },
    { account: "Juniper Works", average_order: 254.06 },
    { account: "Oriole Press", average_order: 187.84 },
    { account: "Alder Systems", average_order: 219.45 },
  ],
  grain: "aggregated",
  primaryKey: ["account"],
  completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
  source: {
    provider: "fixture",
    resourceLabel: "Synthetic average order value by account",
    retrievedAt: RETRIEVED_AT,
  },
  warnings: [],
});

function buildComplete(
  dataset: ChartDataset,
  spec: ChartSpec,
  resultId: string,
): CompleteChartToolResult {
  const result = buildChartToolResult(dataset, { resultId, spec });
  if (result.status !== "complete") {
    throw new Error(`Expected complete ChartToolResult for ${resultId}: ${JSON.stringify(result)}`);
  }
  return result;
}

export function buildRevenueResult(resultId = "chat-monthly-revenue"): CompleteChartToolResult {
  return buildComplete(
    monthlyRevenueDataset,
    {
      schemaVersion: "1",
      id: "monthly-revenue",
      datasetId: monthlyRevenueDataset.id,
      title: "Monthly revenue",
      description: "Nov 2025 to Oct 2026 across all regions. Synthetic sample data.",
      type: "line",
      x: "month",
      measures: ["revenue"],
    },
    resultId,
  );
}

export function buildWestRevenueResult(
  resultId = "chat-monthly-revenue-west",
): CompleteChartToolResult {
  return buildComplete(
    westMonthlyRevenueDataset,
    {
      schemaVersion: "1",
      id: "monthly-revenue-west",
      datasetId: westMonthlyRevenueDataset.id,
      title: "Monthly revenue, West region",
      description: "Governed regional subset. Synthetic sample data.",
      type: "line",
      x: "month",
      measures: ["revenue"],
    },
    resultId,
  );
}

/**
 * Semantic refusal example: average order value is non-additive (`aggregation: "avg"`),
 * so `buildChartToolResult` rejects a donut spec with `CHART_INVALID` (`donut-not-additive`).
 */
export function buildRefusedDonutResult(resultId = "chat-aov-donut"): ChartToolResult {
  return buildChartToolResult(accountAverageOrderDataset, {
    resultId,
    spec: {
      schemaVersion: "1",
      id: "aov-donut",
      datasetId: accountAverageOrderDataset.id,
      title: "Average order value by account",
      type: "donut",
      category: "account",
      value: "average_order",
    },
  });
}

/**
 * Intercept pure presentation follow-ups ("Show it as bars", "as a line", "as an area", "as a table")
 * locally on the latest chart with zero server round trip. Data-scope requests return `null`
 * so the runtime sends a new governed backend turn.
 */
export function resolvePresentationEdit(
  text: string,
  latest: CompleteChartToolResult,
): PresentationEditIntent | null {
  const match =
    /\b(?:as|to|into)\s+(?:an?\s+)?(bars?|bar chart|lines?|line chart|areas?|area chart|table)\b/i.exec(
      text,
    );
  if (!match?.[1]) return null;

  const word = match[1].toLowerCase();
  const targetType = word.startsWith("bar")
    ? "bar"
    : word.startsWith("line")
      ? "line"
      : word.startsWith("area")
        ? "area"
        : "table";

  const nextSpec = buildReplacementSpec(latest, targetType);
  if (!nextSpec) return null;

  const label =
    targetType === "bar"
      ? "bars"
      : targetType === "line"
        ? "a line chart"
        : targetType === "area"
          ? "an area chart"
          : "an exact table";

  return {
    edit: { op: "replaceSpec", value: nextSpec },
    note: `Showing the same data as ${label}. Local presentation edit — zero server round trip.`,
  };
}

function buildReplacementSpec(
  latest: CompleteChartToolResult,
  targetType: "bar" | "line" | "area" | "table",
): ChartSpec | null {
  const current = latest.spec;
  if (targetType === "bar" && (current.type === "line" || current.type === "area")) {
    const { x, measures, series, type: _type, connectNulls: _connect, ...rest } = current;
    return {
      ...rest,
      type: "bar",
      category: x,
      measures,
      ...(series ? { series } : {}),
      orientation: "vertical",
      stacking: "none",
    };
  }
  return chartTypeOptions(latest.dataset, current).find((o) => o.type === targetType)?.spec ?? null;
}

function textChunks(text: string, delayMs = 80): ScriptedStep[] {
  const words = text.split(" ");
  const size = Math.max(1, Math.ceil(words.length / 4));
  const steps: ScriptedStep[] = [];
  for (let i = 0; i < words.length; i += size) {
    const chunk = words.slice(i, i + size).join(" ");
    steps.push({ event: { type: "text-delta", text: i === 0 ? chunk : ` ${chunk}` }, delayMs });
  }
  return steps;
}

export function buildScriptedTurns(): ScriptedTurn[] {
  const refused = buildRefusedDonutResult();
  const refusalMessage =
    refused.status === "error"
      ? (refused.error.issues?.[0]?.message ?? refused.error.message)
      : "Average order value is not additive and cannot be drawn as a donut.";

  return [
    {
      match: PROMPTS.revenue,
      steps: [
        { event: { type: "status", status: "connecting" }, delayMs: 80 },
        { event: { type: "status", status: "querying" }, delayMs: 120 },
        ...textChunks(
          "Monthly revenue across all regions moved from $359,707 in November 2025 to $406,212 in October 2026. (Scripted narrative over synthetic data.)",
        ),
        { event: { type: "status", status: "loading-data" }, delayMs: 120 },
        { event: { type: "status", status: "rendering" }, delayMs: 120 },
        { event: { type: "chart-ready", result: buildRevenueResult() }, delayMs: 150 },
        { event: { type: "complete" }, delayMs: 60 },
      ],
    },
    {
      // Data-scope filter: always handled as a governed backend turn, never a local edit.
      match: PROMPTS.west,
      steps: [
        { event: { type: "status", status: "querying" }, delayMs: 120 },
        ...textChunks(
          "Filtered to the West region through a new governed query: monthly revenue finished at $125,607 in October 2026. (Scripted narrative over synthetic data.)",
        ),
        { event: { type: "status", status: "loading-data" }, delayMs: 120 },
        { event: { type: "chart-ready", result: buildWestRevenueResult() }, delayMs: 150 },
        { event: { type: "complete" }, delayMs: 60 },
      ],
    },
    {
      // Semantic refusal: non-additive measure rejected with CHART_INVALID.
      match: PROMPTS.refusal,
      steps: [
        { event: { type: "status", status: "querying" }, delayMs: 120 },
        ...textChunks(
          "I cannot draw average order value as a donut because averages are not additive parts of a whole (donut-not-additive). Ask for bars or inspect an exact table instead.",
        ),
        {
          event: {
            type: "error",
            code: "CHART_INVALID",
            message: refusalMessage,
            retryable: false,
          },
          delayMs: 120,
        },
      ],
    },
    {
      // Fallback only if the user clicks "Show it as bars" before any chart exists in the thread.
      match: PROMPTS.bars,
      steps: [
        {
          event: {
            type: "text-delta",
            text: 'Ask for a chart first (for example, monthly revenue), then send "Show it as bars" to apply a local presentation edit with zero server round trip.',
          },
          delayMs: 60,
        },
        { event: { type: "complete" }, delayMs: 40 },
      ],
    },
  ];
}
