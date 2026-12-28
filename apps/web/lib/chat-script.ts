import {
  buildChartToolResult,
  type ChartToolResult,
  type CompleteChartToolResult,
} from "@chartpatch/agent";
import type { ScriptedStep, ScriptedTurn } from "@chartpatch/assistant-ui";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import detail from "@/fixtures/datasets/retail-detail.json";
import monthlyRevenue from "@/fixtures/datasets/retail-monthly-revenue.json";
import { EXAMPLES } from "@/lib/examples";

/**
 * Scripted conversation for /examples/chat. Every number comes from the synthetic fixtures in
 * fixtures/datasets/ (fixtures/README.md); the narrative text is scripted, not generated.
 */

export const PROMPTS = {
  revenue: "Show monthly revenue for the last 12 months",
  bars: "Show it as bars",
  west: "Only the West region",
  channels: "Break down revenue by region and channel",
  stores: "Which stores grew fastest?",
} as const;

/** Prompts that work cold before any chart exists in the thread. */
export const STARTER_PROMPTS = [PROMPTS.revenue, PROMPTS.channels, PROMPTS.stores];

/** Context-aware follow-up prompts shown once a chart is in the thread. */
export const FOLLOW_UP_PROMPTS = [PROMPTS.bars, PROMPTS.west, PROMPTS.channels];

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const monthName = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

interface MonthRow {
  month: string;
  revenue: number;
}

/** Revenue by month for one region, aggregated from the synthetic detail fixture. */
export function westRevenueDataset(): ChartDataset {
  const source = detail as unknown as ChartDataset & {
    rows: { month: string; region: string; revenue: number }[];
  };
  const totals = new Map<string, number>();
  for (const row of source.rows) {
    if (row.region !== "West") continue;
    totals.set(row.month, (totals.get(row.month) ?? 0) + row.revenue);
  }
  const rows = [...totals].sort(([a], [b]) => a.localeCompare(b));
  const fields = source.fields.filter((f) => f.id === "month" || f.id === "revenue");
  return {
    schemaVersion: "1",
    id: "retail-monthly-revenue-west",
    fields,
    rows: rows.map(([month, revenue]) => ({ month, revenue })),
    grain: "aggregated",
    primaryKey: ["month"],
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: {
      provider: "fixture",
      resourceLabel: "Sample monthly revenue, West region (scripted)",
      resourceRef: "retail-detail",
      retrievedAt: source.source.retrievedAt,
    },
    warnings: [],
  };
}

function lineSpec(dataset: ChartDataset, id: string, title: string): ChartSpec {
  return {
    schemaVersion: "1",
    id,
    datasetId: dataset.id,
    title,
    description: "Nov 2025 – Oct 2026. Sample data.",
    type: "line",
    x: "month",
    measures: ["revenue"],
  };
}

function complete(dataset: unknown, spec: ChartSpec, resultId: string): CompleteChartToolResult {
  const result: ChartToolResult = buildChartToolResult(dataset, { resultId, spec });
  if (result.status !== "complete") {
    throw new Error(`Scripted result ${resultId} is not valid: ${JSON.stringify(result)}`);
  }
  return result;
}

function summarize(rows: readonly MonthRow[], scope: string): string {
  const sorted = [...rows].sort((a, b) => b.revenue - a.revenue);
  const high = sorted[0] as MonthRow;
  const low = sorted.at(-1) as MonthRow;
  const first = rows[0] as MonthRow;
  const last = rows.at(-1) as MonthRow;
  return (
    `${scope} revenue went from ${usd.format(first.revenue)} in ${monthName(first.month)} to ` +
    `${usd.format(last.revenue)} in ${monthName(last.month)}. The high was ` +
    `${usd.format(high.revenue)} in ${monthName(high.month)} and the low ` +
    `${usd.format(low.revenue)} in ${monthName(low.month)}. (Scripted text over sample data.)`
  );
}

/** Split text into a few deltas so the demo streams like a real answer. */
function textSteps(text: string, delayMs = 120): ScriptedStep[] {
  const words = text.split(" ");
  const size = Math.ceil(words.length / 4);
  const steps: ScriptedStep[] = [];
  for (let i = 0; i < words.length; i += size) {
    const chunk = words.slice(i, i + size).join(" ");
    steps.push({ event: { type: "text-delta", text: i === 0 ? chunk : ` ${chunk}` }, delayMs });
  }
  return steps;
}

export function buildChatScript(): ScriptedTurn[] {
  const total = monthlyRevenue as unknown as ChartDataset;
  const west = westRevenueDataset();
  const grouped = EXAMPLES["bar-grouped"];

  return [
    {
      match: PROMPTS.revenue,
      steps: [
        { event: { type: "status", status: "connecting" } },
        { event: { type: "status", status: "querying" }, delayMs: 300 },
        ...textSteps(summarize(total.rows as unknown as MonthRow[], "Monthly")),
        { event: { type: "status", status: "loading-data" } },
        { event: { type: "status", status: "rendering" }, delayMs: 500 },
        {
          event: {
            type: "chart-ready",
            result: complete(
              total,
              lineSpec(total, "monthly-revenue", "Monthly revenue"),
              "chat-revenue",
            ),
          },
          delayMs: 500,
        },
        { event: { type: "complete" } },
      ],
    },
    {
      // A data-scope change is a new governed question, never a presentation edit.
      match: PROMPTS.west,
      steps: [
        { event: { type: "status", status: "querying" } },
        ...textSteps(summarize(west.rows as unknown as MonthRow[], "West region")),
        { event: { type: "status", status: "loading-data" } },
        {
          event: {
            type: "chart-ready",
            result: complete(
              west,
              lineSpec(west, "monthly-revenue-west", "Monthly revenue, West region"),
              "chat-revenue-west",
            ),
          },
          delayMs: 600,
        },
        { event: { type: "complete" } },
      ],
    },
    {
      // Deliberately slow, so Stop can be tried.
      match: PROMPTS.channels,
      steps: [
        { event: { type: "status", status: "connecting" } },
        { event: { type: "status", status: "querying" }, delayMs: 1200 },
        {
          event: {
            type: "text-delta",
            text: "Here is revenue for each region, split by sales channel. (Scripted text over sample data.)",
          },
          delayMs: 1200,
        },
        { event: { type: "status", status: "loading-data" }, delayMs: 1200 },
        {
          event: {
            type: "chart-ready",
            result: complete(grouped.dataset, grouped.spec, "chat-region-channel"),
          },
          delayMs: 2500,
        },
        { event: { type: "complete" } },
      ],
    },
    {
      // A recoverable failure after some text: the text stays and Retry is offered.
      match: PROMPTS.stores,
      steps: [
        { event: { type: "status", status: "querying" } },
        { event: { type: "text-delta", text: "Looking up store-level revenue…" } },
        {
          event: {
            type: "error",
            code: "UPSTREAM_TIMEOUT",
            message: "The data source took too long to respond. (Scripted failure.)",
            retryable: true,
          },
          delayMs: 900,
        },
      ],
    },
    {
      // Only reached if someone types "Show it as bars" before any chart exists; once a chart is
      // present, resolveChatEdit updates it locally without running a request.
      match: PROMPTS.bars,
      steps: [
        {
          event: {
            type: "text-delta",
            text: "Ask for a chart first (for example, monthly revenue), then ask to show it as bars without running a new query.",
          },
        },
        { event: { type: "complete" } },
      ],
    },
  ];
}
