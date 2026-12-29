import { describe, expect, it } from "vitest";
import {
  type ChartSpec,
  fromColumnar,
  fromCubeResponse,
  fromMetabaseDataset,
  fromRows,
  suggestCharts,
  summarizeInsights,
  validateChart,
} from "../src/index.js";

const issueCodes = (r: { ok: boolean; issues?: { code: string }[] }) =>
  "issues" in r && r.issues ? r.issues.map((i) => i.code) : [];

const FIXED_TIME = "2026-10-31T12:00:00Z";

describe("fromRows", () => {
  it("flattens synthetic Prisma groupBy sums and counts with explicit aggregate metadata", () => {
    const groups = [
      {
        region: "East",
        _sum: { quantity: 9007199254740993n, weight: { toFixed: () => "12.5" } },
        _count: { _all: 2 },
      },
      {
        region: "West",
        _sum: { quantity: 3n, weight: null },
        _count: { _all: 1 },
      },
    ];
    const rows = groups.map(({ region, _sum, _count }) => ({
      region,
      quantity: _sum.quantity,
      weight: _sum.weight,
      records: _count._all,
    }));
    const result = fromRows(rows, {
      id: "prisma-samples-by-region",
      grain: "aggregated",
      primaryKey: ["region"],
      retrievedAt: FIXED_TIME,
      fields: {
        quantity: { unit: "count", aggregation: "sum" },
        weight: { unit: "number", label: "Weight (kg)", aggregation: "sum" },
        records: { unit: "count", aggregation: "count" },
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.grain).toBe("aggregated");
    expect(result.value.primaryKey).toEqual(["region"]);
    expect(result.value.rows).toEqual([
      { region: "East", quantity: "9007199254740993", weight: "12.5", records: 2 },
      { region: "West", quantity: "3", weight: null, records: 1 },
    ]);
    expect(result.value.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "region", role: "dimension" }),
        expect.objectContaining({
          id: "quantity",
          type: "decimal",
          unit: "count",
          aggregation: "sum",
        }),
        expect.objectContaining({ id: "weight", type: "decimal", unit: "number", nullable: true }),
        expect.objectContaining({
          id: "records",
          type: "number",
          unit: "count",
          aggregation: "count",
        }),
      ]),
    );
  });

  it("infers types and roles conservatively from plain SQL/ORM/JSON rows", () => {
    const result = fromRows(
      [
        {
          region: "East",
          order_date: "2026-01-15",
          created_at: new Date("2026-01-15T14:30:00Z"),
          active: true,
          revenue: 125000.5,
        },
        {
          region: "West",
          order_date: "2026-01-16",
          created_at: new Date("2026-01-16T08:15:00Z"),
          active: false,
          revenue: 98000,
        },
      ],
      {
        id: "regional-orders",
        grain: "aggregated",
        retrievedAt: FIXED_TIME,
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const byId = new Map(result.value.fields.map((f) => [f.id, f]));
    expect(byId.get("region")).toMatchObject({
      type: "string",
      role: "dimension",
      nullable: false,
    });
    expect(byId.get("order_date")).toMatchObject({
      type: "date",
      role: "dimension",
      nullable: false,
    });
    expect(byId.get("created_at")).toMatchObject({
      type: "datetime",
      role: "dimension",
      nullable: false,
    });
    expect(byId.get("active")).toMatchObject({
      type: "boolean",
      role: "dimension",
      nullable: false,
    });
    expect(byId.get("revenue")).toMatchObject({
      type: "number",
      role: "measure",
      nullable: false,
    });

    // Calendar date preserved verbatim without UTC shift; Date converted to ISO instant.
    expect(result.value.rows[0]).toEqual({
      region: "East",
      order_date: "2026-01-15",
      created_at: "2026-01-15T14:30:00.000Z",
      active: true,
      revenue: 125000.5,
    });
    expect(result.value.completeness).toEqual({
      status: "complete",
      returnedRows: 2,
      totalRows: 2,
    });
    expect(result.value.source).toEqual({
      provider: "custom",
      retrievedAt: FIXED_TIME,
    });
  });

  it("rejects prototype-polluting poison keys without throwing or polluting Object.prototype", () => {
    const protoRow = JSON.parse('{"__proto__":{"polluted":true},"region":"East","revenue":100}');
    const rProto = fromRows([protoRow], { retrievedAt: FIXED_TIME });
    expect(rProto.ok).toBe(false);
    expect(issueCodes(rProto)).toContain("unsafe-key");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const rCtor = fromRows([{ constructor: "bad", region: "East" }], { retrievedAt: FIXED_TIME });
    expect(rCtor.ok).toBe(false);
    expect(issueCodes(rCtor)).toContain("unsafe-key");

    const rPrototype = fromRows([{ prototype: 1, region: "East" }], { retrievedAt: FIXED_TIME });
    expect(rPrototype.ok).toBe(false);
    expect(issueCodes(rPrototype)).toContain("unsafe-key");

    const poisonOverrides = JSON.parse('{"__proto__":{"label":"Evil"}}');
    const rOverride = fromRows([{ region: "East", revenue: 10 }], {
      fields: poisonOverrides,
      retrievedAt: FIXED_TIME,
    });
    expect(rOverride.ok).toBe(false);
    expect(issueCodes(rOverride)).toContain("unsafe-key");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("handles Object.prototype method names like toString safely as column keys", () => {
    const r = fromRows([{ toString: "alpha", valueOf: 42 }], { retrievedAt: FIXED_TIME });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.rows[0]).toEqual({ toString: "alpha", valueOf: 42 });
  });

  it("returns clean Result issues on non-array or non-object inputs without throwing", () => {
    expect(issueCodes(fromRows(null as unknown as Record<string, unknown>[]))).toEqual([
      "invalid-input",
    ]);
    expect(issueCodes(fromRows([null as unknown as Record<string, unknown>]))).toEqual([
      "invalid-input",
    ]);
    expect(issueCodes(fromRows([[1, 2] as unknown as Record<string, unknown>]))).toEqual([
      "invalid-input",
    ]);
  });

  it("keeps declared IDs and primaryKey columns as dimensions (never measures)", () => {
    const result = fromRows(
      [
        {
          id: 1,
          order_id: 1001,
          userId: 42,
          accountId: 900,
          ACCOUNT_ID: 77,
          row_key: 501,
          paid: 250,
          valid: 12,
          revenue: 980,
        },
      ],
      {
        primaryKey: ["row_key"],
        retrievedAt: FIXED_TIME,
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const roles = new Map(result.value.fields.map((f) => [f.id, f.role]));
    expect(roles.get("id")).toBe("dimension");
    expect(roles.get("order_id")).toBe("dimension");
    expect(roles.get("userId")).toBe("dimension");
    expect(roles.get("accountId")).toBe("dimension");
    expect(roles.get("ACCOUNT_ID")).toBe("dimension");
    expect(roles.get("row_key")).toBe("dimension");
    // Ordinary words ending in "id" stay measures.
    expect(roles.get("paid")).toBe("measure");
    expect(roles.get("valid")).toBe("measure");
    expect(roles.get("revenue")).toBe("measure");
    expect(result.value.primaryKey).toEqual(["row_key"]);
  });

  it("preserves >15-digit decimals, bigint values, and Decimal-like objects as exact decimal strings", () => {
    const prismaDecimalLike = { toFixed: () => "98765432109876543210.45" };
    const result = fromRows(
      [
        {
          account: "A",
          ledger_balance: "12345678901234567890.12",
          tx_count: 9007199254740993n,
          settlement: prismaDecimalLike,
          small_pg_numeric: "125000.50",
        },
      ],
      { retrievedAt: FIXED_TIME },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const types = new Map(result.value.fields.map((f) => [f.id, f.type]));
    expect(types.get("ledger_balance")).toBe("decimal");
    expect(types.get("tx_count")).toBe("decimal");
    expect(types.get("settlement")).toBe("decimal");
    expect(types.get("small_pg_numeric")).toBe("decimal");

    expect(result.value.rows[0]).toEqual({
      account: "A",
      ledger_balance: "12345678901234567890.12",
      tx_count: "9007199254740993",
      settlement: "98765432109876543210.45",
      small_pg_numeric: "125000.50",
    });
  });

  it("rejects NaN, Infinity, -Infinity, and Invalid Date cleanly without coercing", () => {
    const rNaN = fromRows([{ region: "East", revenue: Number.NaN }], { retrievedAt: FIXED_TIME });
    expect(rNaN.ok).toBe(false);
    expect(issueCodes(rNaN)).toContain("non-finite-number");

    const rInf = fromRows([{ region: "East", revenue: Number.POSITIVE_INFINITY }], {
      retrievedAt: FIXED_TIME,
    });
    expect(rInf.ok).toBe(false);
    expect(issueCodes(rInf)).toContain("non-finite-number");

    const rNegInf = fromRows([{ region: "East", revenue: Number.NEGATIVE_INFINITY }], {
      retrievedAt: FIXED_TIME,
    });
    expect(rNegInf.ok).toBe(false);
    expect(issueCodes(rNegInf)).toContain("non-finite-number");

    const rBadDate = fromRows([{ created_at: new Date("not-a-date") }], {
      retrievedAt: FIXED_TIME,
    });
    expect(rBadDate.ok).toBe(false);
    expect(issueCodes(rBadDate)).toContain("invalid-value");
  });

  it("distinguishes null vs 0, false, and empty string, and normalizes undefined / missing keys to null", () => {
    const result = fromRows(
      [
        { label: "", amount: 0, flag: false },
        { label: null, amount: null, flag: null },
        { label: "East", amount: undefined },
      ],
      { retrievedAt: FIXED_TIME },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    for (const f of result.value.fields) {
      expect(f.nullable).toBe(true);
    }
    expect(result.value.rows).toEqual([
      { label: "", amount: 0, flag: false },
      { label: null, amount: null, flag: null },
      { label: "East", amount: null, flag: null },
    ]);
  });

  it("handles duplicate labels and whitespace keys without dropping columns", () => {
    const result = fromRows(
      [
        {
          "Total Revenue": 100,
          "Total  Revenue": 200,
          "Revenue ": 50,
          Revenue: 75,
        },
      ],
      { retrievedAt: FIXED_TIME },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.fields).toHaveLength(4);
    const ids = result.value.fields.map((f) => f.id);
    // All unique, no whitespace.
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) {
      expect(id).not.toMatch(/\s/);
    }
    expect(ids).toEqual(["Total_Revenue", "Total_Revenue_2", "Revenue", "Revenue_2"]);
    expect(result.value.fields[0]?.originalColumnId).toBe("Total Revenue");
    expect(result.value.fields[2]?.label).toBe("Revenue");
    expect(result.value.fields[3]?.label).toBe("Revenue (2)");
    expect(result.value.rows[0]).toEqual({
      Total_Revenue: 100,
      Total_Revenue_2: 200,
      Revenue: 50,
      Revenue_2: 75,
    });
  });

  it("applies explicit options.fields overrides and validates through validateDataset", () => {
    const result = fromRows(
      [
        { "Fiscal Month": "2026-01-01", revenue: 125000, margin: 0.24 },
        { "Fiscal Month": "2026-02-01", revenue: 140000, margin: 0.27 },
      ],
      {
        id: "monthly-revenue",
        grain: "aggregated",
        primaryKey: ["Fiscal Month"],
        fields: {
          "Fiscal Month": { timeGrain: "month", label: "Month" },
          revenue: {
            label: "Net Revenue",
            unit: "currency",
            currency: "USD",
            aggregation: "sum",
          },
          margin: {
            label: "Gross Margin",
            unit: "percent",
            percentScale: "fraction",
            aggregation: "avg",
          },
        },
        completeness: { status: "partial", totalRows: 12, reason: "limit" },
        source: { resourceLabel: "Finance warehouse", modelLabel: "orders_monthly" },
        warnings: [{ code: "custom-note", message: "Preliminary close." }],
        retrievedAt: FIXED_TIME,
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const byId = new Map(result.value.fields.map((f) => [f.id, f]));
    expect(byId.get("Fiscal_Month")).toMatchObject({
      label: "Month",
      type: "date",
      role: "dimension",
      timeGrain: "month",
      originalColumnId: "Fiscal Month",
    });
    expect(byId.get("revenue")).toMatchObject({
      label: "Net Revenue",
      unit: "currency",
      currency: "USD",
      aggregation: "sum",
    });
    expect(byId.get("margin")).toMatchObject({
      label: "Gross Margin",
      unit: "percent",
      percentScale: "fraction",
      aggregation: "avg",
    });
    expect(result.value.primaryKey).toEqual(["Fiscal_Month"]);
    expect(result.value.completeness).toEqual({
      status: "partial",
      returnedRows: 2,
      totalRows: 12,
      reason: "limit",
    });
    expect(result.value.warnings).toHaveLength(1);

    // Rejects invalid currency override (missing ISO code).
    const badCurrency = fromRows([{ revenue: 100 }], {
      fields: { revenue: { unit: "currency" } },
      retrievedAt: FIXED_TIME,
    });
    expect(badCurrency.ok).toBe(false);
  });

  it("handles empty row arrays when options.fields defines the schema, and fails cleanly otherwise", () => {
    const emptyNoSchema = fromRows([], { retrievedAt: FIXED_TIME });
    expect(emptyNoSchema.ok).toBe(false);
    expect(issueCodes(emptyNoSchema)).toEqual(["empty-schema"]);

    const emptyWithSchema = fromRows([], {
      id: "empty-orders",
      fields: {
        region: { type: "string", role: "dimension", label: "Region" },
        revenue: {
          type: "number",
          role: "measure",
          label: "Revenue",
          unit: "currency",
          currency: "EUR",
          aggregation: "sum",
        },
      },
      retrievedAt: FIXED_TIME,
    });
    expect(emptyWithSchema.ok).toBe(true);
    if (!emptyWithSchema.ok) return;
    expect(emptyWithSchema.value.fields).toHaveLength(2);
    expect(emptyWithSchema.value.rows).toEqual([]);
    expect(emptyWithSchema.value.completeness).toEqual({
      status: "complete",
      returnedRows: 0,
      totalRows: 0,
    });
  });

  it("rejects non-scalar cell objects cleanly", () => {
    const r = fromRows([{ region: "East", meta: { nested: true } }], { retrievedAt: FIXED_TIME });
    expect(r.ok).toBe(false);
    expect(issueCodes(r)).toContain("invalid-value");
  });

  it("rejects unsafe JS integers, respects naive datetime timezone rules, and keeps leading-zero/phone strings as strings", () => {
    // Unsafe JS integer already lost precision before reaching adapter.
    const unsafeInt = fromRows([{ balance: 2 ** 60 }], { retrievedAt: FIXED_TIME });
    expect(unsafeInt.ok).toBe(false);
    expect(issueCodes(unsafeInt)).toContain("unsafe-integer");

    // Leading-zero postal codes, phone numbers, and invalid calendar dates stay strings.
    const codes = fromRows([{ zip: "02138", phone: "+14155550199", bad_date: "2026-02-30" }], {
      retrievedAt: FIXED_TIME,
    });
    expect(codes.ok).toBe(true);
    if (!codes.ok) return;
    expect(codes.value.fields.map((f) => [f.id, f.type, f.role])).toEqual([
      ["zip", "string", "dimension"],
      ["phone", "string", "dimension"],
      ["bad_date", "string", "dimension"],
    ]);

    // Explicit date type rejects invalid calendar dates.
    const forcedBadDate = fromRows([{ d: "2026-02-30" }], {
      fields: { d: { type: "date" } },
      retrievedAt: FIXED_TIME,
    });
    expect(forcedBadDate.ok).toBe(false);

    // Naive datetime requires an explicit timeZone when declared as datetime.
    const naiveNoTz = fromRows([{ ts: "2026-01-15T10:00:00" }], {
      fields: { ts: { type: "datetime" } },
      retrievedAt: FIXED_TIME,
    });
    expect(naiveNoTz.ok).toBe(false);

    const naiveWithTz = fromRows([{ ts: "2026-01-15T10:00:00" }], {
      fields: { ts: { timeZone: "America/New_York" } },
      retrievedAt: FIXED_TIME,
    });
    expect(naiveWithTz.ok).toBe(true);
    if (!naiveWithTz.ok) return;
    expect(naiveWithTz.value.fields[0]).toMatchObject({
      type: "datetime",
      timeZone: "America/New_York",
    });

    // Mixed safe JS number (including scientific notation) and bigint promotes to exact decimal strings.
    const mixedDec = fromRows([{ amount: 1e-7 }, { amount: 12345678901234567890n }], {
      retrievedAt: FIXED_TIME,
    });
    expect(mixedDec.ok).toBe(true);
    if (!mixedDec.ok) return;
    expect(mixedDec.value.fields[0]?.type).toBe("decimal");
    expect(mixedDec.value.rows).toEqual([
      { amount: "0.0000001" },
      { amount: "12345678901234567890" },
    ]);

    // Enforces row limit cleanly.
    const tooMany = Array.from({ length: 5001 }, (_, i) => ({ x: i }));
    expect(issueCodes(fromRows(tooMany, { retrievedAt: FIXED_TIME }))).toEqual([
      "result-too-large",
    ]);
  });
});

describe("fromCubeResponse", () => {
  it("normalizes Cube annotations, aggTypes, decimal strings, granularities, and never guesses currency/percent", () => {
    const cubeResponse = {
      query: {
        limit: 100,
        timeDimensions: [{ dimension: "Orders.createdAt", granularity: "month" }],
      },
      annotation: {
        measures: {
          "Orders.revenue": {
            title: "Orders Revenue",
            shortTitle: "Revenue",
            type: "number",
            format: "currency",
            aggType: "sum",
          },
          "Orders.margin": {
            title: "Orders Margin",
            type: "number",
            format: "percent",
            aggType: "avg",
          },
          "Orders.count": {
            title: "Orders Count",
            type: "number",
            aggType: "count",
          },
          "Orders.uniqueUsers": {
            title: "Unique Users",
            type: "number",
            aggType: "countDistinct",
          },
          "Orders.ledgerTotal": {
            title: "Ledger Total",
            type: "number",
            aggType: "sum",
          },
        },
        dimensions: {
          "Orders.region": {
            title: "Orders Region",
            shortTitle: "Region",
            type: "string",
          },
        },
        timeDimensions: {
          "Orders.createdAt.month": {
            title: "Orders Created At",
            type: "time",
          },
        },
      },
      data: [
        {
          "Orders.region": "East",
          "Orders.createdAt.month": "2026-01-01T00:00:00.000",
          "Orders.revenue": "125000.50",
          "Orders.margin": "0.24",
          "Orders.count": "42",
          "Orders.uniqueUsers": "19",
          "Orders.ledgerTotal": "12345678901234567890.12",
        },
        {
          "Orders.region": "West",
          "Orders.createdAt.month": "2026-02-01T00:00:00.000",
          "Orders.revenue": "98000.25",
          "Orders.margin": "0.19",
          "Orders.count": "31",
          "Orders.uniqueUsers": "15",
          "Orders.ledgerTotal": "98765432109876543210.34",
        },
      ],
      total: 2,
    };

    // Without explicit currency/percentScale overrides: never guesses USD or fraction!
    const withoutOverrides = fromCubeResponse(cubeResponse, { retrievedAt: FIXED_TIME });
    expect(withoutOverrides.ok).toBe(true);
    if (!withoutOverrides.ok) return;

    const byId = new Map(withoutOverrides.value.fields.map((f) => [f.id, f]));
    expect(byId.get("Orders_revenue")).toMatchObject({
      label: "Orders Revenue",
      type: "number",
      role: "measure",
      aggregation: "sum",
      originalColumnId: "Orders.revenue",
    });
    expect(byId.get("Orders_revenue")?.unit).toBeUndefined();
    expect(byId.get("Orders_revenue")?.currency).toBeUndefined();

    expect(byId.get("Orders_margin")).toMatchObject({
      type: "number",
      role: "measure",
      aggregation: "avg",
    });
    expect(byId.get("Orders_margin")?.unit).toBeUndefined();

    // countDistinct is NOT additive ("unknown", never "count").
    expect(byId.get("Orders_uniqueUsers")?.aggregation).toBe("unknown");
    expect(byId.get("Orders_count")).toMatchObject({ aggregation: "count", unit: "count" });

    // >15-digit measure string preserved as exact decimal string.
    expect(byId.get("Orders_ledgerTotal")?.type).toBe("decimal");
    expect(withoutOverrides.value.rows[0]?.Orders_ledgerTotal).toBe("12345678901234567890.12");
    expect(withoutOverrides.value.rows[0]?.Orders_revenue).toBe(125000.5);

    // Time dimension calendar date bucket + timeGrain.
    expect(byId.get("Orders_createdAt_month")).toMatchObject({
      type: "date",
      role: "dimension",
      timeGrain: "month",
      originalColumnId: "Orders.createdAt.month",
    });
    expect(withoutOverrides.value.rows[0]?.Orders_createdAt_month).toBe("2026-01-01");

    expect(withoutOverrides.value.warnings.map((w) => w.code)).toEqual([
      "currency-code-missing",
      "unresolved-percent-scale",
    ]);
    expect(withoutOverrides.value.grain).toBe("aggregated");

    // With explicit overrides (by original Cube member key OR sanitized id):
    const withOverrides = fromCubeResponse(cubeResponse, {
      fields: {
        "Orders.revenue": { currency: "EUR" },
        Orders_margin: { percentScale: "fraction" },
      },
      retrievedAt: FIXED_TIME,
    });
    expect(withOverrides.ok).toBe(true);
    if (!withOverrides.ok) return;
    const byId2 = new Map(withOverrides.value.fields.map((f) => [f.id, f]));
    expect(byId2.get("Orders_revenue")).toMatchObject({ unit: "currency", currency: "EUR" });
    expect(byId2.get("Orders_margin")).toMatchObject({
      unit: "percent",
      percentScale: "fraction",
    });
    expect(withOverrides.value.warnings).toEqual([]);
  });

  it("detects partial completeness when query.limit is reached or total > data.length", () => {
    const byTotal = fromCubeResponse(
      {
        annotation: {
          dimensions: { "Orders.region": { title: "Region", type: "string" } },
          measures: { "Orders.revenue": { title: "Revenue", type: "number", aggType: "sum" } },
        },
        data: [
          { "Orders.region": "East", "Orders.revenue": "100" },
          { "Orders.region": "West", "Orders.revenue": "200" },
        ],
        total: 25,
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(byTotal.ok).toBe(true);
    if (!byTotal.ok) return;
    expect(byTotal.value.completeness).toEqual({
      status: "partial",
      returnedRows: 2,
      totalRows: 25,
      reason: "limit",
    });

    const byLimit = fromCubeResponse(
      {
        query: { limit: 2 },
        annotation: {
          dimensions: { "Orders.region": { title: "Region", type: "string" } },
          measures: { "Orders.revenue": { title: "Revenue", type: "number", aggType: "sum" } },
        },
        data: [
          { "Orders.region": "East", "Orders.revenue": "100" },
          { "Orders.region": "West", "Orders.revenue": "200" },
        ],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(byLimit.ok).toBe(true);
    if (!byLimit.ok) return;
    expect(byLimit.value.completeness).toEqual({
      status: "partial",
      returnedRows: 2,
      reason: "limit",
    });
  });

  it("handles empty Cube data using annotations and rejects poison keys", () => {
    const empty = fromCubeResponse(
      {
        annotation: {
          dimensions: { "Orders.region": { title: "Region", type: "string" } },
          measures: { "Orders.count": { title: "Orders", type: "number", aggType: "count" } },
        },
        data: [],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(empty.ok).toBe(true);
    if (!empty.ok) return;
    expect(empty.value.fields.map((f) => f.id)).toEqual(["Orders_region", "Orders_count"]);

    const poison = fromCubeResponse(
      { data: [JSON.parse('{"__proto__":{"polluted":true},"Orders.count":"1"}')] },
      { retrievedAt: FIXED_TIME },
    );
    expect(poison.ok).toBe(false);
    expect(issueCodes(poison)).toContain("unsafe-key");
  });

  it("supports base-key timeDimension annotations across all granularities and complete limit matches", () => {
    const result = fromCubeResponse(
      {
        query: {
          limit: 2,
          timeDimensions: [{ dimension: "Orders.createdAt", granularity: "quarter" }],
        },
        annotation: {
          timeDimensions: { "Orders.createdAt": { title: "Quarter", type: "time" } },
          measures: {
            "Orders.minOrder": { title: "Min Order", type: "number", aggType: "min" },
            "Orders.maxOrder": { title: "Max Order", type: "number", aggType: "max" },
          },
        },
        data: [
          {
            "Orders.createdAt.quarter": "2026-01-01T00:00:00.000",
            "Orders.minOrder": "12.50",
            "Orders.maxOrder": "450.00",
          },
          {
            "Orders.createdAt.quarter": "2026-04-01T00:00:00.000",
            "Orders.minOrder": "15.00",
            "Orders.maxOrder": "520.00",
          },
        ],
        total: 2,
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const byId = new Map(result.value.fields.map((f) => [f.id, f]));
    expect(byId.get("Orders_createdAt_quarter")).toMatchObject({
      label: "Quarter",
      type: "date",
      timeGrain: "quarter",
      originalColumnId: "Orders.createdAt.quarter",
    });
    expect(byId.get("Orders_minOrder")?.aggregation).toBe("min");
    expect(byId.get("Orders_maxOrder")?.aggregation).toBe("max");
    // total === data.length proves completeness even when data.length === query.limit.
    expect(result.value.completeness).toEqual({
      status: "complete",
      returnedRows: 2,
      totalRows: 2,
    });
  });

  it("marks offset-paginated Cube responses partial (never complete) and unknown when neither total nor limit proves completeness", () => {
    const paginated = fromCubeResponse(
      {
        query: { offset: 10, limit: 10 },
        annotation: {
          dimensions: { "Orders.region": { title: "Region", type: "string" } },
          measures: { "Orders.revenue": { title: "Revenue", type: "number", aggType: "sum" } },
        },
        data: [
          { "Orders.region": "East", "Orders.revenue": "100" },
          { "Orders.region": "West", "Orders.revenue": "200" },
        ],
      },
      { id: "cube-paged", retrievedAt: FIXED_TIME },
    );
    expect(paginated.ok).toBe(true);
    if (!paginated.ok) return;
    expect(paginated.value.completeness).toEqual({
      status: "partial",
      returnedRows: 2,
      reason: "pagination",
    });

    // Offset page must refuse donut and withhold has-complete-share.
    const donutCheck = validateChart(paginated.value, {
      schemaVersion: "1",
      id: "paged-donut",
      datasetId: "cube-paged",
      title: "Paged share",
      type: "donut",
      category: "Orders_region",
      value: "Orders_revenue",
    });
    expect(donutCheck.ok).toBe(false);
    expect(issueCodes(donutCheck)).toContain("donut-incomplete");

    const insights = summarizeInsights(paginated.value, {
      schemaVersion: "1",
      id: "paged-bar",
      datasetId: "cube-paged",
      title: "Paged bars",
      type: "bar",
      category: "Orders_region",
      measures: ["Orders_revenue"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(insights.modelDescriptors).toContain("partial-completeness");
    expect(insights.modelDescriptors).not.toContain("has-complete-share");

    // Without total and without limit, completeness is unknown (never complete).
    const unknownComp = fromCubeResponse(
      {
        annotation: {
          dimensions: { "Orders.region": { title: "Region", type: "string" } },
          measures: { "Orders.revenue": { title: "Revenue", type: "number", aggType: "sum" } },
        },
        data: [{ "Orders.region": "East", "Orders.revenue": "100" }],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(unknownComp.ok).toBe(true);
    if (!unknownComp.ok) return;
    expect(unknownComp.value.completeness).toEqual({
      status: "unknown",
      returnedRows: 1,
    });

    // With offset: 0 and returnedRows < limit, completeness is proven complete.
    const provenComplete = fromCubeResponse(
      {
        query: { offset: 0, limit: 10 },
        annotation: {
          dimensions: { "Orders.region": { title: "Region", type: "string" } },
          measures: { "Orders.revenue": { title: "Revenue", type: "number", aggType: "sum" } },
        },
        data: [
          { "Orders.region": "East", "Orders.revenue": "100" },
          { "Orders.region": "West", "Orders.revenue": "200" },
        ],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(provenComplete.ok).toBe(true);
    if (!provenComplete.ok) return;
    expect(provenComplete.value.completeness).toEqual({
      status: "complete",
      returnedRows: 2,
      totalRows: 2,
    });
  });

  it("keeps Cube percent measures non-additive even with aggType: 'sum' and no percentScale", () => {
    for (const measureMeta of [
      { title: "Margin", type: "percent", aggType: "sum" },
      { title: "Margin", type: "number", format: "percent", aggType: "sum" },
    ]) {
      const cubeRes = fromCubeResponse(
        {
          query: { offset: 0, limit: 10 },
          annotation: {
            dimensions: {
              "Orders.region": { title: "Region", type: "string" },
              "Orders.channel": { title: "Channel", type: "string" },
            },
            measures: {
              "Orders.margin": measureMeta,
            },
          },
          data: [
            { "Orders.region": "East", "Orders.channel": "Online", "Orders.margin": "0.42" },
            { "Orders.region": "West", "Orders.channel": "Retail", "Orders.margin": "0.31" },
          ],
          total: 2,
        },
        { id: "cube-pct-sum", retrievedAt: FIXED_TIME },
      );

      expect(cubeRes.ok).toBe(true);
      if (!cubeRes.ok) return;

      const margin = cubeRes.value.fields.find((f) => f.id === "Orders_margin");
      expect(margin?.aggregation).toBe("unknown");
      expect(margin?.unit).toBeUndefined();
      expect(cubeRes.value.warnings.map((w) => w.code)).toContain("unresolved-percent-scale");

      // Must refuse donut (donut-not-additive).
      const donutCheck = validateChart(cubeRes.value, {
        schemaVersion: "1",
        id: "cube-pct-donut",
        datasetId: "cube-pct-sum",
        title: "Margin share",
        type: "donut",
        category: "Orders_region",
        value: "Orders_margin",
      });
      expect(donutCheck.ok).toBe(false);
      expect(issueCodes(donutCheck)).toContain("donut-not-additive");

      // Must refuse normal stacking (stack-not-additive).
      const stackCheck = validateChart(cubeRes.value, {
        schemaVersion: "1",
        id: "cube-pct-stack",
        datasetId: "cube-pct-sum",
        title: "Stacked margin",
        type: "bar",
        category: "Orders_region",
        series: "Orders_channel",
        measures: ["Orders_margin"],
        orientation: "vertical",
        stacking: "normal",
      });
      expect(stackCheck.ok).toBe(false);
      expect(issueCodes(stackCheck)).toContain("stack-not-additive");

      // Insights must emit zero has-complete-share.
      const insights = summarizeInsights(cubeRes.value, {
        schemaVersion: "1",
        id: "cube-pct-bar",
        datasetId: "cube-pct-sum",
        title: "Margin by region",
        type: "bar",
        category: "Orders_region",
        measures: ["Orders_margin"],
        orientation: "vertical",
        stacking: "none",
      });
      expect(insights.modelDescriptors).not.toContain("has-complete-share");
      expect(insights.modelDescriptors).not.toContain("concentrated-top-share");
    }
  });
});

describe("fromMetabaseDataset", () => {
  it("maps Metabase types, semantic types, settings.currency, timeGrain, and results_timezone", () => {
    const payload = {
      status: "completed",
      row_count: 2,
      data: {
        results_timezone: "America/New_York",
        cols: [
          {
            name: "id",
            display_name: "Order ID",
            base_type: "type/BigInteger",
            semantic_type: "type/PK",
          },
          {
            name: "customer_id",
            display_name: "Customer ID",
            base_type: "type/Integer",
            semantic_type: "type/FK",
          },
          {
            name: "created_at",
            display_name: "Created At",
            base_type: "type/DateTimeWithLocalTZ",
            unit: "month",
          },
          {
            name: "ship_date",
            display_name: "Ship Date",
            base_type: "type/Date",
          },
          {
            name: "revenue",
            display_name: "Revenue",
            base_type: "type/Decimal",
            semantic_type: "type/Currency",
            settings: { currency: "USD", number_style: "currency" },
          },
          {
            name: "unlabeled_currency",
            display_name: "Other Amount",
            base_type: "type/Float",
            semantic_type: "type/Currency",
          },
          {
            name: "conversion_rate",
            display_name: "Conversion Rate",
            base_type: "type/Float",
            semantic_type: "type/Percentage",
          },
          {
            name: "is_vip",
            display_name: "VIP",
            base_type: "type/Boolean",
          },
          {
            name: "region",
            display_name: "Region",
            base_type: "type/Text",
          },
        ],
        rows: [
          [101, 5001, "2026-01-01T00:00:00", "2026-01-05", 125000.5, 45.2, 0.125, true, "East"],
          [102, 5002, "2026-02-01T00:00:00", "2026-02-06", 98000, 32.1, 0.14, false, "West"],
        ],
      },
    };

    const result = fromMetabaseDataset(payload, {
      fields: { conversion_rate: { percentScale: "fraction" } },
      retrievedAt: FIXED_TIME,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const byId = new Map(result.value.fields.map((f) => [f.id, f]));
    expect(byId.get("id")).toMatchObject({ type: "number", role: "dimension" });
    expect(byId.get("customer_id")).toMatchObject({ type: "number", role: "dimension" });
    expect(byId.get("created_at")).toMatchObject({
      type: "datetime",
      role: "dimension",
      timeGrain: "month",
      timeZone: "America/New_York",
    });
    expect(byId.get("ship_date")).toMatchObject({ type: "date", role: "dimension" });
    expect(byId.get("revenue")).toMatchObject({
      type: "number",
      role: "measure",
      unit: "currency",
      currency: "USD",
    });
    // No currency code in settings -> warning, never guesses USD.
    expect(byId.get("unlabeled_currency")?.unit).toBeUndefined();
    expect(result.value.warnings.map((w) => w.code)).toContain("currency-code-missing");

    expect(byId.get("conversion_rate")).toMatchObject({
      type: "number",
      role: "measure",
      unit: "percent",
      percentScale: "fraction",
    });
    expect(byId.get("is_vip")).toMatchObject({ type: "boolean", role: "dimension" });
    expect(byId.get("region")).toMatchObject({ type: "string", role: "dimension" });
  });

  it("detects rows_truncated and row_count > rows.length as partial completeness", () => {
    const truncated = fromMetabaseDataset(
      {
        data: {
          cols: [
            { name: "region", display_name: "Region", base_type: "type/Text" },
            { name: "revenue", display_name: "Revenue", base_type: "type/Float" },
          ],
          rows: [
            ["East", 125000],
            ["West", 98000],
          ],
          rows_truncated: 2,
        },
        row_count: 2,
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(truncated.ok).toBe(true);
    if (!truncated.ok) return;
    expect(truncated.value.completeness).toEqual({
      status: "partial",
      returnedRows: 2,
      reason: "limit",
    });

    const countMismatch = fromMetabaseDataset(
      {
        data: {
          cols: [
            { name: "region", display_name: "Region", base_type: "type/Text" },
            { name: "revenue", display_name: "Revenue", base_type: "type/Float" },
          ],
          rows: [["East", 125000]],
        },
        row_count: 500,
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(countMismatch.ok).toBe(true);
    if (!countMismatch.ok) return;
    expect(countMismatch.value.completeness).toEqual({
      status: "partial",
      returnedRows: 1,
      totalRows: 500,
      reason: "limit",
    });
  });

  it("handles duplicate display_name and duplicate name columns cleanly without dropping any", () => {
    const result = fromMetabaseDataset(
      {
        data: {
          cols: [
            { name: "total", display_name: "Total", base_type: "type/Float" },
            { name: "total", display_name: "Total", base_type: "type/Float" },
            { name: "alt_total", display_name: "Total", base_type: "type/Float" },
          ],
          rows: [[10, 20, 30]],
        },
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.fields.map((f) => f.id)).toEqual(["total", "total_2", "alt_total"]);
    expect(result.value.fields.map((f) => f.label)).toEqual(["Total", "Total (2)", "Total (3)"]);
    expect(result.value.fields[1]?.originalColumnId).toBe("total");
    expect(result.value.rows[0]).toEqual({ total: 10, total_2: 20, alt_total: 30 });
  });

  it("rejects failed status, ragged rows, and poison column names cleanly", () => {
    const failed = fromMetabaseDataset({
      status: "failed",
      data: { cols: [], rows: [] },
    });
    expect(issueCodes(failed)).toEqual(["upstream-error"]);

    const ragged = fromMetabaseDataset({
      data: {
        cols: [
          { name: "a", base_type: "type/Text" },
          { name: "b", base_type: "type/Integer" },
        ],
        rows: [["x"]],
      },
    });
    expect(issueCodes(ragged)).toEqual(["ragged-columns"]);

    const poison = fromMetabaseDataset({
      data: {
        cols: [{ name: "__proto__", base_type: "type/Text" }],
        rows: [["x"]],
      },
    });
    expect(issueCodes(poison)).toEqual(["unsafe-key"]);
  });

  it("prefers effective_type, strips midnight offset on type/Date, preserves big decimals, and warns on missing percentScale", () => {
    const result = fromMetabaseDataset(
      {
        data: {
          cols: [
            {
              name: "d",
              display_name: "Date",
              base_type: "type/Text",
              effective_type: "type/Date",
            },
            {
              name: "big_id_sum",
              display_name: "Big Sum",
              base_type: "type/BigInteger",
            },
            {
              name: "rate",
              display_name: "Rate",
              base_type: "type/Float",
              semantic_type: "type/Percentage",
            },
          ],
          rows: [["2026-03-15T00:00:00-05:00", "12345678901234567890", 0.42]],
        },
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const byId = new Map(result.value.fields.map((f) => [f.id, f]));
    expect(byId.get("d")?.type).toBe("date");
    expect(result.value.rows[0]?.d).toBe("2026-03-15");
    expect(byId.get("big_id_sum")?.type).toBe("decimal");
    expect(result.value.rows[0]?.big_id_sum).toBe("12345678901234567890");
    expect(byId.get("rate")?.unit).toBeUndefined();
    expect(byId.get("rate")?.aggregation).toBe("unknown");
    expect(result.value.warnings.map((w) => w.code)).toContain("unresolved-percent-scale");
  });

  it("keeps Metabase type/Percentage non-additive without percentScale (refuses donut & omits has-complete-share)", () => {
    const unresolved = fromMetabaseDataset(
      {
        data: {
          cols: [
            { name: "region", display_name: "Region", base_type: "type/Text" },
            {
              name: "margin",
              display_name: "Gross Margin",
              base_type: "type/Float",
              semantic_type: "type/Percentage",
            },
          ],
          rows: [
            ["East", 0.42],
            ["West", 0.31],
          ],
        },
      },
      { id: "mb-pct-unresolved", retrievedAt: FIXED_TIME },
    );
    expect(unresolved.ok).toBe(true);
    if (!unresolved.ok) return;

    const marginField = unresolved.value.fields.find((f) => f.id === "margin");
    expect(marginField?.aggregation).toBe("unknown");
    expect(unresolved.value.warnings.map((w) => w.code)).toContain("unresolved-percent-scale");

    // Refuses donut (non-additive) even though completeness is complete.
    const donutCheck = validateChart(unresolved.value, {
      schemaVersion: "1",
      id: "mb-pct-donut",
      datasetId: "mb-pct-unresolved",
      title: "Margin share",
      type: "donut",
      category: "region",
      value: "margin",
    });
    expect(donutCheck.ok).toBe(false);
    expect(issueCodes(donutCheck)).toContain("donut-not-additive");

    // Insights omit has-complete-share.
    const insights = summarizeInsights(unresolved.value, {
      schemaVersion: "1",
      id: "mb-pct-bar",
      datasetId: "mb-pct-unresolved",
      title: "Margin by region",
      type: "bar",
      category: "region",
      measures: ["margin"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(insights.modelDescriptors).not.toContain("has-complete-share");
    expect(insights.modelDescriptors).not.toContain("concentrated-top-share");

    // Explicit percentScale preserves percent unit + non-additive aggregation ("none").
    const resolved = fromMetabaseDataset(
      {
        data: {
          cols: [
            { name: "region", display_name: "Region", base_type: "type/Text" },
            {
              name: "margin",
              display_name: "Gross Margin",
              base_type: "type/Float",
              semantic_type: "type/Percentage",
            },
          ],
          rows: [
            ["East", 0.42],
            ["West", 0.31],
          ],
        },
      },
      {
        id: "mb-pct-resolved",
        fields: { margin: { percentScale: "fraction" } },
        retrievedAt: FIXED_TIME,
      },
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.value.fields.find((f) => f.id === "margin")).toMatchObject({
      unit: "percent",
      percentScale: "fraction",
      aggregation: "none",
    });
    expect(resolved.value.warnings).toEqual([]);
  });

  it("refuses to turn conflicting Metabase type/Percentage + settings.currency into additive currency", () => {
    const conflict = fromMetabaseDataset(
      {
        data: {
          cols: [
            { name: "region", display_name: "Region", base_type: "type/Text" },
            { name: "channel", display_name: "Channel", base_type: "type/Text" },
            {
              name: "margin",
              display_name: "Margin",
              base_type: "type/Float",
              semantic_type: "type/Percentage",
              settings: { currency: "USD" },
            },
          ],
          rows: [
            ["East", "Online", 0.42],
            ["West", "Retail", 0.31],
          ],
        },
      },
      { id: "mb-pct-currency-conflict", retrievedAt: FIXED_TIME },
    );

    expect(conflict.ok).toBe(true);
    if (!conflict.ok) return;

    const marginField = conflict.value.fields.find((f) => f.id === "margin");
    expect(marginField?.unit).toBeUndefined();
    expect(marginField?.currency).toBeUndefined();
    expect(marginField?.aggregation).toBe("unknown");
    expect(conflict.value.warnings.map((w) => w.code)).toContain("conflicting-field-metadata");

    // Must refuse donut.
    const donutCheck = validateChart(conflict.value, {
      schemaVersion: "1",
      id: "mb-conflict-donut",
      datasetId: "mb-pct-currency-conflict",
      title: "Conflicting share",
      type: "donut",
      category: "region",
      value: "margin",
    });
    expect(donutCheck.ok).toBe(false);
    expect(issueCodes(donutCheck)).toContain("donut-not-additive");

    // Must refuse normal stacking.
    const stackCheck = validateChart(conflict.value, {
      schemaVersion: "1",
      id: "mb-conflict-stack",
      datasetId: "mb-pct-currency-conflict",
      title: "Conflicting stack",
      type: "bar",
      category: "region",
      series: "channel",
      measures: ["margin"],
      orientation: "vertical",
      stacking: "normal",
    });
    expect(stackCheck.ok).toBe(false);
    expect(issueCodes(stackCheck)).toContain("stack-not-additive");

    // Must emit zero has-complete-share.
    const insights = summarizeInsights(conflict.value, {
      schemaVersion: "1",
      id: "mb-conflict-bar",
      datasetId: "mb-pct-currency-conflict",
      title: "Conflicting margin",
      type: "bar",
      category: "region",
      measures: ["margin"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(insights.modelDescriptors).not.toContain("has-complete-share");
    expect(insights.modelDescriptors).not.toContain("concentrated-top-share");
  });
});

describe("fromColumnar", () => {
  it("matches DuckDB-style aggregate rows and column buffers without losing bigint counts", () => {
    const options = {
      id: "duckdb-samples-by-region",
      grain: "aggregated",
      primaryKey: ["region"],
      retrievedAt: FIXED_TIME,
      fields: {
        quantity: { type: "decimal", unit: "count", aggregation: "sum" },
        records: { type: "decimal", unit: "count", aggregation: "count" },
      },
    } as const;
    const rowResult = fromRows(
      [
        { region: "East", quantity: 12n, records: 2n },
        { region: "West", quantity: 3n, records: 1n },
      ],
      { ...options, primaryKey: [...options.primaryKey] },
    );
    const columnResult = fromColumnar(
      [
        { name: "region", type: "varchar", values: ["East", "West"] },
        { name: "quantity", type: "decimal", values: new BigInt64Array([12n, 3n]) },
        { name: "records", type: "decimal", values: new BigInt64Array([2n, 1n]) },
      ],
      { ...options, primaryKey: [...options.primaryKey] },
    );

    expect(rowResult.ok).toBe(true);
    expect(columnResult.ok).toBe(true);
    if (!rowResult.ok || !columnResult.ok) return;
    expect(columnResult.value.rows).toEqual([
      { region: "East", quantity: "12", records: "2" },
      { region: "West", quantity: "3", records: "1" },
    ]);
    expect(columnResult.value.rows).toEqual(rowResult.value.rows);
    expect(columnResult.value.grain).toBe("aggregated");
    expect(columnResult.value.primaryKey).toEqual(["region"]);
    expect(columnResult.value.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "region", role: "dimension" }),
        expect.objectContaining({
          id: "quantity",
          type: "decimal",
          unit: "count",
          aggregation: "sum",
        }),
        expect.objectContaining({
          id: "records",
          type: "decimal",
          unit: "count",
          aggregation: "count",
        }),
      ]),
    );
  });

  it("normalizes Arrow/DuckDB/ClickHouse/Snowflake types and TypedArrays with exact bigint/decimals", () => {
    const result = fromColumnar(
      [
        { name: "order_id", type: "int64", values: new Int32Array([1, 2]) },
        { name: "region", type: "LowCardinality(utf8)", values: ["East", "West"] },
        { name: "order_date", type: "date32", values: ["2026-01-01", "2026-01-02"] },
        {
          name: "ingested_at",
          type: "timestamp",
          values: ["2026-01-01 12:00:00Z", "2026-01-02 12:00:00Z"],
        },
        { name: "is_paid", type: "bool", values: [true, false] },
        { name: "revenue", type: "float64", values: new Float64Array([125000.5, 98000.25]) },
        {
          name: "ledger_amount",
          type: "decimal(38,6)",
          values: ["123456789012345678.123456", "987654321098765432.654321"],
        },
        {
          name: "snowflake_id_count",
          type: "int64",
          values: new BigInt64Array([9007199254740993n, 9007199254740995n]),
        },
        {
          name: "note",
          type: "Nullable(varchar(255))",
          values: ["ok", null],
        },
      ],
      { id: "duckdb-orders", retrievedAt: FIXED_TIME },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const byId = new Map(result.value.fields.map((f) => [f.id, f]));
    expect(byId.get("order_id")).toMatchObject({ type: "number", role: "dimension" });
    expect(byId.get("region")).toMatchObject({ type: "string", role: "dimension" });
    expect(byId.get("order_date")).toMatchObject({ type: "date", role: "dimension" });
    expect(byId.get("ingested_at")).toMatchObject({ type: "datetime", role: "dimension" });
    expect(byId.get("is_paid")).toMatchObject({ type: "boolean", role: "dimension" });
    expect(byId.get("revenue")).toMatchObject({ type: "number", role: "measure" });
    expect(byId.get("ledger_amount")).toMatchObject({ type: "decimal", role: "measure" });
    expect(byId.get("snowflake_id_count")).toMatchObject({ type: "decimal", role: "measure" });
    expect(byId.get("note")).toMatchObject({ type: "string", role: "dimension", nullable: true });

    expect(result.value.rows[0]).toEqual({
      order_id: 1,
      region: "East",
      order_date: "2026-01-01",
      ingested_at: "2026-01-01T12:00:00Z",
      is_paid: true,
      revenue: 125000.5,
      ledger_amount: "123456789012345678.123456",
      snowflake_id_count: "9007199254740993",
      note: "ok",
    });
    expect(result.value.rows[1]?.note).toBeNull();
  });

  it("rejects ragged columns, non-finite TypedArray values, and poison column names cleanly", () => {
    const ragged = fromColumnar([
      { name: "region", type: "utf8", values: ["East", "West"] },
      { name: "revenue", type: "float64", values: new Float64Array([100]) },
    ]);
    expect(ragged.ok).toBe(false);
    expect(issueCodes(ragged)).toEqual(["ragged-columns"]);

    const nanCol = fromColumnar([
      { name: "revenue", type: "float64", values: new Float64Array([100, Number.NaN]) },
    ]);
    expect(nanCol.ok).toBe(false);
    expect(issueCodes(nanCol)).toContain("non-finite-number");

    const poison = fromColumnar([{ name: "constructor", type: "utf8", values: ["a"] }]);
    expect(poison.ok).toBe(false);
    expect(issueCodes(poison)).toEqual(["unsafe-key"]);
  });

  it("handles Snowflake NUMBER precision, duplicate columnar names, BigUint64Array, and zero-row columns", () => {
    const result = fromColumnar(
      [
        { name: "metric", type: "NUMBER(10,0)", values: [10, 20] },
        { name: "metric", type: "NUMBER(38,6)", values: ["10.123456", "20.654321"] },
        {
          name: "counter",
          type: "uint64",
          values: new BigUint64Array([1n, 18446744073709551615n]),
        },
      ],
      { retrievedAt: FIXED_TIME },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.fields.map((f) => [f.id, f.label, f.type])).toEqual([
      ["metric", "metric", "number"],
      ["metric_2", "metric (2)", "decimal"],
      ["counter", "counter", "decimal"],
    ]);
    expect(result.value.rows[1]?.counter).toBe("18446744073709551615");

    const empty = fromColumnar(
      [
        { name: "region", type: "varchar", values: [] },
        { name: "revenue", type: "float64", values: new Float64Array(0) },
      ],
      { retrievedAt: FIXED_TIME },
    );
    expect(empty.ok).toBe(true);
    if (!empty.ok) return;
    expect(empty.value.rows).toEqual([]);
    expect(empty.value.fields.map((f) => [f.id, f.type, f.role])).toEqual([
      ["region", "string", "dimension"],
      ["revenue", "number", "measure"],
    ]);
  });
});

describe("end-to-end round-trip with suggestCharts and validateChart", () => {
  it("routes fromRows through suggestCharts + validateChart and guards IDs & high-precision decimals", () => {
    // 1. Standard regional revenue -> bar chart suggested and validated.
    const dsRes = fromRows(
      [
        { region: "East", revenue: 125000 },
        { region: "West", revenue: 98000 },
        { region: "Central", revenue: 112000 },
      ],
      {
        id: "pg-revenue",
        grain: "aggregated",
        fields: { revenue: { unit: "currency", currency: "USD", aggregation: "sum" } },
        retrievedAt: FIXED_TIME,
      },
    );
    expect(dsRes.ok).toBe(true);
    if (!dsRes.ok) return;

    const suggestions = suggestCharts(dsRes.value);
    expect(suggestions[0]?.spec.type).toBe("bar");
    expect(suggestions[0]?.requiresConfirmation).toBe(false);
    const checked = validateChart(dsRes.value, suggestions[0]!.spec);
    expect(checked.ok).toBe(true);

    // 2. Declared IDs cannot be plotted as measures.
    const idDs = fromRows(
      [
        { user_id: 101, revenue: 500 },
        { user_id: 102, revenue: 700 },
      ],
      { id: "id-guard", retrievedAt: FIXED_TIME },
    );
    expect(idDs.ok).toBe(true);
    if (!idDs.ok) return;
    const badIdSpec: ChartSpec = {
      schemaVersion: "1",
      id: "bad-id-bar",
      datasetId: "id-guard",
      title: "Bad ID measure",
      type: "bar",
      category: "user_id",
      measures: ["user_id"],
      orientation: "vertical",
      stacking: "none",
    };
    const idCheck = validateChart(idDs.value, badIdSpec);
    expect(idCheck.ok).toBe(false);
    expect(issueCodes(idCheck)).toContain("incompatible-field");

    // 3. >15-digit decimals are refused on bar charts and fall back to exact table in suggestCharts.
    const bigDecimalDs = fromRows(
      [
        { account: "Treasury", balance: "12345678901234567890.12" },
        { account: "Operating", balance: "98765432109876543210.34" },
      ],
      { id: "ledger", retrievedAt: FIXED_TIME },
    );
    expect(bigDecimalDs.ok).toBe(true);
    if (!bigDecimalDs.ok) return;

    const ledgerSuggestions = suggestCharts(bigDecimalDs.value);
    expect(ledgerSuggestions[0]?.spec.type).toBe("table");
    const badDecimalBar: ChartSpec = {
      schemaVersion: "1",
      id: "bad-decimal-bar",
      datasetId: "ledger",
      title: "Balance by account",
      type: "bar",
      category: "account",
      measures: ["balance"],
      orientation: "vertical",
      stacking: "none",
    };
    expect(issueCodes(validateChart(bigDecimalDs.value, badDecimalBar))).toContain(
      "decimal-precision",
    );
  });

  it("routes partial Cube and Metabase datasets cleanly: suggests charts, warns partial, refuses donuts", () => {
    const cubeDs = fromCubeResponse(
      {
        query: {
          limit: 3,
          timeDimensions: [{ dimension: "Orders.createdAt", granularity: "month" }],
        },
        annotation: {
          timeDimensions: { "Orders.createdAt.month": { title: "Month", type: "time" } },
          measures: {
            "Orders.revenue": {
              title: "Revenue",
              type: "number",
              format: "currency",
              aggType: "sum",
            },
          },
        },
        data: [
          { "Orders.createdAt.month": "2026-01-01T00:00:00.000", "Orders.revenue": "120000.50" },
          { "Orders.createdAt.month": "2026-02-01T00:00:00.000", "Orders.revenue": "135000.00" },
          { "Orders.createdAt.month": "2026-03-01T00:00:00.000", "Orders.revenue": "148500.25" },
        ],
      },
      {
        id: "cube-monthly",
        fields: { "Orders.revenue": { currency: "USD" } },
        retrievedAt: FIXED_TIME,
      },
    );
    expect(cubeDs.ok).toBe(true);
    if (!cubeDs.ok) return;

    const cubeSuggestions = suggestCharts(cubeDs.value);
    expect(cubeSuggestions[0]?.spec.type).toBe("line");
    const cubeLine = validateChart(cubeDs.value, cubeSuggestions[0]!.spec);
    expect(cubeLine.ok).toBe(true);
    expect(cubeLine.warnings.map((w) => w.code)).toContain("lint/partial-data");

    const mbDs = fromMetabaseDataset(
      {
        data: {
          cols: [
            { name: "region", display_name: "Region", base_type: "type/Text" },
            {
              name: "revenue",
              display_name: "Revenue",
              base_type: "type/Decimal",
              semantic_type: "type/Currency",
              settings: { currency: "USD" },
            },
          ],
          rows: [
            ["East", 125000],
            ["West", 98000],
          ],
          rows_truncated: 2,
        },
      },
      { id: "mb-truncated", retrievedAt: FIXED_TIME },
    );
    expect(mbDs.ok).toBe(true);
    if (!mbDs.ok) return;

    // Partial result refuses donut chart.
    const mbDonut: ChartSpec = {
      schemaVersion: "1",
      id: "mb-donut",
      datasetId: "mb-truncated",
      title: "Share by region",
      type: "donut",
      category: "region",
      value: "revenue",
    };
    expect(issueCodes(validateChart(mbDs.value, mbDonut))).toContain("donut-incomplete");

    // Bar chart validates with partial-data warning.
    const mbSuggestions = suggestCharts(mbDs.value);
    expect(mbSuggestions[0]?.spec.type).toBe("bar");
    const mbBar = validateChart(mbDs.value, mbSuggestions[0]!.spec);
    expect(mbBar.ok).toBe(true);
    expect(mbBar.warnings.map((w) => w.code)).toContain("lint/partial-data");
  });

  it("routes fromColumnar time-series into suggestCharts and validateChart", () => {
    const colDs = fromColumnar(
      [
        { name: "day", type: "date32", values: ["2026-04-01", "2026-04-02", "2026-04-03"] },
        { name: "sessions", type: "int32", values: new Int32Array([410, 520, 495]) },
      ],
      { id: "duckdb-sessions", retrievedAt: FIXED_TIME },
    );
    expect(colDs.ok).toBe(true);
    if (!colDs.ok) return;

    const suggestions = suggestCharts(colDs.value);
    expect(suggestions[0]?.spec.type).toBe("line");
    expect(validateChart(colDs.value, suggestions[0]!.spec).ok).toBe(true);
  });
});

describe("adapter metadata validation & pass-1 unsafe integer rejection", () => {
  it("returns clean Result issues (never throws TypeError) on non-string or malformed metadata across all adapters", () => {
    // fromColumnar: non-string type / label / name
    const colBadType = fromColumnar([
      { name: "x", type: 123 as unknown as string, values: [1, 2] },
    ]);
    expect(colBadType.ok).toBe(false);
    expect(issueCodes(colBadType)).toContain("invalid-metadata");

    const colBadLabel = fromColumnar([
      { name: "x", label: { bad: true } as unknown as string, values: [1, 2] },
    ]);
    expect(colBadLabel.ok).toBe(false);
    expect(issueCodes(colBadLabel)).toContain("invalid-metadata");

    const colBadName = fromColumnar([
      { name: 42 as unknown as string, type: "int32", values: [1, 2] },
    ]);
    expect(colBadName.ok).toBe(false);
    expect(issueCodes(colBadName)).toContain("invalid-input");

    // fromCubeResponse: non-string type, aggType, format, granularity, title
    const cubeBadType = fromCubeResponse({
      annotation: {
        measures: { "Orders.rev": { type: 123 as unknown as string } },
      },
      data: [{ "Orders.rev": 10 }],
    });
    expect(cubeBadType.ok).toBe(false);
    expect(issueCodes(cubeBadType)).toContain("invalid-metadata");

    const cubeBadAgg = fromCubeResponse({
      annotation: {
        measures: {
          "Orders.rev": { aggType: 99 as unknown as string, format: [] as unknown as string },
        },
      },
      data: [{ "Orders.rev": 10 }],
    });
    expect(cubeBadAgg.ok).toBe(false);
    expect(issueCodes(cubeBadAgg)).toContain("invalid-metadata");

    const cubeBadQuery = fromCubeResponse({
      query: {
        timeDimensions: [{ dimension: "Orders.d", granularity: 5 as unknown as string }],
      },
      data: [{ "Orders.d": "2026-01-01" }],
    });
    expect(cubeBadQuery.ok).toBe(false);
    expect(issueCodes(cubeBadQuery)).toContain("invalid-metadata");

    // fromMetabaseDataset: non-string base_type, effective_type, semantic_type, unit, name, settings
    const mbBadBaseType = fromMetabaseDataset({
      data: {
        cols: [{ name: "a", base_type: 123 as unknown as string }],
        rows: [[1]],
      },
    });
    expect(mbBadBaseType.ok).toBe(false);
    expect(issueCodes(mbBadBaseType)).toContain("invalid-metadata");

    const mbBadSemanticAndUnit = fromMetabaseDataset({
      data: {
        cols: [
          {
            name: "a",
            semantic_type: 456 as unknown as string,
            unit: { g: "month" } as unknown as string,
          },
        ],
        rows: [[1]],
      },
    });
    expect(mbBadSemanticAndUnit.ok).toBe(false);
    expect(issueCodes(mbBadSemanticAndUnit)).toContain("invalid-metadata");

    const mbBadName = fromMetabaseDataset({
      data: {
        cols: [{ name: 789 as unknown as string, base_type: "type/Text" }],
        rows: [["x"]],
      },
    });
    expect(mbBadName.ok).toBe(false);
    expect(issueCodes(mbBadName)).toContain("invalid-input");

    // fromRows: malformed options metadata (primaryKey, warnings, field override label)
    const rowsBadOpts = fromRows([{ a: 1 }], {
      primaryKey: "a" as unknown as string[],
      warnings: [{ code: 1 as unknown as string, message: 2 as unknown as string }],
      fields: { a: { label: 999 as unknown as string } },
    });
    expect(rowsBadOpts.ok).toBe(false);
    expect(issueCodes(rowsBadOpts)).toContain("invalid-metadata");
  });

  it("rejects unsafe JS integers in pass 1 before mixed-type string fallback across all adapters", () => {
    const unsafeNum = Number("9007199254740993"); // exceeds Number.MAX_SAFE_INTEGER

    const rRows = fromRows([{ col: unsafeNum }, { col: "text" }], { retrievedAt: FIXED_TIME });
    expect(rRows.ok).toBe(false);
    expect(issueCodes(rRows)).toContain("unsafe-integer");

    const rColumnar = fromColumnar([{ name: "col", values: [unsafeNum, "text"] }], {
      retrievedAt: FIXED_TIME,
    });
    expect(rColumnar.ok).toBe(false);
    expect(issueCodes(rColumnar)).toContain("unsafe-integer");

    const rCube = fromCubeResponse(
      {
        data: [{ "T.col": unsafeNum }, { "T.col": "text" }],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(rCube.ok).toBe(false);
    expect(issueCodes(rCube)).toContain("unsafe-integer");

    const rMetabase = fromMetabaseDataset(
      {
        data: {
          cols: [{ name: "col", base_type: "type/Text" }],
          rows: [[unsafeNum], ["text"]],
        },
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(rMetabase.ok).toBe(false);
    expect(issueCodes(rMetabase)).toContain("unsafe-integer");

    // Also rejects non-finite numbers mixed with strings before string fallback.
    const rMixedNaN = fromRows([{ col: Number.NaN }, { col: "text" }], {
      retrievedAt: FIXED_TIME,
    });
    expect(rMixedNaN.ok).toBe(false);
    expect(issueCodes(rMixedNaN)).toContain("non-finite-number");
  });

  it("normalizes synthetic Supabase row arrays with explicit grain, units, and partial completeness", () => {
    const supabaseRows = [
      { month: "2026-01-01", region: "North", revenue: "1250.50", orders: 14 },
      { month: "2026-02-01", region: "South", revenue: "980.00", orders: 9 },
    ];
    const totalCount = 5;
    const result = fromRows(supabaseRows, {
      id: "supabase-monthly-region-revenue",
      retrievedAt: FIXED_TIME,
      grain: "aggregated",
      primaryKey: ["month", "region"],
      completeness: {
        status: totalCount > supabaseRows.length ? "partial" : "complete",
        totalRows: totalCount,
        reason: "limit",
      },
      fields: {
        month: { timeGrain: "month", label: "Month" },
        revenue: { unit: "currency", currency: "USD", aggregation: "sum" },
        orders: { unit: "count", aggregation: "count" },
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.grain).toBe("aggregated");
    expect(result.value.primaryKey).toEqual(["month", "region"]);
    expect(result.value.completeness).toEqual({
      status: "partial",
      returnedRows: 2,
      totalRows: 5,
      reason: "limit",
    });
    expect(result.value.rows).toHaveLength(2);
    const revenue = result.value.fields.find((f) => f.id === "revenue");
    expect(revenue?.currency).toBe("USD");
    expect(revenue?.type).toBe("decimal");
  });

  it("normalizes synthetic SQLite grouped rows with explicit grain, primaryKey, and units", () => {
    const sqliteRows = [
      { region: "East", revenue_cents: 120000, orders: 12 },
      { region: "West", revenue_cents: 45000, orders: 5 },
    ];
    const result = fromRows(sqliteRows, {
      id: "sqlite-regional-orders",
      retrievedAt: FIXED_TIME,
      grain: "aggregated",
      primaryKey: ["region"],
      completeness: { status: "complete", totalRows: sqliteRows.length },
      fields: {
        revenue_cents: { unit: "count", label: "Revenue (cents)", aggregation: "sum" },
        orders: { unit: "count", aggregation: "count" },
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.grain).toBe("aggregated");
    expect(result.value.primaryKey).toEqual(["region"]);
    expect(result.value.completeness).toEqual({
      status: "complete",
      returnedRows: 2,
      totalRows: 2,
    });
    expect(result.value.rows).toHaveLength(2);
    const orders = result.value.fields.find((f) => f.id === "orders");
    expect(orders?.unit).toBe("count");
  });
});
