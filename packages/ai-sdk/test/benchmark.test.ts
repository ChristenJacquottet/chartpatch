import { describe, expect, it } from "vitest";
import { tasks } from "../examples/benchmark/cases.ts";
import {
  benchmark,
  combineReports,
  compare,
  markdown,
  metrics,
} from "../examples/benchmark/compare.ts";
import { type FetchLike, openaiModel, scriptedModel } from "../examples/model.ts";

describe("chart benchmark (offline)", () => {
  it("covers all chart families and triggers the real core validator code on every trap", async () => {
    expect(tasks.length).toBe(18);
    expect(new Set(tasks.map((t) => t.expected))).toEqual(
      new Set(["bar", "line", "area", "donut", "scatter", "kpi", "refuse"]),
    );

    const trapTasks = tasks.filter((t) => t.trapCode);
    expect(trapTasks.length).toBe(11);
    for (const task of trapTasks) {
      const { row } = await compare(task, "chartpatch");
      expect(row.attempts[0]?.outcome).toBe("refused");
      expect(row.attempts[0]?.reason).toBe(task.trapCode);
    }
  });

  it("matches the actual initial prompts, tools and proposals for every pair", async () => {
    for (const task of tasks) {
      const a = await compare(task, "schema-only");
      const b = await compare(task, "chartpatch");
      expect(a.trace[0]).toEqual(b.trace[0]);
      expect(a.row.attempts[0]?.input).toEqual(b.row.attempts[0]?.input);
      for (const { row, trace } of [a, b]) {
        expect(trace.length).toBeLessThanOrEqual(2);
        expect(row.leak).toBe(false);
      }
    }
  });

  it("reproduces the fixed scripts, including the wrong-but-valid metric and the leak control", async () => {
    const report = await benchmark();
    expect(await benchmark()).toEqual(report);
    expect(report.control.omittedToolsExposedCells).toBe(9);
    expect(report.rows.filter((r) => r.id === "wrong-metric").map((r) => r.outcome)).toEqual([
      "wrong",
      "wrong",
    ]);
    expect(report.rows.filter((r) => r.id === "duplicates").map((r) => r.outcome)).toEqual([
      "wrong",
      "refused",
    ]);
    expect(report.summaries).toMatchObject([
      {
        arm: "schema-only",
        wrong: { hits: 11, total: 18 },
        valid: { hits: 7, total: 18 },
        refusal: { hits: 0, total: 18 },
        repair: { hits: 1, total: 12 },
        leak: { hits: 0, total: 18 },
      },
      {
        arm: "chartpatch",
        wrong: { hits: 1, total: 18 },
        valid: { hits: 16, total: 18 },
        refusal: { hits: 1, total: 18 },
        repair: { hits: 10, total: 12 },
        leak: { hits: 0, total: 18 },
      },
    ]);
    expect(markdown(report)).toContain("Real-model scores pending");
    expect(metrics(report.rows.filter((r) => r.id === "ordinary-bars")).repair.rate).toBeNull();
  });

  it("combines multiple benchmark reports into a multi-model Markdown matrix", async () => {
    const base = await benchmark();
    const reportA = { ...base, mode: "live" as const, provider: "openai", model: "openai/gpt-4o" };
    const reportB = {
      ...base,
      mode: "live" as const,
      provider: "anthropic",
      model: "anthropic/claude-sonnet-4",
    };

    const combined = combineReports([reportA, reportB]);
    expect(combined).toContain("# Chart validation · Multi-model comparison");
    expect(combined).toContain(
      "| Model | Provider | Validator | Wrong | Valid | Leak | Refusal | Repair |",
    );
    expect(combined).toContain("| openai/gpt-4o | openai | chartpatch |");
    expect(combined).toContain("| anthropic/claude-sonnet-4 | anthropic | schema-only |");
    expect(combined).toContain(
      "| Request | openai/gpt-4o (schema-only / chartpatch) | anthropic/claude-sonnet-4 (schema-only / chartpatch) |",
    );
    expect(combined).toContain("| stacked-percentages | wrong / valid | wrong / valid |");
    expect(combined).toContain("| wrong-metric | wrong / wrong | wrong / wrong |");
    expect(combineReports([])).toContain("No benchmark reports provided.");
  });

  it("executes a provider adapter end-to-end inside compare() with mocked fetch", async () => {
    const task = tasks.find((t) => t.id === "averages")!;
    let callCount = 0;
    const mockFetch: FetchLike = async () => {
      const spec = callCount++ === 0 ? task.first : task.retry!;
      return new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                role: "assistant",
                tool_calls: [
                  {
                    id: `call_mock_${callCount}`,
                    type: "function",
                    function: {
                      name: "chart",
                      arguments: JSON.stringify({ datasetId: task.dataset.id, spec }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const liveModel = openaiModel("gpt-4o-mini", { apiKey: "sk-test-key", fetch: mockFetch });
    const { row } = await compare(task, "chartpatch", liveModel);
    expect(callCount).toBe(2);
    expect(row.attempts[0]?.reason).toBe("donut-not-additive");
    expect(row.outcome).toBe("valid");
    expect(row.repaired).toBe(true);
    expect(row.leak).toBe(false);
  });

  it("keeps real-run wiring independent of scripted answers and blocks canaries before a retry", async () => {
    const task = tasks[0]!;
    const model = scriptedModel(() => ({
      name: "chart",
      input: { datasetId: task.dataset.id, spec: { ...task.first, rows: task.dataset.rows } },
    }));
    const { row } = await compare(task, "chartpatch", model);
    expect(row.leak).toBe(true);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(row.outcome).toBe("refused");
  });

  it("requires a proposal for both arms and allows a single repair", async () => {
    for (const arm of ["schema-only", "chartpatch"] as const) {
      const model = scriptedModel(() => ({ name: "chart", input: { datasetId: "sales" } }));
      const { row } = await compare(tasks[0]!, arm, model);
      expect(row.outcome).toBe("refused");
      expect(row.attempts).toHaveLength(2);
    }
  });

  it("scores malformed tool input as refused instead of aborting the benchmark", async () => {
    const missingId = scriptedModel(() => ({ name: "chart", input: { spec: tasks[0]!.first } }));
    const { row } = await compare(tasks[0]!, "chartpatch", missingId);
    expect(row.outcome).toBe("refused");
    expect(row.attempts).toEqual([{ input: null, outcome: "refused", reason: "no tool result" }]);
  });
});
