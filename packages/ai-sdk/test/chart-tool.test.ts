import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type ChartToolResult, ChartToolResultSchema } from "@chartpatch/agent";
import { type ChartDataset, ChartpatchError } from "@chartpatch/core";
import { asSchema, generateText, isStepCount, type ToolExecutionOptions } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";
import { chartTool, type NoContext } from "../src/index.js";

const fixtures = fileURLToPath(new URL("../../../fixtures/datasets/", import.meta.url));
const revenue = JSON.parse(
  readFileSync(`${fixtures}retail-monthly-revenue.json`, "utf8"),
) as ChartDataset;
const datasets: Record<string, unknown> = { [revenue.id]: revenue };
const resolveDataset = (id: string) => datasets[id];

const lineSpec = {
  schemaVersion: "1",
  id: "revenue-line",
  datasetId: revenue.id,
  title: "Revenue by month",
  type: "line",
  x: "month",
  measures: ["revenue"],
};

const callOptions = (toolCallId = "call-1") =>
  ({ toolCallId, messages: [], context: {} }) as unknown as ToolExecutionOptions<NoContext>;

async function run(input: Record<string, unknown>, options = { resolveDataset }) {
  const t = chartTool(options);
  const out = (await t.execute?.(input as never, callOptions())) as ChartToolResult;
  expect(ChartToolResultSchema.safeParse(out).success).toBe(true);
  return out;
}

describe("chartTool execute", () => {
  it("suggests a chart for a resolved dataset", async () => {
    const out = await run({ datasetId: revenue.id });
    expect(out.status).toBe("complete");
    expect(out.resultId).toBe("chart-call-1");
    if (out.status === "complete") {
      expect(out.spec.type).toBe("line");
      expect(out.dataset.rows).toHaveLength(revenue.rows.length);
    }
  });

  it("validates a model-proposed spec", async () => {
    const out = await run({ datasetId: revenue.id, spec: lineSpec });
    expect(out.status === "complete" && out.spec).toEqual(lineSpec);
  });

  it("returns a structured CHART_INVALID result instead of throwing", async () => {
    const out = await run({ datasetId: revenue.id, spec: { ...lineSpec, x: "region" } });
    expect(out.status).toBe("error");
    if (out.status === "error") {
      expect(out.error.code).toBe("CHART_INVALID");
      expect(out.error.issues?.length).toBeGreaterThan(0);
    }
  });

  it("answers RESOURCE_NOT_FOUND for an unknown dataset id", async () => {
    const out = await run({ datasetId: "missing" });
    expect(out.status === "error" && out.error.code).toBe("RESOURCE_NOT_FOUND");
  });

  it("maps resolver failures without leaking their text", async () => {
    const denied = await run(
      { datasetId: revenue.id },
      {
        resolveDataset: () => {
          throw new ChartpatchError("ACCESS_DENIED");
        },
      },
    );
    expect(denied.status === "error" && denied.error.code).toBe("ACCESS_DENIED");
    const crash = await run(
      { datasetId: revenue.id },
      {
        resolveDataset: () => {
          throw new Error("db password=hunter2");
        },
      },
    );
    expect(crash.status === "error" && crash.error.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(crash)).not.toContain("hunter2");
  });

  it("passes the dataset id and abort signal to the resolver", async () => {
    const spy = vi.fn(resolveDataset);
    const t = chartTool({ resolveDataset: spy });
    const signal = new AbortController().signal;
    await t.execute?.({ datasetId: revenue.id }, {
      ...callOptions("c9"),
      abortSignal: signal,
    } as ToolExecutionOptions<NoContext>);
    expect(spy).toHaveBeenCalledWith(revenue.id, { toolCallId: "c9", abortSignal: signal });
  });
});

describe("chartTool schema", () => {
  it("exposes the full ChartSpec JSON Schema to the model, inlined", async () => {
    const schema = asSchema(chartTool({ resolveDataset }).inputSchema);
    const json = await schema.jsonSchema;
    const text = JSON.stringify(json);
    expect(text).not.toContain("$ref");
    expect(text).toContain('"orientation"');
    expect((json as { required: string[] }).required).toEqual(["datasetId"]);
  });

  it("checks the envelope but leaves the spec to execute", async () => {
    const schema = asSchema(chartTool({ resolveDataset }).inputSchema);
    expect((await schema.validate?.({ datasetId: "d", spec: { nope: 1 } }))?.success).toBe(true);
    expect((await schema.validate?.({ datasetId: "d", rows: [] }))?.success).toBe(false);
    expect((await schema.validate?.({ spec: lineSpec }))?.success).toBe(false);
  });

  it("uses the generated description unless overridden", () => {
    expect(chartTool({ resolveDataset }).description).toMatch(/never supply/i);
    expect(chartTool({ resolveDataset, description: "Chart it." }).description).toBe("Chart it.");
  });
});

describe("generateText with a mocked model", () => {
  it("executes the tool call and sends the model a row-free summary", async () => {
    const usage = {
      inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: 1, text: 1, reasoning: undefined },
    };
    const model = new MockLanguageModelV4({
      doGenerate: [
        {
          content: [
            {
              type: "tool-call",
              toolCallId: "call-42",
              toolName: "chart",
              input: JSON.stringify({ datasetId: revenue.id, preferredType: "auto" }),
            },
          ],
          finishReason: { unified: "tool-calls", raw: undefined },
          usage,
          warnings: [],
        },
        {
          content: [{ type: "text", text: "Here is revenue by month." }],
          finishReason: { unified: "stop", raw: undefined },
          usage,
          warnings: [],
        },
      ],
    });

    const result = await generateText({
      model,
      tools: { chart: chartTool({ resolveDataset }) },
      prompt: "Chart monthly revenue.",
      stopWhen: isStepCount(2),
    });

    const toolResult = result.steps[0]?.toolResults[0];
    expect(toolResult?.toolName).toBe("chart");
    const output = toolResult?.output as ChartToolResult;
    expect(output.status).toBe("complete");
    expect(output.resultId).toBe("chart-call-42");
    expect(result.text).toBe("Here is revenue by month.");

    // The first call advertised the tool with its JSON Schema.
    const firstCall = model.doGenerateCalls[0];
    const advertised = firstCall?.tools?.find((t) => t.name === "chart");
    expect(advertised).toBeDefined();
    expect(JSON.stringify(advertised)).toContain('"orientation"');
    expect(JSON.stringify(advertised)).toMatch(/Never supply, invent, or copy data rows/);

    // The follow-up prompt carries the summary, never row values.
    const followUp = JSON.stringify(model.doGenerateCalls[1]?.prompt);
    expect(followUp).toContain("chart-call-42");
    expect(followUp).toContain("rowCount");
    expect(followUp).not.toContain(String(revenue.rows[0]?.revenue));
  });
});
