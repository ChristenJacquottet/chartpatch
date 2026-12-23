import { describe, expect, it } from "vitest";
import {
  buildChartToolResult,
  ChartEditSchema,
  ChartToolInputSchema,
  ChartToolResultSchema,
  ConversationEventSchema,
} from "../src/index.js";
import { loadDataset } from "./helpers.js";

const dataset = loadDataset("retail-monthly-revenue");
const complete = buildChartToolResult(dataset, { resultId: "res-1" });
const mapping = buildChartToolResult(loadDataset("ambiguous-export"), { resultId: "res-2" });
const spec = complete.status === "complete" ? complete.spec : undefined;
const error = { code: "CHART_INVALID", message: "Bad spec.", retryable: false };

describe("ChartToolResultSchema", () => {
  it("accepts each valid state", () => {
    expect(complete.status).toBe("complete");
    expect(mapping.status).toBe("needs-mapping");
    for (const r of [
      complete,
      mapping,
      { schemaVersion: "1", resultId: "e", status: "error", error },
    ]) {
      expect(ChartToolResultSchema.safeParse(r).success).toBe(true);
    }
  });

  it("rejects impossible mixed states", () => {
    const head = { schemaVersion: "1", resultId: "x" };
    const cases = [
      { ...head, status: "complete", dataset }, // no spec
      { ...head, status: "complete", spec }, // no dataset
      { ...head, status: "needs-mapping", dataset }, // no suggestions
      { ...head, status: "needs-mapping", dataset, suggestions: [] }, // empty suggestions
      { ...head, status: "error", error, dataset }, // error with dataset
      { ...head, status: "error", error, spec }, // error with spec
      { ...head, status: "error" }, // no error
      { ...head, status: "complete", dataset, spec, error }, // complete with error
      { ...complete, schemaVersion: "2" },
      { ...head, status: "error", error: { ...error, code: "MADE_UP" } },
    ];
    for (const c of cases) expect(ChartToolResultSchema.safeParse(c).success).toBe(false);
  });
});

describe("ChartToolInputSchema", () => {
  it("accepts an id with optional spec and preferred type", () => {
    expect(ChartToolInputSchema.safeParse({ datasetId: "d" }).success).toBe(true);
    expect(
      ChartToolInputSchema.safeParse({ datasetId: dataset.id, spec, preferredType: "auto" })
        .success,
    ).toBe(true);
    expect(ChartToolInputSchema.safeParse({ datasetId: "d", preferredType: "bar" }).success).toBe(
      true,
    );
  });

  it("is strict and never accepts rows", () => {
    expect(ChartToolInputSchema.safeParse({ datasetId: "d", rows: [] }).success).toBe(false);
    expect(ChartToolInputSchema.safeParse({ datasetId: "d", preferredType: "pie" }).success).toBe(
      false,
    );
    expect(ChartToolInputSchema.safeParse({}).success).toBe(false);
  });
});

describe("ConversationEventSchema", () => {
  const head = { schemaVersion: "1", requestId: "req-1", messageId: "msg-1", sequence: 0 };
  it("accepts every event type", () => {
    const events = [
      { ...head, type: "status", status: "querying" },
      { ...head, type: "text-delta", text: "Revenue rose." },
      { ...head, type: "chart-ready", result: complete },
      { ...head, type: "mapping-required", result: mapping },
      { ...head, type: "error", code: "UPSTREAM_TIMEOUT", message: "Timed out.", retryable: true },
      { ...head, type: "cancelled", reason: "user" },
      { ...head, type: "cancelled" },
      { ...head, type: "complete" },
    ];
    for (const e of events) expect(ConversationEventSchema.safeParse(e).success).toBe(true);
  });

  it("rejects mismatched payloads and bad sequence numbers", () => {
    const bad = [
      { ...head, type: "chart-ready", result: mapping },
      { ...head, type: "mapping-required", result: complete },
      { ...head, type: "status", status: "thinking" },
      { ...head, sequence: -1, type: "complete" },
      { ...head, sequence: 1.5, type: "complete" },
      { ...head, type: "complete", extra: true },
      { ...head, type: "tool-call" },
      { ...head, type: "error", code: "UPSTREAM_TIMEOUT", message: "x" },
    ];
    for (const e of bad) expect(ConversationEventSchema.safeParse(e).success).toBe(false);
  });
});

describe("ChartEditSchema re-export", () => {
  it("is core's edit schema", () => {
    expect(ChartEditSchema.safeParse({ op: "setTitle", value: "Revenue" }).success).toBe(true);
    expect(ChartEditSchema.safeParse({ op: "eval", value: "x" }).success).toBe(false);
  });
});
