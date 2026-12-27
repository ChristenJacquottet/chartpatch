import type { ChartDataset } from "@chartpatch/core";
import { describe, expect, it, vi } from "vitest";
import {
  downloadTextFile,
  exportDatasetCsv,
  exportDatasetJson,
  exportMarkdownTable,
  neutralizeCsvFormula,
} from "../src/index.js";
import { REGION_REVENUE_DATASET } from "./fixtures.js";

/** Synthetic dataset for high-precision decimals, CSV formula triggers, quoting, and pipes. */
const EDGE_CASE_DATASET: ChartDataset = {
  schemaVersion: "1",
  id: "synthetic-export-edge-cases",
  fields: [
    {
      id: "label",
      label: "=FormulaHeader",
      type: "string",
      role: "dimension",
      nullable: true,
    },
    {
      id: "delta",
      label: "Delta",
      type: "number",
      role: "measure",
      nullable: true,
    },
    {
      id: "exact_amount",
      label: "Exact Amount",
      type: "decimal",
      role: "measure",
      nullable: true,
    },
  ],
  rows: [
    { label: "=SUM(A1:A2)", delta: -123.45, exact_amount: "12345678901234567890.123456" },
    { label: "+cmd|' /C calc'!A0", delta: 0, exact_amount: "-98765432109876543210.05" },
    { label: "-2+3", delta: null, exact_amount: null },
    { label: "-SUM(A1)", delta: 42.5, exact_amount: "100.00" },
    { label: "@SUM(1+1)", delta: 1, exact_amount: "1.0" },
    { label: "\tIndented", delta: 2, exact_amount: "2.0" },
    { label: "\rReturnLead", delta: 3, exact_amount: "3.0" },
    { label: "   =1+1", delta: 4, exact_amount: "4.0" },
    { label: 'Acme, "North"\nDivision | Q1', delta: 5, exact_amount: "5.0" },
  ],
  grain: "raw",
  completeness: {
    status: "complete",
    returnedRows: 9,
    totalRows: 9,
  },
  source: {
    provider: "fixture",
    retrievedAt: "2026-10-31T12:00:00Z",
  },
  warnings: [],
};

describe("Safe exact exports (CSV, JSON, Markdown)", () => {
  it("neutralizes all OWASP CSV formula injection triggers including leading whitespace", () => {
    expect(neutralizeCsvFormula("=1+1")).toBe("'=1+1");
    expect(neutralizeCsvFormula("+1+1")).toBe("'+1+1");
    expect(neutralizeCsvFormula("-2+3")).toBe("'-2+3");
    expect(neutralizeCsvFormula("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(neutralizeCsvFormula("\tHello")).toBe("'\tHello");
    expect(neutralizeCsvFormula("\rHello")).toBe("'\rHello");
    expect(neutralizeCsvFormula("  =CMD()")).toBe("'  =CMD()");
    expect(neutralizeCsvFormula(" \t +1")).toBe("' \t +1");
    expect(neutralizeCsvFormula("East")).toBe("East");
    expect(neutralizeCsvFormula("")).toBe("");
  });

  it("exports formula-safe RFC-4180 CSV preserving exact decimals and negative numbers", () => {
    const csv = exportDatasetCsv(EDGE_CASE_DATASET, { lineEnding: "\n" });
    const lines = csv.split("\n");

    // Dangerous header is neutralized
    expect(lines[0]).toBe("'=FormulaHeader,Delta,Exact Amount");

    // Row 0: formula neutralized, negative number kept exact, 26-digit decimal kept verbatim
    expect(lines[1]).toBe("'=SUM(A1:A2),-123.45,12345678901234567890.123456");

    // Row 1: + trigger neutralized, negative decimal kept exact
    expect(lines[2]).toBe("'+cmd|' /C calc'!A0,0,-98765432109876543210.05");

    // Row 2: non-numeric string starting with "-" neutralized, nulls become empty
    expect(lines[3]).toBe("'-2+3,,");

    // Row 3..7: other formula triggers neutralized
    expect(lines[4]).toBe("'-SUM(A1),42.5,100.00");
    expect(lines[5]).toBe("'@SUM(1+1),1,1.0");
    expect(lines[6]).toBe("'\tIndented,2,2.0");
    expect(lines[7]).toBe('"\'\rReturnLead",3,3.0');
    expect(lines[8]).toBe("'   =1+1,4,4.0");

    // RFC-4180 quoting with comma, doubled quotes, and embedded newline
    expect(csv).toContain('"Acme, ""North""\nDivision | Q1",5,5.0');
  });

  it("can also neutralize negative numeric values when neutralizeNegativeNumbers is true", () => {
    const csv = exportDatasetCsv(EDGE_CASE_DATASET, {
      includeHeader: false,
      fieldIds: ["delta", "exact_amount"],
      neutralizeNegativeNumbers: true,
      lineEnding: "\n",
    });
    const firstLine = csv.split("\n")[0];
    const secondLine = csv.split("\n")[1];
    expect(firstLine).toBe("'-123.45,12345678901234567890.123456");
    expect(secondLine).toBe("0,'-98765432109876543210.05");
  });

  it("exports exact structured JSON with optional fieldIds subset", () => {
    const raw = exportDatasetJson(REGION_REVENUE_DATASET, {
      pretty: true,
      fieldIds: ["region"],
    });
    const parsed = JSON.parse(raw) as {
      schemaVersion: string;
      id: string;
      fields: { id: string }[];
      rows: Record<string, unknown>[];
    };
    expect(parsed.schemaVersion).toBe("1");
    expect(parsed.id).toBe(REGION_REVENUE_DATASET.id);
    expect(parsed.fields.map((f) => f.id)).toEqual(["region"]);
    expect(parsed.rows).toEqual([{ region: "East" }, { region: "Central" }, { region: "West" }]);
  });

  it("exports Markdown tables with formatted values, aligned numbers, and escaped pipes", () => {
    const md = exportMarkdownTable(REGION_REVENUE_DATASET, { locale: "en-US" });
    expect(md).toBe(
      [
        "| Region | Revenue |",
        "| --- | ---: |",
        "| East | $125,000 |",
        "| Central | $112,000 |",
        "| West | $98,000 |",
      ].join("\n"),
    );

    const pipeMd = exportMarkdownTable(EDGE_CASE_DATASET, { fieldIds: ["label"] });
    expect(pipeMd).toContain('Acme, "North" Division \\| Q1');
  });

  it("triggers browser downloads and revokes object URLs", () => {
    const createObjectURL = vi.fn(() => "blob:mock-url");
    const revokeObjectURL = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });

    try {
      downloadTextFile("report.csv", "a,b\r\n1,2", "text/csv;charset=utf-8");
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
    } finally {
      Object.defineProperty(URL, "createObjectURL", { value: originalCreate, configurable: true });
      Object.defineProperty(URL, "revokeObjectURL", { value: originalRevoke, configurable: true });
      clickSpy.mockRestore();
    }
  });
});
