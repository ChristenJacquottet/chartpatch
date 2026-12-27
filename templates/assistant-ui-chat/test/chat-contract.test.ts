import {
  buildChartToolResult,
  ChartToolResultSchema,
  type ConversationEvent,
  ConversationEventSchema,
  summarizeChartToolResult,
  TERMINAL_EVENT_TYPES,
} from "@chartpatch/agent";
import { createScriptedTransport } from "@chartpatch/assistant-ui";
import { applyChartEdit, parseDataset, validateChart, validateDataset } from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import {
  buildRefusedDonutResult,
  buildRevenueResult,
  buildScriptedTurns,
  PROMPTS,
  resolvePresentationEdit,
} from "../src/lib/scripted-turns";

async function collectEvents(
  transport: ReturnType<typeof createScriptedTransport>,
  text: string,
  requestId: string,
): Promise<ConversationEvent[]> {
  const controller = new AbortController();
  const events: ConversationEvent[] = [];
  for await (const event of transport.send({ text, requestId }, controller.signal)) {
    events.push(event);
  }
  return events;
}

describe("assistant-ui chat contract and zero-row summary boundary", () => {
  it("validates every scripted turn against ConversationEventSchema and Chartpatch core schemas", async () => {
    const transport = createScriptedTransport({ turns: buildScriptedTurns(), delayMs: 0 });

    for (const [index, prompt] of [PROMPTS.revenue, PROMPTS.west, PROMPTS.refusal].entries()) {
      const events = await collectEvents(transport, prompt, `req-${index + 1}`);
      expect(events.length).toBeGreaterThan(0);

      let prevSequence = -1;
      let terminalCount = 0;

      for (const event of events) {
        const parsed = ConversationEventSchema.safeParse(event);
        expect(parsed.success, `Event should satisfy ConversationEventSchema`).toBe(true);
        expect(event.sequence).toBeGreaterThan(prevSequence);
        prevSequence = event.sequence;

        if (TERMINAL_EVENT_TYPES.has(event.type)) {
          terminalCount += 1;
        }

        if (event.type === "chart-ready") {
          const resultCheck = ChartToolResultSchema.safeParse(event.result);
          expect(resultCheck.success).toBe(true);
          expect(validateDataset(event.result.dataset).ok).toBe(true);
          expect(validateChart(event.result.dataset, event.result.spec).ok).toBe(true);
        }
      }

      expect(terminalCount).toBe(1);
      expect(TERMINAL_EVENT_TYPES.has(events.at(-1)!.type)).toBe(true);
    }
  });

  it("handles presentation edits locally and routes scope changes to the server", () => {
    const revenue = buildRevenueResult();

    const barIntent = resolvePresentationEdit(PROMPTS.bars, revenue);
    expect(barIntent).not.toBeNull();
    const applied = applyChartEdit(revenue.dataset, revenue.spec, barIntent!.edit);
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.value.type).toBe("bar");
      expect(applied.value.datasetId).toBe(revenue.dataset.id);
    }

    // Scope filters ("Only the West region") must NOT be treated as local presentation edits.
    expect(resolvePresentationEdit(PROMPTS.west, revenue)).toBeNull();
  });

  it("refuses a donut of non-additive averages with CHART_INVALID and donut-not-additive", () => {
    const refused = buildRefusedDonutResult();
    expect(refused.status).toBe("error");
    if (refused.status === "error") {
      expect(refused.error.code).toBe("CHART_INVALID");
      expect(refused.error.issues?.map((issue) => issue.code)).toContain("donut-not-additive");
    }
  });

  it("strips every planted canary cell in summarizeChartToolResult", () => {
    const canaryDataset = parseDataset({
      schemaVersion: "1",
      id: "ds-canary-zero-row-check",
      fields: [
        { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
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
      rows: [
        { account: "CanaryAccount-9417", revenue: 87_654.32 },
        { account: "CanaryHolding-7321", revenue: 19_283.45 },
      ],
      grain: "aggregated",
      primaryKey: ["account"],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
      source: {
        provider: "fixture",
        resourceLabel: "Synthetic canary dataset",
        retrievedAt: "2026-10-31T12:00:00Z",
      },
      warnings: [],
    });

    const fullResult = buildChartToolResult(canaryDataset, {
      resultId: "canary-res-1",
      spec: {
        schemaVersion: "1",
        id: "canary-bar",
        datasetId: canaryDataset.id,
        title: "Revenue by account",
        type: "bar",
        category: "account",
        measures: ["revenue"],
        orientation: "vertical",
        stacking: "none",
      },
    });
    expect(fullResult.status).toBe("complete");

    const canaryCells = canaryDataset.rows.flatMap((row) => Object.values(row).map(String));

    // Positive control: the UI-side ChartToolResult carries the rows.
    const serializedFull = JSON.stringify(fullResult);
    for (const cell of canaryCells) {
      expect(serializedFull).toContain(cell);
    }

    // Zero-leak assertion: summarizeChartToolResult strips every single canary row cell.
    const modelSummary = summarizeChartToolResult(fullResult);
    const serializedSummary = JSON.stringify(modelSummary);
    const leaked = canaryCells.filter((cell) => serializedSummary.includes(cell));
    expect(leaked).toEqual([]);
    expect(modelSummary.dataset?.rowCount).toBe(2);
  });
});
