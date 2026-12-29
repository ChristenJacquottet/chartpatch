import { describe, expect, it } from "vitest";
import {
  type BigQueryQueryResultsPayload,
  type ChartSpec,
  type DatabricksGenieQueryResult,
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
    expect(byId.get("EVENT_NTZ")).toMatchObject({ type: "datetime", role: "dimension" });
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
      EVENT_NTZ: "2026-01-01T00:00:00Z",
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

    // Cortex Analyst provenance preserved cleanly in dataset.source.
    expect(res.value.source).toEqual({
      provider: "custom",
      retrievedAt: FIXED_TIME,
      resourceRef: "cortex-req-75d343ee-699c-483f",
      modelLabel: "Snowflake Cortex Analyst (verified: Regional Revenue Summary)",
      resourceLabel:
        "SELECT region, report_date, event_ntz, event_ltz, event_tz, is_verified, order_count, big_counter, exact_revenue, conversion_rate, customer_id FROM analytics.public.sales_summary",
    });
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
              "2026-01-02 09:15:00",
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
      updated_at: "2026-01-02T09:15:00Z",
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
      local_dt: "2026-01-01T08:30:00Z",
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
      local_dt: "2026-01-02T14:45:30Z",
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

    // 3. BigQuery omits `rows` completely when 0 rows match.
    const zeroRows = fromBigQueryResult(
      {
        kind: "bigquery#tableDataList",
        jobComplete: true,
        totalRows: "0",
        schema: {
          fields: [
            { name: "region", type: "STRING", mode: "REQUIRED" },
            { name: "amount", type: "BIGNUMERIC", mode: "NULLABLE" },
          ],
        },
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

  it("supports useInt64Timestamp microseconds, ISO8601_STRING timestamps, and explicit DATETIME timeZone", () => {
    const res = fromBigQueryResult(
      {
        jobComplete: true,
        totalRows: "2",
        schema: {
          fields: [
            { name: "ts_us", type: "TIMESTAMP" },
            { name: "ts_iso", type: "TIMESTAMP" },
            { name: "wall_dt", type: "DATETIME" },
          ],
        },
        rows: [
          {
            f: [
              { v: "1735689600000000" }, // useInt64Timestamp microseconds -> 2025-01-01T00:00:00Z
              { v: "2026-01-01 12:00:00 UTC" },
              { v: "2026-01-01T09:00:00" },
            ],
          },
          {
            f: [
              { v: "1735689600123456" }, // 2025-01-01T00:00:00.123456Z
              { v: "2026-01-02T12:00:00.5Z" },
              { v: "2026-01-02T09:00:00" },
            ],
          },
        ],
      },
      {
        fields: { wall_dt: { timeZone: "Europe/Berlin" } },
        retrievedAt: FIXED_TIME,
      },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.value).ok).toBe(true);
    expect(res.value.rows).toEqual([
      {
        ts_us: "2025-01-01T00:00:00Z",
        ts_iso: "2026-01-01T12:00:00Z",
        wall_dt: "2026-01-01T09:00:00",
      },
      {
        ts_us: "2025-01-01T00:00:00.123456Z",
        ts_iso: "2026-01-02T12:00:00.5Z",
        wall_dt: "2026-01-02T09:00:00",
      },
    ]);
    expect(res.value.fields[2]?.timeZone).toBe("Europe/Berlin");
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
