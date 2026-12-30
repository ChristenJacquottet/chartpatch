import { describe, expect, it } from "vitest";
import { story } from "@/app/_home/story";
import { EXAMPLES } from "@/lib/examples";

const { bands, held, door } = story();
const dollars = (text: string) => Number(text.replace(/[$,]/g, ""));

describe("what the home page says about its data", () => {
  it("draws the hills and the hero table from the fixture's own rows", () => {
    const rows = EXAMPLES["line-time-series"].dataset.rows;
    const sorted = (values: number[]) => [...values].sort((x, y) => x - y);
    expect(sorted(bands.flatMap((band) => band.values))).toEqual(
      sorted(rows.map((r) => Number(r.revenue))),
    );
    for (const shown of held)
      expect(rows).toContainEqual({
        month: `${shown.month}-01`,
        region: shown.region,
        revenue: dollars(shown.revenue),
      });
  });

  it("puts no customer name and no row's amount on the model's side, on any setting", () => {
    const model = JSON.stringify([door.strict, door.vault, door.aggregated]);
    for (const { name, amount } of door.yours) {
      expect(model).not.toContain(name);
      expect(model).not.toContain(amount);
      expect(model).not.toContain(String(dollars(amount)));
    }
  });

  it("gives Zero-Row no value at all", () => {
    expect(door.strict).toEqual({ customer: "string", revenue: "USD, sum" });
  });

  it("gives the vault a token and a true share per customer", () => {
    expect(door.vault.map((row) => row.token)).toEqual(["[[E01]]", "[[E02]]", "[[E03]]"]);
    const total = door.yours.reduce((sum, row) => sum + dollars(row.amount), 0);
    for (const [i, row] of door.yours.entries())
      expect(door.vault[i]!.share).toBeCloseTo((dollars(row.amount) / total) * 100, 1);
  });

  it("gives Aggregated the sum of the user's rows, without the customer column", () => {
    const total = door.yours.reduce((sum, row) => sum + dollars(row.amount), 0);
    expect(dollars(door.aggregated.total)).toBe(total);
    expect(door.aggregated.dropped).toEqual(["customer"]);
  });
});
