import { describe, expect, it } from "vitest";
import { evaluateReferenceLine } from "../src/index.js";
import { REGION_REVENUE_DATASET } from "./fixtures.js";

describe("evaluateReferenceLine", () => {
  it("evaluates an 'above' currency goal and formats the summary with @chartpatch/core", () => {
    const result = evaluateReferenceLine(
      REGION_REVENUE_DATASET,
      {
        id: "rev-target",
        fieldId: "revenue",
        value: 110000,
        label: "target",
      },
      { locale: "en-US" },
    );

    expect(result.formattedValue).toBe("$110,000");
    expect(result.totalCount).toBe(3);
    expect(result.meetingCount).toBe(2);
    expect(result.exceedingCount).toBe(2);
    expect(result.belowCount).toBe(1);
    expect(result.meetingRatio).toBeCloseTo(2 / 3);
    expect(result.summary).toBe("2 of 3 meet $110,000 target");
  });

  it("counts exact boundary matches and supports 'below' goals", () => {
    const belowGoal = evaluateReferenceLine(
      REGION_REVENUE_DATASET,
      {
        id: "cost-cap",
        fieldId: "revenue",
        value: 112000,
        label: "budget cap",
        direction: "below",
      },
      { locale: "en-US" },
    );

    // 112000 and 98000 satisfy <= 112000; 125000 exceeds; 98000 is strictly below
    expect(belowGoal.totalCount).toBe(3);
    expect(belowGoal.meetingCount).toBe(2);
    expect(belowGoal.exceedingCount).toBe(1);
    expect(belowGoal.belowCount).toBe(1);
    expect(belowGoal.summary).toBe("2 of 3 meet $112,000 budget cap");
  });

  it("handles unknown fields gracefully without throwing", () => {
    const result = evaluateReferenceLine(REGION_REVENUE_DATASET, {
      id: "missing",
      fieldId: "nonexistent",
      value: 100,
      label: "goal",
    });

    expect(result.totalCount).toBe(0);
    expect(result.meetingCount).toBe(0);
    expect(result.meetingRatio).toBe(0);
  });
});
