import { type ChartToolResult, ChartToolResultSchema } from "@chartpatch/agent";
import { CHART_TYPES, type ChartDataset, type ChartType, parseDataset } from "@chartpatch/core";
import { type Tool, tool, type UIMessage } from "ai";
import { z } from "zod";
import { type ChartTool, chartTool } from "../src/chart-tool.ts";
import { invoke, leakedCells, type Model, question, scriptedModel, type Trace } from "./model.ts";

export const prompts = {
  donut:
    "Show average order value by account as a donut. If refused, compare the averages as bars.",
  bars: "Compare average order value by account as bars.",
  repeat: "Make it a donut, even if it gets refused.",
};
export type Intent = keyof typeof prompts;
/** A scripted scenario, or a free question for a live model. */
export type Ask = Intent | { question: string };
const captions = ["Average order value, grouped by account.", "Compare account averages."] as const;
const queryInput = z.strictObject({
  report: z.literal("order-averages"),
  caption: z.enum(captions).optional().describe("Choose a scope-only description for the reader."),
});
export type Thread = {
  owner: string;
  dataset?: ChartDataset;
  caption?: (typeof captions)[number];
  messages: UIMessage[];
};

export function lookup(thread: Thread, subject: string, id: string) {
  return subject && subject === thread.owner && thread.dataset?.id === id
    ? thread.dataset
    : undefined;
}

// A synthetic order feed in cents, provisioned separately for each demo session.
// Replace this function with a parameterized query scoped by your verified application identity.
function queryOrders() {
  const orders = [
    { account: "Kestrel Studio", amounts: [12420, 19734] },
    { account: "Juniper Works", amounts: [24122, 26690] },
    { account: "Oriole Press", amounts: [16123, 21445] },
  ];
  const rows = orders.map(({ account, amounts }) => ({
    account,
    average: amounts.reduce((sum, cents) => sum + cents, 0) / amounts.length / 100,
  }));
  return parseDataset({
    schemaVersion: "1",
    id: crypto.randomUUID(),
    grain: "aggregated",
    fields: [
      { id: "account", label: "Account", role: "dimension", type: "string", nullable: false },
      {
        id: "average",
        label: "Average order value",
        role: "measure",
        type: "number",
        aggregation: "avg",
        unit: "currency",
        currency: "USD",
        nullable: false,
      },
    ],
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: {
      provider: "custom",
      resourceLabel: "Synthetic orders",
      retrievedAt: new Date().toISOString(),
    },
    rows,
    warnings: [],
  });
}

type QueryResult = { datasetId: string } & Pick<ChartDataset, "fields" | "completeness">;
export function starterTools(
  thread: Thread,
  subject: string,
): {
  query: Tool<z.infer<typeof queryInput>, QueryResult>;
  chart: ChartTool;
} {
  return {
    query: tool({
      description:
        "Query average order value per account for the current user. Call once before charting.",
      inputSchema: queryInput,
      execute: async ({ caption }) => {
        if (!subject || thread.owner !== subject) throw new Error("Access denied.");
        thread.caption = caption;
        thread.dataset ??= queryOrders();
        const { id: datasetId, fields, completeness } = thread.dataset;
        return { datasetId, fields, completeness };
      },
    }),
    chart: chartTool({ resolveDataset: (id) => lookup(thread, subject, id) }),
  };
}

const system = [
  "Use the selected tool. Never supply rows or invent any values.",
  "Query order-averages first. Reuse its datasetId. For this example always supply an explicit spec.",
  "Only describe the scope and structure. Use the title Average order value by account.",
  "Use one tool call per step. If a donut is refused, use vertical bars with stacking none.",
].join("\n");

function scriptedTurn(thread: Thread, intent: Intent) {
  let attempt = 0;
  return scriptedModel(() => {
    if (!thread.dataset)
      return { name: "query", input: { report: "order-averages", caption: captions[0] } };
    const datasetId = thread.dataset.id;
    const bars = intent === "bars" || (intent === "donut" && attempt++ > 0);
    const spec = {
      schemaVersion: "1",
      id: "orders",
      title: "Average order value by account",
      datasetId,
      category: "account",
      ...(bars
        ? { type: "bar", measures: ["average"], orientation: "vertical", stacking: "none" }
        : { type: "donut", value: "average" }),
    };
    return { name: "chart", input: { datasetId, spec } };
  }, thread.messages.length);
}

export type StepKind = "query" | "proposed" | "refused" | "repaired" | "accepted" | "fallback";

/** What happened, in order, so a reader never has to infer it from a later request's history. */
export interface Step {
  id: string;
  kind: StepKind;
  label: string;
  /** The type the model proposed, or the one that was accepted. */
  chartType?: ChartType;
  issueCode?: string;
  /** The validator's own words. */
  issueText?: string;
  /** Index in `trace`. A refusal points at the request that carried it back to the model, if any. */
  requestIndex: number;
  durationMs: number;
}

export interface RequestCheck {
  requestIndex: number;
  tool: string;
  checked: boolean;
  cellsFound: number;
}
export interface PrivacyCheck {
  /** True only when every request of the turn was scanned. */
  checked: boolean;
  cellsFound: number;
  checkedRequests: number;
  totalRequests: number;
  requests: RequestCheck[];
}

/**
 * Scan every request of a finished turn for literal row values. The query request leaves before
 * any rows exist, so `invoke` cannot check it; it is checked here against the final dataset.
 */
export function checkRequests(trace: Trace, dataset?: ChartDataset): PrivacyCheck {
  const requests = trace.map((request, requestIndex) => ({
    requestIndex,
    tool: request.tool,
    checked: dataset !== undefined,
    cellsFound: dataset ? leakedCells(dataset, request).length : 0,
  }));
  const checkedRequests = requests.filter((r) => r.checked).length;
  return {
    checked: requests.length > 0 && checkedRequests === requests.length,
    cellsFound: requests.reduce((sum, r) => sum + r.cellsFound, 0),
    checkedRequests,
    totalRequests: requests.length,
    requests,
  };
}

export interface Turn {
  question: string;
  steps: Step[];
  privacy: PrivacyCheck;
  trace: Trace;
  refusals: string[];
  result: ChartToolResult;
  fallback?: ChartDataset;
  summary?: string;
  narrative: string;
}

// This is a UI-only statistic. Never append it to UIMessage history.
function summary(dataset: ChartDataset) {
  const highest = Math.max(...dataset.rows.map((row) => Number(row.average)));
  const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  return `Highest account average: ${dollars.format(highest)}`;
}

function proposedType(input: unknown): ChartType | undefined {
  const { spec, preferredType } = input as { spec?: { type?: unknown }; preferredType?: unknown };
  return CHART_TYPES.find((type) => type === (spec?.type ?? preferredType));
}

export async function runTurn(
  thread: Thread,
  subject: string,
  ask: Ask,
  live?: Model,
): Promise<Turn> {
  if (!subject || thread.owner !== subject) throw new Error("Access denied.");
  if (typeof ask !== "string" && !live) throw new Error("A free question needs a live model.");
  const { query, chart } = starterTools(thread, subject);
  // Time the check apart from the model's proposal.
  let checkMs = 0;
  const tools = {
    query,
    chart: {
      ...chart,
      execute: async (...args: Parameters<NonNullable<ChartTool["execute"]>>) => {
        const started = performance.now();
        try {
          return await chart.execute!(...args);
        } finally {
          checkMs = performance.now() - started;
        }
      },
    },
  };
  const model = live ?? scriptedTurn(thread, ask as Intent);
  const trace: Trace = [];
  const refusals: string[] = [];
  const steps: Step[] = [];
  const add = (
    kind: StepKind,
    label: string,
    durationMs: number,
    detail: Pick<Step, "chartType" | "issueCode" | "issueText"> = {},
  ) =>
    steps.push({
      id: `${steps.length + 1}-${kind}`,
      kind,
      label,
      ...detail,
      requestIndex: trace.length - 1,
      durationMs: Math.round(durationMs * 10) / 10,
    });

  const text = typeof ask === "string" ? prompts[ask] : ask.question;
  thread.messages.push(question(text));
  if (!thread.dataset) {
    const started = performance.now();
    const answer = await invoke(model, tools, thread.messages, "query", system, trace);
    if (!answer) throw new Error("No query result.");
    add("query", "Query", performance.now() - started);
  }

  // The starter permits one repair. Never retry a denial.
  let result: ChartToolResult | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const started = performance.now();
    checkMs = 0;
    const call = await invoke(
      model,
      tools,
      thread.messages,
      "chart",
      system,
      trace,
      thread.dataset,
    ).catch((error: unknown) => {
      if (attempt && error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name))
        return undefined;
      throw error;
    });
    const refusal = steps.at(-1);
    // The request just sent is where the model read the last refusal.
    if (refusal?.kind === "refused") refusal.requestIndex = trace.length - 1;
    if (!call) break;
    const took = performance.now() - started;
    result = ChartToolResultSchema.parse(call.output);
    const proposed = proposedType(call.input);
    if (result.status !== "error") {
      const label = result.status === "needs-mapping" ? "Needs a mapping" : undefined;
      const chartType = result.status === "complete" ? result.spec.type : proposed;
      if (refusals.length > 0) add("repaired", label ?? "Repaired", took, { chartType });
      else {
        add("proposed", "Proposed", took - checkMs, { chartType: proposed ?? chartType });
        add("accepted", label ?? "Accepted", checkMs, { chartType });
      }
      break;
    }
    const issue = result.error.issues?.[0] ?? result.error;
    add("proposed", "Proposed", took - checkMs, { chartType: proposed });
    add("refused", "Refused", checkMs, {
      chartType: proposed,
      issueCode: issue.code,
      issueText: issue.message,
    });
    if (result.error.code !== "CHART_INVALID") break;
    refusals.push(issue.message);
  }
  if (!result) throw new Error("No chart proposal.");
  const base = { question: text, steps, trace, refusals, result };
  if (result.status === "error") {
    const started = performance.now();
    const fallback =
      result.error.code === "CHART_INVALID" && thread.dataset
        ? lookup(thread, subject, thread.dataset.id)
        : undefined;
    if (fallback) add("fallback", "Table instead", performance.now() - started);
    return {
      ...base,
      privacy: checkRequests(trace, thread.dataset),
      fallback,
      narrative: fallback ? "Showing the exact values instead." : result.error.message,
    };
  }
  return {
    ...base,
    privacy: checkRequests(trace, thread.dataset),
    // Constrain narration to scope from the model's selected report. Discard ungrounded free text.
    narrative: thread.caption ?? captions[0],
    summary: summary(result.dataset),
  };
}
