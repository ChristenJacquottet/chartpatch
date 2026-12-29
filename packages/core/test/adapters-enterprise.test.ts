import { describe, expect, it } from "vitest";
import {
  type BigQueryQueryResultsPayload,
  type ChartSpec,
  type DatabricksGenieQueryResult,
  formatValue,
  fromBigQueryResult,
  fromDatabricksGenieResult,
  fromSnowflakeResult,
  type SnowflakeSqlResult,
  suggestCharts,
  validateChart,
  validateDataset,
} from "../src/index.js";

const FIXED_TIME = "2026-12-28T18:00:00Z";

const issueCodes = (r: { ok: boolean; issues?: { code: string }[] }) =>
  "issues" in r && r.issues ? r.issues.map((i) => i.code) : [];

describe("fromSnowflakeResult", () => {
  it("normalizes Snowflake SQL REST API v2 payloads including epoch days, timestamps, fixed decimals, large ints, nulls, and Cortex Analyst metadata", () => {
    // Synthetic payload modeled on Snowflake POST /api/v2/statements + Cortex Analyst metadata.
    const payload: SnowflakeSqlResult = {
      code: "090001",
      sqlState: "00000",
      statementHandle: "01b8a42c-0001-2345-0000-000012345678",
      message: "Statement executed successfully.",
      sql: "SELECT region, report_date, event_ntz, event_ltz, event_tz, is_verified, order_count, big_counter, exact_revenue, conversion_rate, customer_id FROM analytics.public.sales_summary",
      verifiedQueryUsed: {
        name: "Regional Revenue Summary",
        question: "What is regional revenue?",
        verified_by: "DataTeam",
      },
      requestId: "cortex-req-75d343ee-699c-483f",
      resultSetMetaData: {
        numRows: 3,
        format: "jsonv2",
        partitionInfo: [{ rowCount: 3, uncompressedSize: 512 }],
        rowType: [
          {
            name: "Region Name",
            type: "text",
            nullable: false,
            database: "ANALYTICS",
            schema: "PUBLIC",
            table: "SALES_SUMMARY",
          },
          { name: "REPORT_DATE", type: "date", nullable: false },
          { name: "EVENT_NTZ", type: "timestamp_ntz", nullable: true },
          { name: "EVENT_LTZ", type: "timestamp_ltz", nullable: true },
          { name: "EVENT_TZ", type: "timestamp_tz", nullable: true },
          { name: "IS_VERIFIED", type: "boolean", nullable: true },
          { name: "ORDER_COUNT", type: "fixed", precision: 38, scale: 0, nullable: true },
          { name: "BIG_COUNTER", type: "fixed", precision: 38, scale: 0, nullable: false },
          { name: "EXACT_REVENUE", type: "fixed", precision: 38, scale: 4, nullable: true },
          { name: "CONVERSION_RATE", type: "real", nullable: true },
          { name: "CUSTOMER_ID", type: "fixed", precision: 38, scale: 0, nullable: false },
        ],
      },
      data: [
        [
          "North America",
          "20454", // 2026-01-01 (epoch days)
          "1767225600.000000000", // 2026-01-01T00:00:00Z
          "1767225600.250000000", // 2026-01-01T00:00:00.25Z
          "1735689600.123456789 1500", // 2025-01-01T01:00:00.123456789+01:00 (1500 - 1440 = +60m)
          "true",
          "420",
          "9007199254740993", // 2^53 + 1: must stay exact decimal string
          "12345678901234567.8901", // >15 significant digits: must stay exact decimal string
          "1.25e-1",
          "10001",
        ],
        [
          "EMEA",
          "2026-01-02", // already-ISO calendar date
          "2026-01-02T14:30:00Z",
          "1735689600.000000000",
          "1735689600.000000000 1140", // 1140 - 1440 = -300m (-05:00) -> 2024-12-31T19:00:00-05:00
          "false",
          null, // null preserved verbatim, never coerced to 0
          "9007199254740995",
          null,
          "0.085",
          "10002",
        ],
        [
          "APAC",
          "-1", // 1969-12-31 (pre-epoch negative days)
          null,
          null,
          null,
          null,
          "0",
          "-9007199254740993",
          "0.0000",
          "0",
          "10003",
        ],
      ],
    };

    const res = fromSnowflakeResult(payload, {
      id: "sf-regional-sales",
      grain: "aggregated",
      fields: {
        // Explicit field timeZone required for timezone-naive TIMESTAMP_NTZ (SPEC §7.1).
        EVENT_NTZ: { timeZone: "America/New_York" },
      },
      retrievedAt: FIXED_TIME,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // Must round-trip cleanly through validateDataset.
    const validated = validateDataset(res.value);
    expect(validated.ok).toBe(true);

    const byId = new Map(res.value.fields.map((f) => [f.id, f]));
    expect(byId.get("Region_Name")).toMatchObject({
      label: "Region Name",
      type: "string",
      role: "dimension",
      nullable: false,
      originalColumnId: "Region Name",
    });
    expect(byId.get("REPORT_DATE")).toMatchObject({ type: "date", role: "dimension" });
    expect(byId.get("EVENT_NTZ")).toMatchObject({
      type: "datetime",
      role: "dimension",
      timeZone: "America/New_York",
    });
    expect(byId.get("EVENT_LTZ")).toMatchObject({ type: "datetime", role: "dimension" });
    expect(byId.get("EVENT_TZ")).toMatchObject({ type: "datetime", role: "dimension" });
    expect(byId.get("IS_VERIFIED")).toMatchObject({ type: "boolean", role: "dimension" });
    expect(byId.get("ORDER_COUNT")).toMatchObject({
      type: "number",
      role: "measure",
      nullable: true,
    });
    expect(byId.get("BIG_COUNTER")).toMatchObject({
      type: "decimal",
      role: "measure",
      nullable: false,
    });
    expect(byId.get("EXACT_REVENUE")).toMatchObject({
      type: "decimal",
      role: "measure",
      nullable: true,
    });
    expect(byId.get("CONVERSION_RATE")).toMatchObject({ type: "number", role: "measure" });
    // Declared ID column stays dimension.
    expect(byId.get("CUSTOMER_ID")).toMatchObject({ type: "number", role: "dimension" });

    expect(res.value.rows[0]).toEqual({
      Region_Name: "North America",
      REPORT_DATE: "2026-01-01",
      EVENT_NTZ: "2026-01-01T00:00:00",
      EVENT_LTZ: "2026-01-01T00:00:00.25Z",
      EVENT_TZ: "2025-01-01T01:00:00.123456789+01:00",
      IS_VERIFIED: true,
      ORDER_COUNT: 420,
      BIG_COUNTER: "9007199254740993",
      EXACT_REVENUE: "12345678901234567.8901",
      CONVERSION_RATE: 0.125,
      CUSTOMER_ID: 10001,
    });
    expect(res.value.rows[1]).toEqual({
      Region_Name: "EMEA",
      REPORT_DATE: "2026-01-02",
      EVENT_NTZ: "2026-01-02T14:30:00Z",
      EVENT_LTZ: "2025-01-01T00:00:00Z",
      EVENT_TZ: "2024-12-31T19:00:00-05:00",
      IS_VERIFIED: false,
      ORDER_COUNT: null,
      BIG_COUNTER: "9007199254740995",
      EXACT_REVENUE: null,
      CONVERSION_RATE: 0.085,
      CUSTOMER_ID: 10002,
    });
    expect(res.value.rows[2]).toEqual({
      Region_Name: "APAC",
      REPORT_DATE: "1969-12-31",
      EVENT_NTZ: null,
      EVENT_LTZ: null,
      EVENT_TZ: null,
      IS_VERIFIED: null,
      ORDER_COUNT: 0,
      BIG_COUNTER: "-9007199254740993",
      EXACT_REVENUE: "0.0000",
      CONVERSION_RATE: 0,
      CUSTOMER_ID: 10003,
    });

    // Cortex Analyst provenance preserved cleanly with closed constant labels (no SQL/PII leakage).
    expect(res.value.source).toEqual({
      provider: "custom",
      retrievedAt: FIXED_TIME,
      resourceRef: "cortex-req-75d343ee-699c-483f",
      modelLabel: "Snowflake Cortex Analyst (verified)",
      resourceLabel: "Snowflake Cortex Analyst",
    });
    expect(JSON.stringify(res.value)).not.toContain("SELECT region");
    expect(res.value.completeness).toEqual({
      status: "complete",
      returnedRows: 3,
      totalRows: 3,
    });

    // Chart validation works on safe measures and refuses >15-digit decimal plotting.
    const barOk = validateChart(res.value, {
      schemaVersion: "1",
      id: "sf-orders-bar",
      datasetId: "sf-regional-sales",
      title: "Orders by region",
      type: "bar",
      category: "Region_Name",
      measures: ["ORDER_COUNT"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(barOk.ok).toBe(true);

    const barBigDec = validateChart(res.value, {
      schemaVersion: "1",
      id: "sf-exact-bar",
      datasetId: "sf-regional-sales",
      title: "Exact revenue by region",
      type: "bar",
      category: "Region_Name",
      measures: ["EXACT_REVENUE"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(barBigDec.ok).toBe(false);
    expect(issueCodes(barBigDec)).toContain("decimal-precision");
  });

  it("marks multi-partition Snowflake responses and numRows > data.length honestly as partial and blocks donuts", () => {
    const multiPartition: SnowflakeSqlResult = {
      code: "090001",
      sqlState: "00000",
      statementHandle: "01b8a42c-multi-part",
      resultSetMetaData: {
        numRows: 12500,
        format: "jsonv2",
        partitionInfo: [
          { rowCount: 2, uncompressedSize: 128 },
          { rowCount: 12498, uncompressedSize: 800000 },
        ],
        rowType: [
          { name: "REGION", type: "text", nullable: false },
          { name: "REVENUE", type: "fixed", precision: 12, scale: 2, nullable: false },
        ],
      },
      data: [
        ["East", "125000.50"],
        ["West", "98000.25"],
      ],
    };

    const res = fromSnowflakeResult(multiPartition, {
      id: "sf-multi-part",
      retrievedAt: FIXED_TIME,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.value).ok).toBe(true);
    expect(res.value.completeness).toEqual({
      status: "partial",
      returnedRows: 2,
      totalRows: 12500,
      reason: "limit",
    });
    expect(res.value.source).toMatchObject({
      provider: "custom",
      resourceRef: "01b8a42c-multi-part",
      modelLabel: "Snowflake SQL",
      resourceLabel: "Snowflake query",
    });

    // Partial result must refuse donut chart and warn on bar chart.
    const donutSpec: ChartSpec = {
      schemaVersion: "1",
      id: "sf-donut",
      datasetId: "sf-multi-part",
      title: "Share by region",
      type: "donut",
      category: "REGION",
      value: "REVENUE",
    };
    expect(issueCodes(validateChart(res.value, donutSpec))).toContain("donut-incomplete");

    const barSpec: ChartSpec = {
      schemaVersion: "1",
      id: "sf-bar",
      datasetId: "sf-multi-part",
      title: "Revenue by region",
      type: "bar",
      category: "REGION",
      measures: ["REVENUE"],
      orientation: "vertical",
      stacking: "none",
    };
    const barCheck = validateChart(res.value, barSpec);
    expect(barCheck.ok).toBe(true);
    expect(barCheck.warnings.map((w) => w.code)).toContain("lint/partial-data");

    // Multi-partition even without `numRows` sums `partitionInfo` rowCount.
    const noNumRows = fromSnowflakeResult(
      {
        resultSetMetaData: {
          partitionInfo: [{ rowCount: 1 }, { rowCount: 49 }],
          rowType: [
            { name: "REGION", type: "text" },
            { name: "REVENUE", type: "fixed", scale: 0 },
          ],
        },
        data: [["East", "100"]],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(noNumRows.ok).toBe(true);
    if (!noNumRows.ok) return;
    expect(noNumRows.value.completeness).toEqual({
      status: "partial",
      returnedRows: 1,
      totalRows: 50,
      reason: "limit",
    });
  });

  it("supports explicit timeZone override on timestamp_ntz, epoch day 19723, and empty 0-row results", () => {
    const res = fromSnowflakeResult(
      {
        resultSetMetaData: {
          numRows: 1,
          rowType: [
            { name: "DAY", type: "date" },
            { name: "WALL_TS", type: "timestamp_ntz" },
          ],
        },
        data: [["19723", "1704067200.000000000"]],
      },
      {
        fields: { WALL_TS: { timeZone: "America/New_York" } },
        retrievedAt: FIXED_TIME,
      },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.value).ok).toBe(true);
    expect(res.value.rows[0]).toEqual({
      DAY: "2024-01-01",
      WALL_TS: "2024-01-01T00:00:00",
    });
    expect(res.value.fields[1]?.timeZone).toBe("America/New_York");

    const empty = fromSnowflakeResult(
      {
        resultSetMetaData: {
          numRows: 0,
          rowType: [
            { name: "REGION", type: "text" },
            { name: "AMOUNT", type: "fixed", scale: 2 },
          ],
        },
        data: [],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(empty.ok).toBe(true);
    if (!empty.ok) return;
    expect(empty.value.rows).toEqual([]);
    expect(empty.value.fields[1]?.type).toBe("decimal");

    // Pre-epoch negative fractional timestamp_tz + UTC offset (1440) + snake_case Cortex aliases + caller source override.
    const tzEdge = fromSnowflakeResult(
      {
        request_id: "cortex-snake-req-1",
        verified_query_used: true,
        resultSetMetaData: {
          numRows: 2,
          rowType: [
            { name: "TS_TZ", type: "timestamp_tz" },
            { name: "CNT", type: "fixed", scale: 0 },
          ],
        },
        data: [
          ["-0.500000000 1500", "42"],
          ["1735689600.000000000 1440", "9007199254740993"],
        ],
      },
      {
        source: { resourceLabel: "Finance Semantic View" },
        retrievedAt: FIXED_TIME,
      },
    );
    expect(tzEdge.ok).toBe(true);
    if (!tzEdge.ok) return;
    expect(validateDataset(tzEdge.value).ok).toBe(true);
    expect(tzEdge.value.rows).toEqual([
      { TS_TZ: "1970-01-01T00:59:59.5+01:00", CNT: "42" },
      { TS_TZ: "2025-01-01T00:00:00Z", CNT: "9007199254740993" },
    ]);
    expect(tzEdge.value.fields[1]?.type).toBe("decimal");
    expect(tzEdge.value.source).toEqual({
      provider: "custom",
      retrievedAt: FIXED_TIME,
      resourceRef: "cortex-snake-req-1",
      modelLabel: "Snowflake Cortex Analyst (verified)",
      resourceLabel: "Finance Semantic View",
    });
  });

  it("returns structured issues on async/failed/malformed Snowflake payloads without throwing", () => {
    // HTTP 202 async execution in progress.
    const asyncPending = fromSnowflakeResult({
      code: "333334",
      statementHandle: "01b8a42c-async",
      statementStatusUrl: "/api/v2/statements/01b8a42c-async",
      message: "Asynchronous execution in progress.",
    });
    expect(asyncPending.ok).toBe(false);
    expect(issueCodes(asyncPending)).toEqual(["upstream-pending"]);

    // SQL execution failure.
    const sqlErr = fromSnowflakeResult({
      code: "002003",
      sqlState: "42S02",
      message: "SQL compilation error: Object does not exist.",
    });
    expect(sqlErr.ok).toBe(false);
    expect(issueCodes(sqlErr)).toEqual(["upstream-error"]);

    // Malformed payloads & poison column names.
    expect(issueCodes(fromSnowflakeResult(null as unknown as SnowflakeSqlResult))).toEqual([
      "invalid-input",
    ]);
    expect(
      issueCodes(
        fromSnowflakeResult({
          resultSetMetaData: { rowType: [{ name: "__proto__", type: "text" }] },
          data: [["x"]],
        }),
      ),
    ).toContain("unsafe-key");
    expect(
      issueCodes(
        fromSnowflakeResult({
          resultSetMetaData: {
            rowType: [
              { name: "A", type: "text" },
              { name: "B", type: "fixed", scale: 0 },
            ],
          },
          data: [["only-one-cell"]],
        }),
      ),
    ).toEqual(["ragged-columns"]);
    expect(
      issueCodes(
        fromSnowflakeResult({
          resultSetMetaData: { rowType: [{ name: "SCORE", type: "real" }] },
          data: [["NaN"]],
        }),
      ),
    ).toContain("non-finite-number");
    expect(
      issueCodes(
        fromSnowflakeResult({
          resultSetMetaData: { rowType: [{ name: "BIG", type: "fixed", scale: 0 }] },
          data: [[2 ** 60]],
        }),
      ),
    ).toContain("unsafe-integer");
  });
});

describe("fromDatabricksGenieResult", () => {
  it("normalizes wrapped Genie statement_response with DECIMAL, large LONG, nulls, dates, timestamps, and column position ordering", () => {
    // Synthetic payload matching GET /api/2.0/genie/spaces/{id}/.../query-result.
    const geniePayload: DatabricksGenieQueryResult = {
      statement_response: {
        statement_id: "01ef9a57-ad5e-1333-8e76-8c718723abf2",
        status: { state: "SUCCEEDED" },
        manifest: {
          format: "JSON_ARRAY",
          total_row_count: 3,
          total_chunk_count: 1,
          truncated: false,
          schema: {
            column_count: 8,
            columns: [
              // Deliberately shuffled `position` to verify position-based column alignment.
              {
                name: "total_revenue",
                position: 2,
                type_name: "DECIMAL",
                type_text: "DECIMAL(38,4)",
              },
              { name: "region", position: 0, type_name: "STRING", type_text: "STRING" },
              { name: "report_date", position: 1, type_name: "DATE", type_text: "DATE" },
              { name: "event_count", position: 3, type_name: "LONG", type_text: "BIGINT" },
              { name: "small_orders", position: 4, type_name: "INT", type_text: "INT" },
              { name: "ratio", position: 5, type_name: "DOUBLE", type_text: "DOUBLE" },
              { name: "updated_at", position: 6, type_name: "TIMESTAMP", type_text: "TIMESTAMP" },
              { name: "is_active", position: 7, type_name: "BOOLEAN", type_text: "BOOLEAN" },
            ],
          },
        },
        result: {
          chunk_index: 0,
          row_offset: 0,
          row_count: 3,
          data_array: [
            [
              "North America",
              "2026-01-01",
              "12345678901234567.8901",
              "9007199254740993",
              "340",
              "0.425",
              "2026-01-01T12:30:00.000Z",
              "true",
            ],
            [
              "EMEA",
              "2026-01-02",
              "98765.4300",
              "9007199254740995",
              null,
              null,
              "2026-01-02 09:15:00+00:00",
              "false",
            ],
            ["APAC", "2026-01-03", null, "42", "0", "1.5E2", null, null],
          ],
        },
      },
    };

    const res = fromDatabricksGenieResult(geniePayload, {
      id: "dbx-genie-sales",
      grain: "aggregated",
      retrievedAt: FIXED_TIME,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.value).ok).toBe(true);

    // Fields ordered by `position`: 0..7.
    expect(res.value.fields.map((f) => f.id)).toEqual([
      "region",
      "report_date",
      "total_revenue",
      "event_count",
      "small_orders",
      "ratio",
      "updated_at",
      "is_active",
    ]);

    const byId = new Map(res.value.fields.map((f) => [f.id, f]));
    expect(byId.get("region")).toMatchObject({
      type: "string",
      role: "dimension",
      nullable: false,
    });
    expect(byId.get("report_date")).toMatchObject({ type: "date", role: "dimension" });
    expect(byId.get("total_revenue")).toMatchObject({
      type: "decimal",
      role: "measure",
      nullable: true,
    });
    expect(byId.get("event_count")).toMatchObject({
      type: "decimal",
      role: "measure",
      nullable: false,
    });
    expect(byId.get("small_orders")).toMatchObject({
      type: "number",
      role: "measure",
      nullable: true,
    });
    expect(byId.get("ratio")).toMatchObject({ type: "number", role: "measure", nullable: true });
    expect(byId.get("updated_at")).toMatchObject({
      type: "datetime",
      role: "dimension",
      nullable: true,
    });
    expect(byId.get("is_active")).toMatchObject({
      type: "boolean",
      role: "dimension",
      nullable: true,
    });

    expect(res.value.rows[0]).toEqual({
      region: "North America",
      report_date: "2026-01-01",
      total_revenue: "12345678901234567.8901",
      event_count: "9007199254740993",
      small_orders: 340,
      ratio: 0.425,
      updated_at: "2026-01-01T12:30:00.000Z",
      is_active: true,
    });
    expect(res.value.rows[1]).toEqual({
      region: "EMEA",
      report_date: "2026-01-02",
      total_revenue: "98765.4300",
      event_count: "9007199254740995",
      small_orders: null,
      ratio: null,
      updated_at: "2026-01-02T09:15:00+00:00",
      is_active: false,
    });
    expect(res.value.rows[2]).toEqual({
      region: "APAC",
      report_date: "2026-01-03",
      total_revenue: null,
      event_count: "42",
      small_orders: 0,
      ratio: 150,
      updated_at: null,
      is_active: null,
    });

    expect(res.value.completeness).toEqual({
      status: "complete",
      returnedRows: 3,
      totalRows: 3,
    });
    expect(res.value.source).toEqual({
      provider: "custom",
      retrievedAt: FIXED_TIME,
      modelLabel: "Databricks AI/BI Genie",
      resourceRef: "01ef9a57-ad5e-1333-8e76-8c718723abf2",
    });

    const chartCheck = validateChart(res.value, {
      schemaVersion: "1",
      id: "dbx-bar",
      datasetId: "dbx-genie-sales",
      title: "Small orders by region",
      type: "bar",
      category: "region",
      measures: ["small_orders"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(chartCheck.ok).toBe(true);
  });

  it("accepts unwrapped SQL Statement Execution responses and detects truncated / partial results honestly", () => {
    // Direct unwrapped `{ status, manifest, result }` with `truncated: true`.
    const truncatedRes = fromDatabricksGenieResult(
      {
        statement_id: "01ef-direct-stmt",
        status: { state: "SUCCEEDED" },
        manifest: {
          total_row_count: 50000,
          truncated: true,
          schema: {
            columns: [
              { name: "Quarter", position: 0, type_name: "STRING" },
              { name: "Net Sales", position: 1, type_name: "DECIMAL" },
            ],
          },
        },
        result: {
          data_array: [
            ["Q1", "450000.00"],
            ["Q2", "510000.50"],
          ],
        },
      },
      { id: "dbx-truncated", retrievedAt: FIXED_TIME },
    );

    expect(truncatedRes.ok).toBe(true);
    if (!truncatedRes.ok) return;
    expect(validateDataset(truncatedRes.value).ok).toBe(true);
    expect(truncatedRes.value.completeness).toEqual({
      status: "partial",
      returnedRows: 2,
      totalRows: 50000,
      reason: "limit",
    });
    expect(truncatedRes.value.source).toMatchObject({
      modelLabel: "Databricks SQL",
      resourceRef: "01ef-direct-stmt",
    });
    expect(truncatedRes.value.fields[1]).toMatchObject({
      id: "Net_Sales",
      originalColumnId: "Net Sales",
      type: "decimal",
    });

    // Truncated result refuses donut chart.
    expect(
      issueCodes(
        validateChart(truncatedRes.value, {
          schemaVersion: "1",
          id: "dbx-donut",
          datasetId: "dbx-truncated",
          title: "Sales share",
          type: "donut",
          category: "Quarter",
          value: "Net_Sales",
        }),
      ),
    ).toContain("donut-incomplete");

    // `truncated: true` even when total_row_count equals data_array.length still marks partial.
    const truncatedSameCount = fromDatabricksGenieResult(
      {
        manifest: {
          total_row_count: 2,
          truncated: true,
          schema: {
            columns: [
              { name: "k", type_name: "STRING" },
              { name: "v", type_name: "INT" },
            ],
          },
        },
        result: {
          data_array: [
            ["a", "1"],
            ["b", "2"],
          ],
        },
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(truncatedSameCount.ok).toBe(true);
    if (!truncatedSameCount.ok) return;
    expect(truncatedSameCount.value.completeness).toEqual({
      status: "partial",
      returnedRows: 2,
      reason: "limit",
    });

    // `total_row_count > data_array.length` even when `truncated: false` marks partial.
    const partialChunk = fromDatabricksGenieResult(
      {
        manifest: {
          total_row_count: 250,
          total_chunk_count: 3,
          truncated: false,
          schema: {
            columns: [
              { name: "k", type_name: "STRING" },
              { name: "v", type_name: "INT" },
            ],
          },
        },
        result: {
          chunk_index: 0,
          next_chunk_index: 1,
          data_array: [["a", "10"]],
        },
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(partialChunk.ok).toBe(true);
    if (!partialChunk.ok) return;
    expect(partialChunk.value.completeness).toEqual({
      status: "partial",
      returnedRows: 1,
      totalRows: 250,
      reason: "limit",
    });

    // Zero-row Databricks query with omitted `data_array`.
    const zeroRows = fromDatabricksGenieResult(
      {
        status: { state: "SUCCEEDED" },
        manifest: {
          total_row_count: 0,
          truncated: false,
          schema: {
            columns: [
              { name: "region", type_name: "STRING" },
              { name: "revenue", type_name: "DECIMAL" },
            ],
          },
        },
        result: {},
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(zeroRows.ok).toBe(true);
    if (!zeroRows.ok) return;
    expect(zeroRows.value.rows).toEqual([]);
    expect(zeroRows.value.completeness).toEqual({
      status: "complete",
      returnedRows: 0,
      totalRows: 0,
    });
  });

  it("returns structured errors on FAILED/CANCELED/PENDING/CLOSED states, EXTERNAL_LINKS, and malformed payloads", () => {
    for (const [state, expectedCode] of [
      ["FAILED", "upstream-error"],
      ["CANCELED", "upstream-error"],
      ["CLOSED", "upstream-error"],
      ["PENDING", "upstream-pending"],
      ["RUNNING", "upstream-pending"],
    ] as const) {
      const res = fromDatabricksGenieResult({
        statement_response: {
          status: {
            state,
            error: { error_code: "BAD_REQUEST", message: "Sensitive SQL details" },
          },
        },
      });
      expect(res.ok).toBe(false);
      expect(issueCodes(res)).toEqual([expectedCode]);
      // Never echo raw upstream error message.
      if (!res.ok) {
        expect(res.issues[0]?.message).not.toContain("Sensitive SQL details");
      }
    }

    const externalLinks = fromDatabricksGenieResult({
      status: { state: "SUCCEEDED" },
      manifest: {
        total_row_count: 1000,
        schema: { columns: [{ name: "a", type_name: "STRING" }] },
      },
      result: {
        external_links: [{ external_link: "https://example.invalid/chunk-0" }],
      },
    });
    expect(externalLinks.ok).toBe(false);
    expect(issueCodes(externalLinks)).toEqual(["unsupported-disposition"]);

    expect(
      issueCodes(fromDatabricksGenieResult(null as unknown as DatabricksGenieQueryResult)),
    ).toEqual(["invalid-input"]);
    expect(
      issueCodes(
        fromDatabricksGenieResult({
          manifest: {
            schema: { columns: [{ name: "constructor", type_name: "STRING" }] },
          },
          result: { data_array: [["bad"]] },
        }),
      ),
    ).toContain("unsafe-key");
    expect(
      issueCodes(
        fromDatabricksGenieResult({
          manifest: {
            schema: {
              columns: [
                { name: "a", position: 0, type_name: "STRING" },
                { name: "b", position: 0, type_name: "INT" },
              ],
            },
          },
          result: { data_array: [["x", "1"]] },
        }),
      ),
    ).toContain("invalid-metadata");
    expect(
      issueCodes(
        fromDatabricksGenieResult({
          manifest: {
            schema: { columns: [{ name: "x", type_name: "FLOAT" }] },
          },
          result: { data_array: [["-Infinity"]] },
        }),
      ),
    ).toContain("non-finite-number");
  });
});

describe("fromBigQueryResult", () => {
  it("normalizes jobs.getQueryResults with NUMERIC, BIGNUMERIC, large INT64, scientific-notation TIMESTAMP, DATETIME, DATE, BOOL, and nulls", () => {
    // Synthetic payload modeled on BigQuery REST v2 jobs.getQueryResults.
    const bqPayload: BigQueryQueryResultsPayload = {
      kind: "bigquery#getQueryResultsResponse",
      jobComplete: true,
      totalRows: "3",
      jobReference: {
        projectId: "analytics-prod",
        jobId: "job_abc123xyz",
        location: "US",
      },
      schema: {
        fields: [
          { name: "region", type: "STRING", mode: "REQUIRED" },
          { name: "report_date", type: "DATE", mode: "REQUIRED" },
          { name: "event_ts", type: "TIMESTAMP", mode: "NULLABLE" },
          { name: "local_dt", type: "DATETIME", mode: "NULLABLE" },
          { name: "is_enterprise", type: "BOOL", mode: "NULLABLE" },
          { name: "order_count", type: "INT64", mode: "NULLABLE" },
          { name: "event_seq", type: "INTEGER", mode: "REQUIRED" },
          { name: "exact_numeric", type: "NUMERIC", mode: "NULLABLE" },
          { name: "ledger_bignumeric", type: "BIGNUMERIC", mode: "NULLABLE" },
          { name: "avg_score", type: "FLOAT64", mode: "NULLABLE" },
          { name: "account_id", type: "INT64", mode: "REQUIRED" },
        ],
      },
      rows: [
        {
          f: [
            { v: "North America" },
            { v: "2026-01-01" },
            { v: "1.7672256E9" }, // 2026-01-01T00:00:00Z (scientific notation epoch seconds)
            { v: "2026-01-01T08:30:00" },
            { v: "true" },
            { v: "512" },
            { v: "9007199254740993" }, // > MAX_SAFE_INTEGER -> decimal string
            { v: "12345678901234567.8901" }, // exact NUMERIC
            { v: "12345678901234567890123456789.123456789" }, // exact BIGNUMERIC
            { v: "9.85E-1" },
            { v: "7001" },
          ],
        },
        {
          f: [
            { v: "EMEA" },
            { v: "2026-01-02" },
            { v: "1.7356896E9" }, // 2025-01-01T00:00:00Z
            { v: "2026-01-02 14:45:30" },
            { v: "false" },
            { v: null },
            { v: "9007199254740995" },
            { v: null },
            { v: "-98765432109876543210.50" },
            { v: null },
            { v: "7002" },
          ],
        },
        {
          f: [
            { v: "APAC" },
            { v: "2026-01-03" },
            { v: "1672531199.123456" }, // fractional epoch seconds -> 2022-12-31T23:59:59.123456Z
            { v: null },
            { v: null },
            { v: "0" },
            { v: "-9223372036854775808" }, // INT64 min
            { v: "0.00" },
            { v: null },
            { v: "0" },
            { v: "7003" },
          ],
        },
      ],
    };

    const res = fromBigQueryResult(bqPayload, {
      id: "bq-enterprise-sales",
      grain: "aggregated",
      fields: {
        // Explicit field timeZone required for timezone-naive BigQuery DATETIME (SPEC §7.1).
        local_dt: { timeZone: "America/Los_Angeles" },
      },
      retrievedAt: FIXED_TIME,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.value).ok).toBe(true);

    const byId = new Map(res.value.fields.map((f) => [f.id, f]));
    expect(byId.get("region")).toMatchObject({
      type: "string",
      role: "dimension",
      nullable: false,
    });
    expect(byId.get("report_date")).toMatchObject({
      type: "date",
      role: "dimension",
      nullable: false,
    });
    expect(byId.get("event_ts")).toMatchObject({
      type: "datetime",
      role: "dimension",
      nullable: true,
    });
    expect(byId.get("local_dt")).toMatchObject({
      type: "datetime",
      role: "dimension",
      nullable: true,
      timeZone: "America/Los_Angeles",
    });
    expect(byId.get("is_enterprise")).toMatchObject({
      type: "boolean",
      role: "dimension",
      nullable: true,
    });
    expect(byId.get("order_count")).toMatchObject({
      type: "number",
      role: "measure",
      nullable: true,
    });
    expect(byId.get("event_seq")).toMatchObject({
      type: "decimal",
      role: "measure",
      nullable: false,
    });
    expect(byId.get("exact_numeric")).toMatchObject({
      type: "decimal",
      role: "measure",
      nullable: true,
    });
    expect(byId.get("ledger_bignumeric")).toMatchObject({
      type: "decimal",
      role: "measure",
      nullable: true,
    });
    expect(byId.get("avg_score")).toMatchObject({
      type: "number",
      role: "measure",
      nullable: true,
    });
    expect(byId.get("account_id")).toMatchObject({
      type: "number",
      role: "dimension",
      nullable: false,
    });

    expect(res.value.rows[0]).toEqual({
      region: "North America",
      report_date: "2026-01-01",
      event_ts: "2026-01-01T00:00:00Z",
      local_dt: "2026-01-01T08:30:00",
      is_enterprise: true,
      order_count: 512,
      event_seq: "9007199254740993",
      exact_numeric: "12345678901234567.8901",
      ledger_bignumeric: "12345678901234567890123456789.123456789",
      avg_score: 0.985,
      account_id: 7001,
    });
    expect(res.value.rows[1]).toEqual({
      region: "EMEA",
      report_date: "2026-01-02",
      event_ts: "2025-01-01T00:00:00Z",
      local_dt: "2026-01-02T14:45:30",
      is_enterprise: false,
      order_count: null,
      event_seq: "9007199254740995",
      exact_numeric: null,
      ledger_bignumeric: "-98765432109876543210.50",
      avg_score: null,
      account_id: 7002,
    });
    expect(res.value.rows[2]).toEqual({
      region: "APAC",
      report_date: "2026-01-03",
      event_ts: "2022-12-31T23:59:59.123456Z",
      local_dt: null,
      is_enterprise: null,
      order_count: 0,
      event_seq: "-9223372036854775808",
      exact_numeric: "0.00",
      ledger_bignumeric: null,
      avg_score: 0,
      account_id: 7003,
    });

    expect(res.value.completeness).toEqual({
      status: "complete",
      returnedRows: 3,
      totalRows: 3,
    });
    expect(res.value.source).toEqual({
      provider: "custom",
      retrievedAt: FIXED_TIME,
      modelLabel: "BigQuery SQL",
      resourceRef: "analytics-prod:job_abc123xyz",
    });

    // End-to-end suggestCharts + validateChart works cleanly, and >15-digit NUMERIC/BIGNUMERIC refuse bar plotting.
    const suggestions = suggestCharts(res.value);
    expect(suggestions.length).toBeGreaterThan(0);
    expect(validateChart(res.value, suggestions[0]!.spec).ok).toBe(true);

    const bigNumBar = validateChart(res.value, {
      schemaVersion: "1",
      id: "bq-bignum-bar",
      datasetId: "bq-enterprise-sales",
      title: "Ledger by region",
      type: "bar",
      category: "region",
      measures: ["ledger_bignumeric"],
      orientation: "vertical",
      stacking: "none",
    });
    expect(bigNumBar.ok).toBe(false);
    expect(issueCodes(bigNumBar)).toContain("decimal-precision");
  });

  it("marks pageToken and BigInt(totalRows) > rows.length honestly as partial, handles huge uint64 totalRows, and supports 0-row omitted rows", () => {
    // 1. pageToken present.
    const paged = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "10000",
        pageToken: "BIH5A2NEXTPAGE",
        schema: {
          fields: [
            { name: "category", type: "STRING" },
            { name: "revenue", type: "NUMERIC" },
          ],
        },
        rows: [
          { f: [{ v: "SaaS" }, { v: "45000.00" }] },
          { f: [{ v: "Services" }, { v: "22000.50" }] },
        ],
      },
      { id: "bq-paged", retrievedAt: FIXED_TIME },
    );
    expect(paged.ok).toBe(true);
    if (!paged.ok) return;
    expect(validateDataset(paged.value).ok).toBe(true);
    expect(paged.value.completeness).toEqual({
      status: "partial",
      returnedRows: 2,
      totalRows: 10000,
      reason: "limit",
    });

    // Partial BigQuery dataset refuses donut chart.
    expect(
      issueCodes(
        validateChart(paged.value, {
          schemaVersion: "1",
          id: "bq-donut",
          datasetId: "bq-paged",
          title: "Share by category",
          type: "donut",
          category: "category",
          value: "revenue",
        }),
      ),
    ).toContain("donut-incomplete");

    // 2. Huge UInt64 totalRows beyond MAX_SAFE_INTEGER (> 2^53 - 1) compares cleanly via BigInt without crashing Zod.
    const hugeTotal = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "18446744073709551615",
        schema: {
          fields: [{ name: "k", type: "STRING" }],
        },
        rows: [{ f: [{ v: "one" }] }],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(hugeTotal.ok).toBe(true);
    if (!hugeTotal.ok) return;
    expect(validateDataset(hugeTotal.value).ok).toBe(true);
    expect(hugeTotal.value.completeness).toEqual({
      status: "partial",
      returnedRows: 1,
      reason: "limit",
    });

    // 3. Real BigQuery tabledata.list envelope omits both `schema` and `rows` when 0 rows match.
    const zeroRows = fromBigQueryResult(
      {
        kind: "bigquery#tableDataList",
        totalRows: "0",
      },
      {
        schema: {
          fields: [
            { name: "region", type: "STRING", mode: "REQUIRED" },
            { name: "amount", type: "BIGNUMERIC", mode: "NULLABLE" },
          ],
        },
        retrievedAt: FIXED_TIME,
      },
    );
    expect(zeroRows.ok).toBe(true);
    if (!zeroRows.ok) return;
    expect(zeroRows.value.rows).toEqual([]);
    expect(zeroRows.value.completeness).toEqual({
      status: "complete",
      returnedRows: 0,
      totalRows: 0,
    });
    expect(zeroRows.value.source.modelLabel).toBe("BigQuery TableData");

    // 4. High-precision scientific notation & pre-epoch negative TIMESTAMP strings.
    const sciTs = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "3",
        schema: { fields: [{ name: "ts", type: "TIMESTAMP" }] },
        rows: [{ f: [{ v: "1.735689600123456E9" }] }, { f: [{ v: "-1.5" }] }, { f: [{ v: "0" }] }],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(sciTs.ok).toBe(true);
    if (!sciTs.ok) return;
    expect(validateDataset(sciTs.value).ok).toBe(true);
    expect(sciTs.value.rows).toEqual([
      { ts: "2025-01-01T00:00:00.123456Z" },
      { ts: "1969-12-31T23:59:58.5Z" },
      { ts: "1970-01-01T00:00:00Z" },
    ]);

    // 5. pageToken alone (without totalRows) and totalRows > rows.length alone (without pageToken) both mark partial.
    const tokenOnly = fromBigQueryResult(
      {
        jobComplete: true,
        pageToken: "NEXT_PAGE_ONLY",
        schema: { fields: [{ name: "k", type: "STRING" }] },
        rows: [{ f: [{ v: "a" }] }],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(tokenOnly.ok).toBe(true);
    if (!tokenOnly.ok) return;
    expect(tokenOnly.value.completeness).toEqual({
      status: "partial",
      returnedRows: 1,
      reason: "limit",
    });

    const totalOnly = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "50",
        schema: { fields: [{ name: "k", type: "STRING" }] },
        rows: [{ f: [{ v: "a" }] }],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(totalOnly.ok).toBe(true);
    if (!totalOnly.ok) return;
    expect(totalOnly.value.completeness).toEqual({
      status: "partial",
      returnedRows: 1,
      totalRows: 50,
      reason: "limit",
    });
  });

  it("supports explicit useInt64Timestamp microseconds, ISO8601_STRING timestamps, and explicit DATETIME timeZone", () => {
    const int64Res = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "2",
        schema: {
          fields: [
            { name: "ts_us", type: "TIMESTAMP" },
            { name: "wall_dt", type: "DATETIME" },
          ],
        },
        rows: [
          {
            f: [
              { v: "1735689600000000" }, // useInt64Timestamp microseconds -> 2025-01-01T00:00:00Z
              { v: "2026-01-01T09:00:00" },
            ],
          },
          {
            f: [
              { v: "1735689600123456" }, // 2025-01-01T00:00:00.123456Z
              { v: "2026-01-02T09:00:00" },
            ],
          },
        ],
      },
      {
        useInt64Timestamp: true,
        fields: { wall_dt: { timeZone: "Europe/Berlin" } },
        retrievedAt: FIXED_TIME,
      },
    );

    expect(int64Res.ok).toBe(true);
    if (!int64Res.ok) return;
    expect(validateDataset(int64Res.value).ok).toBe(true);
    expect(int64Res.value.rows).toEqual([
      {
        ts_us: "2025-01-01T00:00:00Z",
        wall_dt: "2026-01-01T09:00:00",
      },
      {
        ts_us: "2025-01-01T00:00:00.123456Z",
        wall_dt: "2026-01-02T09:00:00",
      },
    ]);
    expect(int64Res.value.fields[1]?.timeZone).toBe("Europe/Berlin");

    const isoRes = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "2",
        schema: { fields: [{ name: "ts_iso", type: "TIMESTAMP" }] },
        rows: [{ f: [{ v: "2026-01-01 12:00:00 UTC" }] }, { f: [{ v: "2026-01-02T12:00:00.5Z" }] }],
      },
      {
        timestampOutputFormat: "ISO8601_STRING",
        retrievedAt: FIXED_TIME,
      },
    );
    expect(isoRes.ok).toBe(true);
    if (!isoRes.ok) return;
    expect(isoRes.value.rows).toEqual([
      { ts_iso: "2026-01-01T12:00:00Z" },
      { ts_iso: "2026-01-02T12:00:00.5Z" },
    ]);
  });

  it("rejects jobComplete: false, nested RECORD/REPEATED fields, and malformed BigQuery payloads cleanly", () => {
    const incomplete = fromBigQueryResult({
      jobComplete: false,
      jobReference: { projectId: "p", jobId: "j" },
    });
    expect(incomplete.ok).toBe(false);
    expect(issueCodes(incomplete)).toEqual(["upstream-pending"]);

    const nestedRecord = fromBigQueryResult({
      jobComplete: true,
      schema: {
        fields: [
          { name: "region", type: "STRING" },
          { name: "tags", type: "STRING", mode: "REPEATED" },
          {
            name: "meta",
            type: "RECORD",
            fields: [{ name: "k", type: "STRING" }],
          },
        ],
      },
      rows: [],
    });
    expect(nestedRecord.ok).toBe(false);
    expect(issueCodes(nestedRecord)).toEqual(["unsupported-type", "unsupported-type"]);

    const errorsOnly = fromBigQueryResult({
      jobComplete: true,
      errors: [{ reason: "invalidQuery", message: "Syntax error" }],
    });
    expect(errorsOnly.ok).toBe(false);
    expect(issueCodes(errorsOnly)).toEqual(["upstream-error"]);

    expect(issueCodes(fromBigQueryResult(null as unknown as BigQueryQueryResultsPayload))).toEqual([
      "invalid-input",
    ]);
    expect(
      issueCodes(
        fromBigQueryResult({
          jobComplete: true,
          schema: {
            fields: [
              { name: "a", type: "STRING" },
              { name: "b", type: "INT64" },
            ],
          },
          rows: [{ f: [{ v: "only-one" }] }],
        }),
      ),
    ).toEqual(["ragged-columns"]);
    expect(
      issueCodes(
        fromBigQueryResult({
          jobComplete: true,
          schema: { fields: [{ name: "__proto__", type: "STRING" }] },
          rows: [{ f: [{ v: "bad" }] }],
        }),
      ),
    ).toContain("unsafe-key");
    expect(
      issueCodes(
        fromBigQueryResult({
          jobComplete: true,
          totalRows: "-5",
          schema: { fields: [{ name: "a", type: "STRING" }] },
          rows: [],
        }),
      ),
    ).toContain("invalid-metadata");
    expect(
      issueCodes(
        fromBigQueryResult({
          jobComplete: true,
          schema: { fields: [{ name: "score", type: "FLOAT64" }] },
          rows: [{ f: [{ v: "Infinity" }] }],
        }),
      ),
    ).toContain("non-finite-number");
  });
});

describe("PR #53 review regressions (B1-B6 and nits)", () => {
  it("B1: decodes BigQuery integer timestamps consistently by explicit option (including positive and negative near-epoch microseconds)", () => {
    const nearEpochUs = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "6",
        schema: { fields: [{ name: "ts", type: "TIMESTAMP" }] },
        rows: [
          { f: [{ v: "1000000" }] }, // +1s in microseconds -> 1970-01-01T00:00:01Z
          { f: [{ v: "-1000000" }] }, // -1s in microseconds -> 1969-12-31T23:59:59Z
          { f: [{ v: "-500000" }] }, // -0.5s in microseconds -> 1969-12-31T23:59:59.5Z
          { f: [{ v: "1" }] }, // +1us -> 1970-01-01T00:00:00.000001Z
          { f: [{ v: "-1" }] }, // -1us -> 1969-12-31T23:59:59.999999Z
          { f: [{ v: "0" }] },
        ],
      },
      { useInt64Timestamp: true, retrievedAt: FIXED_TIME },
    );

    expect(nearEpochUs.ok).toBe(true);
    if (!nearEpochUs.ok) return;
    expect(validateDataset(nearEpochUs.value).ok).toBe(true);
    expect(nearEpochUs.value.rows).toEqual([
      { ts: "1970-01-01T00:00:01Z" },
      { ts: "1969-12-31T23:59:59Z" },
      { ts: "1969-12-31T23:59:59.5Z" },
      { ts: "1970-01-01T00:00:00.000001Z" },
      { ts: "1969-12-31T23:59:59.999999Z" },
      { ts: "1970-01-01T00:00:00Z" },
    ]);

    // Equivalent `timestampOutputFormat: "INT64"` option produces identical results.
    const byFormat = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "1",
        schema: { fields: [{ name: "ts", type: "TIMESTAMP" }] },
        rows: [{ f: [{ v: "1000000" }] }],
      },
      { timestampOutputFormat: "INT64", retrievedAt: FIXED_TIME },
    );
    expect(byFormat.ok).toBe(true);
    if (!byFormat.ok) return;
    expect(byFormat.value.rows[0]?.ts).toBe("1970-01-01T00:00:01Z");

    // Default FLOAT64 mode interprets "1000000" as epoch seconds (not microseconds) and rejects
    // out-of-range 16-digit microseconds instead of guessing via magnitude heuristic.
    const defaultSec = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "1",
        schema: { fields: [{ name: "ts", type: "TIMESTAMP" }] },
        rows: [{ f: [{ v: "1000000" }] }],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(defaultSec.ok).toBe(true);
    if (!defaultSec.ok) return;
    expect(defaultSec.value.rows[0]?.ts).toBe("1970-01-12T13:46:40Z");

    const unconfiguredMicros = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "1",
        schema: { fields: [{ name: "ts", type: "TIMESTAMP" }] },
        rows: [{ f: [{ v: "1735689600000000" }] }],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(unconfiguredMicros.ok).toBe(false);
    expect(issueCodes(unconfiguredMicros)).toContain("invalid-value");

    // Conflicting timestamp options are rejected with invalid-metadata.
    const conflicting = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "1",
        schema: { fields: [{ name: "ts", type: "TIMESTAMP" }] },
        rows: [{ f: [{ v: "1000000" }] }],
      },
      { useInt64Timestamp: true, timestampOutputFormat: "FLOAT64", retrievedAt: FIXED_TIME },
    );
    expect(conflicting.ok).toBe(false);
    expect(issueCodes(conflicting)).toContain("invalid-metadata");
  });

  it("B2: supports real BigQuery tabledata.list REST envelopes (omitting schema) via options.schema", () => {
    const emptyTableData = fromBigQueryResult(
      { kind: "bigquery#tableDataList", totalRows: "0" },
      {
        schema: {
          fields: [
            { name: "region", type: "STRING", mode: "REQUIRED" },
            { name: "revenue", type: "NUMERIC", mode: "NULLABLE" },
          ],
        },
        retrievedAt: FIXED_TIME,
      },
    );
    expect(emptyTableData.ok).toBe(true);
    if (!emptyTableData.ok) return;
    expect(validateDataset(emptyTableData.value).ok).toBe(true);
    expect(emptyTableData.value.rows).toEqual([]);
    expect(emptyTableData.value.completeness).toEqual({
      status: "complete",
      returnedRows: 0,
      totalRows: 0,
    });
    expect(emptyTableData.value.source.modelLabel).toBe("BigQuery TableData");

    // Array shorthand for options.schema with real tabledata.list rows and pageToken.
    const pagedTableData = fromBigQueryResult(
      {
        kind: "bigquery#tableDataList",
        totalRows: "10",
        pageToken: "NEXT_TD_PAGE",
        rows: [{ f: [{ v: "East" }, { v: "1250.75" }] }],
      },
      {
        schema: [
          { name: "region", type: "STRING", mode: "REQUIRED" },
          { name: "revenue", type: "NUMERIC", mode: "NULLABLE" },
        ],
        retrievedAt: FIXED_TIME,
      },
    );
    expect(pagedTableData.ok).toBe(true);
    if (!pagedTableData.ok) return;
    expect(pagedTableData.value.rows).toEqual([{ region: "East", revenue: "1250.75" }]);
    expect(pagedTableData.value.completeness).toEqual({
      status: "partial",
      returnedRows: 1,
      totalRows: 10,
      reason: "limit",
    });

    // Without payload.schema or options.schema, fails cleanly with actionable invalid-input.
    const missingSchema = fromBigQueryResult({
      kind: "bigquery#tableDataList",
      totalRows: "0",
    });
    expect(missingSchema.ok).toBe(false);
    expect(issueCodes(missingSchema)).toEqual(["invalid-input"]);
    if (!missingSchema.ok) {
      expect(missingSchema.issues[0]?.message).toContain("options.schema");
    }
  });

  it("B3: preserves timezone-naive wall-clock values without fabricating UTC across Snowflake, Databricks, and BigQuery", () => {
    // 1. Snowflake TIMESTAMP_NTZ "0.000000000" must NOT fabricate "1970-01-01T00:00:00Z".
    const sfNoTz = fromSnowflakeResult(
      {
        resultSetMetaData: {
          numRows: 1,
          rowType: [{ name: "WALL_TS", type: "timestamp_ntz" }],
        },
        data: [["0.000000000"]],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(sfNoTz.ok).toBe(false);
    expect(issueCodes(sfNoTz)).toContain("invalid-value");

    const sfWithTz = fromSnowflakeResult(
      {
        resultSetMetaData: {
          numRows: 1,
          rowType: [{ name: "WALL_TS", type: "timestamp_ntz" }],
        },
        data: [["0.000000000"]],
      },
      { fields: { WALL_TS: { timeZone: "America/Chicago" } }, retrievedAt: FIXED_TIME },
    );
    expect(sfWithTz.ok).toBe(true);
    if (!sfWithTz.ok) return;
    expect(sfWithTz.value.rows[0]?.WALL_TS).toBe("1970-01-01T00:00:00");
    expect(formatValue(sfWithTz.value.fields[0]!, sfWithTz.value.rows[0]?.WALL_TS)).toContain(
      "(America/Chicago)",
    );

    // 2. Databricks TIMESTAMP_NTZ "2026-01-01 09:00:00" must NOT fabricate "2026-01-01T09:00:00Z".
    const dbxNoTz = fromDatabricksGenieResult(
      {
        manifest: {
          total_row_count: 1,
          schema: { columns: [{ name: "wall_ts", type_name: "TIMESTAMP_NTZ" }] },
        },
        result: { data_array: [["2026-01-01 09:00:00"]] },
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(dbxNoTz.ok).toBe(false);
    expect(issueCodes(dbxNoTz)).toContain("invalid-value");

    const dbxWithTz = fromDatabricksGenieResult(
      {
        manifest: {
          total_row_count: 1,
          schema: { columns: [{ name: "wall_ts", type_name: "TIMESTAMP_NTZ" }] },
        },
        result: { data_array: [["2026-01-01 09:00:00"]] },
      },
      { fields: { wall_ts: { timeZone: "Asia/Tokyo" } }, retrievedAt: FIXED_TIME },
    );
    expect(dbxWithTz.ok).toBe(true);
    if (!dbxWithTz.ok) return;
    expect(dbxWithTz.value.rows[0]?.wall_ts).toBe("2026-01-01T09:00:00");
    expect(dbxWithTz.value.fields[0]?.timeZone).toBe("Asia/Tokyo");

    // 3. BigQuery DATETIME "2026-01-01T09:00:00" must NOT fabricate "2026-01-01T09:00:00Z".
    const bqNoTz = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "1",
        schema: { fields: [{ name: "wall_dt", type: "DATETIME" }] },
        rows: [{ f: [{ v: "2026-01-01T09:00:00" }] }],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(bqNoTz.ok).toBe(false);
    expect(issueCodes(bqNoTz)).toContain("invalid-value");

    const bqWithTz = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "1",
        schema: { fields: [{ name: "wall_dt", type: "DATETIME" }] },
        rows: [{ f: [{ v: "2026-01-01T09:00:00" }] }],
      },
      { fields: { wall_dt: { timeZone: "Europe/Paris" } }, retrievedAt: FIXED_TIME },
    );
    expect(bqWithTz.ok).toBe(true);
    if (!bqWithTz.ok) return;
    expect(bqWithTz.value.rows[0]?.wall_dt).toBe("2026-01-01T09:00:00");
    expect(bqWithTz.value.fields[0]?.timeZone).toBe("Europe/Paris");
  });

  it("B4: treats Databricks next_chunk_internal_link and nonzero chunk_index as partial and rejects inconsistent inline row_count", () => {
    const withNextLink = fromDatabricksGenieResult(
      {
        manifest: {
          schema: { columns: [{ name: "x", type_name: "LONG" }] },
        },
        result: {
          data_array: [["42"]],
          next_chunk_internal_link: "/api/2.0/sql/statements/x/result/chunks/1",
        },
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(withNextLink.ok).toBe(true);
    if (!withNextLink.ok) return;
    expect(withNextLink.value.completeness).toEqual({
      status: "partial",
      returnedRows: 1,
      reason: "pagination",
    });

    const nonZeroChunk = fromDatabricksGenieResult(
      {
        manifest: {
          schema: { columns: [{ name: "x", type_name: "LONG" }] },
        },
        result: {
          data_array: [["42"]],
          chunk_index: 1,
        },
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(nonZeroChunk.ok).toBe(true);
    if (!nonZeroChunk.ok) return;
    expect(nonZeroChunk.value.completeness).toEqual({
      status: "partial",
      returnedRows: 1,
      reason: "pagination",
    });

    const badInlineRowCount = fromDatabricksGenieResult(
      {
        manifest: {
          schema: { columns: [{ name: "x", type_name: "LONG" }] },
        },
        result: {
          data_array: [["42"]],
          row_count: 2,
        },
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(badInlineRowCount.ok).toBe(false);
    expect(issueCodes(badInlineRowCount)).toEqual(["invalid-metadata"]);
    if (!badInlineRowCount.ok) {
      expect(badInlineRowCount.issues[0]?.path).toEqual(["result", "row_count"]);
    }
  });

  it("B5: defaults completeness.status to unknown across all 3 adapters when totals and pagination evidence are absent", () => {
    const sfUnknown = fromSnowflakeResult(
      {
        resultSetMetaData: {
          rowType: [
            { name: "REGION", type: "text" },
            { name: "REV", type: "fixed", scale: 0 },
          ],
        },
        data: [["East", "100"]],
      },
      { id: "sf-unk", retrievedAt: FIXED_TIME },
    );
    expect(sfUnknown.ok).toBe(true);
    if (!sfUnknown.ok) return;
    expect(sfUnknown.value.completeness).toEqual({ status: "unknown", returnedRows: 1 });
    expect(
      issueCodes(
        validateChart(sfUnknown.value, {
          schemaVersion: "1",
          id: "sf-unk-donut",
          datasetId: "sf-unk",
          title: "Share",
          type: "donut",
          category: "REGION",
          value: "REV",
        }),
      ),
    ).toContain("donut-incomplete");

    const dbxUnknown = fromDatabricksGenieResult(
      {
        manifest: {
          schema: {
            columns: [
              { name: "region", type_name: "STRING" },
              { name: "rev", type_name: "LONG" },
            ],
          },
        },
        result: { data_array: [["East", "100"]] },
      },
      { id: "dbx-unk", retrievedAt: FIXED_TIME },
    );
    expect(dbxUnknown.ok).toBe(true);
    if (!dbxUnknown.ok) return;
    expect(dbxUnknown.value.completeness).toEqual({ status: "unknown", returnedRows: 1 });
    expect(
      issueCodes(
        validateChart(dbxUnknown.value, {
          schemaVersion: "1",
          id: "dbx-unk-donut",
          datasetId: "dbx-unk",
          title: "Share",
          type: "donut",
          category: "region",
          value: "rev",
        }),
      ),
    ).toContain("donut-incomplete");

    const bqUnknown = fromBigQueryResult(
      {
        jobComplete: true,
        schema: {
          fields: [
            { name: "region", type: "STRING" },
            { name: "rev", type: "INT64" },
          ],
        },
        rows: [{ f: [{ v: "East" }, { v: "100" }] }],
      },
      { id: "bq-unk", retrievedAt: FIXED_TIME },
    );
    expect(bqUnknown.ok).toBe(true);
    if (!bqUnknown.ok) return;
    expect(bqUnknown.value.completeness).toEqual({ status: "unknown", returnedRows: 1 });
    expect(
      issueCodes(
        validateChart(bqUnknown.value, {
          schemaVersion: "1",
          id: "bq-unk-donut",
          datasetId: "bq-unk",
          title: "Share",
          type: "donut",
          category: "region",
          value: "rev",
        }),
      ),
    ).toContain("donut-incomplete");
  });

  it("B6: never leaks raw Cortex SQL literals into dataset.source.resourceLabel", () => {
    const res = fromSnowflakeResult(
      {
        sql: "SELECT COUNT(*) FROM orders WHERE email='alice@example.invalid'",
        requestId: "cortex-req-sec-1",
        resultSetMetaData: {
          numRows: 1,
          rowType: [{ name: "ORDER_COUNT", type: "fixed", scale: 0 }],
        },
        data: [["7"]],
      },
      { retrievedAt: FIXED_TIME },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.source.resourceLabel).toBe("Snowflake Cortex Analyst");
    expect(JSON.stringify(res.value)).not.toContain("alice@example.invalid");
    expect(JSON.stringify(res.value)).not.toContain("SELECT COUNT");

    // Explicit caller-authorized display label still overrides cleanly.
    const withAuthLabel = fromSnowflakeResult(
      {
        sql: "SELECT COUNT(*) FROM orders WHERE email='alice@example.invalid'",
        resultSetMetaData: {
          numRows: 1,
          rowType: [{ name: "ORDER_COUNT", type: "fixed", scale: 0 }],
        },
        data: [["7"]],
      },
      { source: { resourceLabel: "Authorized Order Summary" }, retrievedAt: FIXED_TIME },
    );
    expect(withAuthLabel.ok).toBe(true);
    if (!withAuthLabel.ok) return;
    expect(withAuthLabel.value.source.resourceLabel).toBe("Authorized Order Summary");
    expect(JSON.stringify(withAuthLabel.value)).not.toContain("alice@example.invalid");
  });

  it("Nits 1-4: validates Snowflake 720-2160 TZ offset range, BigQuery own cell.v, contradictory declared totals, and partial Databricks positions", () => {
    // Nit 1 / R2-4B: Snowflake TIMESTAMP_TZ enforces documented encoded offset range [720, 2160] (-12:00..+12:00).
    for (const badTz of [
      "0.000000000 60",
      "0.000000000 600",
      "0.000000000 719",
      "0.000000000 2161",
      "0.000000000 2280",
      "0.000000000",
    ]) {
      const r = fromSnowflakeResult({
        resultSetMetaData: { numRows: 1, rowType: [{ name: "TS", type: "timestamp_tz" }] },
        data: [[badTz]],
      });
      expect(r.ok).toBe(false);
      expect(issueCodes(r)).toContain("invalid-value");
    }
    // Documented boundary offsets 720 (-12:00) and 2160 (+12:00) succeed.
    const validTzBounds = fromSnowflakeResult(
      {
        resultSetMetaData: { numRows: 2, rowType: [{ name: "TS", type: "timestamp_tz" }] },
        data: [["0.000000000 720"], ["0.000000000 2160"]],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(validTzBounds.ok).toBe(true);
    if (!validTzBounds.ok) return;
    expect(validTzBounds.value.rows).toEqual([
      { TS: "1969-12-31T12:00:00-12:00" },
      { TS: "1970-01-01T12:00:00+12:00" },
    ]);

    // Nit 2: BigQuery `{ f: [{}] }` (missing `v`) is rejected; explicit `{ f: [{ v: null }] }` passes.
    const missingV = fromBigQueryResult({
      jobComplete: true,
      totalRows: "1",
      schema: { fields: [{ name: "a", type: "STRING" }] },
      rows: [{ f: [{} as { v: unknown }] }],
    });
    expect(missingV.ok).toBe(false);
    expect(issueCodes(missingV)).toEqual(["invalid-input"]);
    if (!missingV.ok) {
      expect(missingV.issues[0]?.path).toEqual(["rows", 0, "f", 0]);
    }

    const explicitNullV = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "1",
        schema: { fields: [{ name: "a", type: "STRING" }] },
        rows: [{ f: [{ v: null }] }],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(explicitNullV.ok).toBe(true);
    if (!explicitNullV.ok) return;
    expect(explicitNullV.value.rows).toEqual([{ a: null }]);

    // Nit 3: Contradictory declared total = 0 with 1 returned row fails directly with invalid-metadata at the upstream path.
    const sfBadTotal = fromSnowflakeResult({
      resultSetMetaData: { numRows: 0, rowType: [{ name: "a", type: "text" }] },
      data: [["x"]],
    });
    expect(sfBadTotal.ok).toBe(false);
    expect(issueCodes(sfBadTotal)).toEqual(["invalid-metadata"]);
    if (!sfBadTotal.ok) {
      expect(sfBadTotal.issues[0]?.path).toEqual(["resultSetMetaData", "numRows"]);
    }

    const dbxBadTotal = fromDatabricksGenieResult({
      manifest: { total_row_count: 0, schema: { columns: [{ name: "a", type_name: "STRING" }] } },
      result: { data_array: [["x"]] },
    });
    expect(dbxBadTotal.ok).toBe(false);
    expect(issueCodes(dbxBadTotal)).toEqual(["invalid-metadata"]);
    if (!dbxBadTotal.ok) {
      expect(dbxBadTotal.issues[0]?.path).toEqual(["manifest", "total_row_count"]);
    }

    const bqBadTotal = fromBigQueryResult({
      jobComplete: true,
      totalRows: "0",
      schema: { fields: [{ name: "a", type: "STRING" }] },
      rows: [{ f: [{ v: "x" }] }],
    });
    expect(bqBadTotal.ok).toBe(false);
    expect(issueCodes(bqBadTotal)).toEqual(["invalid-metadata"]);
    if (!bqBadTotal.ok) {
      expect(bqBadTotal.issues[0]?.path).toEqual(["totalRows"]);
    }

    // Nit 4: Partially specified Databricks column positions fail cleanly instead of silently swapping columns.
    const partialPositions = fromDatabricksGenieResult({
      manifest: {
        total_row_count: 1,
        schema: {
          columns: [
            { name: "b", position: 1, type_name: "STRING" },
            { name: "a", type_name: "STRING" },
          ],
        },
      },
      result: { data_array: [["A", "B"]] },
    });
    expect(partialPositions.ok).toBe(false);
    expect(issueCodes(partialPositions)).toEqual(["invalid-metadata"]);
    if (!partialPositions.ok) {
      expect(partialPositions.issues[0]?.path).toEqual(["manifest", "schema", "columns"]);
    }
  });

  it("Round 2 #1: checks BigQuery upstream errors before applying options.schema fallback", () => {
    const fallbackSchema = [{ name: "a", type: "STRING" }] as const;

    const errorsWithSchemaOpt = fromBigQueryResult(
      {
        jobComplete: true,
        errors: [{ reason: "invalidQuery", message: "Syntax error" }],
      },
      { schema: fallbackSchema, retrievedAt: FIXED_TIME },
    );
    expect(errorsWithSchemaOpt.ok).toBe(false);
    expect(issueCodes(errorsWithSchemaOpt)).toEqual(["upstream-error"]);

    const restErrorWithSchemaOpt = fromBigQueryResult(
      {
        error: { code: 400, message: "Invalid query" },
      },
      { schema: fallbackSchema, retrievedAt: FIXED_TIME },
    );
    expect(restErrorWithSchemaOpt.ok).toBe(false);
    expect(issueCodes(restErrorWithSchemaOpt)).toEqual(["upstream-error"]);

    const statusErrorResultWithSchemaOpt = fromBigQueryResult(
      {
        status: { state: "DONE", errorResult: { reason: "invalidQuery", message: "Failed" } },
      },
      { schema: fallbackSchema, retrievedAt: FIXED_TIME },
    );
    expect(statusErrorResultWithSchemaOpt.ok).toBe(false);
    expect(issueCodes(statusErrorResultWithSchemaOpt)).toEqual(["upstream-error"]);
  });

  it("Round 2 #2: never certifies contradictory Databricks or Snowflake completeness metadata as complete", () => {
    // 1. Databricks mid-stream single chunk (`chunk_index: 1, row_offset: 1, row_count: 1`) with `truncated: false` must be partial.
    const dbxMidStream = fromDatabricksGenieResult(
      {
        manifest: {
          truncated: false,
          chunks: [{ chunk_index: 1, row_offset: 1, row_count: 1 }],
          schema: { columns: [{ name: "x", type_name: "LONG" }] },
        },
        result: { data_array: [["42"]] },
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(dbxMidStream.ok).toBe(true);
    if (!dbxMidStream.ok) return;
    expect(dbxMidStream.value.completeness).toEqual({
      status: "partial",
      returnedRows: 1,
      reason: "pagination",
    });

    // 2. Databricks `total_row_count: 1` disagreeing with `chunks: [{ row_count: 2 }]` fails with invalid-metadata.
    const dbxChunkDisagree = fromDatabricksGenieResult(
      {
        manifest: {
          total_row_count: 1,
          chunks: [{ row_count: 2 }],
          schema: { columns: [{ name: "x", type_name: "LONG" }] },
        },
        result: { data_array: [["42"]] },
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(dbxChunkDisagree.ok).toBe(false);
    expect(issueCodes(dbxChunkDisagree)).toEqual(["invalid-metadata"]);
    if (!dbxChunkDisagree.ok) {
      expect(dbxChunkDisagree.issues[0]?.path).toEqual(["manifest", "chunks"]);
    }

    // 3. Snowflake `numRows: 1` disagreeing with `partitionInfo: [{ rowCount: 2 }]` fails with invalid-metadata.
    const sfPartitionDisagree = fromSnowflakeResult(
      {
        resultSetMetaData: {
          numRows: 1,
          partitionInfo: [{ rowCount: 2 }],
          rowType: [{ name: "REGION", type: "text" }],
        },
        data: [["East"]],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(sfPartitionDisagree.ok).toBe(false);
    expect(issueCodes(sfPartitionDisagree)).toEqual(["invalid-metadata"]);
    if (!sfPartitionDisagree.ok) {
      expect(sfPartitionDisagree.issues[0]?.path).toEqual(["resultSetMetaData", "partitionInfo"]);
    }
  });

  it("Round 2 #3: prevents SQL/PII leakage via Cortex verifiedQueryUsed strings/names and unaliased expression column names", () => {
    const piiEmail = "alice@example.invalid";

    // 1. verifiedQueryUsed as a raw string containing SQL/email must never flow into source.modelLabel.
    const vqString = fromSnowflakeResult(
      {
        verifiedQueryUsed: `SELECT COUNT(*) FROM orders WHERE email='${piiEmail}'`,
        requestId: `bad ${piiEmail}`,
        resultSetMetaData: {
          numRows: 1,
          rowType: [
            { name: "REGION", type: "text" },
            {
              name: `COUNT(CASE WHEN email='${piiEmail}' THEN 1 END)`,
              type: "fixed",
              scale: 0,
            },
          ],
        },
        data: [["East", "7"]],
      },
      { retrievedAt: FIXED_TIME },
    );
    expect(vqString.ok).toBe(true);
    if (!vqString.ok) return;
    expect(validateDataset(vqString.value).ok).toBe(true);
    expect(vqString.value.source).toEqual({
      provider: "custom",
      retrievedAt: FIXED_TIME,
      modelLabel: "Snowflake Cortex Analyst (verified)",
      resourceLabel: "Snowflake Cortex Analyst",
    });
    expect(vqString.value.fields[0]).toMatchObject({
      id: "REGION",
      label: "REGION",
      originalColumnId: "REGION",
    });
    expect(vqString.value.fields[1]).toMatchObject({
      id: "col_2",
      label: "Column 2",
      type: "number",
      role: "measure",
    });
    expect(vqString.value.fields[1]?.originalColumnId).toBeUndefined();
    expect(vqString.value.rows).toEqual([{ REGION: "East", col_2: 7 }]);
    expect(vqString.value.warnings.map((w) => w.code)).toContain("sanitized-expression-column");
    expect(JSON.stringify(vqString.value)).not.toContain(piiEmail);
    expect(JSON.stringify(vqString.value)).not.toContain("CASE WHEN");

    // 2. verifiedQueryUsed.name containing email must never flow into source.modelLabel; explicit options still override.
    const vqObject = fromSnowflakeResult(
      {
        verifiedQueryUsed: {
          name: `Orders for ${piiEmail}`,
          sql: `SELECT 1 WHERE email='${piiEmail}'`,
        },
        resultSetMetaData: {
          numRows: 1,
          rowType: [{ name: "ORDER_COUNT", type: "fixed", scale: 0 }],
        },
        data: [["3"]],
      },
      {
        source: { modelLabel: "Authorized Sales Model", resourceLabel: "Sales Metric" },
        retrievedAt: FIXED_TIME,
      },
    );
    expect(vqObject.ok).toBe(true);
    if (!vqObject.ok) return;
    expect(vqObject.value.source).toEqual({
      provider: "custom",
      retrievedAt: FIXED_TIME,
      modelLabel: "Authorized Sales Model",
      resourceLabel: "Sales Metric",
    });
    expect(JSON.stringify(vqObject.value)).not.toContain(piiEmail);
  });

  it("Round 2 #4: enforces integer strictness ('1.5' rejected across all 3 adapters) and strict wall-clock calendar/time validation", () => {
    // 1. Integer strictness across Snowflake (FIXED scale: 0), Databricks (TINYINT/SMALLINT/INT/BIGINT/LONG), BigQuery (INT64/INTEGER).
    const sfFracInt = fromSnowflakeResult({
      resultSetMetaData: { numRows: 1, rowType: [{ name: "CNT", type: "fixed", scale: 0 }] },
      data: [["1.5"]],
    });
    expect(sfFracInt.ok).toBe(false);
    expect(issueCodes(sfFracInt)).toContain("invalid-value");

    for (const dbxType of ["TINYINT", "SMALLINT", "INT", "BIGINT", "LONG"]) {
      const dbxFracInt = fromDatabricksGenieResult({
        manifest: {
          total_row_count: 1,
          schema: { columns: [{ name: "cnt", type_name: dbxType }] },
        },
        result: { data_array: [["1.5"]] },
      });
      expect(dbxFracInt.ok).toBe(false);
      expect(issueCodes(dbxFracInt)).toContain("invalid-value");
    }

    for (const bqType of ["INT64", "INTEGER"]) {
      const bqFracInt = fromBigQueryResult({
        jobComplete: true,
        totalRows: "1",
        schema: { fields: [{ name: "cnt", type: bqType }] },
        rows: [{ f: [{ v: "1.5" }] }],
      });
      expect(bqFracInt.ok).toBe(false);
      expect(issueCodes(bqFracInt)).toContain("invalid-value");
    }

    // 2. Impossible naive wall-clock datetimes rejected even when an explicit field timeZone is provided.
    const invalidWallClocks = [
      "2026-13-40T25:00:00",
      "2026-02-29T12:00:00", // non-leap year
      "2026-01-01T24:00:00",
      "2026-01-01T12:60:00",
      "2026-01-01T12:00:60",
    ];
    for (const badDt of invalidWallClocks) {
      const bqBad = fromBigQueryResult(
        {
          jobComplete: true,
          totalRows: "1",
          schema: { fields: [{ name: "dt", type: "DATETIME" }] },
          rows: [{ f: [{ v: badDt }] }],
        },
        { fields: { dt: { timeZone: "UTC" } }, retrievedAt: FIXED_TIME },
      );
      expect(bqBad.ok).toBe(false);
      expect(issueCodes(bqBad)).toContain("invalid-value");

      const dbxBad = fromDatabricksGenieResult(
        {
          manifest: {
            total_row_count: 1,
            schema: { columns: [{ name: "dt", type_name: "TIMESTAMP_NTZ" }] },
          },
          result: { data_array: [[badDt]] },
        },
        { fields: { dt: { timeZone: "America/New_York" } }, retrievedAt: FIXED_TIME },
      );
      expect(dbxBad.ok).toBe(false);
      expect(issueCodes(dbxBad)).toContain("invalid-value");

      const sfBad = fromSnowflakeResult(
        {
          resultSetMetaData: { numRows: 1, rowType: [{ name: "DT", type: "timestamp_ntz" }] },
          data: [[badDt]],
        },
        { fields: { DT: { timeZone: "Europe/London" } }, retrievedAt: FIXED_TIME },
      );
      expect(sfBad.ok).toBe(false);
      expect(issueCodes(sfBad)).toContain("invalid-value");
    }

    // Valid leap-year wall-clock datetime passes with explicit timeZone; invalid offset calendar date fails.
    const validLeap = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "1",
        schema: { fields: [{ name: "dt", type: "DATETIME" }] },
        rows: [{ f: [{ v: "2024-02-29T23:59:59" }] }],
      },
      { fields: { dt: { timeZone: "UTC" } }, retrievedAt: FIXED_TIME },
    );
    expect(validLeap.ok).toBe(true);

    const invalidOffsetCal = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "1",
        schema: { fields: [{ name: "ts", type: "TIMESTAMP" }] },
        rows: [{ f: [{ v: "2026-02-30T10:00:00Z" }] }],
      },
      { timestampOutputFormat: "ISO8601_STRING", retrievedAt: FIXED_TIME },
    );
    expect(invalidOffsetCal.ok).toBe(false);
    expect(issueCodes(invalidOffsetCal)).toContain("invalid-value");
  });

  it("Round 3 #1: enforces conservative identifier allowlist and SQL clause protections on Snowflake column names", () => {
    const res = fromSnowflakeResult(
      {
        resultSetMetaData: {
          numRows: 1,
          rowType: [
            { name: "Order Date", type: "date" },
            { name: "COUNT_IF(PHONE IN (15550100123))", type: "fixed", scale: 0 },
            { name: "End Date", type: "date" },
            { name: "SELECT 15550100123 AS PHONE", type: "fixed", scale: 0 },
            { name: "SELECT DISTINCT PHONE FROM CONTACTS", type: "text" },
          ],
        },
        data: [["2026-01-01", "4", "2026-01-31", "1", "ok"]],
      },
      { retrievedAt: FIXED_TIME },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.value).ok).toBe(true);
    // Normal human aliases stay untouched.
    expect(res.value.fields[0]).toMatchObject({
      id: "Order_Date",
      label: "Order Date",
      originalColumnId: "Order Date",
    });
    expect(res.value.fields[2]).toMatchObject({
      id: "End_Date",
      label: "End Date",
      originalColumnId: "End Date",
    });
    // Expression and SQL-clause columns are replaced with safe positional placeholders with zero literal leakage.
    expect(res.value.fields[1]).toMatchObject({
      id: "col_2",
      label: "Column 2",
      type: "number",
      role: "measure",
    });
    expect(res.value.fields[3]).toMatchObject({
      id: "col_4",
      label: "Column 4",
      type: "number",
      role: "measure",
    });
    expect(res.value.fields[4]).toMatchObject({
      id: "col_5",
      label: "Column 5",
      type: "string",
      role: "dimension",
    });
    expect(res.value.fields[1]?.originalColumnId).toBeUndefined();
    expect(res.value.fields[3]?.originalColumnId).toBeUndefined();
    expect(res.value.fields[4]?.originalColumnId).toBeUndefined();
    expect(res.value.rows).toEqual([
      { Order_Date: "2026-01-01", col_2: 4, End_Date: "2026-01-31", col_4: 1, col_5: "ok" },
    ]);
    expect(res.value.warnings.filter((w) => w.code === "sanitized-expression-column")).toHaveLength(
      3,
    );
    const serialized = JSON.stringify(res.value);
    expect(serialized).not.toContain("15550100123");
    expect(serialized).not.toContain("COUNT_IF");
    expect(serialized).not.toContain("PHONE");
    expect(serialized).not.toContain("SELECT ");
    expect(serialized).not.toContain("CONTACTS");
  });

  it("Round 3 #2: rejects contradictory mixed Databricks disposition (inline data_array + non-empty external_links)", () => {
    const mixed = fromDatabricksGenieResult(
      {
        status: { state: "SUCCEEDED" },
        manifest: {
          total_row_count: 1,
          truncated: false,
          schema: { columns: [{ name: "x", type_name: "LONG" }] },
        },
        result: {
          data_array: [["42"]],
          external_links: [{ chunk_index: 1, external_link: "https://example.invalid/chunk-1" }],
        },
      },
      { retrievedAt: FIXED_TIME },
    );

    expect(mixed.ok).toBe(false);
    expect(issueCodes(mixed)).toEqual(["unsupported-disposition"]);
    if (!mixed.ok) {
      expect(mixed.issues[0]?.path).toEqual(["result", "external_links"]);
    }
  });

  it("Round 3 #3: enforces wire-level integer strictness before options.fields numeric/decimal overrides across all 3 adapters", () => {
    for (const overrideType of ["number", "decimal"] as const) {
      const sf = fromSnowflakeResult(
        {
          resultSetMetaData: { numRows: 1, rowType: [{ name: "cnt", type: "fixed", scale: 0 }] },
          data: [["1.5"]],
        },
        { fields: { cnt: { type: overrideType } }, retrievedAt: FIXED_TIME },
      );
      expect(sf.ok).toBe(false);
      expect(issueCodes(sf)).toContain("invalid-value");

      const dbx = fromDatabricksGenieResult(
        {
          manifest: {
            total_row_count: 1,
            schema: { columns: [{ name: "cnt", type_name: "BIGINT" }] },
          },
          result: { data_array: [["1.5"]] },
        },
        { fields: { cnt: { type: overrideType } }, retrievedAt: FIXED_TIME },
      );
      expect(dbx.ok).toBe(false);
      expect(issueCodes(dbx)).toContain("invalid-value");

      const bq = fromBigQueryResult(
        {
          jobComplete: true,
          totalRows: "1",
          schema: { fields: [{ name: "cnt", type: "INT64" }] },
          rows: [{ f: [{ v: "1.5" }] }],
        },
        { fields: { cnt: { type: overrideType } }, retrievedAt: FIXED_TIME },
      );
      expect(bq.ok).toBe(false);
      expect(issueCodes(bq)).toContain("invalid-value");
    }
  });

  it("Round 3 #4: uses pure proleptic Gregorian leap-year math (accepts 0000-02-29T00:00:00Z, rejects 1900/2026-02-29 and 2026-13-40T25:00:00)", () => {
    const yearZeroLeap = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "2",
        schema: {
          fields: [
            { name: "d", type: "DATE" },
            { name: "ts", type: "TIMESTAMP" },
          ],
        },
        rows: [
          { f: [{ v: "0000-02-29" }, { v: "0000-02-29T00:00:00Z" }] },
          { f: [{ v: "2000-02-29" }, { v: "2000-02-29T00:00:00Z" }] },
        ],
      },
      { timestampOutputFormat: "ISO8601_STRING", retrievedAt: FIXED_TIME },
    );
    expect(yearZeroLeap.ok).toBe(true);
    if (!yearZeroLeap.ok) return;
    expect(validateDataset(yearZeroLeap.value).ok).toBe(true);
    expect(yearZeroLeap.value.rows[0]).toEqual({
      d: "0000-02-29",
      ts: "0000-02-29T00:00:00Z",
    });

    for (const invalidDt of [
      "1900-02-29T00:00:00Z",
      "2026-02-29T00:00:00Z",
      "2026-13-40T25:00:00Z",
    ]) {
      const bad = fromBigQueryResult(
        {
          jobComplete: true,
          totalRows: "1",
          schema: { fields: [{ name: "ts", type: "TIMESTAMP" }] },
          rows: [{ f: [{ v: invalidDt }] }],
        },
        { timestampOutputFormat: "ISO8601_STRING", retrievedAt: FIXED_TIME },
      );
      expect(bad.ok).toBe(false);
      expect(issueCodes(bad)).toContain("invalid-value");
    }

    for (const invalidNaive of ["2026-02-29T00:00:00", "2026-13-40T25:00:00"]) {
      const badNaive = fromBigQueryResult(
        {
          jobComplete: true,
          totalRows: "1",
          schema: { fields: [{ name: "dt", type: "DATETIME" }] },
          rows: [{ f: [{ v: invalidNaive }] }],
        },
        { fields: { dt: { timeZone: "UTC" } }, retrievedAt: FIXED_TIME },
      );
      expect(badNaive.ok).toBe(false);
      expect(issueCodes(badNaive)).toContain("invalid-value");
    }
  });
});
