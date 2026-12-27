import { convertToModelMessages } from "ai";
import { describe, expect, it } from "vitest";
import { redactProviderError, scriptedModel } from "../src/lib/providers";
import { leakedCells, lookup, runTurn, starterTools, type Thread } from "../src/lib/starter";

const createThread = (): Thread => ({ owner: "alice@example.com", messages: [] });

describe("Next.js AI SDK starter — replay-leak and contract suite", () => {
  it("refuses a donut of averages and repairs to vertical bars without leaking rows", async () => {
    const thread = createThread();
    const turn = await runTurn(thread, thread.owner, "donut");

    expect(turn.trace.map((step) => step.tool)).toEqual(["query", "chart", "chart"]);

    const dataset = thread.dataset!;
    const queryPart = thread.messages[1]?.parts[0];
    expect(queryPart).toMatchObject({ type: "tool-query", state: "output-available" });
    if (queryPart?.type !== "tool-query" || queryPart.state !== "output-available") {
      throw new Error("Expected query tool result part.");
    }
    expect(queryPart.output).toEqual({
      datasetId: dataset.id,
      fields: dataset.fields,
      completeness: dataset.completeness,
    });

    expect(turn.refusals).toHaveLength(1);
    expect(JSON.stringify(turn.trace[2])).toContain("donut-not-additive");
    expect(turn.result).toMatchObject({ status: "complete", dataset, spec: { type: "bar" } });
    expect(turn.summary).toContain("$254.06");
    expect(leakedCells(dataset, turn.narrative)).toEqual([]);
  });

  it("denies a different user the query, thread turn, direct lookup, and chart tool", async () => {
    const thread = createThread();
    await runTurn(thread, thread.owner, "donut");
    const datasetId = thread.dataset!.id;

    const bobTools = starterTools(thread, "bob@example.com");
    const toolContext = { toolCallId: "call-bob", messages: [], context: {} };

    await expect(
      bobTools.query.execute!({ report: "order-averages" }, toolContext),
    ).rejects.toThrow("Access denied");
    await expect(runTurn(thread, "bob@example.com", "bars")).rejects.toThrow("Access denied");
    expect(lookup(thread, "bob@example.com", datasetId)).toBeUndefined();

    const denied = await bobTools.chart.execute!({ datasetId }, toolContext);
    expect(denied).toMatchObject({ status: "error", error: { code: "RESOURCE_NOT_FOUND" } });
    expect(denied).not.toHaveProperty("dataset");
  });

  it("sends zero canary row cells across repair, serialized reload, retry, and follow-up", async () => {
    const thread = createThread();
    const first = await runTurn(thread, thread.owner, "donut");

    // Simulate persisting UIMessage history to a session store and reloading it.
    const reloaded: Thread = JSON.parse(JSON.stringify(thread));
    const repeated = await runTurn(reloaded, reloaded.owner, "repeat");
    const followUp = await runTurn(reloaded, reloaded.owner, "bars");

    expect(followUp.trace.map((step) => step.tool)).toEqual(["chart"]);
    expect(JSON.stringify(followUp.trace)).toContain(thread.dataset!.id);

    for (const turn of [first, repeated, followUp]) {
      expect(leakedCells(thread.dataset!, turn.trace)).toEqual([]);
      expect(JSON.stringify(turn.trace)).not.toContain("Highest account average");
    }
  });

  it("positive control: omitting { tools } exposes every planted cell during history replay", async () => {
    const thread = createThread();
    await runTurn(thread, thread.owner, "donut");

    const unguarded = await convertToModelMessages(thread.messages);
    const expectedCells = thread.dataset!.rows.flatMap((row) => Object.values(row).map(String));

    expect(leakedCells(thread.dataset!, unguarded)).toEqual(expectedCells);
  });

  it("stops after 1 repair and returns an authorized exact-value fallback separately from CHART_INVALID", async () => {
    const thread = createThread();
    const turn = await runTurn(thread, thread.owner, "repeat");

    expect(turn.trace.map((step) => step.tool)).toEqual(["query", "chart", "chart"]);
    expect(turn.refusals).toHaveLength(2);
    expect(turn.result).toMatchObject({ status: "error", error: { code: "CHART_INVALID" } });
    expect(turn.result).not.toHaveProperty("dataset");
    expect(turn.fallback).toEqual(thread.dataset);
    expect(turn.fallback?.rows).toHaveLength(3);

    // Non-CHART_INVALID denials never trigger retries or expose a fallback dataset.
    const wrongDatasetModel = scriptedModel(() => ({
      name: "chart",
      input: { datasetId: "unauthorized-id" },
    }));
    const refused = await runTurn(thread, thread.owner, "bars", wrongDatasetModel);
    expect(refused.fallback).toBeUndefined();
    expect(refused.trace).toHaveLength(1);
    expect(refused.result).toMatchObject({
      status: "error",
      error: { code: "RESOURCE_NOT_FOUND" },
    });
  });

  it("redacts credentials from provider error messages", () => {
    const synthetic = new Error(
      "Upstream failed with Bearer synthetic-token-12345678 and sk-synthetic123456",
    );
    const redacted = redactProviderError(synthetic);
    expect(redacted).not.toContain("synthetic-token-12345678");
    expect(redacted).not.toContain("sk-synthetic123456");
    expect(redacted).toContain("[REDACTED]");
  });
});
