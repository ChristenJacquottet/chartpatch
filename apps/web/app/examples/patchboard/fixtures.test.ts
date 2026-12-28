import { buildPatchboardPartitionKey, buildPatchboardScopeKey } from "@chartpatch/bi-kit";
import { buildScopedCacheKey } from "@chartpatch/cache";
import { validateDataset } from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import {
  fetchPatchboardResource,
  fetchPatchboardUnderlyingDetail,
  PATCHBOARD_TENANTS,
  type PatchboardFetchResourceInput,
} from "./fixtures";

const NA = { tenantId: "tenant-na", scope: "retail:na", filters: {} };
const EMEA = { tenantId: "tenant-emea", scope: "retail:emea", filters: {} };

const query = (resourceKey: string, input: Partial<PatchboardFetchResourceInput> = {}) =>
  fetchPatchboardResource({ ...NA, resourceKey, ...input });

describe("Patchboard fixtures and unambiguous scope keys", () => {
  it("produces distinct JSON-tuple scope and partition keys for colon-ambiguous pairs", () => {
    const scope1 = buildPatchboardScopeKey("a:b", "c");
    const scope2 = buildPatchboardScopeKey("a", "b:c");
    expect(scope1).toBe('["a:b","c"]');
    expect(scope2).toBe('["a","b:c"]');
    expect(buildPatchboardPartitionKey("board", scope1)).not.toBe(
      buildPatchboardPartitionKey("board", scope2),
    );
  });

  it("isolates same-tenant scope transitions (retail:na vs retail:na:online)", async () => {
    const online = { scope: "retail:na:online" };
    expect(buildPatchboardScopeKey("tenant-na", "retail:na")).not.toBe(
      buildPatchboardScopeKey("tenant-na", online.scope),
    );
    const [full, onlineKpi, onlineChannels] = await Promise.all([
      query("kpi-revenue"),
      query("kpi-revenue", online),
      query("revenue-by-channel", online),
    ]);
    for (const dataset of [full, onlineKpi, onlineChannels]) {
      expect(validateDataset(dataset).ok).toBe(true);
    }
    expect(full.rows[0]?.revenue).toBe(4_406_860);
    expect(onlineKpi.rows[0]?.revenue).toBe(1_665_749);
    expect(onlineChannels.rows.map((r) => r.channel)).toEqual(["Online"]);
  });

  it("gives every tenant its own regions and currency, and refuses an unknown pair", async () => {
    const emea = await query("revenue-by-region", EMEA);
    expect(emea.rows.map((r) => r.region)).toEqual(["DACH", "Nordics", "UK & Ireland"]);
    expect(emea.fields.find((f) => f.id === "revenue")?.currency).toBe("EUR");
    // A real tenant with someone else's scope must not fall back to that tenant's rows.
    await expect(query("kpi-revenue", { ...EMEA, scope: "retail:na" })).rejects.toThrow(
      /not authorized/,
    );
    await expect(
      fetchPatchboardUnderlyingDetail({ ...NA, scope: "retail:unknown" }),
    ).rejects.toThrow(/not authorized/);
    expect(new Set(PATCHBOARD_TENANTS.map((t) => `${t.id}|${t.scope}`)).size).toBe(3);
  });
});

describe("Patchboard groupBy and drill path", () => {
  it("groups any measure by region, channel, or month", async () => {
    const [byChannel, byMonth, ordersByRegion] = await Promise.all([
      query("revenue-by-region", { groupBy: "channel" }),
      query("revenue-by-region", { groupBy: "month" }),
      query("kpi-orders", { groupBy: "region" }),
    ]);
    expect(byChannel.rows).toEqual([
      { channel: "Online", revenue: 1_665_749 },
      { channel: "Retail", revenue: 1_582_511 },
      { channel: "Partner", revenue: 1_158_600 },
    ]);
    expect(byMonth.rows).toHaveLength(12);
    expect(byMonth.rows[0]?.month).toBe("2025-11-01");
    expect(byMonth.rows[11]).toEqual({ month: "2026-10-01", revenue: 406_212 });
    expect(ordersByRegion.rows[0]).toEqual({ region: "East", orders: 15_945 });
  });

  it("drills through every field, and the leaves add back up to the mark", async () => {
    const east = { dimensionField: "region", value: "East" };
    const online = { dimensionField: "channel", value: "Online" };
    const channels = await query("revenue-by-region", { groupBy: "channel", drillPath: [east] });
    expect(channels.rows.find((r) => r.channel === "Online")?.revenue).toBe(636_668);
    const months = await query("revenue-by-region", {
      groupBy: "month",
      drillPath: [east, online],
    });
    expect(months.rows).toHaveLength(12);
    expect(months.rows.reduce((sum, r) => sum + Number(r.revenue), 0)).toBe(636_668);
  });

  it("refuses a field that is not on the allowlist, wherever it appears", async () => {
    const refused = /not a field/;
    await expect(query("kpi-revenue", { groupBy: "note" })).rejects.toThrow(refused);
    await expect(query("kpi-revenue", { filters: { salary: "1" } })).rejects.toThrow(refused);
    await expect(query("kpi-revenue", { excludeFilters: { salary: ["1"] } })).rejects.toThrow(
      refused,
    );
    await expect(
      query("kpi-revenue", { drillPath: [{ dimensionField: "constructor", value: "x" }] }),
    ).rejects.toThrow(refused);
  });
});

describe("Patchboard excludeFilters", () => {
  const notWest = { excludeFilters: { region: ["West"] } };

  it("leaves excluded values out of every total", async () => {
    const [revenue, orders, regions] = await Promise.all([
      query("kpi-revenue", notWest),
      query("kpi-orders", notWest),
      query("revenue-by-region", notWest),
    ]);
    expect(revenue.rows[0]?.revenue).toBe(3_071_233);
    expect(orders.rows[0]?.orders).toBe(29_662);
    expect(regions.rows.map((r) => r.region)).toEqual(["East", "Central"]);
  });

  it("recomputes an average from the remaining rows instead of averaging averages", async () => {
    const aov = await query("kpi-aov", notWest);
    expect(aov.rows[0]?.aov).toBe(Math.round((3_071_233 / 29_662) * 100) / 100);
    expect(aov.fields[0]?.aggregation).toBe("avg");
    const byRegion = await query("kpi-aov", { groupBy: "region" });
    const values = byRegion.rows.map((r) => Number(r.aov));
    const naiveMean = values.reduce((a, b) => a + b, 0) / values.length;
    const whole = await query("kpi-aov");
    expect(whole.rows[0]?.aov).toBe(103.46);
    expect(Math.round(naiveMean * 100) / 100).not.toBe(103.46);
  });

  it("combines several excludes with a filter and scopes the underlying rows the same way", async () => {
    const scoped = {
      filters: { channel: "Online" },
      excludeFilters: { region: ["West", "Central"] },
    };
    const revenue = await query("kpi-revenue", scoped);
    const detail = await fetchPatchboardUnderlyingDetail({ ...NA, ...scoped });
    expect(revenue.rows[0]?.revenue).toBe(636_668);
    expect(detail.rows).toHaveLength(12);
    expect(new Set(detail.rows.map((r) => r.region))).toEqual(new Set(["East"]));
    expect(detail.rows.reduce((sum, r) => sum + Number(r.revenue), 0)).toBe(636_668);
  });

  it("keeps the dataset ID valid however many values are excluded", async () => {
    const months = (await query("monthly-revenue")).rows.map((r) => String(r.month));
    const dataset = await query("kpi-revenue", { excludeFilters: { month: months.slice(1) } });
    expect(dataset.id.length).toBeLessThan(200);
    expect(validateDataset(dataset).ok).toBe(true);
  });
});

describe("Patchboard cache scopes", () => {
  it("never shares a key between a filter, an exclude, a grouping, a drill, or a tenant", () => {
    const base = { include: {}, exclude: {}, groupBy: "region", drill: [] as string[][] };
    const key = (filters: Record<string, unknown>, tenantId = "tenant-na", scope = "retail:na") =>
      buildScopedCacheKey({
        tenantId,
        scope,
        resourceKey: "revenue-by-region",
        filters,
        schemaVersion: "1",
      }).keyHash;
    const keys = [
      key(base),
      key({ ...base, include: { region: "West" } }),
      key({ ...base, exclude: { region: ["West"] } }),
      key({ ...base, drill: [["region", "West"]] }),
      key({ ...base, groupBy: "channel" }),
      key(base, "tenant-na", "retail:na:online"),
      key(base, "tenant-emea", "retail:emea"),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("Patchboard fixture requests", () => {
  it("stops at once when the signal aborts", async () => {
    const controller = new AbortController();
    const pending = query("kpi-revenue", { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
