/**
 * CHART_INVALID recovery eval. Offline and deterministic: `pnpm eval:recovery`.
 *
 * Real: `chartTool`, the AI SDK's `generateText` loop, every validator, and `toModelOutput`.
 * Scripted: the model. It makes a known mistake, then repairs it using only the text in its own
 * prompt. So this measures whether the tool's error payload is enough to recover from, and
 * whether any row value leaks into a prompt. It does not measure how well an actual LLM does.
 */
import {
  buildChartToolResult,
  type ChartToolResult,
  ChartToolResultSchema,
  type ChartToolResultSummary,
} from "@chartpatch/agent";
import type { ChartDataset } from "@chartpatch/core";
import { convertToModelMessages, generateText, isStepCount, type UIMessage } from "ai";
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

  it("blocks all planted canaries across normal, lint-warning, error-recovery, and replay turns", async () => {
    const DATASET_CANARIES = [
      "canary-osprey",
      "canary-heron",
      "canary-plover",
      "7310041",
      "6920083",
      "5870129",
      "CANARY_WARN_MSG_101",
      "CANARY_LABEL_REGION_102",
      "CANARY_LABEL_REVENUE_103",
      "CANARY_RESOURCE_LABEL_104",
      "private-east",
      "UNDECLARED_VALUE",
    ];
    const SPEC_CANARIES = [
      "CANARY_SPEC_TITLE_105",
      "CANARY_SPEC_DESC_106",
      "CANARY_SERIES_LABEL_107",
      "CANARY_SERIES_KEY_108",
    ];
    const ALL_CANARIES = [...DATASET_CANARIES, ...SPEC_CANARIES];

    const canaryDataset = sales({
      fields: [
        {
          id: "region",
          label: "CANARY_LABEL_REGION_102",
          type: "string",
          role: "dimension",
          nullable: false,
        },
        {
          id: "revenue",
          label: "CANARY_LABEL_REVENUE_103",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      source: {
        provider: "custom",
        resourceLabel: "CANARY_RESOURCE_LABEL_104",
        retrievedAt: "2026-10-31T12:00:00Z",
      },
      warnings: [
        { code: "mixed-column-types", message: "CANARY_WARN_MSG_101", fieldId: "revenue" },
        { code: "private-east", message: "CANARY_WARN_MSG_101", fieldId: "UNDECLARED_VALUE" },
      ],
    });

    const assertNone = (text: string, needles: readonly string[]) => {
      for (const needle of needles) {
        expect(text).not.toContain(needle);
      }
    };

    const runWithInputs = async (
      ds: ChartDataset,
      inputs: ToolInput[],
    ): Promise<{ prompts: string; toolOutputs: string; results: ChartToolResult[] }> => {
      let step = 0;
      const model = new MockLanguageModelV4({
        doGenerate: async () => {
          const nextInput = inputs[step++];
          if (!nextInput) {
            return {
              content: [{ type: "text", text: "Done." }],
              finishReason: { unified: "stop", raw: undefined },
              usage,
              warnings: [],
            };
          }
          return {
            content: [
              {
                type: "tool-call",
                toolCallId: `c-${step}`,
                toolName: "chart",
                input: JSON.stringify(nextInput),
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
        tools: { chart: chartTool({ resolveDataset: (id) => (id === "sales" ? ds : null) }) },
        prompt: "Chart sales.",
        stopWhen: isStepCount(MAX_STEPS),
      });
      const prompts = JSON.stringify(model.doGenerateCalls.map((c) => c.prompt));
      const toolOutputs = JSON.stringify(
        model.doGenerateCalls.flatMap((c) => c.prompt.filter((m) => m.role === "tool")),
      );
      const results = run.steps.flatMap((s) =>
        s.toolResults.map((r) => r.output as ChartToolResult),
      );
      return { prompts, toolOutputs, results };
    };

    // 1. Normal turn (auto-suggested complete chart): zero canaries anywhere in prompt history,
    // while legitimate allowlisted warning code + declared fieldId ARE preserved.
    const normal = await runWithInputs(canaryDataset, [{ datasetId: "sales" }]);
    expect(normal.results[0]?.status).toBe("complete");
    assertNone(normal.prompts, ALL_CANARIES);
    expect(normal.toolOutputs).toContain('"mixed-column-types"');
    expect(normal.toolOutputs).toContain('"DATA_WARNING"');

    // 2. Lint-warning turn (total row + unknown aggregation + spec canaries):
    // dataset canaries absent from entire prompt; ALL canaries absent from tool outputs.
    const lintDs: ChartDataset = {
      ...canaryDataset,
      fields: canaryDataset.fields.map((f) =>
        f.id === "revenue" ? { ...f, aggregation: "unknown" as const } : f,
      ),
      rows: [...ROWS, { region: "Grand Total", revenue: 20100253 }],
      completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
    };
    const lintTurn = await runWithInputs(lintDs, [
      {
        datasetId: "sales",
        spec: {
          ...bar,
          title: "CANARY_SPEC_TITLE_105",
          description: "CANARY_SPEC_DESC_106",
          presentation: {
            series: {
              revenue: { label: "CANARY_SERIES_LABEL_107" },
              CANARY_SERIES_KEY_108: { label: "CANARY_SERIES_LABEL_107" },
            },
          },
        },
      },
    ]);
    expect(lintTurn.results[0]?.status).toBe("complete");
    if (lintTurn.results[0]?.status === "complete") {
      expect(lintTurn.results[0].warnings?.map((w) => w.code)).toContain("lint/possible-total-row");
    }
    assertNone(lintTurn.prompts, DATASET_CANARIES);
    assertNone(lintTurn.toolOutputs, ALL_CANARIES);

    // 3. Error-recovery turn (donut-not-additive -> repair to auto bar): zero dataset/label/warning canaries in prompt history.
    const avgCanaryDs: ChartDataset = {
      ...canaryDataset,
      fields: canaryDataset.fields.map((f) =>
        f.id === "revenue" ? { ...f, aggregation: "avg" as const } : f,
      ),
    };
    const recovery = await converse(avgCanaryDs, donut);
    expect(recovery.results).toHaveLength(2);
    expect(recovery.results[0]?.status).toBe("error");
    expect(recovery.results[1]?.status).toBe("complete");
    assertNone(recovery.prompts, ALL_CANARIES);

    // 4. Replay turn via convertToModelMessages with a UI-held ChartToolResult carrying ALL 7 canaries.
    const storedResult = buildChartToolResult(lintDs, {
      resultId: "stored-1",
      spec: {
        ...bar,
        title: "CANARY_SPEC_TITLE_105",
        description: "CANARY_SPEC_DESC_106",
        presentation: {
          series: {
            revenue: { label: "CANARY_SERIES_LABEL_107" },
            CANARY_SERIES_KEY_108: { label: "CANARY_SERIES_LABEL_107" },
          },
        },
      },
    });
    expect(storedResult.status).toBe("complete");
    // Positive control: the UI-held result contains every single canary.
    const uiSerialized = JSON.stringify(storedResult);
    for (const canary of ALL_CANARIES) {
      expect(uiSerialized).toContain(canary);
    }

    const uiMessages: UIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "Chart sales." }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-chart",
            toolCallId: "replay-1",
            state: "output-available",
            input: { datasetId: "sales" },
            output: storedResult,
          } as never,
        ],
      },
    ];
    const tools = { chart: chartTool({ resolveDataset: () => lintDs }) };
    const replayed = await convertToModelMessages(uiMessages, { tools });
    const replayedSerialized = JSON.stringify(replayed);
    assertNone(replayedSerialized, ALL_CANARIES);
    expect(replayedSerialized).toContain('"mixed-column-types"');
    expect(replayedSerialized).toContain('"DATA_WARNING"');
  });
});
