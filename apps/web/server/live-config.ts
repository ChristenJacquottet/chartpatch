import "server-only";
import { readFileSync } from "node:fs";
import type { AllowedFilter, FieldMap, ThoughtSpotResource } from "@chartpatch/thoughtspot";

/**
 * Live-mode server configuration (SPEC.md §21.2): the tenant host, which ThoughtSpot user each
 * application subject maps to, and the registered resources with their trusted field maps and
 * access policy. Loaded from the JSON file named by CHARTPATCH_LIVE_CONFIG; never from the browser.
 */
export interface LiveResource {
  key: string;
  resource: Extract<ThoughtSpotResource, { kind: "saved-answer" | "liveboard-viz" }>;
  fieldMap: FieldMap;
  /** Tenants and authorization scopes allowed to read this resource. */
  tenants: string[];
  scopes: string[];
  allowedFilters?: AllowedFilter[];
}

export interface LiveConfig {
  host: string;
  /** Application subject id → ThoughtSpot username (and optional Org) for token minting. */
  subjects: Record<string, { username: string; orgId?: number }>;
  resources: LiveResource[];
  /** Conversation models (SPEC.md §14): data sources, CSV field map, and access policy. */
  models?: Record<
    string,
    { dataSourceIds: string[]; fieldMap?: FieldMap; tenants: string[]; scopes: string[] }
  >;
  /** Set only after the tenant reports 26.6.0.cl or later (stop-response). */
  stopSupported?: boolean;
}

export function parseLiveConfig(input: unknown): LiveConfig {
  const fail = (m: string): never => {
    throw new Error(`Invalid live configuration: ${m}`);
  };
  if (typeof input !== "object" || input === null) fail("expected an object");
  const c = input as Record<string, unknown>;
  if (typeof c.host !== "string" || !/^https:\/\/[^/?#]+$/.test(c.host))
    fail("host must be an https origin with no path");
  if (typeof c.subjects !== "object" || c.subjects === null) fail("subjects must be an object");
  for (const [id, s] of Object.entries(c.subjects as Record<string, unknown>)) {
    const v = s as { username?: unknown; orgId?: unknown };
    if (typeof v?.username !== "string" || !v.username) fail(`subject ${id} needs a username`);
    if (v.orgId !== undefined && !Number.isInteger(v.orgId))
      fail(`subject ${id} orgId must be an integer`);
  }
  if (!Array.isArray(c.resources)) fail("resources must be an array");
  const keys = new Set<string>();
  for (const r of c.resources as LiveResource[]) {
    if (typeof r?.key !== "string" || keys.has(r.key)) fail("resource keys must be unique strings");
    keys.add(r.key);
    const kind = r.resource?.kind;
    if (kind !== "saved-answer" && kind !== "liveboard-viz")
      fail(`${r.key}: resource.kind must be saved-answer or liveboard-viz`);
    if (!Array.isArray(r.fieldMap?.columns)) fail(`${r.key}: fieldMap.columns is required`);
    if (!Array.isArray(r.tenants) || !Array.isArray(r.scopes))
      fail(`${r.key}: tenants and scopes are required`);
  }
  if (c.models !== undefined) {
    if (typeof c.models !== "object" || c.models === null || Array.isArray(c.models))
      fail("models must be an object");
    for (const [key, m] of Object.entries(c.models as Record<string, unknown>)) {
      const v = m as { dataSourceIds?: unknown; tenants?: unknown; scopes?: unknown };
      const ids = v?.dataSourceIds;
      if (
        !Array.isArray(ids) ||
        ids.length < 1 ||
        ids.length > 10 ||
        !ids.every((id) => typeof id === "string" && /^\S{1,256}$/.test(id))
      )
        fail(`model ${key}: dataSourceIds must list 1 to 10 identifiers`);
      if (!Array.isArray(v.tenants) || !Array.isArray(v.scopes))
        fail(`model ${key}: tenants and scopes are required`);
    }
  }
  if (c.stopSupported !== undefined && typeof c.stopSupported !== "boolean")
    fail("stopSupported must be a boolean");
  return c as unknown as LiveConfig;
}

let cached: LiveConfig | null | undefined;
/** The configured live setup, or null when live mode is not configured. */
export function liveConfig(): LiveConfig | null {
  if (cached !== undefined) return cached;
  const file = process.env.CHARTPATCH_LIVE_CONFIG;
  const host = process.env.THOUGHTSPOT_HOST;
  if (!file || !host) {
    cached = null;
    return cached;
  }
  const parsed = parseLiveConfig({ ...JSON.parse(readFileSync(file, "utf8")), host });
  cached = parsed;
  return cached;
}
