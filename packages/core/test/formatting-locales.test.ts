import { describe, expect, it } from "vitest";
import { type Field, formatNumberValue, formatTemporalValue, formatValue } from "../src/index.js";

const measure: Field = {
  id: "amount",
  label: "Synthetic amount",
  type: "number",
  role: "measure",
  nullable: true,
};
const date: Field = {
  id: "day",
  label: "Synthetic date",
  type: "date",
  role: "dimension",
  nullable: true,
};

function spaces(value: string): string {
  return value.replace(/[\u00a0\u202f]/g, " ");
}

const locales = [
  {
    locale: "de-DE",
    currency: "EUR",
    amount: 123456.78,
    money: "123.456,78 €",
    decimal: "9.007.199.254.740.993,125",
    percent: "12,34 %",
    compact: "123.456",
    day: "03.02.2026",
  },
  {
    locale: "ja-JP",
    currency: "JPY",
    amount: 123456,
    money: "￥123,456",
    decimal: "9,007,199,254,740,993.125",
    percent: "12.34%",
    compact: "12.3万",
    day: "2026/02/03",
  },
  {
    locale: "fr-FR",
    currency: "EUR",
    amount: 123456.78,
    money: "123 456,78 €",
    decimal: "9 007 199 254 740 993,125",
    percent: "12,34 %",
    compact: "123,5 k",
    day: "3 févr. 2026",
  },
  {
    locale: "es-ES",
    currency: "EUR",
    amount: 123456.78,
    money: "123.456,78 €",
    decimal: "9.007.199.254.740.993,125",
    percent: "12,34 %",
    compact: "123,5 mil",
    day: "3 feb 2026",
  },
  {
    locale: "pt-BR",
    currency: "BRL",
    amount: 123456.78,
    money: "R$ 123.456,78",
    decimal: "9.007.199.254.740.993,125",
    percent: "12,34%",
    compact: "123,5 mil",
    day: "3 de fev. de 2026",
  },
  {
    locale: "ko-KR",
    currency: "KRW",
    amount: 123456,
    money: "₩123,456",
    decimal: "9,007,199,254,740,993.125",
    percent: "12.34%",
    compact: "12.3만",
    day: "2026. 2. 3.",
  },
];

describe.each(locales)("explicit $locale formatting", (sample) => {
  const options = { locale: sample.locale };

  it("formats the declared currency, not a currency inferred from the value", () => {
    const field: Field = { ...measure, unit: "currency", currency: sample.currency };
    expect(spaces(formatNumberValue(field, sample.amount, options))).toBe(sample.money);
    expect(spaces(formatValue(field, sample.amount, options))).toBe(sample.money);
  });

  it("preserves a decimal string beyond the safe integer range", () => {
    const field: Field = { ...measure, type: "decimal" };
    expect(spaces(formatValue(field, "9007199254740993.125", options))).toBe(sample.decimal);
  });

  it("formats the same percentage from fraction and whole scales", () => {
    const field: Field = { ...measure, unit: "percent", percentScale: "fraction" };
    expect(spaces(formatValue(field, 0.1234, options))).toBe(sample.percent);
    expect(spaces(formatValue({ ...field, percentScale: "whole" }, 12.34, options))).toBe(
      sample.percent,
    );
  });

  it("uses the locale's compact axis notation explicitly", () => {
    expect(spaces(formatNumberValue(measure, 123456, { ...options, compact: true }))).toBe(
      sample.compact,
    );
  });

  it("formats a calendar date without shifting the day or filling a null", () => {
    expect(spaces(formatTemporalValue(date, "2026-02-03", options))).toBe(sample.day);
    expect(
      spaces(formatValue(date, "2026-02-03", { ...options, timeZone: "Pacific/Honolulu" })),
    ).toBe(sample.day);
    expect(formatValue(measure, null, options)).toBe("—");
    expect(formatValue(date, null, options)).toBe("—");
  });
});
