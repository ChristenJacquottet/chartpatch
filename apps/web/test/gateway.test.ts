// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import type { AuthContext } from "@chartpatch/thoughtspot";
import { createThoughtSpotAdapter } from "@chartpatch/thoughtspot/server";
import { describe, expect, it, vi } from "vitest";
import { createGateway } from "../server/gateway";
import { type LiveConfig, parseLiveConfig } from "../server/live-config";

const fixture = (name: string) =>
  readFileSync(
    path.resolve(import.meta.dirname, "../../../fixtures/thoughtspot/data", name),
    "utf8",
  );

const A_ALL: AuthContext = {
  subjectId: "analyst-all",
  tenantKey: "tenant-a",
  authorizationScopeKey: "retail:all",
};
const A_EAST: AuthContext = {
  subjectId: "analyst-east",
  tenantKey: "tenant-a",
  authorizationScopeKey: "retail:east",
};
const B: AuthContext = {
  subjectId: "analyst-b",
  tenantKey: "tenant-b",
  authorizationScopeKey: "retail:all",
};

const post = (body: unknown) =>
  new Request("http://localhost/api/chartpatch/query", {
    method: "POST",
    body: JSON.stringify(body),
  });

const config: LiveConfig = parseLiveConfig({
  host: "https://tenant.example.invalid",
  subjects: {
    "analyst-all": { username: "synthetic.all" },
    "analyst-b": { username: "synthetic.b" },
  },
  resources: [
    {
      key: "revenue-by-region",
      resource: { kind: "saved-answer", answerId: "00000000-0000-4000-8000-000000000001" },
      fieldMap: {
        columns: [
          { column: "Region", id: "region", type: "string", role: "dimension" },
          {
            column: "Total Revenue",
            id: "revenue",
            type: "number",
            role: "measure",
            unit: "currency",
            currency: "USD",
            aggregation: "sum",
          },
        ],
        grain: "aggregated",
      },
      tenants: ["tenant-a"],
      scopes: ["retail:all"],
    },
  ],
});

function liveGateway() {
  const tokens: string[] = [];
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    tokens.push(String(new Headers(init?.headers).get("authorization")));
    expect(String(url)).toBe("https://tenant.example.invalid/api/rest/2.0/metadata/answer/data");
    return new Response(fixture("answer-revenue-by-region.json"), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  const adapter = createThoughtSpotAdapter({
    host: config.host,
    fetch: fetchImpl as unknown as typeof fetch,
    getToken: async (ctx) => ({
      token: `synthetic-token-${ctx.subjectId}`,
      expiresAt: Date.now() + 60_000,
    }),
  });
  return {
    gw: createGateway({ mode: "thoughtspot", live: { config, adapter } }),
    fetchImpl,
    tokens,
  };
}

describe("gateway, fixture mode", () => {
  const gw = createGateway({ mode: "fixture" });

  it("serves registered fixture resources", async () => {
    const r = await gw.query(post({ resource: "overview-orders" }), A_ALL, "c1");
    expect(r.ok && r.body.dataset.source.provider).toBe("fixture");
  });

  it("isolates tenants (A07, fixture evidence)", async () => {
    const r = await gw.query(post({ resource: "overview-orders" }), B, "c2");
    expect(r.status).toBe(403);
  });

  it("enforces the East analyst's scope on the server", async () => {
    const east = await gw.query(post({ resource: "overview-revenue-by-region" }), A_EAST, "c3");
    expect(east.ok && east.body.dataset.rows.map((x) => x.region)).toEqual(["East"]);
    const west = await gw.query(
      post({ resource: "overview-orders", filters: { region: "West" } }),
      A_EAST,
      "c4",
    );
    expect(west.status).toBe(403);
  });

  it("rejects unknown fields, filters, and resources", async () => {
    expect(
      (await gw.query(post({ resource: "overview-orders", user: "admin" }), A_ALL, "c")).status,
    ).toBe(400);
    expect(
      (await gw.query(post({ resource: "overview-orders", filters: { tenant: "b" } }), A_ALL, "c"))
        .status,
    ).toBe(422);
    expect((await gw.query(post({ resource: "../../etc" }), A_ALL, "c")).status).toBe(404);
  });
});

describe("gateway, live mode against synthetic upstream payloads", () => {
  it("normalizes an authorized saved Answer", async () => {
    const { gw, tokens } = liveGateway();
    const r = await gw.query(post({ resource: "revenue-by-region" }), A_ALL, "c5");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body.mode).toBe("thoughtspot");
    expect(r.body.dataset.rows).toEqual([
      { region: "East", revenue: 125000 },
      { region: "West", revenue: 98000 },
      { region: "Central", revenue: 112000 },
    ]);
    expect(tokens).toEqual(["Bearer synthetic-token-analyst-all"]);
  });

  it("refuses another tenant before any upstream call (A07)", async () => {
    const { gw, fetchImpl } = liveGateway();
    const r = await gw.query(post({ resource: "revenue-by-region" }), B, "c6");
    expect(r.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("never returns token values or the host in errors", async () => {
    const adapter = createThoughtSpotAdapter({
      host: config.host,
      fetch: (async () => new Response("{}", { status: 403 })) as typeof fetch,
      getToken: async () => ({
        token: "synthetic-secret-token-value",
        expiresAt: Date.now() + 60_000,
      }),
    });
    const gw = createGateway({ mode: "thoughtspot", live: { config, adapter } });
    const r = await gw.query(post({ resource: "revenue-by-region" }), A_ALL, "c7");
    expect(r.status).toBe(403);
    const text = JSON.stringify(r.body);
    expect(text).not.toContain("synthetic-secret-token-value");
    expect(text).not.toContain("tenant.example.invalid");
  });

  it("reports missing configuration instead of guessing", async () => {
    const gw = createGateway({ mode: "thoughtspot", live: null });
    const r = await gw.query(post({ resource: "revenue-by-region" }), A_ALL, "c8");
    expect(r.status).toBe(503);
    expect(!r.ok && r.body.error.code).toBe("CONFIG_MISSING");
  });

  it("fixture mode never calls upstream even when a live adapter exists", async () => {
    const { fetchImpl } = liveGateway();
    const gw = createGateway({ mode: "fixture", live: liveGateway() as never });
    await gw.query(post({ resource: "overview-orders" }), A_ALL, "c9");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("live configuration", () => {
  it("rejects non-https hosts and hosts with paths", () => {
    expect(() => parseLiveConfig({ ...config, host: "http://tenant.example" })).toThrow(/https/);
    expect(() => parseLiveConfig({ ...config, host: "https://tenant.example/api" })).toThrow(
      /https/,
    );
  });

  it("validates conversation models and the stop flag", () => {
    const model = { dataSourceIds: ["ds-1"], tenants: ["tenant-a"], scopes: ["retail:all"] };
    expect(parseLiveConfig({ ...config, models: { retail: model } }).models?.retail).toEqual(model);
    expect(() =>
      parseLiveConfig({ ...config, models: { retail: { ...model, dataSourceIds: [] } } }),
    ).toThrow(/dataSourceIds/);
    expect(() =>
      parseLiveConfig({ ...config, models: { retail: { dataSourceIds: ["ds-1"] } } }),
    ).toThrow(/tenants and scopes/);
    expect(() => parseLiveConfig({ ...config, stopSupported: "yes" })).toThrow(/stopSupported/);
  });
});
