import { type ChartToolResult, ChartToolResultSchema } from "@chartpatch/agent";
import { type ChartTool, chartTool } from "@chartpatch/ai-sdk";
import { type ChartDataset, parseDataset } from "@chartpatch/core";
import {
  convertToModelMessages,
  generateText,
  InvalidToolInputError,
  NoSuchToolError,
  type Tool,
  ToolChoiceViolationError,
  type ToolSet,
  tool,
  type UIMessage,
  wrapLanguageModel,
} from "ai";
import { z } from "zod";
import { type Model, scriptedModel } from "./providers";

export const prompts = {
  donut:
    "Show average order value by account as a donut. If refused, compare the averages as bars.",
  bars: "Compare the same accounts as bars.",
  repeat: "Try the donut again, even if it fails.",
} as const;

export type Intent = keyof typeof prompts;

const CAPTIONS = ["Average order value, grouped by account.", "Compare account averages."] as const;

const queryInputSchema = z.strictObject({
  report: z.literal("order-averages"),
  caption: z.enum(CAPTIONS).optional().describe("Choose a scope-only description for the reader."),
});

export interface Thread {
  owner: string;
  dataset?: ChartDataset;
  caption?: (typeof CAPTIONS)[number];
  messages: UIMessage[];
}

export interface TraceStep {
  tool: "query" | "chart";
  prompt: unknown;
  tools: unknown;
  choice: unknown;
}

export type Trace = TraceStep[];

export interface Turn {
  question: string;
  trace: Trace;
  refusals: string[];
  result: ChartToolResult;
  fallback?: ChartDataset;
  summary?: string;
  narrative: string;
}

export class RowExposure extends Error {
  constructor(message = "Synthetic row reached the model boundary.") {
    super(message);
    this.name = "RowExposure";
  }
}

/**
 * Authorize every dataset lookup against the verified session owner.
 * Returns undefined on unknown or cross-user dataset IDs so chartTool responds RESOURCE_NOT_FOUND.
 */
export function lookup(thread: Thread, subject: string, id: string): ChartDataset | undefined {
  return subject && subject === thread.owner && thread.dataset?.id === id
    ? thread.dataset
    : undefined;
}

/**
 * Synthetic order feed in cents, provisioned separately per session.
 * Replace this function with a parameterized SQL/warehouse query scoped by your verified user ID.
 */
function queryOrders(): ChartDataset {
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

/**
 * Auditable two-tool boundary:
 * - `query` executes your authorized query and returns ONLY an opaque datasetId + field metadata.
 * - `chart` resolves rows server-side via `lookup`, validates the ChartSpec, and strips rows via
 *   `toModelOutput` before the model sees the tool result.
 */
export function starterTools(
  thread: Thread,
  subject: string,
): {
  query: Tool<z.infer<typeof queryInputSchema>, QueryResult>;
  chart: ChartTool;
} {
  return {
    query: tool({
      description:
        "Query average order value per account for the current user. Call once before charting.",
      inputSchema: queryInputSchema,
      execute: async ({ caption }) => {
        if (!subject || thread.owner !== subject) {
          throw new Error("Access denied.");
        }
        thread.caption = caption;
        thread.dataset ??= queryOrders();
        const { id: datasetId, fields, completeness } = thread.dataset;
        return { datasetId, fields, completeness };
      },
    }),
    chart: chartTool({
      resolveDataset: (id) => lookup(thread, subject, id),
    }),
  };
}

/** Check whether any synthetic dataset cell appears inside a serialized outbound payload. */
export function leakedCells(dataset: ChartDataset, payload: unknown): string[] {
  const text = JSON.stringify(payload);
  return dataset.rows
    .flatMap((row) => Object.values(row).map(String))
    .filter((cell) => text.includes(cell));
}

function questionMessage(text: string): UIMessage {
  return { role: "user", id: crypto.randomUUID(), parts: [{ type: "text", text }] };
}

const SYSTEM_PROMPT = [
  "Use the selected tool. Never supply rows or invent any values.",
  "Query order-averages first. Reuse its datasetId. For this starter always supply an explicit spec.",
  "Only describe the scope and structure. Use the title Average order value by account.",
  "Use one tool call per step. If a donut is refused, use vertical bars with stacking none.",
].join("\n");

function scriptedTurn(thread: Thread, intent: Intent): Model {
  let attempt = 0;
  return scriptedModel(() => {
    if (!thread.dataset) {
      return { name: "query", input: { report: "order-averages", caption: CAPTIONS[0] } };
    }
    const datasetId = thread.dataset.id;
    const useBars = intent === "bars" || (intent === "donut" && attempt++ > 0);
    const spec = {
      schemaVersion: "1",
      id: "orders",
      title: "Average order value by account",
      datasetId,
      category: "account",
      ...(useBars
        ? { type: "bar", measures: ["average"], orientation: "vertical", stacking: "none" }
        : { type: "donut", value: "average" }),
    };
    return { name: "chart", input: { datasetId, spec } };
  }, thread.messages.length);
}

/**
 * Execute one model step against server-owned history.
 * Passing `{ tools }` to `convertToModelMessages` ensures `chartTool.toModelOutput` strips rows
 * on every replay; `wrapLanguageModel` enforces a runtime canary guard before every provider call.
 */
async function invoke(
  model: Model,
  tools: ToolSet,
  uiMessages: UIMessage[],
  toolName: "query" | "chart",
  system: string,
  trace: Trace,
  dataset?: ChartDataset,
): Promise<{ input: unknown; output: unknown } | undefined> {
  const messages = await convertToModelMessages(uiMessages, { tools });
  const run = await generateText({
    model: wrapLanguageModel({
      model,
      middleware: {
        wrapGenerate: async ({ params, doGenerate }) => {
          const request: TraceStep = {
            tool: toolName,
            prompt: params.prompt,
            tools: params.tools,
            choice: params.toolChoice,
          };
          trace.push(request);
          if (dataset && leakedCells(dataset, request).length > 0) {
            throw new RowExposure();
          }
          const response = await doGenerate();
          const calls = response.content.filter((part) => part.type === "tool-call");
          if (calls.length > 1 || calls.some((part) => part.toolName !== toolName)) {
            throw new Error("Expected one call to the selected tool.");
          }
          return response;
        },
      },
    }),
    tools,
    messages,
    system,
    toolChoice: { type: "tool", toolName },
    activeTools: [toolName],
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(30_000),
  }).catch((error: unknown) => {
    if (
      ToolChoiceViolationError.isInstance(error) ||
      InvalidToolInputError.isInstance(error) ||
      NoSuchToolError.isInstance(error)
    ) {
      return undefined;
    }
    throw error;
  });

  const result = run?.toolResults[0];
  if (!result) return undefined;

  const { toolCallId, input, output } = result;
  uiMessages.push({
    role: "assistant",
    id: toolCallId,
    parts: [{ type: `tool-${toolName}`, toolCallId, state: "output-available", input, output }],
  });
  return { input, output };
}

/** Deterministic UI-only summary formatted server-side. Never append to UIMessage history. */
function formatServerSummary(dataset: ChartDataset): string {
  const highest = Math.max(...dataset.rows.map((row) => Number(row.average)));
  const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  return `Highest account average: ${dollars.format(highest)}`;
}

/**
 * Run one auditable conversation turn:
 * 1. Authorize `subject` against `thread.owner`.
 * 2. Run `query` once if the thread does not yet hold a dataset.
 * 3. Run `chart` with a strict 1-repair cap (max 2 attempts) on `CHART_INVALID`; never retry denials.
 * 4. On repeated `CHART_INVALID`, return a reauthorized fallback dataset separately from the error.
 */
export async function runTurn(
  thread: Thread,
  subject: string,
  intent: Intent,
  liveModel?: Model,
): Promise<Turn> {
  if (!subject || thread.owner !== subject) {
    throw new Error("Access denied.");
  }

  const tools = starterTools(thread, subject);
  const model = liveModel ?? scriptedTurn(thread, intent);
  const trace: Trace = [];
  const refusals: string[] = [];
  const text = prompts[intent];
  thread.messages.push(questionMessage(text));

  if (!thread.dataset) {
    const queryResult = await invoke(model, tools, thread.messages, "query", SYSTEM_PROMPT, trace);
    if (!queryResult) throw new Error("No query result.");
  }

  let result: ChartToolResult | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const call = await invoke(
      model,
      tools,
      thread.messages,
      "chart",
      SYSTEM_PROMPT,
      trace,
      thread.dataset,
    ).catch((error: unknown) => {
      if (
        attempt &&
        error instanceof Error &&
        ["AbortError", "TimeoutError"].includes(error.name)
      ) {
        return undefined;
      }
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

  return {
    ...base,
    narrative: thread.caption ?? CAPTIONS[0],
    summary: formatServerSummary(result.dataset),
  };
}
