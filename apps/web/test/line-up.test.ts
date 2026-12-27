import { describe, expect, it } from "vitest";
import { lineUp } from "@/lib/line-up";

describe("home page line-up", () => {
  it("shows what the validator really says about each suspect", () => {
    expect(lineUp().map((s) => [s.name, s.code, s.message])).toMatchInlineSnapshot(`
      [
        [
          "Three rows in a trench coat",
          "kpi-needs-one-row",
          "A KPI shows one validated value, but the result has 3 rows. Chartpatch never sums them implicitly.",
        ],
        [
          "The donut of averages",
          "donut-not-additive",
          "Field "avg_order_value" is not additive, so it cannot be shown as parts of a whole.",
        ],
        [
          "The East twins",
          "duplicate-keys",
          "More than one row has the same region. Chartpatch does not sum them silently; aggregate upstream or use the table.",
        ],
        [
          "Mister Profit",
          "unknown-field",
          "Field "profit" does not exist in dataset "retail-revenue-by-region".",
        ],
        [
          "Half-baked",
          "donut-incomplete",
          "A donut needs a complete result; this result is partial or of unknown completeness. Use bars or the table.",
        ],
        [
          "Brought its own rows",
          "unknown-key",
          "Unknown key "rows". Remove it.",
        ],
      ]
    `);
  });
});
