/**
 * CHART_INVALID recovery eval. Offline and deterministic: `pnpm eval:recovery`.
 *
 * Real: `chartTool`, the AI SDK's `generateText` loop, every validator, and `toModelOutput`.
 * Scripted: the model. It makes a known mistake, then repairs it using only the text in its own
 * prompt. So this measures whether the tool's error payload is enough to recover from, and
 * whether any row value leaks into a prompt. It does not measure how well an actual LLM does.
 */
import {
  type ChartToolResult,
  ChartToolResultSchema,
  type ChartToolResultSummary,
} from "@chartpatch/agent";
import type { ChartDataset } from "@chartpatch/core";
import { generateText, isStepCount } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { chartTool } from "../src/index.js";

type Json = Record<string, unknown>;
interface ToolInput extends Json {
  datasetId: string;
  spec?: Json;
}
interface ToolIssue {
  code: string;
  message: string;
  path?: (string | number)[];
}

const MAX_STEPS = 4;

/** Every cell is a canary: distinctive enough that finding it in a prompt proves a leak. */
const ROWS = [
  { region: "canary-osprey", revenue: 7310041 },
  { region: "canary-heron", revenue: 6920083 },
  { region: "canary-plover", revenue: 5870129 },
];

function sales(change: Partial<ChartDataset> = {}): ChartDataset {
  const rows = change.rows ?? ROWS;
  return {
    schemaVersion: "1",
    id: "sales",
    grain: "aggregated",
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
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: { provider: "custom", retrievedAt: "2026-10-31T12:00:00Z" },
    warnings: [],
    ...change,
    rows,
  };
}

const averages = sales({
  fields: sales().fields.map((f) => (f.id === "revenue" ? { ...f, aggregation: "avg" } : f)),
});
const partial = sales({ completeness: { status: "partial", returnedRows: 3, reason: "limit" } });

const base = { schemaVersion: "1", id: "answer", datasetId: "sales", title: "Revenue by region" };
const bar = {
  ...base,
  type: "bar",
  category: "region",
  measures: ["revenue"],
  orientation: "vertical",
  stacking: "none",
};
const donut = { ...base, type: "donut", category: "region", value: "revenue" };

interface Case {
  mistake: string;
  spec: Json;
  dataset?: ChartDataset;
  issue: string;
  /** `patch`: fixed from the issue alone. `suggest`: asked the tool for a chart that fits. */
  repair: "patch" | "suggest";
  chart: string;
}

const CASES: Case[] = [
  {
    mistake: "supplies its own rows",
    spec: { ...bar, rows: [{ region: "Atlantis", revenue: 1 }] },
    issue: "unknown-key",
    repair: "patch",
    chart: "bar",
  },
  {
    mistake: "invents an enum value",
    spec: { ...bar, orientation: "diagonal" },
    issue: "schema",
    repair: "patch",
    chart: "bar",
  },
  {
    mistake: "uses a variant the chart type lacks",
    spec: { ...bar, presentation: { variant: "dashed" } },
    issue: "unsupported-variant",
    repair: "patch",
    chart: "bar",
  },
  {
    mistake: "targets another dataset",
    spec: { ...bar, datasetId: "sales_2019" },
    issue: "dataset-mismatch",
    repair: "patch",
    chart: "bar",
  },
  {
    mistake: "hallucinates a measure",
    spec: { ...bar, measures: ["profit"] },
    issue: "unknown-field",
    repair: "suggest",
    chart: "bar",
  },
  {
    mistake: "plots a text field as a measure",
    spec: { ...bar, measures: ["region"] },
    issue: "incompatible-field",
    repair: "suggest",
    chart: "bar",
  },
  {
    mistake: "makes a donut of averages",
    spec: donut,
    dataset: averages,
    issue: "donut-not-additive",
    repair: "suggest",
    chart: "bar",
  },
  {
    mistake: "makes a donut of a partial result",
    spec: donut,
    dataset: partial,
    issue: "donut-incomplete",
    repair: "suggest",
    chart: "bar",
  },
  {
    mistake: "shows many rows as one KPI",
    spec: { ...base, type: "kpi", value: "revenue" },
    issue: "kpi-needs-one-row",
    repair: "suggest",
    chart: "bar",
  },
  {
    mistake: "charts duplicate categories",
    spec: bar,
    dataset: sales({ rows: [...ROWS, { region: "canary-osprey", revenue: 4410057 }] }),
    issue: "duplicate-keys",
    repair: "suggest",
    chart: "table",
  },
];

const quoted = (text: string) => [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1] as string);

/** The scripted repair policy. Its only inputs are the last call and the issues in the prompt. */
function repair(input: ToolInput, issues: ToolIssue[]): ToolInput {
  const spec = structuredClone(input.spec ?? {});
  for (const { code, message, path = [] } of issues) {
    const names = quoted(message);
    const parent = path.slice(0, -1).reduce<Json>((node, key) => node[key] as Json, spec);
    const key = String(path.at(-1));
    if (code === "unknown-key") for (const name of names) delete spec[name];
    else if (code === "schema" && message.startsWith("Expected one of")) parent[key] = names[0];
    else if (code === "dataset-mismatch") spec.datasetId = names[1];
    else if (code === "unsupported-variant") {
      parent[key] = message.split("Supported: ")[1]?.split(/[,.]/)[0];
    } else return { datasetId: input.datasetId }; // The error offers this: omit the spec.
  }
  return { datasetId: input.datasetId, spec };
}

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

async function converse(dataset: ChartDataset, spec: Json, next = repair) {
  let input: ToolInput = { datasetId: "sales", spec };
  let step = 0;
  const calls: ToolInput[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      step += 1;
      const last = prompt.at(-1);
      const part = last?.role === "tool" ? last.content[0] : undefined;
      if (part?.type === "tool-result" && part.output.type === "json") {
        const seen = part.output.value as unknown as ChartToolResultSummary;
        if (seen.status !== "error") {
          return {
            content: [{ type: "text", text: "Here is the chart." }],
            finishReason: { unified: "stop", raw: undefined },
            usage,
            warnings: [],
          };
        }
        input = next(input, seen.error?.issues ?? []);
      }
      calls.push(input);
      return {
        content: [
          {
            type: "tool-call",
            toolCallId: `call-${step}`,
            toolName: "chart",
            input: JSON.stringify(input),
          },
        ],
        finishReason: { unified: "tool-calls", raw: undefined },
        usage,
        warnings: [],
      };
    },
  });
  const run = await generateText({
    model,
    tools: { chart: chartTool({ resolveDataset: (id) => (id === "sales" ? dataset : null) }) },
    prompt: "Chart revenue by region.",
    stopWhen: isStepCount(MAX_STEPS),
  });
  const results = run.steps.flatMap((s) => s.toolResults.map((r) => r.output as ChartToolResult));
  return { calls, results, prompts: JSON.stringify(model.doGenerateCalls.map((c) => c.prompt)) };
}

function leaks(text: string, dataset: ChartDataset): string[] {
  const cells = dataset.rows.flatMap((row) => Object.values(row).map(String));
  return cells.filter((cell) => text.includes(cell));
}

describe("CHART_INVALID recovery", () => {
  it.each(CASES)("model $mistake: $issue, then $repair to $chart", async (c) => {
    const dataset = c.dataset ?? sales();
    const { calls, results, prompts } = await converse(dataset, c.spec);

    const [first, second] = results;
    expect(results).toHaveLength(2);
    expect(first?.status === "error" && first.error.code).toBe("CHART_INVALID");
    expect(first?.status === "error" && first.error.issues?.[0]?.code).toBe(c.issue);
    expect(calls[1]?.spec === undefined ? "suggest" : "patch").toBe(c.repair);

    expect(ChartToolResultSchema.safeParse(second).success).toBe(true);
    if (second?.status !== "complete") throw new Error(`not recovered: ${second?.status}`);
    expect(second.spec.type).toBe(c.chart);
    // The UI gets the application's rows, untouched by anything the model wrote.
    expect(second.dataset.rows).toEqual(dataset.rows);

    expect(leaks(prompts, dataset)).toEqual([]);
    // Control: the same detector finds every cell in the UI-side result.
    expect(leaks(JSON.stringify(second), dataset)).toHaveLength(dataset.rows.length * 2);
  });

  it("never yields a chart when the model repeats its mistake", async () => {
    const { results } = await converse(sales(), { ...bar, measures: ["profit"] }, (input) => input);
    expect(results).toHaveLength(MAX_STEPS);
    expect(results.every((r) => r.status === "error" && !("dataset" in r))).toBe(true);
  });

  it("warns about a total row without quoting the cell", async () => {
    const dataset = sales({ rows: [...ROWS, { region: "Grand Total", revenue: 20100253 }] });
    const { results, prompts } = await converse(dataset, bar);
    const [only] = results;
    expect(only?.status === "complete" && only.warnings?.[0]?.code).toBe("lint/possible-total-row");
    expect(leaks(prompts, dataset)).toEqual([]);
  });
});
