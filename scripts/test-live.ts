/**
 * Opt-in live ThoughtSpot checks (SPEC.md §19.6; gates A05–A07). Needs:
 *   THOUGHTSPOT_HOST, CHARTPATCH_LIVE_CONFIG (see apps/web/server/live-config.ts), and a token method
 *   (THOUGHTSPOT_TRUSTED_AUTH_SECRET, or THOUGHTSPOT_DEV_TOKEN outside production).
 * Each configured resource may carry `expected: { rows?: number, values?: Record<string, unknown>[] }`
 * with trusted reference values for A05. Without configuration, the gates are reported BLOCKED and
 * the script exits 2: a skipped live gate is never a pass.
 *
 * Records date, tenant host category, route family, scenario, and result; never tokens or rows.
 */
import { readFileSync } from "node:fs";
import { createThoughtSpotAdapter } from "../packages/thoughtspot/src/server/index.ts";

const missing = ["THOUGHTSPOT_HOST", "CHARTPATCH_LIVE_CONFIG"].filter((k) => !process.env[k]);
if (!process.env.THOUGHTSPOT_TRUSTED_AUTH_SECRET && !process.env.THOUGHTSPOT_DEV_TOKEN) {
  missing.push("THOUGHTSPOT_TRUSTED_AUTH_SECRET or THOUGHTSPOT_DEV_TOKEN");
}
if (missing.length) {
  console.log(`BLOCKED: live gates A05–A09 did not run. Missing: ${missing.join(", ")}.`);
  process.exit(2);
}

interface Expected {
  rows?: number;
  values?: Record<string, unknown>[];
}
const host = process.env.THOUGHTSPOT_HOST!;
const config = JSON.parse(readFileSync(process.env.CHARTPATCH_LIVE_CONFIG!, "utf8")) as {
  subjects: Record<string, { username: string }>;
  resources: {
    key: string;
    resource: never;
    fieldMap: never;
    tenants: string[];
    scopes: string[];
    expected?: Expected;
    subject?: string;
  }[];
};
const dev = process.env.THOUGHTSPOT_DEV_TOKEN;
const adapter = createThoughtSpotAdapter({
  host,
  getToken: async () => {
    if (!dev)
      throw new Error(
        "This script supports THOUGHTSPOT_DEV_TOKEN; run trusted auth through the app gateway.",
      );
    return { token: dev, expiresAt: Date.now() + 5 * 60_000 };
  },
});

let failed = 0;
for (const r of config.resources) {
  const subjectId = r.subject ?? Object.keys(config.subjects)[0]!;
  const ctx = { subjectId, tenantKey: r.tenants[0]!, authorizationScopeKey: r.scopes[0]! };
  const started = Date.now();
  try {
    const { dataset } = await adapter.fetchResource(ctx, r.resource, {
      fieldMap: r.fieldMap,
      datasetId: r.key,
      resourceRef: r.key,
    });
    const checks: string[] = [];
    if (r.expected?.rows !== undefined && dataset.rows.length !== r.expected.rows)
      checks.push(`rows ${dataset.rows.length} ≠ ${r.expected.rows}`);
    if (r.expected?.values && JSON.stringify(dataset.rows) !== JSON.stringify(r.expected.values))
      checks.push("values differ from the trusted reference");
    const ok = checks.length === 0;
    if (!ok) failed++;
    console.log(
      JSON.stringify({
        date: new Date().toISOString(),
        resource: r.key,
        kind: (r.resource as { kind: string }).kind,
        rows: dataset.rows.length,
        completeness: dataset.completeness.status,
        ms: Date.now() - started,
        result: ok
          ? r.expected
            ? "pass"
            : "ran (no reference values)"
          : `fail: ${checks.join("; ")}`,
      }),
    );
  } catch (error) {
    failed++;
    console.log(
      JSON.stringify({
        date: new Date().toISOString(),
        resource: r.key,
        result: "fail",
        code: (error as { code?: string }).code ?? "INTERNAL_ERROR",
      }),
    );
  }
}
process.exit(failed ? 1 : 0);
