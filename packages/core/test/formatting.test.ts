import { describe, expect, it } from "vitest";
import { type Field, formatNumberValue, formatValue, NULL_DISPLAY } from "../src/index.js";

/** Normalize narrow/non-breaking spaces and full-width yen variants across Node ICU builds. */
const norm = (s: string) => s.replace(/[\u00A0\u202F]/g, " ").replace(/\uFFE5/g, "¥");

const eurField: Field = {
  id: "revenue_eur",
  label: "Revenue (EUR)",
  type: "decimal",
  role: "measure",
  unit: "currency",
  currency: "EUR",
  nullable: true,
};

const jpyField: Field = {
  id: "revenue_jpy",
  label: "Revenue (JPY)",
  type: "decimal",
  role: "measure",
  unit: "currency",
  currency: "JPY",
  nullable: true,
};

const decimalField: Field = {
  id: "exact_metric",
  label: "Exact metric",
  type: "decimal",
  role: "measure",
  nullable: true,
};

const fractionPercentField: Field = {
  id: "conversion_rate",
  label: "Conversion rate",
  type: "number",
  role: "measure",
  unit: "percent",
  percentScale: "fraction",
  nullable: true,
};

const wholePercentField: Field = {
  id: "gross_margin",
  label: "Gross margin",
  type: "number",
  role: "measure",
  unit: "percent",
  percentScale: "whole",
  nullable: true,
};

const monthField: Field = {
  id: "month",
  label: "Month",
  type: "date",
  role: "dimension",
  timeGrain: "month",
  nullable: true,
};

describe("locale formatting matrix (de-DE, ja-JP, fr-FR)", () => {
  describe("de-DE (EUR, comma decimal, dot thousands)", () => {
    const opts = { locale: "de-DE" } as const;

    it("formats EUR integers, cents, and sub-cent exact decimals", () => {
      expect(norm(formatValue(eurField, 125000, opts))).toBe("125.000 €");
      expect(norm(formatValue(eurField, 112000.5, opts))).toBe("112.000,50 €");
      expect(norm(formatValue(eurField, "0.125", opts))).toBe("0,125 €");
    });

    it("preserves full precision on exact decimal strings", () => {
      expect(norm(formatValue(decimalField, "12345678901234567.8901", opts))).toBe(
        "12.345.678.901.234.567,8901",
      );
    });

    it("formats percentScale fraction vs whole and compact axis labels", () => {
      expect(norm(formatValue(fractionPercentField, 0.125, opts))).toBe("12,5 %");
      expect(norm(formatValue(wholePercentField, 12.5, opts))).toBe("12,5 %");
      expect(norm(formatValue(eurField, 125000, { ...opts, compact: true }))).toMatch(/^125.*€$/);
      expect(norm(formatNumberValue(decimalField, 1500000, { ...opts, compact: true }))).toContain(
        "1,5",
      );
    });

    it("formats temporal values and nulls cleanly", () => {
      expect(formatValue(monthField, "2026-10-01", opts)).toContain("2026");
      expect(formatValue(eurField, null, opts)).toBe(NULL_DISPLAY);
      expect(formatValue(eurField, undefined, opts)).toBe("—");
    });
  });

  describe("ja-JP (JPY zero-decimal currency)", () => {
    const opts = { locale: "ja-JP" } as const;

    it("formats JPY integers with zero decimals and no .00 tail", () => {
      const whole = norm(formatValue(jpyField, 125000, opts));
      expect(whole).toBe("¥125,000");
      expect(whole).not.toContain(".00");
      expect(norm(formatValue(jpyField, 0, opts))).toBe("¥0");
      // Explicit fractional digits on decimal strings are never silently truncated.
      expect(norm(formatValue(jpyField, "1250.5", opts))).toBe("¥1,250.5");
    });

    it("preserves full precision on exact decimal strings", () => {
      expect(norm(formatValue(decimalField, "9007199254740993.12345", opts))).toBe(
        "9,007,199,254,740,993.12345",
      );
    });

    it("formats percentScale fraction vs whole and compact axis labels", () => {
      expect(norm(formatValue(fractionPercentField, 0.125, opts))).toBe("12.5%");
      expect(norm(formatValue(wholePercentField, 12.5, opts))).toBe("12.5%");
      expect(norm(formatValue(jpyField, 150000, { ...opts, compact: true }))).toBe("¥15万");
      expect(norm(formatNumberValue(decimalField, 25000, { ...opts, compact: true }))).toBe(
        "2.5万",
      );
    });

    it("formats temporal values and nulls cleanly", () => {
      expect(formatValue(monthField, "2026-10-01", opts)).toContain("2026");
      expect(formatValue(jpyField, null, opts)).toBe(NULL_DISPLAY);
    });
  });

  describe("fr-FR (EUR + space grouping separators)", () => {
    const opts = { locale: "fr-FR" } as const;

    it("formats EUR with grouping spaces and comma decimal separator", () => {
      expect(norm(formatValue(eurField, 125000, opts))).toBe("125 000 €");
      expect(norm(formatValue(eurField, 112000.5, opts))).toBe("112 000,50 €");
      expect(norm(formatValue(eurField, "0.125", opts))).toBe("0,125 €");
    });

    it("preserves full precision on exact decimal strings", () => {
      expect(norm(formatValue(decimalField, "12345678901234567.8901", opts))).toBe(
        "12 345 678 901 234 567,8901",
      );
    });

    it("formats percentScale fraction vs whole and compact axis labels", () => {
      expect(norm(formatValue(fractionPercentField, 0.125, opts))).toBe("12,5 %");
      expect(norm(formatValue(wholePercentField, 12.5, opts))).toBe("12,5 %");
      expect(norm(formatValue(eurField, 125000, { ...opts, compact: true }))).toMatch(/^125.*k €$/);
      expect(norm(formatNumberValue(decimalField, 1500000, { ...opts, compact: true }))).toContain(
        "1,5",
      );
    });

    it("formats temporal values and nulls cleanly", () => {
      expect(formatValue(monthField, "2026-10-01", opts)).toContain("2026");
      expect(formatValue(eurField, null, opts)).toBe(NULL_DISPLAY);
    });
  });
});
