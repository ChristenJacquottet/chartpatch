import { readFileSync } from "node:fs";
import { validateDataset } from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import { createThoughtSpotAdapter } from "../src/server/adapter.js";
import {
  neutralizeSpreadsheetFormula,
  parseCsvDataset,
} from "../src/server/conversations/generated-answer.js";
import { ThoughtSpotError } from "../src/server/errors.js";
import type { FieldMap } from "../src/types.js";
import { alice, fakeFetch, fixturesDir, HOST, json, noSleep, tokenProvider } from "./helpers.js";

const csv = (name: string) => new Uint8Array(readFileSync(`${fixturesDir}csv/${name}`));
const opts = { datasetId: "gen-1", retrievedAt: "2026-11-04T12:00:00.000Z" };
const revenueMap: FieldMap = {
  grain: "aggregated",
  columns: [
    { column: "Region", id: "region", type: "string", role: "dimension" },
    {
      column: "Total Revenue",
      id: "revenue",
      type: "number",
      role: "measure",
      unit: "currency",
      currency: "USD",
    },
  ],
};

function rejects(fn: () => unknown): ThoughtSpotError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ThoughtSpotError);
    return error as ThoughtSpotError;
  }
  throw new Error("expected a throw");
}

describe("generated answer export request", () => {
  it("posts session_identifier, generation_number, and CSV to report/answer", async () => {
    const { fetch, calls } = fakeFetch(
      () =>
        new Response(csv("generated-answer-basic.csv"), {
          status: 200,
          headers: { "content-type": "application/octet-stream" },
        }),
    );
    const adapter = createThoughtSpotAdapter({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch,
    });
    const result = await adapter.resolveGeneratedAnswer(
      alice,
      {
        conversationId: "conv_1",
        sessionId: "431adcf9-1328-4d8c-81a1-0faa7fa37ba6",
        generationNumber: 2,
      },
      { fieldMap: revenueMap, datasetId: "gen-1" },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${HOST}/api/rest/2.0/report/answer`);
    expect(calls[0]!.headers.accept).toBe("application/octet-stream");
    expect(calls[0]!.body).toEqual({
      session_identifier: "431adcf9-1328-4d8c-81a1-0faa7fa37ba6",
      generation_number: 2,
      file_format: "CSV",
    });
    expect(result.dataset.rows).toEqual([
      { region: "East", revenue: 125000 },
      { region: "West", revenue: 98000 },
      { region: "Central, North", revenue: 112000 },
    ]);
    expect(result.preferTable).toBe(false);
  });

  it("is read-only, so a 429 is retried within budget", async () => {
    const { fetch, calls } = fakeFetch((_, i) =>
      i === 0 ? json({}, 429) : new Response(csv("generated-answer-basic.csv"), { status: 200 }),
    );
    const adapter = createThoughtSpotAdapter({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch,
      sleep: noSleep,
    });
    await adapter.fetchResource(alice, {
      kind: "generated-answer",
      conversationId: "c",
      sessionId: "s",
      generationNumber: 1,
    });
    expect(calls).toHaveLength(2);
  });

  it("rejects invalid answer references and filters before any request", async () => {
    const { fetch, calls } = fakeFetch(() => json({}));
    const adapter = createThoughtSpotAdapter({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch,
    });
    for (const generationNumber of [-1, 1.5, Number.NaN]) {
      await expect(
        adapter.fetchResource(alice, {
          kind: "generated-answer",
          conversationId: "c",
          sessionId: "s",
          generationNumber,
        }),
      ).rejects.toMatchObject({ code: "RESOURCE_NOT_FOUND" });
    }
    await expect(
      adapter.fetchResource(
        alice,
        { kind: "generated-answer", conversationId: "c", sessionId: "s", generationNumber: 1 },
        { filters: [{ fieldId: "x", op: "in", values: ["a"] }] },
      ),
    ).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" });
    expect(calls).toHaveLength(0);
  });

  it("enforces the byte limit before materializing the export", async () => {
    const { fetch } = fakeFetch(() => new Response("a,b\n".repeat(10_000), { status: 200 }));
    const adapter = createThoughtSpotAdapter({
      host: HOST,
      getToken: tokenProvider().getToken,
      fetch,
      maxResponseBytes: 1024,
    });
    await expect(
      adapter.fetchResource(alice, {
        kind: "generated-answer",
        conversationId: "c",
        sessionId: "s",
        generationNumber: 1,
      }),
    ).rejects.toMatchObject({ code: "RESULT_TOO_LARGE" });
  });
});

describe("CSV parsing", () => {
  it("strips the BOM, handles CRLF and quoted commas, and applies the field map", () => {
    const { dataset, preferTable } = parseCsvDataset(csv("generated-answer-basic.csv"), {
      ...opts,
      fieldMap: revenueMap,
    });
    expect(dataset.fields.map((f) => [f.id, f.label, f.type, f.role])).toEqual([
      ["region", "Region", "string", "dimension"],
      ["revenue", "Total Revenue", "number", "measure"],
    ]);
    expect(dataset.rows[2]).toEqual({ region: "Central, North", revenue: 112000 });
    expect(dataset.completeness).toEqual({ status: "unknown", returnedRows: 3 });
    expect(dataset.source.provider).toBe("thoughtspot");
    expect(preferTable).toBe(false);
    expect(validateDataset(dataset).ok).toBe(true);
  });

  it("keeps quoted quotes and embedded newlines as data, and formula-like text unchanged", () => {
    const { dataset } = parseCsvDataset(csv("generated-answer-quoted.csv"), opts);
    expect(dataset.rows).toEqual([
      { c0: "East", c1: 'He said "hi"\nthen left', c2: "125000" },
      { c0: "West", c1: "=SUM(A1:A2)", c2: "98000" },
    ]);
    expect(dataset.fields.every((f) => f.type === "string")).toBe(true);
  });

  it("without a field map every column stays a string and a table is preferred", () => {
    const { dataset, preferTable } = parseCsvDataset(csv("generated-answer-basic.csv"), opts);
    expect(dataset.fields.map((f) => [f.type, f.role])).toEqual([
      ["string", "unknown"],
      ["string", "unknown"],
    ]);
    expect(preferTable).toBe(true);
  });

  it("gives duplicate and empty headers stable ids and keeps their labels", () => {
    const { dataset } = parseCsvDataset(csv("generated-answer-duplicate-headers.csv"), opts);
    expect(dataset.fields.map((f) => [f.id, f.label])).toEqual([
      ["c0", "Region"],
      ["c1", "Region"],
      ["c2", "Column 3"],
      ["c3", "Total Revenue"],
    ]);
  });

  it("keeps locale-formatted numbers as strings with a warning and prefers a table", () => {
    const { dataset, preferTable } = parseCsvDataset(csv("generated-answer-locale.csv"), {
      ...opts,
      fieldMap: revenueMap,
    });
    const revenue = dataset.fields.find((f) => f.id === "revenue")!;
    expect(revenue).toMatchObject({ type: "string", role: "unknown" });
    expect(revenue.unit).toBeUndefined();
    expect(dataset.rows.map((r) => r.revenue)).toEqual(["1.234,56", "98.000,00"]);
    expect(dataset.warnings).toContainEqual(
      expect.objectContaining({ code: "unparsed-values", fieldId: "revenue" }),
    );
    expect(preferTable).toBe(true);
  });

  it("reads empty typed cells as null", () => {
    const bytes = new TextEncoder().encode("Region,Total Revenue\nEast,\nWest,5\n");
    const { dataset } = parseCsvDataset(bytes, { ...opts, fieldMap: revenueMap });
    expect(dataset.rows.map((r) => r.revenue)).toEqual([null, 5]);
    expect(dataset.fields[1]!.nullable).toBe(true);
  });

  it("rejects malformed rows and unterminated quotes", () => {
    expect(
      rejects(() => parseCsvDataset(csv("generated-answer-malformed.csv"), opts)).diagnostics
        .reason,
    ).toBe("row-width-mismatch");
    const unterminated = new TextEncoder().encode('A,B\n"x,1\n');
    expect(rejects(() => parseCsvDataset(unterminated, opts)).code).toBe(
      "UPSTREAM_SCHEMA_UNSUPPORTED",
    );
  });

  it("rejects empty exports, zip archives, and non-UTF-8 bytes", () => {
    expect(rejects(() => parseCsvDataset(new Uint8Array(0), opts)).diagnostics.reason).toBe(
      "empty-export",
    );
    expect(
      rejects(() => parseCsvDataset(Uint8Array.of(0x50, 0x4b, 0x03, 0x04, 0, 0), opts)).diagnostics
        .reason,
    ).toBe("zip-archive");
    expect(
      rejects(() => parseCsvDataset(Uint8Array.of(0x41, 0xff, 0x0a), opts)).diagnostics.reason,
    ).toBe("not-utf8");
  });

  it("stops at the row limit and marks the result partial", () => {
    const lines = ["Region,Total Revenue", ...Array.from({ length: 30 }, (_, i) => `R${i},${i}`)];
    const bytes = new TextEncoder().encode(`${lines.join("\r\n")}\r\n`);
    const { dataset } = parseCsvDataset(bytes, { ...opts, fieldMap: revenueMap, rowLimit: 10 });
    expect(dataset.rows).toHaveLength(10);
    expect(dataset.completeness).toEqual({ status: "partial", returnedRows: 10, reason: "limit" });
    expect(dataset.warnings.map((w) => w.code)).toContain("row-limit");
    const exact = parseCsvDataset(bytes, { ...opts, rowLimit: 30 });
    expect(exact.dataset.completeness.status).toBe("unknown");
  });

  it("rejects exports wider than the field limit", () => {
    const header = Array.from({ length: 101 }, (_, i) => `c${i}`).join(",");
    expect(rejects(() => parseCsvDataset(new TextEncoder().encode(`${header}\n`), opts)).code).toBe(
      "RESULT_TOO_LARGE",
    );
  });
});

describe("neutralizeSpreadsheetFormula", () => {
  it.each([
    ["=SUM(A1)", "'=SUM(A1)"],
    ["+1", "'+1"],
    ["-1", "'-1"],
    ["@cmd", "'@cmd"],
    ["\tx", "'\tx"],
    ["\rx", "'\rx"],
    ["East", "East"],
    ["", ""],
    ["1-2", "1-2"],
  ])("%j → %j", (input, output) => {
    expect(neutralizeSpreadsheetFormula(input)).toBe(output);
  });
});
