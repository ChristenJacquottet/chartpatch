import { describe, expect, it } from "vitest";
import {
  type ChartDataset,
  type Field,
  formatValue,
  isAdditive,
  LINT_CODES,
  suggestCharts,
  validateChart,
  validateDataset,
} from "../src/index.js";
import { dataset, revenueDataset, revenueSpec } from "./helpers.js";

const codes = (r: { ok: boolean; issues?: { code: string }[] }) =>
  "issues" in r && r.issues ? r.issues.map((i) => i.code) : [];

describe("validateDataset", () => {
  it("rejects unknown versions with a specific code", () => {
    const r = validateDataset({ ...revenueDataset(), schemaVersion: "2" });
    expect(codes(r)).toEqual(["unsupported-version"]);
  });

  it("rejects unknown top-level keys", () => {
    expect(validateDataset({ ...revenueDataset(), extra: 1 }).ok).toBe(false);
  });

  it("rejects duplicate field ids", () => {
    const ds = revenueDataset();
    ds.fields.push({ ...ds.fields[0]! });
    expect(codes(validateDataset(ds))).toContain("duplicate-field-id");
  });

  it("rejects unsafe and undeclared row keys", () => {
    const ds = revenueDataset();
    const row = JSON.parse('{"region":"East","revenue":1,"__proto__":{"polluted":true}}');
    ds.rows = [row];
    ds.completeness = { status: "complete", returnedRows: 1, totalRows: 1 };
    const r = validateDataset(ds);
    expect(codes(r)).toContain("unknown-row-key");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("rejects missing columns and nonfinite numbers", () => {
    const ds = revenueDataset();
    ds.rows = [
      { region: "East" },
      { region: "West", revenue: Number.NaN },
      { region: "C", revenue: Infinity },
    ];
    const r = validateDataset(ds);
    expect(r.ok).toBe(false);
    expect(codes(r).length).toBeGreaterThanOrEqual(2);
    const missing = revenueDataset();
    missing.rows = [
      { region: "East" },
      { region: "West", revenue: 1 },
      { region: "C", revenue: 2 },
    ];
    expect(codes(validateDataset(missing))).toEqual(["invalid-value"]);
  });

  it("keeps null, zero, false, and empty string distinct", () => {
    const fields: Field[] = [
      { id: "s", label: "S", type: "string", role: "dimension", nullable: true },
      { id: "n", label: "N", type: "number", role: "measure", nullable: true },
      { id: "b", label: "B", type: "boolean", role: "dimension", nullable: true },
    ];
    const rows = [
      { s: "", n: 0, b: false },
      { s: null, n: null, b: null },
    ];
    const r = validateDataset(dataset({ fields, rows }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.rows).toEqual(rows);
    expect(formatValue(fields[1]!, 0)).toBe("0");
    expect(formatValue(fields[1]!, null)).toBe("—");
  });

  it("rejects null in a non-nullable field", () => {
    const ds = revenueDataset();
    ds.rows[0]!.revenue = null;
    expect(codes(validateDataset(ds))).toContain("invalid-value");
  });

  it("requires decimal strings for unsafe integers and preserves them exactly", () => {
    const fields: Field[] = [
      { id: "acct", label: "Balance", type: "decimal", role: "measure", nullable: false },
    ];
    expect(
      validateDataset(dataset({ fields, rows: [{ acct: "12345678901234567890.12" }] })).ok,
    ).toBe(true);
    const asNumber: Field[] = [{ ...fields[0]!, type: "number" }];
    expect(
      codes(validateDataset(dataset({ fields: asNumber, rows: [{ acct: 2 ** 60 }] }))),
    ).toContain("invalid-value");
    expect(formatValue(fields[0]!, "12345678901234567890.12")).toBe(
      "12,345,678,901,234,567,890.12",
    );
  });

  it("parses dates as calendar dates and requires zones for naive datetimes", () => {
    const date: Field = {
      id: "d",
      label: "D",
      type: "date",
      role: "dimension",
      nullable: false,
      timeGrain: "month",
    };
    expect(validateDataset(dataset({ fields: [date], rows: [{ d: "2026-02-30" }] })).ok).toBe(
      false,
    );
    expect(formatValue(date, "2026-01-01")).toBe("Jan 2026");
    const dt: Field = { id: "t", label: "T", type: "datetime", role: "dimension", nullable: false };
    expect(
      validateDataset(dataset({ fields: [dt], rows: [{ t: "2026-01-01T10:00:00" }] })).ok,
    ).toBe(false);
    expect(
      validateDataset(dataset({ fields: [dt], rows: [{ t: "2026-01-01T10:00:00Z" }] })).ok,
    ).toBe(true);
    expect(
      validateDataset(
        dataset({
          fields: [{ ...dt, timeZone: "America/New_York" }],
          rows: [{ t: "2026-01-01T10:00:00" }],
        }),
      ).ok,
    ).toBe(true);
  });

  it("formats explicit percentage scales and never guesses currency", () => {
    const frac: Field = {
      id: "p",
      label: "P",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "percent",
      percentScale: "fraction",
    };
    const whole: Field = { ...frac, percentScale: "whole" };
    expect(formatValue(frac, 0.125)).toBe("12.5%");
    expect(formatValue(whole, 12.5)).toBe("12.5%");
    const noCurrency = {
      id: "r",
      label: "Revenue",
      type: "number",
      role: "measure",
      nullable: false,
      unit: "currency",
    };
    expect(validateDataset(dataset({ fields: [noCurrency as Field], rows: [] })).ok).toBe(false);
  });

  it("checks completeness counts", () => {
    const ds = revenueDataset();
    ds.completeness = { status: "partial", returnedRows: 2 };
    expect(codes(validateDataset(ds))).toContain("row-count-mismatch");
    const ds2 = revenueDataset();
    ds2.completeness = { status: "partial", returnedRows: 3, totalRows: 2 };
    expect(validateDataset(ds2).ok).toBe(false);
  });

  it("rejects results above the row limit", () => {
    const fields: Field[] = [
      { id: "n", label: "N", type: "number", role: "measure", nullable: false },
    ];
    const rows = Array.from({ length: 5001 }, (_, i) => ({ n: i }));
    expect(codes(validateDataset(dataset({ fields, rows })))).toEqual(["result-too-large"]);
  });
});

describe("validateChart", () => {
  const ds = () => validateDataset(revenueDataset()) as { ok: true; value: ChartDataset };

  it("rejects unknown keys, HTML, and URLs in specs", () => {
    expect(validateChart(ds().value, { ...revenueSpec(), onClick: "x" }).ok).toBe(false);
    expect(validateChart(ds().value, { ...revenueSpec(), title: "<img src=x>" }).ok).toBe(false);
    expect(validateChart(ds().value, { ...revenueSpec(), title: "see https://evil.test" }).ok).toBe(
      false,
    );
  });

  it("rejects unsupported variants with the supported list", () => {
    const r = validateChart(ds().value, { ...revenueSpec(), presentation: { variant: "dashed" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]?.message).toContain("default, gradient");
  });

  it("rejects a scatter plot with the same measure on both axes", () => {
    const measure = (id: string): Field => ({
      id,
      label: id,
      type: "number",
      role: "measure",
      nullable: false,
    });
    const d = dataset({
      fields: [measure("spend"), measure("orders")],
      rows: [
        { spend: 10, orders: 2 },
        { spend: 30, orders: 5 },
      ],
    });
    const scatter = (x: string, y: string) =>
      validateChart(d, {
        schemaVersion: "1",
        id: "s",
        datasetId: "ds",
        title: "Spend and orders",
        type: "scatter",
        x,
        y,
      });

    const same = scatter("spend", "spend");
    expect(same.ok).toBe(false);
    if (!same.ok) {
      expect(same.issues).toHaveLength(1);
      expect(same.issues[0]).toMatchObject({
        code: "scatter-same-axes",
        message: "A scatter plot requires two distinct measures for x and y.",
        path: ["y"],
        fieldId: "spend",
      });
    }
    expect(scatter("spend", "orders").ok).toBe(true);
    // An unknown field keeps its own issue.
    expect(codes(scatter("missing", "spend"))).not.toContain("scatter-same-axes");
  });

  it("does not turn numeric dimension ids into measures", () => {
    const fields: Field[] = [
      { id: "zip", label: "Postal code", type: "number", role: "dimension", nullable: false },
      { id: "n", label: "Orders", type: "number", role: "measure", nullable: false },
    ];
    const d = dataset({ fields, rows: [{ zip: 10001, n: 3 }] });
    const spec = {
      schemaVersion: "1",
      id: "x",
      datasetId: "ds",
      title: "T",
      type: "bar",
      category: "n",
      measures: ["zip"],
      orientation: "vertical",
      stacking: "none",
    };
    expect(codes(validateChart(d, spec))).toContain("incompatible-field");
  });

  it("refuses duplicate category keys instead of summing", () => {
    const d = revenueDataset();
    d.rows.push({ region: "East", revenue: 1 });
    d.completeness = { status: "complete", returnedRows: 4, totalRows: 4 };
    expect(codes(validateChart(d, revenueSpec()))).toContain("duplicate-keys");
  });

  it("refuses to stack percentages", () => {
    const fields: Field[] = [
      { id: "c", label: "C", type: "string", role: "dimension", nullable: false },
      { id: "s", label: "S", type: "string", role: "dimension", nullable: false },
      {
        id: "p",
        label: "P",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "percent",
        percentScale: "fraction",
      },
    ];
    const d = dataset({
      fields,
      rows: [
        { c: "a", s: "x", p: 0.5 },
        { c: "a", s: "y", p: 0.5 },
      ],
    });
    const spec = {
      schemaVersion: "1",
      id: "x",
      datasetId: "ds",
      title: "T",
      type: "bar",
      category: "c",
      measures: ["p"],
      series: "s",
      orientation: "vertical",
      stacking: "normal",
    };
    expect(codes(validateChart(d, spec))).toContain("stack-not-additive");
  });

  it("treats percent fields as strictly non-additive even with aggregation: 'sum' or 'count'", () => {
    for (const aggregation of ["sum", "count"] as const) {
      const percentField: Field = {
        id: "rate",
        label: "Conversion Rate",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "percent",
        percentScale: "fraction",
        aggregation,
      };
      expect(isAdditive(percentField)).toBe(false);

      const d = dataset({
        fields: [
          { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
          { id: "channel", label: "Channel", type: "string", role: "dimension", nullable: false },
          percentField,
        ],
        rows: [
          { region: "East", channel: "Online", rate: 0.4 },
          { region: "West", channel: "Retail", rate: 0.35 },
        ],
      });

      const donut = validateChart(d, {
        schemaVersion: "1",
        id: `donut-pct-${aggregation}`,
        datasetId: d.id,
        title: "Percent donut",
        type: "donut",
        category: "region",
        value: "rate",
      });
      expect(donut.ok).toBe(false);
      expect(codes(donut)).toContain("donut-not-additive");

      const stacked = validateChart(d, {
        schemaVersion: "1",
        id: `stack-pct-${aggregation}`,
        datasetId: d.id,
        title: "Stacked percent",
        type: "bar",
        category: "region",
        series: "channel",
        measures: ["rate"],
        orientation: "vertical",
        stacking: "normal",
      });
      expect(stacked.ok).toBe(false);
      expect(codes(stacked)).toContain("stack-not-additive");
    }
  });

  it.each(["number", "decimal"] as const)("warns at eight positive donut slices (%s)", (type) => {
    const check = (positive: number) => {
      const fields = revenueDataset().fields.map((f) => (f.id === "revenue" ? { ...f, type } : f));
      // Region 0 is omitted from the donut. Only the remaining rows draw slices.
      const rows = Array.from({ length: positive + 1 }, (_, i) => ({
        region: `Region ${i}`,
        revenue: type === "decimal" ? String(i) : i,
      }));
      const d = dataset({ fields, rows });
      return validateChart(d, {
        schemaVersion: "1",
        id: "shares",
        datasetId: d.id,
        title: "Revenue by region",
        type: "donut",
        category: "region",
        value: "revenue",
      });
    };

    const seven = check(7);
    expect(seven.ok).toBe(true);
    expect(seven.warnings.map((w) => w.code)).not.toContain("lint/donut-many-slices");

    expect(LINT_CODES.donutManySlices).toBe("lint/donut-many-slices");
    const eight = check(8);
    expect(eight.ok).toBe(true);
    expect(eight.warnings).toContainEqual(
      expect.objectContaining({ code: LINT_CODES.donutManySlices, severity: "warning" }),
    );
    expect(codes(check(9))).toContain("donut-too-many-slices");
  });

  it("accepts the hatched variant for donut charts", () => {
    const d = revenueDataset();
    const res = validateChart(d, {
      schemaVersion: "1",
      id: "donut-hatched",
      datasetId: d.id,
      title: "Revenue share by region",
      type: "donut",
      category: "region",
      value: "revenue",
      presentation: { variant: "hatched" },
    });
    expect(res.ok).toBe(true);
  });

  it.each(["line", "area"] as const)("warns when a %s chart has one plotted point", (type) => {
    const d = revenueDataset();
    const fields: Field[] = [
      { id: "day", label: "Day", type: "date", role: "dimension", nullable: true },
      d.fields.find((f) => f.id === "revenue")!,
      { ...d.fields.find((f) => f.id === "revenue")!, id: "cost", label: "Cost" },
    ];
    const warnings = (rows: ChartDataset["rows"], measures = ["revenue"]) => {
      const ds = dataset({ fields, rows });
      const r = validateChart(ds, {
        schemaVersion: "1",
        id: "trend",
        datasetId: ds.id,
        title: "Revenue by day",
        type,
        x: "day",
        measures,
      });
      expect(r.ok).toBe(true);
      return r.warnings.filter((w) => w.code === LINT_CODES.lineSinglePoint);
    };
    const row = (day: string | null, revenue: number | null, cost: number | null = null) => ({
      day,
      revenue,
      cost,
    });

    expect(LINT_CODES.lineSinglePoint).toBe("lint/line-single-point");
    const one = warnings([row("2026-01-01", 5)]);
    expect(one).toHaveLength(1);
    expect(one[0]!.severity).toBe("warning");
    // A zero is a point. A row without an x value or a plotted measure is not.
    expect(warnings([row("2026-01-01", 0), row(null, 7), row("2026-01-02", null, 9)])).toHaveLength(
      1,
    );

    expect(warnings([])).toHaveLength(0);
    expect(warnings([row("2026-01-01", null)])).toHaveLength(0);
    expect(warnings([row("2026-01-01", 5), row("2026-01-02", 6)])).toHaveLength(0);
    // Two measures can have their only values in different rows.
    expect(
      warnings([row("2026-01-01", 5), row("2026-01-02", null, 6)], ["revenue", "cost"]),
    ).toHaveLength(0);
  });

  it("refuses donuts over partial results", () => {
    const d = revenueDataset();
    d.completeness = { status: "partial", returnedRows: 3, totalRows: 10, reason: "limit" };
    const spec = {
      schemaVersion: "1",
      id: "x",
      datasetId: d.id,
      title: "T",
      type: "donut",
      category: "region",
      value: "revenue",
    };
    expect(codes(validateChart(d, spec))).toContain("donut-incomplete");
  });

  it("refuses a plain KPI over many rows (no implicit sum)", () => {
    const spec = {
      schemaVersion: "1",
      id: "x",
      datasetId: "fixture-revenue-by-region",
      title: "T",
      type: "kpi",
      value: "revenue",
    };
    expect(codes(validateChart(revenueDataset(), spec))).toContain("kpi-needs-one-row");
  });

  it("refuses decimals that would lose precision when plotted", () => {
    const fields: Field[] = [
      { id: "c", label: "C", type: "string", role: "dimension", nullable: false },
      { id: "v", label: "V", type: "decimal", role: "measure", nullable: false },
    ];
    const d = dataset({ fields, rows: [{ c: "a", v: "12345678901234567890" }] });
    const spec = {
      schemaVersion: "1",
      id: "x",
      datasetId: "ds",
      title: "T",
      type: "bar",
      category: "c",
      measures: ["v"],
      orientation: "vertical",
      stacking: "none",
    };
    expect(codes(validateChart(d, spec))).toContain("decimal-precision");
  });

  it("warns, with a lint, on partial data and possible total rows", () => {
    const d = revenueDataset();
    d.rows.push({ region: "Total", revenue: 335000 });
    d.completeness = { status: "partial", returnedRows: 4, reason: "limit" };
    const r = validateChart(d, revenueSpec());
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toEqual(["lint/partial-data", "lint/possible-total-row"]);
  });

  it("names the field id, not the label or cell, in the total-row warning and other findings", () => {
    const d = revenueDataset();
    d.fields[0]!.label = "CANARY_FIELD_LABEL_REGION";
    d.fields[1]!.label = "CANARY_FIELD_LABEL_REVENUE";
    d.rows.push({ region: "Grand Total", revenue: 335000 });
    d.completeness = { status: "complete", returnedRows: 4, totalRows: 4 };
    const message = validateChart(d, revenueSpec()).warnings[0]?.message;
    expect(message).toContain('"region"');
    expect(message).not.toContain("CANARY_FIELD_LABEL");
    expect(message).not.toContain("Grand Total");

    // Validation errors also interpolate field.id, never field.label.
    const nonAdditiveDonut = validateChart(
      {
        ...revenueDataset(),
        fields: [
          { ...revenueDataset().fields[0]!, label: "CANARY_FIELD_LABEL_DIM" },
          { ...revenueDataset().fields[1]!, label: "CANARY_FIELD_LABEL_MEAS", aggregation: "avg" },
        ],
      },
      {
        schemaVersion: "1",
        id: "donut-avg",
        datasetId: "fixture-revenue-by-region",
        title: "Donut",
        type: "donut",
        category: "region",
        value: "revenue",
      },
    );
    expect(nonAdditiveDonut.ok).toBe(false);
    if (!nonAdditiveDonut.ok) {
      expect(nonAdditiveDonut.issues[0]?.message).toContain('"revenue"');
      expect(nonAdditiveDonut.issues[0]?.message).not.toContain("CANARY_FIELD_LABEL");
    }

    const dup = revenueDataset();
    dup.fields[0]!.label = "CANARY_FIELD_LABEL_DUP";
    dup.rows.push({ region: "East", revenue: 1 });
    dup.completeness = { status: "complete", returnedRows: 4, totalRows: 4 };
    const dupRes = validateChart(dup, revenueSpec());
    expect(dupRes.ok).toBe(false);
    if (!dupRes.ok) {
      expect(dupRes.issues[0]?.message).toContain("region");
      expect(dupRes.issues[0]?.message).not.toContain("CANARY_FIELD_LABEL_DUP");
    }
  });

  it("treats mixed percentScale (fraction vs. whole) as incompatible units across combo, stacking, lints, and suggestions", () => {
    const d = dataset({
      fields: [
        { id: "m", label: "Month", type: "date", role: "dimension", nullable: false },
        {
          id: "frac",
          label: "Conversion Rate",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "percent",
          percentScale: "fraction",
        },
        {
          id: "whole",
          label: "Retention Rate",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "percent",
          percentScale: "whole",
        },
      ],
      rows: [
        { m: "2026-01-01", frac: 0.5, whole: 50 },
        { m: "2026-02-01", frac: 0.6, whole: 60 },
      ],
    });

    // Shared-axis combo refuses mixing fraction and whole percentages.
    const comboShared = validateChart(d, {
      schemaVersion: "1",
      id: "combo-mixed-pct",
      datasetId: d.id,
      title: "Mixed percent scales",
      type: "combo",
      category: "m",
      barMeasures: ["frac"],
      lineMeasures: ["whole"],
    });
    expect(comboShared.ok).toBe(false);
    expect(codes(comboShared)).toContain("combo-dual-axis-required");

    // Stacked bar flags mixed units in addition to non-additive.
    const stacked = validateChart(d, {
      schemaVersion: "1",
      id: "stack-mixed-pct",
      datasetId: d.id,
      title: "Stacked mixed pct",
      type: "bar",
      category: "m",
      measures: ["frac", "whole"],
      orientation: "vertical",
      stacking: "normal",
    });
    expect(stacked.ok).toBe(false);
    expect(codes(stacked)).toContain("stack-mixed-units");

    // Unstacked line emits lint/dual-unit warning.
    const lineRes = validateChart(d, {
      schemaVersion: "1",
      id: "line-mixed-pct",
      datasetId: d.id,
      title: "Line mixed pct",
      type: "line",
      x: "m",
      measures: ["frac", "whole"],
    });
    expect(lineRes.ok).toBe(true);
    if (lineRes.ok) {
      expect(lineRes.warnings.map((w) => w.code)).toContain(LINT_CODES.dualUnit);
    }

    // suggestCharts never groups fraction and whole percentages onto one shared axis.
    const suggestions = suggestCharts(d, { maxSuggestions: 10 });
    expect(suggestions[0]?.spec.type).toBe("table");
    const lineSuggestion = suggestions.find((s) => s.spec.type === "line");
    if (lineSuggestion?.spec.type === "line") {
      expect(lineSuggestion.spec.measures).toHaveLength(1);
    }
  });

  it("says what a structurally invalid spec should have been", () => {
    const d = revenueDataset();
    const first = (patch: object) => {
      const r = validateChart(d, { ...revenueSpec(), ...patch });
      return r.ok ? undefined : r.issues[0];
    };
    expect(first({ rows: [{ region: "Secret" }] })).toMatchObject({
      code: "unknown-key",
      message: 'Unknown key "rows". Remove it.',
    });
    expect(first({ orientation: "sideways" })).toMatchObject({
      message: 'Expected one of "vertical", "horizontal".',
      path: ["orientation"],
    });
    expect(first({ category: 7 })).toMatchObject({ message: "Expected string." });
    expect(first({ type: "pie" })?.message).toMatch(/"bar".*"table"/);
  });
});

describe("instant formatting", async () => {
  const { formatInstant, formatValue: fv } = await import("../src/index.js");
  it("labels retrieval instants with their zone", () => {
    expect(formatInstant("2026-10-31T12:00:00Z")).toBe("Oct 31, 2026, 12:00 PM UTC");
    expect(formatInstant("2026-10-31T12:00:00Z", { timeZone: "America/New_York" })).toBe(
      "Oct 31, 2026, 8:00 AM EDT",
    );
  });
  it("formats offset datetimes in the field zone", () => {
    const f: Field = {
      id: "t",
      label: "T",
      type: "datetime",
      role: "dimension",
      nullable: false,
      timeZone: "Europe/Paris",
    };
    expect(fv(f, "2026-01-15T10:00:00Z")).toBe("Jan 15, 2026, 11:00 AM GMT+1");
  });
});
