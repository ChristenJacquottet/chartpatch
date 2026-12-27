import type { ChartDataset } from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import {
  buildChartToolResult,
  ChartToolResultSchema,
  summarizeChartToolResult,
  summarizeDataset,
} from "../src/index.js";
import { loadDataset } from "./helpers.js";

const revenue = () => loadDataset("retail-monthly-revenue");

const lineSpec = {
  schemaVersion: "1",
  id: "revenue-line",
  datasetId: "retail-monthly-revenue",
  title: "Revenue by month",
  type: "line",
  x: "month",
  measures: ["revenue"],
} as const;

function expectValid(result: unknown) {
  expect(ChartToolResultSchema.safeParse(result).success).toBe(true);
}

describe("buildChartToolResult", () => {
  it("suggests a line for monthly revenue and returns a complete result", () => {
    const result = buildChartToolResult(revenue(), { resultId: "r1" });
    expectValid(result);
    expect(result.status).toBe("complete");
    if (result.status !== "complete") return;
    expect(result.spec.type).toBe("line");
    expect(result.suggestions?.[0]?.spec).toEqual(result.spec);
    expect(result.dataset.rows).toHaveLength(revenue().rows.length);
  });

  it("honors preferredType when a valid candidate of that type exists", () => {
    const result = buildChartToolResult(revenue(), { resultId: "r1", preferredType: "area" });
    expect(result.status === "complete" && result.spec.type).toBe("area");
  });

  it("validates a supplied spec and returns it as complete", () => {
    const result = buildChartToolResult(revenue(), { resultId: "r2", spec: lineSpec });
    expectValid(result);
    expect(result.status).toBe("complete");
    if (result.status === "complete") expect(result.spec).toEqual(lineSpec);
  });

  it("returns CHART_INVALID with repairable issues for a bad spec", () => {
    const result = buildChartToolResult(revenue(), {
      resultId: "r3",
      spec: { ...lineSpec, measures: ["profit"] },
    });
    expectValid(result);
    expect(result.status).toBe("error");
    if (result.status !== "error") return;
    expect(result.error.code).toBe("CHART_INVALID");
    expect(result.error.retryable).toBe(false);
    expect(result.error.issues?.length).toBeGreaterThan(0);
    expect(result.error.issues?.some((i) => i.message.includes("profit"))).toBe(true);
    expect(result).not.toHaveProperty("dataset");
    expect(result).not.toHaveProperty("spec");
  });

  it("rejects unknown keys and unsupported variants in a supplied spec", () => {
    const extra = buildChartToolResult(revenue(), {
      resultId: "r4",
      spec: { ...lineSpec, render: "() => alert(1)" },
    });
    expect(extra.status === "error" && extra.error.issues?.[0]?.code).toBe("unknown-key");
    const variant = buildChartToolResult(revenue(), {
      resultId: "r5",
      spec: { ...lineSpec, presentation: { variant: "hatched" } },
    });
    expect(variant.status === "error" && variant.error.code).toBe("CHART_INVALID");
  });

  it("rejects a spec aimed at another dataset", () => {
    const result = buildChartToolResult(revenue(), {
      resultId: "r6",
      spec: { ...lineSpec, datasetId: "other" },
    });
    expect(result.status === "error" && result.error.issues?.[0]?.code).toBe("dataset-mismatch");
  });

  it("returns DATA_INVALID for an invalid dataset", () => {
    const bad = { ...revenue(), rows: [{ month: "2026-01-01", revenue: "lots" }] };
    const result = buildChartToolResult(bad, { resultId: "r7" });
    expectValid(result);
    expect(result.status === "error" && result.error.code).toBe("DATA_INVALID");
  });

  it("returns needs-mapping when field roles are ambiguous", () => {
    const result = buildChartToolResult(loadDataset("ambiguous-export"), { resultId: "r8" });
    expectValid(result);
    expect(result.status).toBe("needs-mapping");
    if (result.status === "needs-mapping") {
      expect(result.suggestions[0]?.spec.type).toBe("table");
      expect(result.suggestions.some((s) => s.requiresConfirmation)).toBe(true);
    }
  });

  it("does not mutate its input", () => {
    const input = revenue();
    const before = JSON.stringify(input);
    buildChartToolResult(input, { resultId: "r9", spec: lineSpec });
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe("summarizeChartToolResult", () => {
  it("never includes row values", () => {
    const result = buildChartToolResult(revenue(), { resultId: "s1" });
    const summary = summarizeChartToolResult(result);
    const text = JSON.stringify(summary);
    expect(text).not.toContain('"rows"');
    expect(text).not.toContain(String(revenue().rows[0]?.revenue));
    expect(summary.dataset?.rowCount).toBe(revenue().rows.length);
    expect(summary.dataset?.fields.map((f) => f.id)).toEqual(["month", "revenue"]);
  });

  it("passes safe error results through while preserving repairable issues", () => {
    const result = buildChartToolResult({}, { resultId: "s2" });
    expect(summarizeChartToolResult(result)).toEqual(result);
  });

  it("enforces strict model-safe allowlist: zero canary leaks across dataset, complete, needs-mapping, and error summaries", () => {
    const CANARIES = [
      "CANARY_ROW_ALPHA_901",
      "7310041",
      "CANARY_DATASET_WARN_MSG_902",
      "CANARY_FIELD_LABEL_DIM_903",
      "CANARY_FIELD_LABEL_MEAS_904",
      "CANARY_ORIG_COL_905",
      "CANARY_RESOURCE_LABEL_906",
      "CANARY_MODEL_LABEL_907",
      "CANARY_SPEC_TITLE_908",
      "CANARY_SPEC_DESC_909",
      "CANARY_SERIES_LABEL_910",
      "CANARY_SERIES_KEY_911",
      "CANARY_BAR_AXIS_912",
      "CANARY_LINE_AXIS_913",
      "private-east",
      "UNDECLARED_VALUE",
    ];

    const canaryDataset: ChartDataset = {
      schemaVersion: "1",
      id: "canary-ds",
      grain: "aggregated",
      fields: [
        {
          id: "region",
          label: "CANARY_FIELD_LABEL_DIM_903",
          originalColumnId: "CANARY_ORIG_COL_905",
          type: "string",
          role: "dimension",
          nullable: false,
        },
        {
          id: "revenue",
          label: "CANARY_FIELD_LABEL_MEAS_904",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "unknown",
        },
        {
          id: "margin",
          label: "CANARY_FIELD_LABEL_MEAS_904",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "percent",
          percentScale: "fraction",
        },
      ],
      rows: [
        { region: "CANARY_ROW_ALPHA_901", revenue: 7310041, margin: 0.42 },
        { region: "Grand Total", revenue: 7310041, margin: 0.42 },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
      source: {
        provider: "custom",
        resourceLabel: "CANARY_RESOURCE_LABEL_906",
        modelLabel: "CANARY_MODEL_LABEL_907",
        retrievedAt: "2026-10-31T12:00:00Z",
      },
      warnings: [
        {
          code: "mixed-column-types",
          message: "CANARY_DATASET_WARN_MSG_902",
          fieldId: "revenue",
        },
        {
          code: "private-east",
          message: "CANARY_DATASET_WARN_MSG_902",
          fieldId: "UNDECLARED_VALUE",
        },
      ],
    };

    const assertZeroCanaries = (value: unknown) => {
      const serialized = JSON.stringify(value);
      for (const canary of CANARIES) {
        expect(serialized).not.toContain(canary);
      }
    };

    // 1. summarizeDataset strips label, originalColumnId, warnings[].message, source, rows,
    // collapses unknown warning codes to DATA_WARNING, and drops undeclared warning fieldIds
    // while preserving allowlisted warning codes + declared fieldIds.
    const dsSummary = summarizeDataset(canaryDataset);
    assertZeroCanaries(dsSummary);
    expect(dsSummary.rowCount).toBe(2);
    expect(dsSummary.fields[0]).not.toHaveProperty("label");
    expect(dsSummary.fields[0]).not.toHaveProperty("originalColumnId");
    expect(dsSummary.warnings).toEqual([
      { code: "mixed-column-types", fieldId: "revenue" },
      { code: "DATA_WARNING" },
    ]);

    // 2. complete with explicit combo spec + lint warnings + free-text overrides.
    const comboResult = buildChartToolResult(canaryDataset, {
      resultId: "c1",
      spec: {
        schemaVersion: "1",
        id: "combo-1",
        datasetId: "canary-ds",
        title: "CANARY_SPEC_TITLE_908",
        description: "CANARY_SPEC_DESC_909",
        type: "combo",
        category: "region",
        barMeasures: ["revenue"],
        lineMeasures: ["margin"],
        dualAxis: true,
        barAxisLabel: "CANARY_BAR_AXIS_912",
        lineAxisLabel: "CANARY_LINE_AXIS_913",
        presentation: {
          palette: "categorical",
          variant: "gradient",
          legend: "show",
          height: 320,
          showGrid: true,
          showLabels: false,
          sort: { by: "value", direction: "desc" },
          series: {
            revenue: { label: "CANARY_SERIES_LABEL_910", color: "chart-1" },
            CANARY_SERIES_KEY_911: { label: "CANARY_SERIES_LABEL_910" },
          },
        },
      },
    });
    expect(comboResult.status).toBe("complete");
    const comboSummary = summarizeChartToolResult(comboResult);
    assertZeroCanaries(comboSummary);
    expect(comboSummary.spec).toEqual({
      schemaVersion: "1",
      id: "combo-1",
      datasetId: "canary-ds",
      type: "combo",
      category: "region",
      barMeasures: ["revenue"],
      lineMeasures: ["margin"],
      dualAxis: true,
      presentation: {
        palette: "categorical",
        variant: "gradient",
        legend: "show",
        height: 320,
        showGrid: true,
        showLabels: false,
        sort: { by: "value", direction: "desc" },
      },
    });
    expect(comboSummary.warnings?.map((w) => w.code)).toEqual([
      "lint/unknown-aggregation",
      "lint/possible-total-row",
    ]);
    for (const w of comboSummary.warnings ?? []) {
      expect(w).not.toHaveProperty("message");
    }

    // 3. complete with auto suggestions (which internally populate titles & reasons from labels/resourceLabel).
    const cleanAutoDataset: ChartDataset = {
      ...canaryDataset,
      fields: canaryDataset.fields.slice(0, 2),
      rows: [
        { region: "CANARY_ROW_ALPHA_901", revenue: 7310041 },
        { region: "CANARY_ROW_BETA_901", revenue: 6310041 },
      ],
    };
    const autoResult = buildChartToolResult(cleanAutoDataset, { resultId: "c2" });
    expect(autoResult.status).toBe("complete");
    const autoSummary = summarizeChartToolResult(autoResult);
    assertZeroCanaries(autoSummary);
    expect(autoSummary.suggestions?.length).toBeGreaterThan(0);
    for (const s of autoSummary.suggestions ?? []) {
      expect(s).not.toHaveProperty("reasons");
      expect(s).not.toHaveProperty("warnings");
      expect(s.spec).not.toHaveProperty("title");
    }

    // 4. needs-mapping (ambiguous roles with planted canaries).
    const ambiguousDataset: ChartDataset = {
      ...canaryDataset,
      id: "canary-ambig",
      fields: [
        {
          id: "c0",
          label: "CANARY_FIELD_LABEL_DIM_903",
          type: "string",
          role: "unknown",
          nullable: false,
        },
        {
          id: "c1",
          label: "CANARY_FIELD_LABEL_MEAS_904",
          type: "number",
          role: "unknown",
          nullable: false,
        },
      ],
      rows: [
        { c0: "CANARY_ROW_ALPHA_901", c1: 7310041 },
        { c0: "Grand Total", c1: 7310041 },
      ],
    };
    const mappingResult = buildChartToolResult(ambiguousDataset, { resultId: "c3" });
    expect(mappingResult.status).toBe("needs-mapping");
    const mappingSummary = summarizeChartToolResult(mappingResult);
    assertZeroCanaries(mappingSummary);
    expect(
      mappingSummary.suggestions?.some((s) => s.warningCodes?.includes("lint/possible-total-row")),
    ).toBe(true);

    // 5. error (CHART_INVALID & DATA_INVALID & forged messages).
    const invalidDonut = buildChartToolResult(canaryDataset, {
      resultId: "e1",
      spec: {
        schemaVersion: "1",
        id: "d1",
        datasetId: "canary-ds",
        title: "CANARY_SPEC_TITLE_908",
        description: "CANARY_SPEC_DESC_909",
        type: "donut",
        category: "region",
        value: "revenue",
        presentation: {
          series: { CANARY_SERIES_KEY_911: { label: "CANARY_SERIES_LABEL_910" } },
        },
      },
    });
    expect(invalidDonut.status).toBe("error");
    const invalidDonutSummary = summarizeChartToolResult(invalidDonut);
    assertZeroCanaries(invalidDonutSummary);
    expect(invalidDonutSummary.error?.issues?.[0]?.code).toBe("donut-not-additive");

    // A scatter plot with one measure on both axes keeps its code and message.
    const sameAxesScatter = buildChartToolResult(canaryDataset, {
      resultId: "e1-scatter",
      spec: {
        schemaVersion: "1",
        id: "s1",
        datasetId: "canary-ds",
        title: "CANARY_SPEC_TITLE_908",
        type: "scatter",
        x: "revenue",
        y: "revenue",
      },
    });
    const sameAxesSummary = summarizeChartToolResult(sameAxesScatter);
    assertZeroCanaries(sameAxesSummary);
    expect(sameAxesSummary.error?.issues?.[0]).toMatchObject({
      code: "scatter-same-axes",
      message: "A scatter plot requires two distinct measures for x and y.",
    });

    // Invalid presentation.series entry must not leak key via path.
    const invalidSeriesSpec = buildChartToolResult(canaryDataset, {
      resultId: "e2",
      spec: {
        schemaVersion: "1",
        id: "b1",
        datasetId: "canary-ds",
        title: "CANARY_SPEC_TITLE_908",
        type: "bar",
        category: "region",
        measures: ["revenue"],
        orientation: "vertical",
        stacking: "none",
        presentation: {
          series: { CANARY_SERIES_KEY_911: { color: "not-a-token" } },
        },
      },
    });
    expect(invalidSeriesSpec.status).toBe("error");
    assertZeroCanaries(summarizeChartToolResult(invalidSeriesSpec));

    // DATA_INVALID with undeclared row key (both scalar and nested object values) must never leak row keys in paths.
    const badRowKey = buildChartToolResult(
      {
        ...canaryDataset,
        rows: [
          { region: "a", revenue: 1, margin: 0.1, CANARY_ROW_ALPHA_901: 99 },
          { region: "b", revenue: 2, margin: 0.2 },
        ],
      },
      { resultId: "e3" },
    );
    expect(badRowKey.status).toBe("error");
    assertZeroCanaries(summarizeChartToolResult(badRowKey));

    const badRowObjectKey = buildChartToolResult(
      {
        ...canaryDataset,
        rows: [
          {
            region: "a",
            revenue: 1,
            margin: 0.1,
            CANARY_ROW_ALPHA_901: { nestedCanary: "CANARY_ROW_BETA_901" },
          } as unknown as Record<string, string | number | boolean | null>,
        ],
      },
      { resultId: "e3-obj" },
    );
    expect(badRowObjectKey.status).toBe("error");
    const badRowObjectSummary = summarizeChartToolResult(badRowObjectKey);
    assertZeroCanaries(badRowObjectSummary);
    expect(JSON.stringify(badRowObjectSummary)).not.toContain("nestedCanary");
    const rowIssues =
      badRowObjectSummary.error?.issues?.filter((i) => i.path?.[0] === "rows") ?? [];
    expect(rowIssues.length).toBeGreaterThan(0);
    for (const issue of rowIssues) {
      expect(issue.path).toEqual(["rows", 0]);
    }

    // Hand-forged error carrying canaries in message, issue code, issue fieldId, issue path & issue message gets sanitized.
    const forgedSummary = summarizeChartToolResult({
      schemaVersion: "1",
      resultId: "e4",
      status: "error",
      error: {
        code: "CHART_INVALID",
        message: "Leaked CANARY_DATASET_WARN_MSG_902",
        retryable: false,
        issues: [
          { code: "donut-not-additive", message: "Leaked CANARY_FIELD_LABEL_MEAS_904" },
          {
            code: "private-east",
            message: "Leaked private-east",
            fieldId: "UNDECLARED_VALUE",
            path: ["rows", 0, "title", "CANARY_ROW_ALPHA_901"],
          },
          {
            code: "schema",
            message: "Expected string",
            path: ["spec", "CANARY_SPEC_TITLE_908", "nested"],
          },
        ],
      },
    });
    assertZeroCanaries(forgedSummary);
    expect(forgedSummary.error?.issues?.[1]).toEqual({
      code: "VALIDATION_ISSUE",
      message: "Validation failed.",
      path: ["rows", 0],
    });
    expect(forgedSummary.error?.issues?.[2]).toEqual({
      code: "schema",
      message: "Value does not match schema.",
      path: ["spec"],
    });

    // Hand-forged complete result carrying canary tool warning code & undeclared fieldId gets sanitized
    // while preserving allowlisted warning code + declared fieldId.
    if (comboResult.status === "complete") {
      const forgedCompleteSummary = summarizeChartToolResult({
        ...comboResult,
        warnings: [
          {
            code: "lint/unknown-aggregation",
            message: "Leaked CANARY_DATASET_WARN_MSG_902",
            fieldId: "revenue",
          },
          {
            code: "private-east",
            message: "Leaked private-east",
            fieldId: "UNDECLARED_VALUE",
          },
        ],
      });
      assertZeroCanaries(forgedCompleteSummary);
      expect(forgedCompleteSummary.warnings).toEqual([
        { code: "lint/unknown-aggregation", fieldId: "revenue" },
        { code: "DATA_WARNING" },
      ]);
    }
  });
});
