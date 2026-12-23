import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type ChartDataset, validateDataset } from "../src/index.js";

const dir = new URL("../../../fixtures/datasets/", import.meta.url);
const load = (name: string) => JSON.parse(readFileSync(new URL(name, dir), "utf8")) as ChartDataset;
const sum = (ds: ChartDataset, field: string) =>
  ds.rows.reduce((n, r) => n + (r[field] as number), 0);

describe("synthetic fixtures", () => {
  it.each(readdirSync(dir).filter((f) => f.endsWith(".json")))(
    "%s passes the dataset schema",
    (file) => {
      const result = validateDataset(load(file));
      expect(result.ok, JSON.stringify(!result.ok && result.issues)).toBe(true);
    },
  );

  it("retail aggregates reconcile with the detail cube", () => {
    const detail = load("retail-detail.json");
    expect(detail.rows).toHaveLength(108);
    const revenue = sum(detail, "revenue");
    const orders = sum(detail, "orders");
    for (const f of [
      "retail-monthly-revenue",
      "retail-revenue-by-region",
      "retail-revenue-by-region-channel",
      "retail-monthly-revenue-by-region",
    ]) {
      expect(sum(load(`${f}.json`), "revenue"), f).toBe(revenue);
    }
    for (const f of [
      "retail-monthly-orders",
      "retail-orders-by-channel",
      "retail-orders-by-month-channel",
      "retail-total-orders",
    ]) {
      expect(sum(load(`${f}.json`), "orders"), f).toBe(orders);
    }
  });
});
