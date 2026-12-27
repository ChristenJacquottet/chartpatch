import { type ChartToolResult, ChartToolResultSchema } from "@chartpatch/agent";
import { type ChartDataset, parseDataset } from "@chartpatch/core";
import { type Tool, tool, type UIMessage } from "ai";
import { z } from "zod";
import { type ChartTool, chartTool } from "../src/chart-tool.ts";
import { invoke, type Model, question, scriptedModel, type Trace } from "./model.ts";

export const prompts = {
  donut:
    "Show average order value by account as a donut. If refused, compare the averages as bars.",
  bars: "Compare the same accounts as bars.",
  repeat: "Try the donut again, even if it fails.",
};
export type Intent = keyof typeof prompts;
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

export interface Turn {
  question: string;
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

export async function runTurn(
  thread: Thread,
  subject: string,
  intent: Intent,
  live?: Model,
): Promise<Turn> {
  if (!subject || thread.owner !== subject) throw new Error("Access denied.");
  const tools = starterTools(thread, subject);
  const model = live ?? scriptedTurn(thread, intent);
  const trace: Trace = [];
  const refusals: string[] = [];
  const text = prompts[intent];
  thread.messages.push(question(text));
  if (!thread.dataset) {
    const query = await invoke(model, tools, thread.messages, "query", system, trace);
    if (!query) throw new Error("No query result.");
  }

  // The starter permits one repair. Never retry a denial.
  let result: ChartToolResult | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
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
    if (!call) break;
    result = ChartToolResultSchema.parse(call.output);
    if (result.status !== "error" || result.error.code !== "CHART_INVALID") break;
    refusals.push(result.error.issues?.[0]?.message ?? result.error.message);
  }
  if (!result) throw new Error("No chart proposal.");
  const base = { question: text, trace, refusals, result };
  if (result.status === "error") {
    const fallback =
      result.error.code === "CHART_INVALID" && thread.dataset
        ? lookup(thread, subject, thread.dataset.id)
        : undefined;
    return {
      ...base,
      fallback,
      narrative: fallback ? "Showing the exact values instead." : result.error.message,
    };
  }
  // Constrain narration to scope from the model's selected report. Discard ungrounded free text.
  return { ...base, narrative: thread.caption ?? captions[0], summary: summary(result.dataset) };
}
