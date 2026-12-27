import { describe, expect, it } from "vitest";
import { type Field, formatNumberValue, formatValue } from "../src/index.js";

const duration: Field = {
  id: "elapsed",
  label: "Elapsed time",
  type: "number",
  role: "measure",
  nullable: true,
  unit: "duration",
};

describe("duration values in seconds", () => {
  it.each([
    [0, "0s"],
    [45, "45s"],
    [-90, "-1m 30s"],
    [150, "2m 30s"],
    [3900, "1h 05m"],
    [176461.25, "2d 01h 01m 01.25s"],
    [1e-7, "0.0000001s"],
  ] as const)("formats %s exactly", (seconds, expected) => {
    expect(formatNumberValue(duration, seconds)).toBe(expected);
  });

  it("preserves decimal digits across minute boundaries", () => {
    const decimal: Field = { ...duration, type: "decimal" };
    expect(formatValue(decimal, "59.999999999999999999999")).toBe("59.999999999999999999999s");
    expect(formatValue(decimal, "-60.0100")).toBe("-1m 00.0100s");
    expect(formatValue(decimal, "9007199254740993.25")).toBe("104249991374d 07h 36m 33.25s");
    expect(formatValue(decimal, "61.25", { locale: "de-DE" })).toBe("1m 01,25s");
    expect(formatValue(decimal, null)).toBe("—");
  });

  it.each([
    [0, "0s"],
    [30, "30s"],
    [2700, "45m"],
    [5400, "1.5h"],
    [-216000, "-2.5d"],
    [0.002, "0.002s"],
    [-1e-100, "-1E-100s"],
    [Number.MIN_VALUE, "5E-324s"],
    [86400e9, "1E9d"],
  ] as const)("uses one unit for compact ticks at %s", (seconds, expected) => {
    expect(formatNumberValue(duration, seconds, { compact: true })).toBe(expected);
  });
});
