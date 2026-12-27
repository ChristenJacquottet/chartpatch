import {
  type ChartDataset,
  type ChartSpec,
  parseDataset,
  suggestCharts,
  validateChart,
  validateDataset,
} from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import {
  buildCliInstallCommand,
  buildSharedSchemaDataset,
  componentNameFromBlock,
  decodeShareHash,
  encodeShareHash,
  encodeShareState,
  generateReactComponentCode,
  MAX_PASTED_ROWS_BYTES,
  MAX_SHARE_HASH_CHARS,
} from "@/app/playground/share";
import { BLOCKS, EXAMPLES } from "@/lib/examples";
import { buildPastedDataset, parseTabular } from "@/lib/parse-tabular";

function decodeRawJsonFromHash(hash: string): string {
  const token = hash.replace(/^#?s=/, "");
  const padded = token.replace(/-/g, "+").replace(/_/g, "/");
  const pad = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(pad), "base64").toString("utf-8");
}

function encodeRawJsonToHash(payload: unknown): string {
  const b64 = Buffer.from(JSON.stringify(payload), "utf-8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `#s=${b64}`;
}

function extractDatasetFromSnippet(code: string): ChartDataset {
  const match = code.match(/const dataset: ChartDataset = (\{[\s\S]*?\n\});/);
  if (!match?.[1]) {
    throw new Error("Could not extract dataset literal from generated React component code");
  }
  return JSON.parse(match[1]) as ChartDataset;
}

function extractSpecFromSnippet(code: string): ChartSpec {
  const match = code.match(/const spec: [A-Za-z]+ = (\{[\s\S]*?\n\});/);
  if (!match?.[1]) {
    throw new Error("Could not extract spec literal from generated React component code");
  }
  return JSON.parse(match[1]) as ChartSpec;
}

describe("buildCliInstallCommand & componentNameFromBlock", () => {
  it("returns the canonical https://chartpatch.dev shadcn@4.23.0 add command for every block", () => {
    for (const block of BLOCKS) {
      expect(buildCliInstallCommand(block)).toBe(
        `npx shadcn@4.23.0 add https://chartpatch.dev/r/${block}.json`,
      );
    }
  });

  it("rejects invalid block identifiers", () => {
    for (const bad of ["", "   ", "../evil", "bar basic", "bar_basic", "https://evil.test"]) {
      expect(() => buildCliInstallCommand(bad)).toThrow();
    }
  });

  it("maps kebab-case block slugs to exact PascalCase component names", () => {
    expect(componentNameFromBlock("bar-basic")).toBe("BarBasic");
    expect(componentNameFromBlock("line-time-series")).toBe("LineTimeSeries");
    expect(componentNameFromBlock("donut-share")).toBe("DonutShare");
    expect(componentNameFromBlock("kpi-single")).toBe("KpiSingle");
    expect(componentNameFromBlock("kpi-trend")).toBe("KpiTrend");
    expect(componentNameFromBlock("data-table")).toBe("DataTable");
  });
});

describe("generateReactComponentCode", () => {
  it("generates clean self-contained TSX for bar, line, donut, kpi, and table blocks", () => {
    const cases = [
      { block: "bar-basic", component: "BarBasic", specType: "BarSpec" },
      { block: "line-time-series", component: "LineTimeSeries", specType: "LineSpec" },
      { block: "donut-share", component: "DonutShare", specType: "DonutSpec" },
      { block: "kpi-single", component: "KpiSingle", specType: "KpiSpec" },
      { block: "data-table", component: "DataTable", specType: "TableSpec" },
    ] as const;

    for (const { block, component, specType } of cases) {
      const example = EXAMPLES[block];
      const code = generateReactComponentCode(block, example.dataset, example.spec, {
        source: "sample",
      });

      expect(code).toContain(
        `// Install block: npx shadcn@4.23.0 add https://chartpatch.dev/r/${block}.json`,
      );
      expect(code).toContain('"use client";');
      expect(code).toContain(`import type { ${specType}, ChartDataset } from "@chartpatch/core";`);
      expect(code).toContain(
        `import { ${component} } from "@/components/chartpatch/${block}/${block}";`,
      );
      expect(code).toContain("const dataset: ChartDataset = ");
      expect(code).toContain(`const spec: ${specType} = `);
      expect(code).toContain(`export function ${component}Chart() {`);
      expect(code).toContain(`return <${component} dataset={dataset} spec={spec} />;`);
      expect(code).toContain(`"id": ${JSON.stringify(example.dataset.id)}`);
      expect(code).toContain(`"type": ${JSON.stringify(example.spec.type)}`);
    }
  });

  it("includes non-default size props and caps long sample datasets cleanly with partial completeness", () => {
    const example = EXAMPLES["line-time-series"];
    const code = generateReactComponentCode("line-time-series", example.dataset, example.spec, {
      source: "sample",
      size: "lg",
      maxInlineRows: 4,
    });

    expect(code).toContain('<LineTimeSeries dataset={dataset} spec={spec} size="lg" />');
    expect(code).toContain(`Showing 4 of ${example.dataset.rows.length} rows`);
    expect(code).toContain('"status": "partial"');
    expect(code).toContain('"returnedRows": 4');
    expect(code).toContain(`"totalRows": ${example.dataset.rows.length}`);
    expect(code).toContain('"reason": "limit"');
    expect(code).not.toContain('"status": "complete"');

    const exported = extractDatasetFromSnippet(code);
    expect(validateDataset(exported).ok).toBe(true);
    expect(exported.completeness).toEqual({
      status: "partial",
      returnedRows: 4,
      totalRows: example.dataset.rows.length,
      reason: "limit",
    });
  });

  it("never marks a truncated 13-row complete donut or funnel export as complete and warns cleanly", () => {
    // 13-row valid complete donut dataset (8 positive slices + 5 zero-valued categories).
    const thirteenRowDonutDataset = parseDataset({
      schemaVersion: "1",
      id: "synthetic-donut-13-rows",
      fields: [
        { id: "channel", label: "Channel", type: "string", role: "dimension", nullable: false },
        {
          id: "orders",
          label: "Orders",
          type: "number",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
      ],
      rows: [
        { channel: "Direct", orders: 120 },
        { channel: "Organic", orders: 95 },
        { channel: "Partner", orders: 80 },
        { channel: "Paid Search", orders: 70 },
        { channel: "Email", orders: 55 },
        { channel: "Social", orders: 40 },
        { channel: "Referral", orders: 30 },
        { channel: "Events", orders: 20 },
        { channel: "Fax", orders: 0 },
        { channel: "Catalog", orders: 0 },
        { channel: "Radio", orders: 0 },
        { channel: "Print", orders: 0 },
        { channel: "Pop-up", orders: 0 },
      ],
      grain: "aggregated",
      primaryKey: ["channel"],
      completeness: { status: "complete", returnedRows: 13, totalRows: 13 },
      source: {
        provider: "fixture",
        resourceLabel: "Synthetic 13-row donut",
        retrievedAt: "2026-10-31T12:00:00Z",
      },
      warnings: [],
    });

    const donutSpec: ChartSpec = {
      schemaVersion: "1",
      id: "donut-13-rows",
      datasetId: thirteenRowDonutDataset.id,
      title: "Orders by channel",
      type: "donut",
      category: "channel",
      value: "orders",
    };
    expect(validateChart(thirteenRowDonutDataset, donutSpec).ok).toBe(true);

    // 1. Sample mode without explicit maxInlineRows preserves all 13 rows for complete-only donut.
    const fullSampleCode = generateReactComponentCode(
      "donut-share",
      thirteenRowDonutDataset,
      donutSpec,
      { source: "sample" },
    );
    const fullExported = extractDatasetFromSnippet(fullSampleCode);
    expect(fullExported.rows).toHaveLength(13);
    expect(fullExported.completeness).toEqual({
      status: "complete",
      returnedRows: 13,
      totalRows: 13,
    });
    expect(validateChart(fullExported, donutSpec).ok).toBe(true);

    // 2. Explicit truncation (`maxInlineRows: 5`) MUST mark completeness as partial + warn.
    const truncatedSampleCode = generateReactComponentCode(
      "donut-share",
      thirteenRowDonutDataset,
      donutSpec,
      { source: "sample", maxInlineRows: 5 },
    );
    expect(truncatedSampleCode).not.toContain('"status": "complete"');
    expect(truncatedSampleCode).toContain('"status": "partial"');
    expect(truncatedSampleCode).toContain('"returnedRows": 5');
    expect(truncatedSampleCode).toContain('"totalRows": 13');
    expect(truncatedSampleCode).toContain('"reason": "limit"');
    expect(truncatedSampleCode).toContain("Warning: `donut` requires a complete dataset");

    const truncatedExported = extractDatasetFromSnippet(truncatedSampleCode);
    expect(validateDataset(truncatedExported).ok).toBe(true);
    const truncatedCheck = validateChart(truncatedExported, donutSpec);
    expect(truncatedCheck.ok).toBe(false);
    if (!truncatedCheck.ok) {
      expect(truncatedCheck.issues.map((i) => i.code)).toContain("donut-incomplete");
    }

    // 3. Opted-in pasted 13-row donut hitting DEFAULT_MAX_INLINE_ROWS (12) MUST NOT claim complete.
    const truncatedPastedCode = generateReactComponentCode(
      "donut-share",
      thirteenRowDonutDataset,
      donutSpec,
      { source: "pasted", includePastedRows: true },
    );
    expect(truncatedPastedCode).not.toContain('"status": "complete"');
    expect(truncatedPastedCode).toContain('"status": "partial"');
    expect(truncatedPastedCode).toContain('"returnedRows": 12');
    expect(truncatedPastedCode).toContain('"totalRows": 13');
    expect(truncatedPastedCode).toContain('"reason": "limit"');
    expect(truncatedPastedCode).toContain("Warning: `donut` requires a complete dataset");

    // 4. Truncated funnel sample export also marks partial and warns.
    const funnelExample = EXAMPLES["funnel-conversion"];
    const truncatedFunnelCode = generateReactComponentCode(
      "funnel-conversion",
      funnelExample.dataset,
      funnelExample.spec,
      { source: "sample", maxInlineRows: 2 },
    );
    expect(truncatedFunnelCode).not.toContain('"status": "complete"');
    expect(truncatedFunnelCode).toContain('"status": "partial"');
    expect(truncatedFunnelCode).toContain('"returnedRows": 2');
    expect(truncatedFunnelCode).toContain(`"totalRows": ${funnelExample.dataset.rows.length}`);
    expect(truncatedFunnelCode).toContain('"reason": "limit"');
    expect(truncatedFunnelCode).toContain("Warning: `funnel` requires a complete dataset");
    const truncatedFunnelDataset = extractDatasetFromSnippet(truncatedFunnelCode);
    const funnelCheck = validateChart(truncatedFunnelDataset, funnelExample.spec);
    expect(funnelCheck.ok).toBe(false);
    if (!funnelCheck.ok) {
      expect(funnelCheck.issues.map((i) => i.code)).toContain("funnel-incomplete");
    }
  });

  it("omits pasted user rows by default while keeping typed fields and a placeholder comment", () => {
    const parsed = parseTabular(
      [
        "account,avg_order_value",
        "canary-secret-client-7741,9812345",
        "canary-private-corp-8820,4421987.5",
      ].join("\n"),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const built = buildPastedDataset(parsed.value, {
      fields: {
        avg_order_value: { role: "measure", aggregation: "avg", unit: "currency", currency: "USD" },
      },
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const spec = suggestCharts(built.dataset)[0]!.spec;

    // Default (includePastedRows omitted) MUST NOT leak any pasted row cells.
    const defaultCode = generateReactComponentCode("bar-basic", built.dataset, spec, {
      source: "pasted",
    });
    expect(defaultCode).toContain('"id": "account"');
    expect(defaultCode).toContain('"id": "avg_order_value"');
    expect(defaultCode).toContain('"currency": "USD"');
    expect(defaultCode).toContain("Local rows are omitted by default");
    expect(defaultCode).not.toContain("canary-secret-client-7741");
    expect(defaultCode).not.toContain("canary-private-corp-8820");
    expect(defaultCode).not.toContain("9812345");
    expect(defaultCode).not.toContain("4421987.5");

    // Explicit opt-in includes rows cleanly.
    const optInCode = generateReactComponentCode("bar-basic", built.dataset, spec, {
      source: "pasted",
      includePastedRows: true,
    });
    expect(optInCode).toContain("canary-secret-client-7741");
    expect(optInCode).toContain("9812345");
  });
});

describe("encodeShareHash & decodeShareHash — sample datasets", () => {
  it("round-trips fixtureId, spec, variant, palette, and size cleanly for sample datasets", () => {
    const cases = [
      {
        fixtureId: EXAMPLES["bar-basic"].dataset.id,
        spec: {
          ...EXAMPLES["bar-basic"].spec,
          title: "Regional revenue — € & USD (Q4)",
          presentation: { variant: "hatched" as const, palette: "categorical" as const },
        },
        variant: "hatched" as const,
        palette: "categorical" as const,
        size: "lg" as const,
      },
      {
        fixtureId: EXAMPLES["line-time-series"].dataset.id,
        spec: {
          ...EXAMPLES["line-time-series"].spec,
          presentation: { variant: "dashed" as const, palette: "sequential" as const },
        },
        variant: "dashed" as const,
        palette: "sequential" as const,
        size: "sm" as const,
      },
      {
        fixtureId: EXAMPLES["donut-share"].dataset.id,
        spec: EXAMPLES["donut-share"].spec,
        variant: "gradient" as const,
        palette: "diverging" as const,
        size: "md" as const,
      },
      {
        fixtureId: EXAMPLES["data-table"].dataset.id,
        spec: EXAMPLES["data-table"].spec,
        variant: "default" as const,
        palette: "default" as const,
        size: "md" as const,
      },
    ];

    for (const input of cases) {
      const hash = encodeShareHash({ source: "sample", ...input });
      expect(hash).toMatch(/^#s=[A-Za-z0-9_-]+$/);
      expect(hash.length).toBeLessThanOrEqual(MAX_SHARE_HASH_CHARS);

      const decoded = decodeShareHash(hash);
      expect(decoded).not.toBeNull();
      expect(decoded?.source).toBe("sample");
      if (decoded?.source !== "sample") continue;

      expect(decoded.fixtureId).toBe(input.fixtureId);
      expect(decoded.variant).toBe(input.variant);
      expect(decoded.palette).toBe(input.palette);
      expect(decoded.size).toBe(input.size);
      expect(decoded.spec.id).toBe(input.spec.id);
      expect(decoded.spec.type).toBe(input.spec.type);
      expect(decoded.spec.title).toBe(input.spec.title);
      if (input.variant !== "default") {
        expect(decoded.spec.presentation?.variant).toBe(input.variant);
      }
      if (input.palette !== "default") {
        expect(decoded.spec.presentation?.palette).toBe(input.palette);
      }

      // Also accepts hash without leading `#`.
      expect(decodeShareHash(hash.slice(1))).toEqual(decoded);
    }
  });
});

describe("encodeShareHash & decodeShareHash — CRITICAL pasted-data privacy guards", () => {
  const CANARY_STR_1 = "canary-secret-client-7741";
  const CANARY_STR_2 = "canary-private-deal-9920";
  const CANARY_NUM_1 = 9812345;
  const CANARY_NUM_2 = 4421987.5;

  function buildCanaryPastedFixture(format: "csv" | "json") {
    const raw =
      format === "csv"
        ? [
            "account,avg_order_value",
            `${CANARY_STR_1},${CANARY_NUM_1}`,
            `${CANARY_STR_2},${CANARY_NUM_2}`,
          ].join("\n")
        : JSON.stringify([
            { account: CANARY_STR_1, avg_order_value: CANARY_NUM_1 },
            { account: CANARY_STR_2, avg_order_value: CANARY_NUM_2 },
          ]);

    const parsed = parseTabular(raw);
    if (!parsed.ok) throw new Error("Expected canary tabular fixture to parse");

    const built = buildPastedDataset(parsed.value, {
      completeness: "complete",
      fields: {
        avg_order_value: {
          role: "measure",
          aggregation: "avg",
          unit: "currency",
          currency: "USD",
        },
      },
    });
    if (!built.ok) throw new Error("Expected canary pasted dataset to validate");

    const spec: ChartSpec = {
      ...suggestCharts(built.dataset)[0]!.spec,
      presentation: { variant: "hatched", palette: "categorical" },
    };
    return { dataset: built.dataset, spec };
  }

  for (const format of ["csv", "json"] as const) {
    it(`strips ALL pasted ${format.toUpperCase()} canary rows when includePastedRows is omitted or false`, () => {
      const { dataset, spec } = buildCanaryPastedFixture(format);

      const hashes = [
        // 1. Default: omitted in both state and options
        encodeShareHash({
          source: "pasted",
          spec,
          fields: dataset.fields,
          completeness: dataset.completeness.status,
          rows: dataset.rows,
          variant: "hatched",
          palette: "categorical",
          size: "sm",
        }),
        // 2. Explicit false in options
        encodeShareHash(
          {
            source: "pasted",
            spec,
            fields: dataset.fields,
            completeness: dataset.completeness.status,
            rows: dataset.rows,
            variant: "hatched",
            palette: "categorical",
            size: "sm",
          },
          { includePastedRows: false },
        ),
        // 3. Options `false` overrides even a truthy state flag
        encodeShareHash(
          {
            source: "pasted",
            spec,
            fields: dataset.fields,
            completeness: dataset.completeness.status,
            rows: dataset.rows,
            includePastedRows: true,
            variant: "hatched",
            palette: "categorical",
            size: "sm",
          },
          { includePastedRows: false },
        ),
      ];

      for (const hash of hashes) {
        expect(hash).toMatch(/^#s=[A-Za-z0-9_-]+$/);

        const rawJson = decodeRawJsonFromHash(hash);
        for (const canary of [
          CANARY_STR_1,
          CANARY_STR_2,
          String(CANARY_NUM_1),
          String(CANARY_NUM_2),
        ]) {
          expect(hash).not.toContain(canary);
          expect(rawJson).not.toContain(canary);
        }
        expect(JSON.parse(rawJson)).not.toHaveProperty("rows");

        const decoded = decodeShareHash(hash);
        expect(decoded).not.toBeNull();
        expect(decoded?.source).toBe("pasted");
        if (decoded?.source !== "pasted") continue;

        expect(decoded.rows).toBeUndefined();
        expect(decoded.fields).toHaveLength(2);
        expect(decoded.spec.type).toBe(spec.type);
        expect(decoded.variant).toBe("hatched");
        expect(decoded.palette).toBe("categorical");
        expect(decoded.size).toBe("sm");

        const decodedSerialized = JSON.stringify(decoded);
        for (const canary of [
          CANARY_STR_1,
          CANARY_STR_2,
          String(CANARY_NUM_1),
          String(CANARY_NUM_2),
        ]) {
          expect(decodedSerialized).not.toContain(canary);
        }

        const schemaDataset = buildSharedSchemaDataset(decoded);
        expect(schemaDataset).not.toBeNull();
        expect(schemaDataset?.rows).toEqual([]);
        expect(schemaDataset?.fields.map((f) => f.id)).toEqual(["account", "avg_order_value"]);
      }
    });
  }

  it("embeds small pasted datasets only when includePastedRows: true is explicitly passed", () => {
    const { dataset, spec } = buildCanaryPastedFixture("csv");

    const result = encodeShareState(
      {
        source: "pasted",
        spec,
        fields: dataset.fields,
        completeness: dataset.completeness.status,
        rows: dataset.rows,
        variant: "hatched",
        palette: "categorical",
        size: "lg",
      },
      { includePastedRows: true },
    );

    expect(result.tooLarge).toBe(false);
    expect(result.rowsOmittedForSize).toBe(false);
    expect(result.rowsIncluded).toBe(2);
    expect(result.hash).toMatch(/^#s=[A-Za-z0-9_-]+$/);

    const decoded = decodeShareHash(result.hash);
    expect(decoded).not.toBeNull();
    expect(decoded?.source).toBe("pasted");
    if (decoded?.source !== "pasted") return;

    expect(decoded.rows).toEqual(dataset.rows);
    expect(decoded.variant).toBe("hatched");
    expect(decoded.palette).toBe("categorical");
    expect(decoded.size).toBe("lg");
    expect(decoded.spec.type).toBe(spec.type);
  });

  it("safely refuses embedding oversize pasted rows (> 4 KB JSON) instead of producing broken URLs", () => {
    const bigRows = Array.from({ length: 80 }, (_, idx) => ({
      account: `canary-oversize-account-${idx}-${"x".repeat(48)}`,
      avg_order_value: 1000 + idx,
    }));
    expect(Buffer.byteLength(JSON.stringify(bigRows), "utf-8")).toBeGreaterThan(
      MAX_PASTED_ROWS_BYTES,
    );

    const parsed = parseTabular(JSON.stringify(bigRows));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const built = buildPastedDataset(parsed.value);
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const spec = suggestCharts(built.dataset)[0]!.spec;
    const result = encodeShareState(
      {
        source: "pasted",
        spec,
        fields: built.dataset.fields,
        completeness: built.dataset.completeness.status,
        rows: built.dataset.rows,
        size: "md",
      },
      { includePastedRows: true },
    );

    expect(result.rowsIncluded).toBe(0);
    expect(result.rowsOmittedForSize).toBe(true);
    expect(result.tooLarge).toBe(false);
    expect(result.hash).toMatch(/^#s=[A-Za-z0-9_-]+$/);
    expect(result.hash.length).toBeLessThanOrEqual(MAX_SHARE_HASH_CHARS);
    expect(decodeRawJsonFromHash(result.hash)).not.toContain("canary-oversize-account-0");

    const decoded = decodeShareHash(result.hash);
    expect(decoded).not.toBeNull();
    expect(decoded?.source).toBe("pasted");
    if (decoded?.source === "pasted") {
      expect(decoded.rows).toBeUndefined();
      expect(decoded.fields.map((f) => f.id)).toEqual(["account", "avg_order_value"]);
    }

    // Even when maxHashLength is too tiny for the schema, returns empty hash safely.
    const impossible = encodeShareState(
      {
        source: "pasted",
        spec,
        fields: built.dataset.fields,
        completeness: built.dataset.completeness.status,
        rows: built.dataset.rows,
        size: "md",
      },
      { includePastedRows: true, maxHashLength: 40 },
    );
    expect(impossible.tooLarge).toBe(true);
    expect(impossible.hash).toBe("");
  });

  it("strips cell-value-keyed presentation.series from zero-row share hashes and React snippets for donut and grouped bar/line charts", () => {
    // 1. Donut chart with cell-value-keyed presentation.series (including a key colliding with a field id)
    const donutDataset = parseDataset({
      schemaVersion: "1",
      id: "pasted-browser-dataset",
      fields: [
        { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
        {
          id: "revenue",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
      ],
      rows: [
        { account: CANARY_STR_1, revenue: CANARY_NUM_1 },
        { account: CANARY_STR_2, revenue: CANARY_NUM_2 },
      ],
      grain: "aggregated",
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
      source: {
        provider: "custom",
        resourceLabel: "Pasted data",
        retrievedAt: "2026-10-31T12:00:00Z",
      },
      warnings: [],
    });

    const donutSpec: ChartSpec = {
      schemaVersion: "1",
      id: "pasted-donut",
      datasetId: donutDataset.id,
      title: "Revenue share by account",
      type: "donut",
      category: "account",
      value: "revenue",
      presentation: {
        variant: "gradient",
        palette: "categorical",
        series: {
          [CANARY_STR_1]: { color: "chart-2", label: "Canary" },
          account: { color: "chart-3", label: "FieldIdCollision" },
        },
      },
    };
    expect(validateChart(donutDataset, donutSpec).ok).toBe(true);

    // Zero-row default share hash strips presentation.series completely while keeping variant/palette.
    const donutHash = encodeShareHash({
      source: "pasted",
      spec: donutSpec,
      fields: donutDataset.fields,
      completeness: "complete",
      rows: donutDataset.rows,
      size: "md",
    });
    const donutRawJson = decodeRawJsonFromHash(donutHash);
    expect(donutRawJson).not.toContain(CANARY_STR_1);
    expect(donutRawJson).not.toContain("Canary");
    expect(donutRawJson).not.toContain("FieldIdCollision");
    const decodedDonut = decodeShareHash(donutHash);
    expect(decodedDonut?.source).toBe("pasted");
    if (decodedDonut?.source === "pasted") {
      expect(decodedDonut.spec.presentation?.series).toBeUndefined();
      expect(decodedDonut.spec.presentation?.variant).toBe("gradient");
      expect(decodedDonut.spec.presentation?.palette).toBe("categorical");
    }

    // Oversize row fallback (`rowsOmittedForSize: true`) ALSO strips value-keyed presentation.series.
    const oversizeDonutResult = encodeShareState(
      {
        source: "pasted",
        spec: donutSpec,
        fields: donutDataset.fields,
        completeness: "complete",
        rows: donutDataset.rows,
        size: "md",
      },
      { includePastedRows: true, maxPastedRowsBytes: 10 },
    );
    expect(oversizeDonutResult.rowsOmittedForSize).toBe(true);
    expect(oversizeDonutResult.rowsIncluded).toBe(0);
    expect(decodeRawJsonFromHash(oversizeDonutResult.hash)).not.toContain(CANARY_STR_1);
    expect(decodeRawJsonFromHash(oversizeDonutResult.hash)).not.toContain("Canary");

    // Zero-row React snippet ALSO strips presentation.series completely.
    const donutReactDefault = generateReactComponentCode("donut-share", donutDataset, donutSpec, {
      source: "pasted",
    });
    expect(donutReactDefault).not.toContain(CANARY_STR_1);
    expect(donutReactDefault).not.toContain("Canary");
    expect(donutReactDefault).not.toContain("FieldIdCollision");
    expect(extractSpecFromSnippet(donutReactDefault).presentation?.series).toBeUndefined();

    // Opt-in share and opt-in React snippet retain presentation.series when rows are embedded.
    const donutOptInShare = encodeShareState(
      {
        source: "pasted",
        spec: donutSpec,
        fields: donutDataset.fields,
        completeness: "complete",
        rows: donutDataset.rows,
        size: "md",
      },
      { includePastedRows: true },
    );
    expect(donutOptInShare.rowsIncluded).toBe(2);
    expect(decodeRawJsonFromHash(donutOptInShare.hash)).toContain(CANARY_STR_1);

    // 2. Grouped bar chart (pivoted on `series: "account"`) strips cell-value presentation.series.
    const groupedDataset = parseDataset({
      schemaVersion: "1",
      id: "pasted-grouped-dataset",
      fields: [
        { id: "month", label: "Month", type: "date", role: "dimension", nullable: false },
        { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
        {
          id: "revenue",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
      ],
      rows: [
        { month: "2026-01-01", account: CANARY_STR_1, revenue: CANARY_NUM_1 },
        { month: "2026-01-01", account: CANARY_STR_2, revenue: CANARY_NUM_2 },
      ],
      grain: "aggregated",
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
      source: {
        provider: "custom",
        resourceLabel: "Pasted grouped data",
        retrievedAt: "2026-10-31T12:00:00Z",
      },
      warnings: [],
    });

    const groupedBarSpec: ChartSpec = {
      schemaVersion: "1",
      id: "pasted-grouped-bar",
      datasetId: groupedDataset.id,
      title: "Monthly revenue by account",
      type: "bar",
      category: "month",
      measures: ["revenue"],
      series: "account",
      orientation: "vertical",
      stacking: "none",
      presentation: {
        series: {
          [CANARY_STR_1]: { color: "chart-2", label: "Canary" },
        },
      },
    };
    expect(validateChart(groupedDataset, groupedBarSpec).ok).toBe(true);

    const groupedHash = encodeShareHash({
      source: "pasted",
      spec: groupedBarSpec,
      fields: groupedDataset.fields,
      completeness: "complete",
      rows: groupedDataset.rows,
      size: "md",
    });
    const groupedRawJson = decodeRawJsonFromHash(groupedHash);
    expect(groupedRawJson).not.toContain(CANARY_STR_1);
    expect(groupedRawJson).not.toContain("Canary");
    const decodedGrouped = decodeShareHash(groupedHash);
    expect(decodedGrouped?.source).toBe("pasted");
    if (decodedGrouped?.source === "pasted") {
      expect(decodedGrouped.spec.presentation).toBeUndefined();
    }

    const groupedReactDefault = generateReactComponentCode(
      "bar-grouped",
      groupedDataset,
      groupedBarSpec,
      { source: "pasted" },
    );
    expect(groupedReactDefault).not.toContain(CANARY_STR_1);
    expect(groupedReactDefault).not.toContain("Canary");
    expect(extractSpecFromSnippet(groupedReactDefault).presentation).toBeUndefined();

    // 2b. Pivoted line chart (`series: "account"`) also strips cell-value presentation.series.
    const pivotedLineSpec: ChartSpec = {
      schemaVersion: "1",
      id: "pasted-pivoted-line",
      datasetId: groupedDataset.id,
      title: "Monthly revenue trend by account",
      type: "line",
      x: "month",
      measures: ["revenue"],
      series: "account",
      presentation: {
        variant: "dashed",
        series: {
          [CANARY_STR_1]: { color: "chart-2", label: "Canary" },
        },
      },
    };
    expect(validateChart(groupedDataset, pivotedLineSpec).ok).toBe(true);

    const pivotedLineHash = encodeShareHash({
      source: "pasted",
      spec: pivotedLineSpec,
      fields: groupedDataset.fields,
      completeness: "complete",
      rows: groupedDataset.rows,
      size: "md",
    });
    expect(decodeRawJsonFromHash(pivotedLineHash)).not.toContain(CANARY_STR_1);
    expect(decodeRawJsonFromHash(pivotedLineHash)).not.toContain("Canary");
    const decodedPivotedLine = decodeShareHash(pivotedLineHash);
    expect(decodedPivotedLine?.source).toBe("pasted");
    if (decodedPivotedLine?.source === "pasted") {
      expect(decodedPivotedLine.spec.presentation?.series).toBeUndefined();
      expect(decodedPivotedLine.spec.presentation?.variant).toBe("dashed");
    }

    const pivotedLineReact = generateReactComponentCode(
      "line-time-series",
      groupedDataset,
      pivotedLineSpec,
      { source: "pasted" },
    );
    expect(pivotedLineReact).not.toContain(CANARY_STR_1);
    expect(pivotedLineReact).not.toContain("Canary");
    expect(extractSpecFromSnippet(pivotedLineReact).presentation?.series).toBeUndefined();

    // 3. Unpivoted bar chart keeps declared measure field IDs in presentation.series while stripping unknown cell-value keys.
    const unpivotedBarSpec: ChartSpec = {
      schemaVersion: "1",
      id: "pasted-unpivoted-bar",
      datasetId: donutDataset.id,
      title: "Revenue by account",
      type: "bar",
      category: "account",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
      presentation: {
        series: {
          revenue: { color: "chart-1", label: "Total Revenue" },
          [CANARY_STR_1]: { color: "chart-2", label: "Canary" },
        },
      },
    };
    expect(validateChart(donutDataset, unpivotedBarSpec).ok).toBe(true);

    const unpivotedHash = encodeShareHash({
      source: "pasted",
      spec: unpivotedBarSpec,
      fields: donutDataset.fields,
      completeness: "complete",
      rows: donutDataset.rows,
      size: "md",
    });
    const unpivotedRawJson = decodeRawJsonFromHash(unpivotedHash);
    expect(unpivotedRawJson).not.toContain(CANARY_STR_1);
    expect(unpivotedRawJson).not.toContain("Canary");
    const decodedUnpivoted = decodeShareHash(unpivotedHash);
    expect(decodedUnpivoted?.source).toBe("pasted");
    if (decodedUnpivoted?.source === "pasted") {
      expect(decodedUnpivoted.spec.presentation?.series).toEqual({
        revenue: { color: "chart-1", label: "Total Revenue" },
      });
    }

    const unpivotedReact = generateReactComponentCode("bar-basic", donutDataset, unpivotedBarSpec, {
      source: "pasted",
    });
    expect(unpivotedReact).not.toContain(CANARY_STR_1);
    expect(unpivotedReact).not.toContain("Canary");
    expect(extractSpecFromSnippet(unpivotedReact).presentation?.series).toEqual({
      revenue: { color: "chart-1", label: "Total Revenue" },
    });
  });
});

describe("decodeShareHash — malformed, corrupt, and hostile hash rejection", () => {
  const sampleSpec = EXAMPLES["bar-basic"].spec;

  it("returns null cleanly without throwing for malformed, tampered, or oversized hashes", () => {
    const forgedHugeRows = Array.from({ length: 80 }, (_, idx) => ({
      account: `forged-huge-row-${idx}-${"y".repeat(50)}`,
      revenue: idx,
    }));

    const invalidInputs = [
      "",
      "#",
      "#other=123",
      "#s=",
      "#s=!!!not-base64url!!!",
      "#s=abc+def/==",
      // Invalid UTF-8 bytes in base64url
      "#s=____",
      // Valid base64url of non-JSON text
      `#s=${Buffer.from("not valid json {", "utf-8").toString("base64url")}`,
      // Valid JSON primitives / arrays
      encodeRawJsonToHash(null),
      encodeRawJsonToHash([]),
      encodeRawJsonToHash("hello"),
      encodeRawJsonToHash(42),
      // Wrong schema version
      encodeRawJsonToHash({
        v: 2,
        source: "sample",
        fixtureId: "fixture-revenue-by-region",
        spec: sampleSpec,
        size: "md",
      }),
      // Unknown source
      encodeRawJsonToHash({
        v: 1,
        source: "remote",
        fixtureId: "fixture-revenue-by-region",
        spec: sampleSpec,
        size: "md",
      }),
      // Unknown extra top-level key
      encodeRawJsonToHash({
        v: 1,
        source: "sample",
        fixtureId: "fixture-revenue-by-region",
        spec: sampleSpec,
        size: "md",
        injected: "evil",
      }),
      // XSS / URL injection in ChartSpec title
      encodeRawJsonToHash({
        v: 1,
        source: "sample",
        fixtureId: "fixture-revenue-by-region",
        spec: { ...sampleSpec, title: "<script>alert(1)</script>" },
        size: "md",
      }),
      encodeRawJsonToHash({
        v: 1,
        source: "sample",
        fixtureId: "fixture-revenue-by-region",
        spec: { ...sampleSpec, title: "javascript:alert(1)" },
        size: "md",
      }),
      // Unsupported variant for donut
      encodeRawJsonToHash({
        v: 1,
        source: "sample",
        fixtureId: EXAMPLES["donut-share"].dataset.id,
        spec: EXAMPLES["donut-share"].spec,
        variant: "hatched",
        size: "md",
      }),
      // Invalid size / palette
      encodeRawJsonToHash({
        v: 1,
        source: "sample",
        fixtureId: "fixture-revenue-by-region",
        spec: sampleSpec,
        size: "xl",
      }),
      encodeRawJsonToHash({
        v: 1,
        source: "sample",
        fixtureId: "fixture-revenue-by-region",
        spec: sampleSpec,
        palette: "neon",
        size: "md",
      }),
      // Prototype-polluting fixtureId
      encodeRawJsonToHash({
        v: 1,
        source: "sample",
        fixtureId: "__proto__",
        spec: sampleSpec,
        size: "md",
      }),
      // Oversized hash exceeding MAX_SHARE_HASH_CHARS
      `#s=${"a".repeat(MAX_SHARE_HASH_CHARS + 10)}`,
      // Pasted payload with unknown field referenced in spec
      encodeRawJsonToHash({
        v: 1,
        source: "pasted",
        spec: sampleSpec,
        fields: [
          {
            id: "other_col",
            label: "Other",
            type: "string",
            role: "dimension",
            nullable: false,
          },
        ],
        completeness: "complete",
        size: "md",
      }),
      // Pasted payload with forged oversized rows (> 4 KB)
      encodeRawJsonToHash({
        v: 1,
        source: "pasted",
        spec: {
          schemaVersion: "1",
          id: "forged",
          datasetId: "pasted-browser-dataset",
          title: "Forged",
          type: "bar",
          category: "account",
          measures: ["revenue"],
          orientation: "vertical",
          stacking: "none",
        },
        fields: [
          { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
          { id: "revenue", label: "Revenue", type: "number", role: "measure", nullable: false },
        ],
        completeness: "complete",
        rows: forgedHugeRows,
        size: "md",
      }),
    ];

    for (const badHash of invalidInputs) {
      expect(() => decodeShareHash(badHash)).not.toThrow();
      expect(decodeShareHash(badHash), badHash.slice(0, 80)).toBeNull();
    }
  });
});
