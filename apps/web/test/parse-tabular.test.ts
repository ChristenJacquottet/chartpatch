import { LIMITS, suggestCharts, validateChart } from "@chartpatch/core";
import { chartTypeOptions } from "@chartpatch/react";
import { describe, expect, it } from "vitest";
import {
  auditDatasetChartTypes,
  buildPastedDataset,
  MAX_TABULAR_BYTES,
  PASTE_PRESETS,
  parseTabular,
} from "@/lib/parse-tabular";

describe("parseTabular — formats & RFC-4180 handling", () => {
  it("parses CSV with CRLF, blank lines, UTF-8 BOM, quoted commas, escaped quotes, and embedded newlines", () => {
    const csv = [
      "\uFEFFregion,note,revenue,active,recorded_on",
      '"East, Coastal","Said ""hello""\nnext line",1200.5,true,2026-01-15',
      "",
      '"West, Inland","Plain",0,false,2026-02-20',
      "   ",
    ].join("\r\n");

    const parsed = parseTabular(csv);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.value.format).toBe("csv");
    expect(parsed.value.fields.map((f) => [f.id, f.type, f.role, f.nullable])).toEqual([
      ["region", "string", "dimension", false],
      ["note", "string", "dimension", false],
      ["revenue", "number", "measure", false],
      ["active", "boolean", "dimension", false],
      ["recorded_on", "date", "time", false],
    ]);
    expect(parsed.value.rows).toEqual([
      {
        region: "East, Coastal",
        note: 'Said "hello"\nnext line',
        revenue: 1200.5,
        active: true,
        recorded_on: "2026-01-15",
      },
      {
        region: "West, Inland",
        note: "Plain",
        revenue: 0,
        active: false,
        recorded_on: "2026-02-20",
      },
    ]);
  });

  it("auto-detects and parses TSV", () => {
    const tsv = "region\trevenue\torders\nEast\t1500\t12\nWest\t2300\t19\n";
    const parsed = parseTabular(tsv);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.value.format).toBe("tsv");
    expect(parsed.value.rows).toEqual([
      { region: "East", revenue: 1500, orders: 12 },
      { region: "West", revenue: 2300, orders: 19 },
    ]);
  });

  it("parses JSON arrays of flat objects and handles missing keys as null", () => {
    const json = JSON.stringify([
      { region: "East", revenue: 1200, month: "2026-01-01" },
      { region: "West", revenue: 0, month: "2026-02-01", note: "Promo" },
      { region: "North", month: "2026-03-01" },
    ]);

    const parsed = parseTabular(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.value.format).toBe("json");
    expect(parsed.value.fields.map((f) => [f.id, f.type, f.nullable])).toEqual([
      ["region", "string", false],
      ["revenue", "number", true],
      ["month", "date", false],
      ["note", "string", true],
    ]);
    expect(parsed.value.rows).toEqual([
      { region: "East", revenue: 1200, month: "2026-01-01", note: null },
      { region: "West", revenue: 0, month: "2026-02-01", note: "Promo" },
      { region: "North", revenue: null, month: "2026-03-01", note: null },
    ]);
  });
});

describe("parseTabular — null vs zero vs empty string integrity", () => {
  it("never converts empty CSV cells to 0 while keeping literal 0 as 0", () => {
    const csv = ["region,revenue", "East,100", "West,0", "North,", "South,   "].join("\n");
    const parsed = parseTabular(csv);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const revField = parsed.value.fields.find((f) => f.id === "revenue")!;
    expect(revField.type).toBe("number");
    expect(revField.nullable).toBe(true);
    expect(parsed.value.rows.map((r) => r.revenue)).toEqual([100, 0, null, null]);
  });

  it("never converts null or empty string in JSON numeric columns to 0", () => {
    const json = JSON.stringify([
      { account: "A", spend: 250 },
      { account: "B", spend: 0 },
      { account: "C", spend: null },
      { account: "D", spend: "" },
    ]);
    const parsed = parseTabular(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const spend = parsed.value.fields.find((f) => f.id === "spend")!;
    expect(spend.type).toBe("number");
    expect(spend.nullable).toBe(true);
    expect(parsed.value.rows.map((r) => r.spend)).toEqual([250, 0, null, null]);
  });
});

describe("parseTabular — headers, IDs, and formatting hints", () => {
  it("sanitizes headers, avoids prototype-polluting ids, and disambiguates duplicates", () => {
    const csv = [
      "Sales ($),Sales ($),__proto__,prototype,constructor,  ",
      "10,20,a,b,c,d",
      "30,40,e,f,g,h",
    ].join("\n");
    const parsed = parseTabular(csv);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const ids = parsed.value.fields.map((f) => f.id);
    expect(ids).toEqual(["sales", "sales_2", "proto", "col_prototype", "col_constructor", "col_6"]);
    for (const unsafe of ["__proto__", "prototype", "constructor"]) {
      expect(ids).not.toContain(unsafe);
    }
    expect(parsed.value.warnings.some((w) => w.code === "duplicate-header")).toBe(true);

    const built = buildPastedDataset(parsed.value);
    expect(built.ok).toBe(true);
  });

  it("emits currency and percent hints without silently guessing unit, currency, or aggregation", () => {
    const csv = [
      "account,revenue,margin",
      'Northwind,"$1,250.50",18.5%',
      'Contoso,"$890.00",12%',
    ].join("\n");
    const parsed = parseTabular(csv);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.value.inferredHints.revenue).toEqual({
      currencySymbol: "$",
      suggestedCurrency: "USD",
      detectedCommas: true,
    });
    expect(parsed.value.inferredHints.margin).toEqual({
      detectedPercent: true,
      suggestedPercentScale: "whole",
    });
    expect(parsed.value.rows).toEqual([
      { account: "Northwind", revenue: 1250.5, margin: 18.5 },
      { account: "Contoso", revenue: 890, margin: 12 },
    ]);

    const built = buildPastedDataset(parsed.value);
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const rev = built.dataset.fields.find((f) => f.id === "revenue")!;
    const margin = built.dataset.fields.find((f) => f.id === "margin")!;
    expect(rev.unit).toBeUndefined();
    expect(rev.currency).toBeUndefined();
    expect(rev.aggregation).toBeUndefined();
    expect(margin.unit).toBeUndefined();
    expect(margin.percentScale).toBeUndefined();
    expect(margin.aggregation).toBeUndefined();
    expect(built.dataset.source.provider).toBe("custom");
    expect(built.dataset.source.resourceLabel).toBe("Pasted data (browser only)");
    expect(built.dataset.grain).toBe("aggregated");
  });

  it("keeps columns with mixed currency symbols as text instead of merging units", () => {
    const csv = ["region,amount", "US,$100", "EU,€200"].join("\n");
    const parsed = parseTabular(csv);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.value.fields.find((f) => f.id === "amount")?.type).toBe("string");
    expect(parsed.value.warnings.some((w) => w.code === "mixed-format-column")).toBe(true);
  });
});

describe("buildPastedDataset — semantic overrides & validation", () => {
  it("applies aggregation, unit, currency, role, and completeness overrides and enforces validator rules", () => {
    const csv = [
      "account,avg_order_value",
      "Northwind,412.5",
      "Contoso,285",
      "Fabrikam,540.25",
    ].join("\n");
    const parsed = parseTabular(csv);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const builtAvg = buildPastedDataset(parsed.value, {
      completeness: "complete",
      fields: {
        avg_order_value: {
          role: "measure",
          aggregation: "avg",
          unit: "currency",
          currency: "EUR",
        },
      },
    });
    expect(builtAvg.ok).toBe(true);
    if (!builtAvg.ok) return;

    const aov = builtAvg.dataset.fields.find((f) => f.id === "avg_order_value")!;
    expect(aov.aggregation).toBe("avg");
    expect(aov.unit).toBe("currency");
    expect(aov.currency).toBe("EUR");

    const donutCheck = validateChart(builtAvg.dataset, {
      schemaVersion: "1",
      id: "check",
      datasetId: builtAvg.dataset.id,
      title: "Donut check",
      type: "donut",
      category: "account",
      value: "avg_order_value",
    });
    expect(donutCheck.ok).toBe(false);
    if (!donutCheck.ok) {
      expect(donutCheck.issues[0]?.code).toBe("donut-not-additive");
    }

    const builtPartial = buildPastedDataset(parsed.value, {
      completeness: "partial",
      fields: {
        avg_order_value: { role: "measure", aggregation: "sum" },
      },
    });
    expect(builtPartial.ok).toBe(true);
    if (!builtPartial.ok) return;

    expect(builtPartial.dataset.completeness.status).toBe("partial");
    const partialDonut = validateChart(builtPartial.dataset, {
      schemaVersion: "1",
      id: "check-partial",
      datasetId: builtPartial.dataset.id,
      title: "Partial donut",
      type: "donut",
      category: "account",
      value: "avg_order_value",
    });
    expect(partialDonut.ok).toBe(false);
    if (!partialDonut.ok) {
      expect(partialDonut.issues[0]?.code).toBe("donut-incomplete");
    }
  });

  it("rejects forcing time role on non-date strings via validateDataset", () => {
    const parsed = parseTabular("label,value\nNotADate,10\nAlsoNot,20");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const built = buildPastedDataset(parsed.value, {
      fields: { label: { role: "time" } },
    });
    expect(built.ok).toBe(false);
    if (!built.ok) {
      expect(built.issues[0]?.code).toBe("invalid-value");
    }
  });
});

describe("parseTabular — limits & malformed input rejection", () => {
  it("rejects inputs exceeding LIMITS.rows, LIMITS.fields, and MAX_TABULAR_BYTES", () => {
    const tooManyRows = [
      "a,b",
      ...Array.from({ length: LIMITS.rows + 1 }, (_, i) => `r${i},${i}`),
    ].join("\n");
    const rowResult = parseTabular(tooManyRows);
    expect(rowResult.ok).toBe(false);
    if (!rowResult.ok) expect(rowResult.issues[0]?.code).toBe("result-too-large");

    const headers = Array.from({ length: LIMITS.fields + 1 }, (_, i) => `c${i}`).join(",");
    const vals = Array.from({ length: LIMITS.fields + 1 }, (_, i) => `${i}`).join(",");
    const fieldResult = parseTabular(`${headers}\n${vals}`);
    expect(fieldResult.ok).toBe(false);
    if (!fieldResult.ok) expect(fieldResult.issues[0]?.code).toBe("too-many-fields");

    const huge = "a".repeat(MAX_TABULAR_BYTES + 1);
    const sizeResult = parseTabular(huge);
    expect(sizeResult.ok).toBe(false);
    if (!sizeResult.ok) expect(sizeResult.issues[0]?.code).toBe("input-too-large");
  });

  it("rejects malformed JSON, non-array JSON, nested objects/arrays, and broken CSV quotes", () => {
    const cases: [string, string][] = [
      ["   ", "empty-input"],
      ["region,revenue", "empty-rows"],
      ['region,revenue\n"East,100', "malformed-delimited"],
      ['region,revenue\n"East"oops,100', "malformed-delimited"],
      ["region,revenue\nEast,100,extra", "column-count-mismatch"],
      ['{"region":"East"}', "json-not-array"],
      ["[]", "empty-rows"],
      ["[1, 2, 3]", "json-row-not-object"],
      ['[{"region":"East","meta":{"tier":1}}]', "json-nested-value"],
      ['[{"region":"East","tags":["a"]}]', "json-nested-value"],
      ["[{bad json", "invalid-json"],
    ];

    for (const [input, expectedCode] of cases) {
      const res = parseTabular(input);
      expect(res.ok, input).toBe(false);
      if (!res.ok) {
        expect(res.issues[0]?.code, input).toBe(expectedCode);
      }
    }
  });

  it("pads short CSV rows with null and emits a warning", () => {
    const parsed = parseTabular("a,b,c\n1,2,3\n4,5");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.value.rows[1]).toEqual({ a: 4, b: 5, c: null });
    expect(parsed.value.warnings.some((w) => w.code === "short-row")).toBe(true);
  });
});

describe("PASTE_PRESETS & auditDatasetChartTypes", () => {
  it("provides 3 synthetic presets that validate and trigger the expected guardrails", () => {
    expect(PASTE_PRESETS).toHaveLength(3);
    for (const preset of PASTE_PRESETS) {
      expect(preset.synthetic).toBe(true);
      const parsed = parseTabular(preset.input);
      expect(parsed.ok, preset.id).toBe(true);
      if (!parsed.ok) continue;

      const built = buildPastedDataset(parsed.value, preset.overrides);
      expect(built.ok, preset.id).toBe(true);
      if (!built.ok) continue;

      const suggestions = suggestCharts(built.dataset);
      expect(suggestions.length, preset.id).toBeGreaterThan(0);

      const options = chartTypeOptions(built.dataset, suggestions[0]!.spec);
      const audit = auditDatasetChartTypes(built.dataset, options);

      if (preset.id === "synthetic-account-averages") {
        const donut = audit.find((a) => a.type === "donut");
        expect(donut?.code).toBe("donut-not-additive");
      } else if (preset.id === "synthetic-monthly-revenue") {
        expect(suggestions[0]?.spec.type).toBe("line");
      } else if (preset.id === "synthetic-duplicate-regions") {
        expect(audit.find((a) => a.type === "bar")?.code).toBe("duplicate-keys");
        expect(audit.find((a) => a.type === "donut")?.code).toBe("duplicate-keys");
        expect(suggestions[0]?.spec.type).toBe("table");
      }
    }
  });
});
