import { validateDataset } from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import { createThoughtSpotAdapter } from "../src/server/adapter.js";
import { ThoughtSpotError } from "../src/server/errors.js";
import type { FieldMap } from "../src/types.js";
import { alice, fakeFetch, fixture, HOST, json, type Responder, tokenProvider } from "./helpers.js";

const NOW = Date.parse("2026-11-04T12:00:00Z");

function adapter(responder: Responder, extra: Record<string, unknown> = {}) {
  const { fetch, calls } = fakeFetch(responder);
  const a = createThoughtSpotAdapter({
    host: HOST,
    getToken: tokenProvider().getToken,
    fetch,
    now: () => NOW,
    ...extra,
  });
  return { adapter: a, calls };
}

async function rejection(promise: Promise<unknown>): Promise<ThoughtSpotError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ThoughtSpotError);
    return error as ThoughtSpotError;
  }
  throw new Error("expected a rejection");
}

const revenueMap: FieldMap = {
  label: "Revenue by region",
  grain: "aggregated",
  columns: [
    { column: "Region", id: "region", label: "Region", type: "string", role: "dimension" },
    {
      column: "Total Revenue",
      id: "revenue",
      label: "Revenue",
      type: "number",
      role: "measure",
      unit: "currency",
      currency: "USD",
      aggregation: "sum",
    },
  ],
};

/** Upstream that serves `total` synthetic rows with honest offset paging. */
function pagedUpstream(total: number, opts: { available?: number | null } = {}): Responder {
  return (call) => {
    const body = call.body as { record_offset: number; record_size: number };
    const rows: [string, number][] = [];
    for (
      let i = body.record_offset;
      i < Math.min(total, body.record_offset + body.record_size);
      i++
    ) {
      rows.push([`R${i}`, i]);
    }
    return json({
      contents: [
        {
          column_names: ["Region", "Total Revenue"],
          data_rows: rows,
          returned_data_row_count: rows.length,
          ...(opts.available === null ? {} : { available_data_row_count: opts.available ?? total }),
          sampling_ratio: 1,
        },
      ],
    });
  };
}

describe("resource paths", () => {
  it("saved Answer uses answer/data with explicit paging", async () => {
    const { adapter: a, calls } = adapter(() =>
      json(fixture("data/answer-revenue-by-region.json")),
    );
    const { dataset } = await a.fetchResource(
      alice,
      { kind: "saved-answer", answerId: "answer-guid" },
      { fieldMap: revenueMap, datasetId: "revenue-by-region", resourceRef: "revenue-by-region" },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${HOST}/api/rest/2.0/metadata/answer/data`);
    expect(calls[0]!.body).toEqual({
      metadata_identifier: "answer-guid",
      data_format: "COMPACT",
      record_offset: 0,
      record_size: 1000,
    });
    expect(dataset).toEqual({
      schemaVersion: "1",
      id: "revenue-by-region",
      fields: [
        {
          id: "region",
          label: "Region",
          type: "string",
          role: "dimension",
          nullable: false,
          originalColumnId: "Region",
        },
        {
          id: "revenue",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
          originalColumnId: "Total Revenue",
        },
      ],
      rows: [
        { region: "East", revenue: 125000 },
        { region: "West", revenue: 98000 },
        { region: "Central", revenue: 112000 },
      ],
      grain: "aggregated",
      completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
      source: {
        provider: "thoughtspot",
        resourceLabel: "Revenue by region",
        resourceRef: "revenue-by-region",
        retrievedAt: "2026-11-04T12:00:00.000Z",
      },
      warnings: [],
    });
    expect(validateDataset(dataset).ok).toBe(true);
  });

  it("Liveboard selects exactly the requested visualization and never merges", async () => {
    const { adapter: a, calls } = adapter(() =>
      json(fixture("data/liveboard-two-visualizations.json")),
    );
    const { dataset } = await a.fetchResource(alice, {
      kind: "liveboard-viz",
      liveboardId: "lb-guid",
      visualizationId: "00000000-0000-4000-8000-000000000012",
    });
    expect(calls[0]!.url).toBe(`${HOST}/api/rest/2.0/metadata/liveboard/data`);
    expect(calls[0]!.body).toMatchObject({
      metadata_identifier: "lb-guid",
      visualization_identifiers: ["00000000-0000-4000-8000-000000000012"],
      record_size: 1000,
    });
    expect(dataset.rows).toEqual([
      { c0: "Online", c1: 310 },
      { c0: "Retail", c1: 205 },
    ]);
    expect(dataset.fields.map((f) => [f.label, f.type, f.role])).toEqual([
      ["Channel", "string", "unknown"],
      ["Orders", "number", "unknown"],
    ]);
  });

  it("a missing visualization is RESOURCE_NOT_FOUND", async () => {
    const { adapter: a } = adapter(() => json(fixture("data/liveboard-two-visualizations.json")));
    const error = await rejection(
      a.fetchResource(alice, { kind: "liveboard-viz", liveboardId: "lb", visualizationId: "nope" }),
    );
    expect(error.code).toBe("RESOURCE_NOT_FOUND");
  });

  it("generated answers never use the saved-Answer or Liveboard routes", async () => {
    const { adapter: a, calls } = adapter(() => json({}));
    await a
      .fetchResource(alice, {
        kind: "generated-answer",
        conversationId: "conv",
        sessionId: "s",
        generationNumber: 1,
      })
      .catch(() => {});
    expect(calls.every((c) => !c.url.includes("/metadata/"))).toBe(true);
  });

  it("an unknown resource kind is rejected before any request", async () => {
    const { adapter: a, calls } = adapter(() => json({}));
    await rejection(a.fetchResource(alice, { kind: "search" } as never));
    expect(calls).toHaveLength(0);
  });
});

describe("normalization", () => {
  it("unknown response shapes fail clearly", async () => {
    const { adapter: a } = adapter(() => json(fixture("data/answer-unknown-shape.json")));
    const error = await rejection(a.fetchResource(alice, { kind: "saved-answer", answerId: "a" }));
    expect(error.code).toBe("UPSTREAM_SCHEMA_UNSUPPORTED");
    expect(error.diagnostics).toEqual({ endpoint: "answer-data", reason: "shape-mismatch" });
  });

  it("rows whose width differs from column_names are unsupported", async () => {
    const { adapter: a } = adapter(() =>
      json({ contents: [{ column_names: ["A", "B"], data_rows: [["x"]] }] }),
    );
    expect(
      (await rejection(a.fetchResource(alice, { kind: "saved-answer", answerId: "a" }))).code,
    ).toBe("UPSTREAM_SCHEMA_UNSUPPORTED");
  });

  it("multiple content blocks for one Answer are not merged", async () => {
    const content = fixture("data/answer-revenue-by-region.json") as { contents: unknown[] };
    const { adapter: a } = adapter(() =>
      json({ contents: [content.contents[0], content.contents[0]] }),
    );
    const error = await rejection(a.fetchResource(alice, { kind: "saved-answer", answerId: "a" }));
    expect(error.diagnostics.reason).toBe("content-count");
  });

  it("ignores unknown extra keys", async () => {
    const base = fixture("data/answer-revenue-by-region.json") as {
      contents: Record<string, unknown>[];
    };
    const { adapter: a } = adapter(() =>
      json({ extra: true, contents: [{ ...base.contents[0], new_field: { x: 1 } }] }),
    );
    const { dataset } = await a.fetchResource(alice, { kind: "saved-answer", answerId: "a" });
    expect(dataset.rows).toHaveLength(3);
  });

  it("normalizes epoch-second dates to calendar dates with a timezone warning", async () => {
    const { adapter: a } = adapter(() => json(fixture("data/answer-monthly-epoch-dates.json")));
    const { dataset } = await a.fetchResource(
      alice,
      { kind: "saved-answer", answerId: "a" },
      {
        fieldMap: {
          columns: [
            {
              column: "Month(Order Date)",
              id: "month",
              type: "date",
              role: "dimension",
              timeGrain: "month",
            },
            { column: "Total Revenue", id: "revenue", type: "number", role: "measure" },
          ],
        },
      },
    );
    expect(dataset.rows).toEqual([
      { month: "2025-11-01", revenue: 41000 },
      { month: "2025-12-01", revenue: 43500 },
      { month: "2026-01-01", revenue: null },
    ]);
    expect(dataset.fields[1]!.nullable).toBe(true);
    expect(dataset.warnings.map((w) => w.code)).toContain("date-timezone-assumed");
  });

  it("applies the field's timezone to epoch dates", async () => {
    const { adapter: a } = adapter(() => json(fixture("data/answer-monthly-epoch-dates.json")));
    const { dataset } = await a.fetchResource(
      alice,
      { kind: "saved-answer", answerId: "a" },
      {
        fieldMap: {
          columns: [
            {
              column: "Month(Order Date)",
              id: "month",
              type: "date",
              role: "dimension",
              timeZone: "America/Los_Angeles",
            },
          ],
        },
      },
    );
    expect(dataset.rows[0]!.month).toBe("2025-10-31");
    expect(dataset.warnings.map((w) => w.code)).not.toContain("date-timezone-assumed");
  });

  it("normalizes Custom Calendar {v:{s,e}} cells, mapped or not", async () => {
    const { adapter: a } = adapter(() => json(fixture("data/answer-monthly-calendar-dates.json")));
    const mapped = await a.fetchResource(
      alice,
      { kind: "saved-answer", answerId: "a" },
      {
        fieldMap: {
          columns: [
            {
              column: "Fiscal Month(Order Date)",
              id: "month",
              type: "datetime",
              role: "dimension",
            },
          ],
        },
      },
    );
    expect(mapped.dataset.rows[0]!.month).toBe("2025-11-01T00:00:00.000Z");
    const unmapped = await a.fetchResource(alice, { kind: "saved-answer", answerId: "a" });
    expect(unmapped.dataset.fields[0]!.type).toBe("date");
    expect(unmapped.dataset.rows.map((r) => r.c0)).toEqual(["2025-11-01", "2025-12-01"]);
  });

  it("gives duplicate and empty column names stable, distinct ids and keeps labels", async () => {
    const { adapter: a } = adapter(() => json(fixture("data/answer-duplicate-columns.json")));
    const { dataset } = await a.fetchResource(
      alice,
      { kind: "saved-answer", answerId: "a" },
      {
        fieldMap: {
          columns: [
            { column: "Region", id: "region", type: "string", role: "dimension" },
            { column: "Total Revenue", id: "c0", type: "number", role: "measure" },
          ],
        },
      },
    );
    expect(dataset.fields.map((f) => [f.id, f.label])).toEqual([
      ["c0_2", "Region"],
      ["c1", "Region"],
      ["c2", "Column 3"],
      ["c0", "Total Revenue"],
    ]);
    expect(dataset.warnings.map((w) => w.code)).toContain("ambiguous-column-mapping");
  });

  it("keeps unmapped numeric-looking strings as strings", async () => {
    const { adapter: a } = adapter(() =>
      json({
        contents: [
          {
            column_names: ["Postal code", "Mixed"],
            data_rows: [
              ["02139", 1],
              ["94105", "two"],
            ],
          },
        ],
      }),
    );
    const { dataset } = await a.fetchResource(alice, { kind: "saved-answer", answerId: "a" });
    expect(dataset.fields.map((f) => f.type)).toEqual(["string", "string"]);
    expect(dataset.rows[0]).toEqual({ c0: "02139", c1: "1" });
    expect(dataset.warnings.map((w) => w.code)).toContain("mixed-column-types");
  });

  it("a mapped type mismatch fails as DATA_INVALID without echoing values", async () => {
    const { adapter: a } = adapter(() =>
      json({ contents: [{ column_names: ["Revenue"], data_rows: [["1.234,56 SECRETROW"]] }] }),
    );
    const error = await rejection(
      a.fetchResource(
        alice,
        { kind: "saved-answer", answerId: "a" },
        {
          fieldMap: {
            columns: [{ column: "Revenue", id: "revenue", type: "number", role: "measure" }],
          },
        },
      ),
    );
    expect(error.code).toBe("DATA_INVALID");
    expect(JSON.stringify(error)).not.toContain("SECRETROW");
    expect(error.message).not.toContain("SECRETROW");
  });

  it("rejects an invalid field map as configuration", async () => {
    const { adapter: a, calls } = adapter(() => json({}));
    const error = await rejection(
      a.fetchResource(
        alice,
        { kind: "saved-answer", answerId: "a" },
        {
          fieldMap: {
            columns: [{ column: "x", id: "has space", type: "string", role: "dimension" }],
          },
        },
      ),
    );
    expect(error.code).toBe("CONFIG_MISSING");
    expect(calls).toHaveLength(0);
  });

  it("an empty result is complete with zero rows", async () => {
    const { adapter: a } = adapter(() => json(fixture("data/answer-empty.json")));
    const { dataset } = await a.fetchResource(alice, { kind: "saved-answer", answerId: "a" });
    expect(dataset.rows).toEqual([]);
    expect(dataset.completeness).toEqual({ status: "complete", returnedRows: 0, totalRows: 0 });
  });

  it("sampling_ratio < 1 marks the result partial with reason sampling", async () => {
    const { adapter: a } = adapter(() => json(fixture("data/answer-sampled.json")));
    const { dataset } = await a.fetchResource(alice, { kind: "saved-answer", answerId: "a" });
    expect(dataset.completeness).toEqual({
      status: "partial",
      returnedRows: 2,
      totalRows: 40,
      reason: "sampling",
    });
  });

  it("rejects results wider than the field limit", async () => {
    const names = Array.from({ length: 101 }, (_, i) => `col${i}`);
    const { adapter: a } = adapter(() =>
      json({ contents: [{ column_names: names, data_rows: [names] }] }),
    );
    expect(
      (await rejection(a.fetchResource(alice, { kind: "saved-answer", answerId: "a" }))).code,
    ).toBe("RESULT_TOO_LARGE");
  });
});

describe("pagination", () => {
  it("loops pages with explicit offsets until the reported total", async () => {
    const { adapter: a, calls } = adapter(pagedUpstream(25));
    const { dataset } = await a.fetchResource(
      alice,
      { kind: "saved-answer", answerId: "a" },
      { pageSize: 10 },
    );
    expect(calls.map((c) => (c.body as { record_offset: number }).record_offset)).toEqual([
      0, 10, 20,
    ]);
    expect(calls.every((c) => (c.body as { record_size: number }).record_size === 10)).toBe(true);
    expect(dataset.rows).toHaveLength(25);
    expect(dataset.completeness).toEqual({ status: "complete", returnedRows: 25, totalRows: 25 });
  });

  it("never sends record_size -1 and caps the page at the row limit", async () => {
    const { adapter: a, calls } = adapter(pagedUpstream(3));
    await a.fetchResource(
      alice,
      { kind: "saved-answer", answerId: "a" },
      { pageSize: -1, rowLimit: 999_999 },
    );
    const size = (calls[0]!.body as { record_size: number }).record_size;
    expect(size).toBe(1);
    const { adapter: b, calls: callsB } = adapter(pagedUpstream(3));
    await b.fetchResource(alice, { kind: "saved-answer", answerId: "a" }, { pageSize: 50_000 });
    expect((callsB[0]!.body as { record_size: number }).record_size).toBe(5000);
  });

  it("stops at the row limit and reports partial with the total", async () => {
    const { adapter: a, calls } = adapter(pagedUpstream(12_000));
    const { dataset } = await a.fetchResource(alice, { kind: "saved-answer", answerId: "a" });
    expect(dataset.rows).toHaveLength(5000);
    expect(calls).toHaveLength(5);
    expect(dataset.completeness).toEqual({
      status: "partial",
      returnedRows: 5000,
      totalRows: 12_000,
      reason: "limit",
    });
    expect(dataset.warnings.map((w) => w.code)).toContain("row-limit");
  });

  it("detects a repeated page, stops, and marks the result partial", async () => {
    const page = {
      contents: [
        {
          column_names: ["Region", "Total Revenue"],
          data_rows: [
            ["East", 1],
            ["West", 2],
          ],
          available_data_row_count: 10,
        },
      ],
    };
    const { adapter: a, calls } = adapter(() => json(page));
    const { dataset } = await a.fetchResource(
      alice,
      { kind: "saved-answer", answerId: "a" },
      { pageSize: 2 },
    );
    expect(calls).toHaveLength(2);
    expect(dataset.rows).toHaveLength(2);
    expect(dataset.completeness).toMatchObject({ status: "partial", reason: "pagination" });
    expect(dataset.warnings.map((w) => w.code)).toContain("repeated-page");
  });

  it("an offset that does not match the request stops paging as partial", async () => {
    const { adapter: a } = adapter((call) => {
      const offset = (call.body as { record_offset: number }).record_offset;
      return json({
        contents: [
          {
            column_names: ["A"],
            data_rows: [[`r${offset}`], [`s${offset}`]],
            record_offset: 0,
            available_data_row_count: 6,
          },
        ],
      });
    });
    const { dataset } = await a.fetchResource(
      alice,
      { kind: "saved-answer", answerId: "a" },
      { pageSize: 2 },
    );
    expect(dataset.rows).toHaveLength(2);
    expect(dataset.completeness).toMatchObject({ status: "partial", reason: "pagination" });
  });

  it("a short page without a reported total is unknown, not complete", async () => {
    const { adapter: a } = adapter(pagedUpstream(3, { available: null }));
    const { dataset } = await a.fetchResource(alice, { kind: "saved-answer", answerId: "a" });
    expect(dataset.completeness).toEqual({ status: "unknown", returnedRows: 3 });
  });

  it("columns that change between pages are unsupported", async () => {
    const { adapter: a } = adapter((_, i) =>
      json({
        contents: [
          {
            column_names: [i === 0 ? "A" : "B"],
            data_rows: [["x"], ["y"]],
            available_data_row_count: 4,
          },
        ],
      }),
    );
    expect(
      (
        await rejection(
          a.fetchResource(alice, { kind: "saved-answer", answerId: "a" }, { pageSize: 2 }),
        )
      ).diagnostics.reason,
    ).toBe("columns-changed-between-pages");
  });

  it("enforces one byte budget across all pages", async () => {
    const { adapter: a } = adapter(pagedUpstream(5000), { maxResponseBytes: 40_000 });
    const error = await rejection(
      a.fetchResource(alice, { kind: "saved-answer", answerId: "a" }, { pageSize: 1000 }),
    );
    expect(error.code).toBe("RESULT_TOO_LARGE");
  });

  it("cancellation stops paging", async () => {
    const controller = new AbortController();
    const { adapter: a, calls } = adapter((call, i) => {
      if (i === 1) controller.abort();
      return pagedUpstream(30)(call, i);
    });
    const error = await rejection(
      a.fetchResource(
        alice,
        { kind: "saved-answer", answerId: "a" },
        { pageSize: 10, signal: controller.signal },
      ),
    );
    expect(error.code).toBe("CANCELLED");
    expect(calls).toHaveLength(2);
  });
});

describe("filters", () => {
  const allowedFilters = [
    { fieldId: "region", column: "Region", ops: ["in" as const], valueType: "string" as const },
    {
      fieldId: "month",
      column: "Order Date",
      ops: ["between" as const],
      valueType: "date" as const,
    },
  ];

  it("compiles allowlisted filters to runtime_filter parameters only", async () => {
    const { adapter: a, calls } = adapter(() =>
      json(fixture("data/answer-revenue-by-region.json")),
    );
    await a.fetchResource(
      alice,
      { kind: "saved-answer", answerId: "a" },
      {
        allowedFilters,
        filters: [
          { fieldId: "region", op: "in", values: ["East", "West'] OR [x"] },
          { fieldId: "month", op: "between", values: ["2026-01-01", "2026-03-31"] },
        ],
      },
    );
    expect((calls[0]!.body as { runtime_filter: unknown }).runtime_filter).toEqual({
      col1: "Region",
      op1: "IN",
      val1: ["East", "West'] OR [x"],
      col2: "Order Date",
      op2: "BW_INC",
      val2: [1767225600, 1774915200],
    });
  });

  it.each([
    [{ fieldId: "secret", op: "in", values: ["x"] }],
    [{ fieldId: "region", op: "between", values: ["a", "b"] }],
    [{ fieldId: "region", op: "in", values: [] }],
    [{ fieldId: "region", op: "in", values: [1] }],
    [{ fieldId: "month", op: "between", values: ["2026-03-01", "2026-01-01"] }],
    [{ fieldId: "month", op: "between", values: ["2026-02-30", "2026-03-01"] }],
  ])("rejects %j before any request", async (filter) => {
    const { adapter: a, calls } = adapter(() => json({}));
    const error = await rejection(
      a.fetchResource(
        alice,
        { kind: "saved-answer", answerId: "a" },
        { allowedFilters, filters: [filter as never] },
      ),
    );
    expect(error.code).toBe("DATA_INVALID");
    expect(calls).toHaveLength(0);
  });
});

describe("capabilities", () => {
  it("probes reachability and reports declared capabilities over conservative defaults", async () => {
    const { adapter: a, calls } = adapter(() => json({}), {
      declaredCapabilities: { tenantRelease: "26.11.0.cl", conversationStreaming: true },
    });
    const caps = await a.probeCapabilities(alice);
    expect(calls[0]!.url).toBe(`${HOST}/api/rest/2.0/system`);
    expect(calls[0]!.method).toBe("GET");
    expect(caps).toMatchObject({
      tenantRelease: "26.11.0.cl",
      conversationStreaming: true,
      generatedAnswerCsv: false,
      stopGeneration: false,
    });
  });
});
