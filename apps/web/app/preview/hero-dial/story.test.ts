import { describe, expect, it } from "vitest";
import { EXAMPLES } from "@/lib/examples";
import { buildStory } from "./story";

const story = buildStory();
const { strict, vault, aggregated, door } = story;
const names = vault.customers.map((c) => c.name);

describe("the hero and privacy dial concepts", () => {
  it("shows the fixture's own total", () => {
    const sum = EXAMPLES["line-time-series"].dataset.rows.reduce(
      (total, row) => total + Number(row.revenue),
      0,
    );
    expect(Number(story.total.replace(/[$,]/g, ""))).toBe(sum);
  });

  it("puts no customer name on the model's side, in any mode", () => {
    const model = JSON.stringify([
      strict,
      vault.said.map((part) => (typeof part === "string" ? part : part.token)),
      vault.row,
      aggregated.rows,
      aggregated.stripped,
      door.rows.map((row) => [row.token, row.share]),
      door.total,
    ]);
    for (const name of names) expect(model).not.toContain(name);
  });

  it("gives the vault tokens and relative figures, never a dollar amount", () => {
    expect(vault.customers.map((c) => c.token)).toEqual(["[[E01]]", "[[E02]]", "[[E03]]"]);
    const model = JSON.stringify([
      vault.row,
      vault.said.map((part) => (typeof part === "string" ? part : part.token)),
      door.rows.map((row) => row.share),
    ]);
    for (const c of vault.customers)
      for (const amount of [c.november, c.december]) {
        expect(model).not.toContain(amount);
        expect(model).not.toContain(amount.replace(/[$,]/g, ""));
      }
  });

  it("drops the customer column from the aggregate", () => {
    expect(aggregated.stripped).toEqual(["top_customer"]);
    expect(aggregated.rows).toHaveLength(3);
  });

  it("says the same as the home page about November and December", () => {
    const user = vault.said.map((part) => (typeof part === "string" ? part : part.name)).join("");
    expect(user).toBe(
      "Kestrel Studio fell 24.3% in December, 62% of the total decline. Northwind Bio rose 0.4%.",
    );
  });
});
