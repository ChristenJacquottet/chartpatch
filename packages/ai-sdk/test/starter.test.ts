import { convertToModelMessages } from "ai";
import { describe, expect, it } from "vitest";
import { leakedCells, question, RowExposure, scriptedModel } from "../examples/model.ts";
import {
  checkRequests,
  lookup,
  runTurn,
  type Step,
  starterTools,
  type Thread,
} from "../examples/starter.ts";

const create = (): Thread => ({ owner: "Alice", messages: [] });
const outline = (steps: Step[]) => steps.map((s) => [s.kind, s.chartType, s.requestIndex]);
describe("AI SDK starter", () => {
  it("queries once, passes declared metadata, refuses averages as shares and repairs to bars", async () => {
    const t = create();
    const turn = await runTurn(t, t.owner, "donut");
    expect(turn.trace.map((r) => r.tool)).toEqual(["query", "chart", "chart"]);
    const part = t.messages[1]?.parts[0];
    const dataset = t.dataset!;
    expect(part).toMatchObject({ type: "tool-query", state: "output-available" });
    if (part?.type !== "tool-query" || part.state !== "output-available") throw new Error();
    expect(part.output).toEqual({
      datasetId: dataset.id,
      fields: dataset.fields,
      completeness: dataset.completeness,
    });
    expect(dataset.fields[1]).toMatchObject({
      aggregation: "avg",
      role: "measure",
      unit: "currency",
    });
    expect(turn.result).toMatchObject({ status: "complete", dataset, spec: { type: "bar" } });
    expect(turn.refusals).toHaveLength(1);
    expect(JSON.stringify(turn.trace[2])).toContain("donut-not-additive");
    expect(turn.summary).toContain("$254.06");
    expect(leakedCells(dataset, turn.narrative)).toEqual([]);
  });

  it("denies a different user the query, thread, direct lookup and chart tool", async () => {
    const t = create();
    await runTurn(t, t.owner, "donut");
    const id = t.dataset!.id;
    const b = starterTools(t, "Bob");
    const context = { toolCallId: "call-b", messages: [], context: {} };
    await expect(b.query.execute!({ report: "order-averages" }, context)).rejects.toThrow(
      "Access denied",
    );
    await expect(runTurn(t, "Bob", "bars")).rejects.toThrow("Access denied");
    expect(lookup(t, "Bob", id)).toBeUndefined();
    const denied = await b.chart.execute!({ datasetId: id }, context);
    expect(denied).toMatchObject({ status: "error", error: { code: "RESOURCE_NOT_FOUND" } });
    expect(denied).not.toHaveProperty("dataset");
  });

  it("sends zero planted cells on repair, reload, retry and follow-up, including after a fallback", async () => {
    const t = create();
    const first = await runTurn(t, t.owner, "donut");
    const loaded: Thread = JSON.parse(JSON.stringify(t));
    const retry = await runTurn(loaded, loaded.owner, "repeat");
    const follow = await runTurn(loaded, loaded.owner, "bars");
    expect(follow.trace.map((r) => r.tool)).toEqual(["chart"]);
    expect(JSON.stringify(follow.trace)).toContain(t.dataset!.id);
    for (const turn of [first, retry, follow]) {
      expect(leakedCells(t.dataset!, turn.trace)).toEqual([]);
      expect(JSON.stringify(turn.trace)).not.toContain("Highest account average");
    }
  });

  it("positive control: omitting tools exposes every planted cell during replay", async () => {
    const t = create();
    await runTurn(t, t.owner, "donut");
    const unguarded = await convertToModelMessages(t.messages);
    expect(leakedCells(t.dataset!, unguarded)).toEqual(
      t.dataset!.rows.flatMap((row) => Object.values(row).map(String)),
    );
  });

  it("keeps the original refusal and exact table when the model stops trying", async () => {
    const t = create();
    await runTurn(t, t.owner, "bars");
    const model = scriptedModel(() => ({
      name: "chart",
      input: { datasetId: t.dataset!.id, spec: {} },
    }));
    const decide = model.doGenerate;
    let calls = 0;
    model.doGenerate = async (params) => {
      const step = await decide(params);
      return calls++
        ? { ...step, content: [], finishReason: { unified: "stop", raw: undefined } }
        : step;
    };
    const stalled = await runTurn(t, t.owner, "donut", model);
    expect(stalled.refusals).toHaveLength(1);
    expect(stalled.fallback).toEqual(t.dataset);
    expect(stalled.trace).toHaveLength(2);
  });

  it("stops after one failed repair and supplies an authorized table separately from the error", async () => {
    const t = create();
    const turn = await runTurn(t, t.owner, "repeat");
    expect(turn.trace.map((r) => r.tool)).toEqual(["query", "chart", "chart"]);
    expect(turn.refusals).toHaveLength(2);
    expect(turn.result).toMatchObject({ status: "error", error: { code: "CHART_INVALID" } });
    expect(turn.result).not.toHaveProperty("dataset");
    expect(turn.fallback).toEqual(t.dataset);
    expect(turn.fallback?.rows).toHaveLength(3);
    const wrongId = scriptedModel(() => ({ name: "chart", input: { datasetId: "someone-else" } }));
    const refused = await runTurn(t, t.owner, "bars", wrongId);
    expect(refused.fallback).toBeUndefined();
    expect(refused.trace).toHaveLength(1);
  });

  it("records each step with its chart type, the validator's words, and the request it belongs to", async () => {
    const donut = await runTurn(create(), "Alice", "donut");
    // The refusal points at request 3, where the model read it before it repaired the chart.
    expect(outline(donut.steps)).toEqual([
      ["query", undefined, 0],
      ["proposed", "donut", 1],
      ["refused", "donut", 2],
      ["repaired", "bar", 2],
    ]);
    const refused = donut.steps[2]!;
    expect(refused.issueCode).toBe("donut-not-additive");
    expect(refused.issueText).toBe(donut.refusals[0]);
    expect(JSON.stringify(donut.trace[refused.requestIndex])).toContain("donut-not-additive");
    expect(JSON.stringify(donut.trace[1])).not.toContain("donut-not-additive");
    expect(new Set(donut.steps.map((s) => s.id)).size).toBe(4);
    for (const step of donut.steps) expect(step.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("runs bars and two refusals in a new thread, with no earlier turn", async () => {
    const bars = await runTurn(create(), "Alice", "bars");
    expect(outline(bars.steps)).toEqual([
      ["query", undefined, 0],
      ["proposed", "bar", 1],
      ["accepted", "bar", 1],
    ]);
    const repeat = await runTurn(create(), "Alice", "repeat");
    // Nothing follows the second refusal, so it stays with the request that proposed the chart.
    expect(outline(repeat.steps)).toEqual([
      ["query", undefined, 0],
      ["proposed", "donut", 1],
      ["refused", "donut", 2],
      ["proposed", "donut", 2],
      ["refused", "donut", 2],
      ["fallback", undefined, 2],
    ]);
  });

  it("checks every request of a turn, the query included, against the final dataset", async () => {
    const t = create();
    for (const intent of ["donut", "bars", "repeat"] as const) {
      const { privacy, trace } = await runTurn(t, t.owner, intent);
      expect(privacy).toMatchObject({
        checked: true,
        cellsFound: 0,
        checkedRequests: trace.length,
        totalRequests: trace.length,
      });
      expect(privacy.requests).toEqual(
        trace.map(({ tool }, requestIndex) => ({
          requestIndex,
          tool,
          checked: true,
          cellsFound: 0,
        })),
      );
    }
  });

  it("counts a row value planted in any request, and claims nothing without a dataset", async () => {
    const t = create();
    const { trace } = await runTurn(t, t.owner, "donut");
    for (const [i, request] of trace.entries()) {
      const planted = [...trace];
      planted[i] = { ...request, prompt: [request.prompt, "Kestrel Studio"] };
      const check = checkRequests(planted, t.dataset);
      expect(check).toMatchObject({ checked: true, cellsFound: 1 });
      expect(check.requests.map((r) => r.cellsFound)).toEqual(trace.map((_, j) => +(i === j)));
    }
    expect(checkRequests(trace)).toMatchObject({ checked: false, checkedRequests: 0 });
    expect(checkRequests([], t.dataset).checked).toBe(false);
  });

  it("stops the turn when earlier history holds a row value", async () => {
    const t = create();
    t.messages.push(question("Compare Kestrel Studio with the others"));
    await expect(runTurn(t, t.owner, "donut")).rejects.toThrow(RowExposure);
  });

  it("takes a free question only with a live model", async () => {
    const t = create();
    await expect(runTurn(t, t.owner, { question: "Which one?" })).rejects.toThrow("live model");
    expect(t.messages).toEqual([]);
    await runTurn(t, t.owner, "bars");
    const model = scriptedModel(() => ({ name: "chart", input: { datasetId: "someone-else" } }));
    const turn = await runTurn(t, t.owner, { question: "Average by account?" }, model);
    expect(turn.question).toBe("Average by account?");
    expect(turn.steps.map((s) => [s.kind, s.issueCode])).toEqual([
      ["proposed", undefined],
      ["refused", "RESOURCE_NOT_FOUND"],
    ]);
  });
});
