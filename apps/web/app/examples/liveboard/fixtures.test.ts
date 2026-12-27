import { buildLiveboardPartitionKey, buildLiveboardScopeKey } from "@chartpatch/bi-kit";
import { validateDataset } from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import { fetchLiveboardResource, LIVEBOARD_TENANTS } from "./fixtures";

describe("BI Liveboard fixtures and unambiguous scope keys", () => {
  it("produces distinct JSON-tuple scope and partition keys for colon-ambiguous pairs", () => {
    const scope1 = buildLiveboardScopeKey("a:b", "c");
    const scope2 = buildLiveboardScopeKey("a", "b:c");
    expect(scope1).toBe('["a:b","c"]');
    expect(scope2).toBe('["a","b:c"]');
    expect(scope1).not.toBe(scope2);

    const part1 = buildLiveboardPartitionKey("board", scope1);
    const part2 = buildLiveboardPartitionKey("board", scope2);
    expect(part1).not.toBe(part2);
  });

  it("isolates same-tenant scope transitions (retail:na vs retail:na:online)", async () => {
    const naFull = LIVEBOARD_TENANTS.find((t) => t.id === "tenant-na" && t.scope === "retail:na");
    const naOnline = LIVEBOARD_TENANTS.find(
      (t) => t.id === "tenant-na" && t.scope === "retail:na:online",
    );
    expect(naFull).toBeDefined();
    expect(naOnline).toBeDefined();
    expect(buildLiveboardScopeKey(naFull!.id, naFull!.scope)).not.toBe(
      buildLiveboardScopeKey(naOnline!.id, naOnline!.scope),
    );

    const [fullKpi, onlineKpi, onlineChannels] = await Promise.all([
      fetchLiveboardResource({
        tenantId: "tenant-na",
        scope: "retail:na",
        resourceKey: "kpi-revenue",
        filters: {},
      }),
      fetchLiveboardResource({
        tenantId: "tenant-na",
        scope: "retail:na:online",
        resourceKey: "kpi-revenue",
        filters: {},
      }),
      fetchLiveboardResource({
        tenantId: "tenant-na",
        scope: "retail:na:online",
        resourceKey: "revenue-by-channel",
        filters: {},
      }),
    ]);

    expect(validateDataset(fullKpi).ok).toBe(true);
    expect(validateDataset(onlineKpi).ok).toBe(true);
    expect(validateDataset(onlineChannels).ok).toBe(true);
    expect(Number(onlineKpi.rows[0]?.revenue)).toBeGreaterThan(0);
    expect(Number(onlineKpi.rows[0]?.revenue)).toBeLessThan(Number(fullKpi.rows[0]?.revenue));
    expect(onlineChannels.rows.map((r) => r.channel)).toEqual(["Online"]);
  });
});
