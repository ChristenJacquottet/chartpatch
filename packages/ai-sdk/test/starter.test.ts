import { convertToModelMessages } from "ai";
import { describe, expect, it } from "vitest";
import { leakedCells, scriptedModel } from "../examples/model.ts";
import { lookup, runTurn, starterTools, type Thread } from "../examples/starter.ts";

const create = (): Thread => ({ owner: "Alice", messages: [] });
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
});
