import { describe, expect, it } from "vitest";
import {
  type ChartDataset,
  type ChartSpec,
  type Field,
  LINT_CODES,
  suggestCharts,
  validateChart,
  validateDataset,
} from "../src/index.js";
import { dataset, loadJson } from "./helpers.js";

const comboFixture = () => loadJson<ChartDataset>("datasets/retail-combo-revenue-margin.json");
const comboSpec = () => loadJson<ChartSpec>("specs/combo-revenue-margin.json");
const funnelFixture = () => loadJson<ChartDataset>("datasets/retail-conversion-funnel.json");
const funnelSpec = () => loadJson<ChartSpec>("specs/funnel-conversion.json");
const waterfallFixture = () => loadJson<ChartDataset>("datasets/retail-profit-bridge.json");
const waterfallSpec = () => loadJson<ChartSpec>("specs/waterfall-profit-bridge.json");
const heatmapFixture = () => loadJson<ChartDataset>("datasets/retail-region-quarter-heatmap.json");
const heatmapSpec = () => loadJson<ChartSpec>("specs/heatmap-region-quarter.json");

describe("BI chart synthetic fixtures", () => {
  it.each([
    ["combo", comboFixture, comboSpec],
    ["funnel", funnelFixture, funnelSpec],
    ["waterfall", waterfallFixture, waterfallSpec],
    ["heatmap", heatmapFixture, heatmapSpec],
  ])("%s fixture passes validateDataset and validateChart cleanly", (_name, loadDs, loadSp) => {
    const dsRes = validateDataset(loadDs());
    expect(dsRes.ok, JSON.stringify(!dsRes.ok && dsRes.issues)).toBe(true);
    if (!dsRes.ok) return;
    const chRes = validateChart(dsRes.value, loadSp());
    expect(chRes.ok, JSON.stringify(!chRes.ok && chRes.issues)).toBe(true);
    if (!chRes.ok) return;
    expect(chRes.warnings).toEqual([]);
  });
});

describe("combo validation (anti-chart-crime)", () => {
  it("accepts dual-axis combo when units differ and both axes are labeled", () => {
    const res = validateChart(comboFixture(), comboSpec());
    expect(res.ok).toBe(true);
  });

  it("accepts single-axis combo when bar and line measures share one unit", () => {
    const ds = dataset({
      fields: [
        { id: "m", label: "Month", type: "date", role: "dimension", nullable: false },
        {
          id: "actual",
          label: "Actual",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
        },
        {
          id: "target",
          label: "Target",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
        },
      ],
      rows: [
        { m: "2026-01-01", actual: 100, target: 90 },
        { m: "2026-02-01", actual: 120, target: 110 },
      ],
    });
    const res = validateChart(ds, {
      schemaVersion: "1",
      id: "c1",
      datasetId: ds.id,
      title: "Actual vs Target",
      type: "combo",
      category: "m",
      barMeasures: ["actual"],
      lineMeasures: ["target"],
    });
    expect(res.ok).toBe(true);
  });

  it("refuses combo-dual-axis-required when bar and line units differ without dualAxis", () => {
    const spec = comboSpec();
    if (spec.type !== "combo") throw new Error("expected combo");
    const { dualAxis: _d, barAxisLabel: _b, lineAxisLabel: _l, ...rest } = spec;
    const res = validateChart(comboFixture(), rest);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.issues.map((i) => i.code)).toContain("combo-dual-axis-required");
  });

  it("refuses combo-dual-axis-unlabeled when dualAxis is true with missing or blank labels", () => {
    const spec = comboSpec();
    if (spec.type !== "combo") throw new Error("expected combo");
    const res = validateChart(comboFixture(), { ...spec, lineAxisLabel: "   " });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.issues.map((i) => i.code)).toContain("combo-dual-axis-unlabeled");
  });

  it("refuses combo-dual-axis-same-unit when bar and line share the same unit", () => {
    const ds = dataset({
      fields: [
        { id: "c", label: "Cat", type: "string", role: "dimension", nullable: false },
        {
          id: "a",
          label: "A",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
        },
        {
          id: "b",
          label: "B",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
        },
      ],
      rows: [{ c: "East", a: 10, b: 12 }],
    });
    const res = validateChart(ds, {
      schemaVersion: "1",
      id: "c-same",
      datasetId: ds.id,
      title: "Deceptive dual axis",
      type: "combo",
      category: "c",
      barMeasures: ["a"],
      lineMeasures: ["b"],
      dualAxis: true,
      barAxisLabel: "A ($)",
      lineAxisLabel: "B ($)",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.issues.map((i) => i.code)).toContain("combo-dual-axis-same-unit");
  });

  it("refuses combo-duplicate-measure, mixed units within bars/lines, and too-many-series", () => {
    const ds = comboFixture();
    const spec = comboSpec();
    if (spec.type !== "combo") throw new Error("expected combo");

    const dup = validateChart(ds, {
      ...spec,
      barMeasures: ["revenue"],
      lineMeasures: ["revenue"],
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.issues.map((i) => i.code)).toContain("combo-duplicate-measure");

    const mixedBar = validateChart(ds, {
      ...spec,
      barMeasures: ["revenue", "gross_margin"],
      lineMeasures: ["gross_margin"],
    });
    expect(mixedBar.ok).toBe(false);
    if (!mixedBar.ok) expect(mixedBar.issues.map((i) => i.code)).toContain("combo-bar-mixed-units");

    const manyFields: Field[] = [
      { id: "c", label: "Cat", type: "string", role: "dimension", nullable: false },
      ...Array.from({ length: 13 }, (_, i) => ({
        id: `m${i}`,
        label: `M${i}`,
        type: "number" as const,
        role: "measure" as const,
        nullable: false,
      })),
    ];
    const row: Record<string, string | number> = { c: "A" };
    for (let i = 0; i < 13; i++) row[`m${i}`] = i + 1;
    const manyDs = dataset({ fields: manyFields, rows: [row] });
    const tooMany = validateChart(manyDs, {
      schemaVersion: "1",
      id: "too-many",
      datasetId: manyDs.id,
      title: "Too many",
      type: "combo",
      category: "c",
      barMeasures: Array.from({ length: 7 }, (_, i) => `m${i}`),
      lineMeasures: Array.from({ length: 6 }, (_, i) => `m${i + 7}`),
    });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.issues.map((i) => i.code)).toContain("too-many-series");
  });

  it("warns on too-many-categories and null dimensions, refuses duplicate keys and bad variants", () => {
    const rows = Array.from({ length: 32 }, (_, i) => ({
      c: i === 31 ? null : `C${i}`,
      a: i + 10,
      b: (i + 1) / 100,
    }));
    const ds = dataset({
      fields: [
        { id: "c", label: "Cat", type: "string", role: "dimension", nullable: true },
        {
          id: "a",
          label: "Rev",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
        },
        {
          id: "b",
          label: "Rate",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "percent",
          percentScale: "fraction",
        },
      ],
      rows,
    });
    const ok = validateChart(ds, {
      schemaVersion: "1",
      id: "warn-combo",
      datasetId: ds.id,
      title: "Many cats",
      type: "combo",
      category: "c",
      barMeasures: ["a"],
      lineMeasures: ["b"],
      dualAxis: true,
      barAxisLabel: "Rev",
      lineAxisLabel: "Rate",
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.warnings.map((w) => w.code)).toContain("excluded-null-dimension");
      expect(ok.warnings.map((w) => w.code)).toContain("too-many-categories");
    }

    const badVar = validateChart(comboFixture(), {
      ...comboSpec(),
      presentation: { variant: "hatched" },
    });
    expect(badVar.ok).toBe(false);
    if (!badVar.ok) expect(badVar.issues[0]?.code).toBe("unsupported-variant");
  });

  it("refuses mixing percentScale fraction (0.5) and whole (50) on a shared combo axis or within bars/lines", () => {
    const ds = dataset({
      fields: [
        { id: "m", label: "Month", type: "date", role: "dimension", nullable: false },
        {
          id: "conv_frac",
          label: "Conversion",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "percent",
          percentScale: "fraction",
        },
        {
          id: "margin_frac",
          label: "Margin",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "percent",
          percentScale: "fraction",
        },
        {
          id: "nps_whole",
          label: "NPS %",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "percent",
          percentScale: "whole",
        },
      ],
      rows: [
        { m: "2026-01-01", conv_frac: 0.5, margin_frac: 0.4, nps_whole: 50 },
        { m: "2026-02-01", conv_frac: 0.55, margin_frac: 0.42, nps_whole: 55 },
      ],
    });

    // Shared axis with fraction bars and whole line is refused (prevents 5,000% ticks).
    const sharedMixed = validateChart(ds, {
      schemaVersion: "1",
      id: "combo-mixed-scale",
      datasetId: ds.id,
      title: "Mixed scales",
      type: "combo",
      category: "m",
      barMeasures: ["conv_frac"],
      lineMeasures: ["nps_whole"],
    });
    expect(sharedMixed.ok).toBe(false);
    if (!sharedMixed.ok) {
      expect(sharedMixed.issues.map((i) => i.code)).toContain("combo-dual-axis-required");
    }

    // Mixing fraction and whole inside barMeasures is refused.
    const barMixed = validateChart(ds, {
      schemaVersion: "1",
      id: "combo-bar-mixed-scale",
      datasetId: ds.id,
      title: "Bar mixed scales",
      type: "combo",
      category: "m",
      barMeasures: ["conv_frac", "nps_whole"],
      lineMeasures: ["margin_frac"],
    });
    expect(barMixed.ok).toBe(false);
    if (!barMixed.ok) {
      expect(barMixed.issues.map((i) => i.code)).toContain("combo-bar-mixed-units");
    }

    // Mixing fraction and whole inside lineMeasures is refused.
    const lineMixed = validateChart(ds, {
      schemaVersion: "1",
      id: "combo-line-mixed-scale",
      datasetId: ds.id,
      title: "Line mixed scales",
      type: "combo",
      category: "m",
      barMeasures: ["conv_frac"],
      lineMeasures: ["margin_frac", "nps_whole"],
    });
    expect(lineMixed.ok).toBe(false);
    if (!lineMixed.ok) {
      expect(lineMixed.issues.map((i) => i.code)).toContain("combo-line-mixed-units");
    }

    // Same percentScale shares one axis cleanly and refuses deceptive dualAxis.
    const sameScale = validateChart(ds, {
      schemaVersion: "1",
      id: "combo-same-scale",
      datasetId: ds.id,
      title: "Same scales",
      type: "combo",
      category: "m",
      barMeasures: ["conv_frac"],
      lineMeasures: ["margin_frac"],
    });
    expect(sameScale.ok).toBe(true);

    const deceptiveDual = validateChart(ds, {
      schemaVersion: "1",
      id: "combo-same-scale-dual",
      datasetId: ds.id,
      title: "Same scales dual",
      type: "combo",
      category: "m",
      barMeasures: ["conv_frac"],
      lineMeasures: ["margin_frac"],
      dualAxis: true,
      barAxisLabel: "Conv",
      lineAxisLabel: "Margin",
    });
    expect(deceptiveDual.ok).toBe(false);
    if (!deceptiveDual.ok) {
      expect(deceptiveDual.issues.map((i) => i.code)).toContain("combo-dual-axis-same-unit");
    }
  });
});

describe("funnel validation and lints", () => {
  it("refuses non-additive, incomplete, null, negative, too-few, too-many, zero-start, and duplicates", () => {
    const base = funnelFixture();
    const spec = funnelSpec();

    const nonAdditive = validateChart(
      {
        ...base,
        fields: [base.fields[0]!, { ...base.fields[1]!, unit: "percent", aggregation: "avg" }],
      },
      spec,
    );
    expect(nonAdditive.ok).toBe(false);
    if (!nonAdditive.ok)
      expect(nonAdditive.issues.map((i) => i.code)).toContain("funnel-not-additive");

    const partial = validateChart(
      {
        ...base,
        completeness: { status: "partial", returnedRows: 5, reason: "limit" },
      },
      spec,
    );
    expect(partial.ok).toBe(false);
    if (!partial.ok) expect(partial.issues.map((i) => i.code)).toContain("funnel-incomplete");

    const nullVal = validateChart(
      {
        ...base,
        fields: [base.fields[0]!, { ...base.fields[1]!, nullable: true }],
        rows: [
          { stage: "A", sessions: 100 },
          { stage: "B", sessions: null },
        ],
      },
      spec,
    );
    expect(nullVal.ok).toBe(false);
    if (!nullVal.ok) expect(nullVal.issues.map((i) => i.code)).toContain("funnel-null-value");

    const negVal = validateChart(
      {
        ...base,
        rows: [
          { stage: "A", sessions: 100 },
          { stage: "B", sessions: -5 },
        ],
      },
      spec,
    );
    expect(negVal.ok).toBe(false);
    if (!negVal.ok) expect(negVal.issues.map((i) => i.code)).toContain("funnel-negative");

    const tooFew = validateChart({ ...base, rows: [{ stage: "A", sessions: 100 }] }, spec);
    expect(tooFew.ok).toBe(false);
    if (!tooFew.ok) expect(tooFew.issues.map((i) => i.code)).toContain("funnel-too-few-stages");

    const tooMany = validateChart(
      {
        ...base,
        rows: Array.from({ length: 13 }, (_, i) => ({ stage: `S${i}`, sessions: 1000 - i * 10 })),
      },
      spec,
    );
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.issues.map((i) => i.code)).toContain("funnel-too-many-stages");

    const zeroStart = validateChart(
      {
        ...base,
        rows: [
          { stage: "A", sessions: 0 },
          { stage: "B", sessions: 10 },
        ],
      },
      spec,
    );
    expect(zeroStart.ok).toBe(false);
    if (!zeroStart.ok) expect(zeroStart.issues.map((i) => i.code)).toContain("funnel-zero-start");

    const dup = validateChart(
      {
        ...base,
        rows: [
          { stage: "A", sessions: 100 },
          { stage: "A", sessions: 50 },
        ],
      },
      spec,
    );
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.issues.map((i) => i.code)).toContain("duplicate-keys");
  });

  it("emits lint/funnel-non-monotonic without quoting cell text", () => {
    const base = funnelFixture();
    const res = validateChart(
      {
        ...base,
        rows: [
          { stage: "CANARY_STAGE_ONE", sessions: 100 },
          { stage: "CANARY_STAGE_TWO", sessions: 150 },
        ],
      },
      funnelSpec(),
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warnings.map((w) => w.code)).toContain(LINT_CODES.funnelNonMonotonic);
      const joined = res.warnings.map((w) => w.message).join(" ");
      expect(joined).not.toContain("CANARY_STAGE");
    }
  });
});

describe("waterfall validation (anti-chart-crime)", () => {
  it("verifies bridge math where subtotals and totals do not double-count running total", () => {
    const res = validateChart(waterfallFixture(), waterfallSpec());
    expect(res.ok).toBe(true);
    if (res.ok) {
      // Explicit roleField suppresses possible-total-row false positive.
      expect(res.warnings.map((w) => w.code)).not.toContain(LINT_CODES.possibleTotalRow);
    }
  });

  it("refuses waterfall-total-mismatch without echoing row numbers", () => {
    const base = waterfallFixture();
    const tampered = {
      ...base,
      rows: base.rows.map((r) => (r.step === "Operating profit" ? { ...r, amount: 999999 } : r)),
    };
    const res = validateChart(tampered, waterfallSpec());
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.issues.map((i) => i.code)).toContain("waterfall-total-mismatch");
      expect(res.issues[0]?.message).not.toContain("999999");
    }
  });

  it("refuses invalid roleField, invalid step role, start-not-first, and unmarked totals without quoting cells", () => {
    const base = waterfallFixture();
    const spec = waterfallSpec();

    const badRoleField = validateChart(base, { ...spec, roleField: "amount" });
    expect(badRoleField.ok).toBe(false);
    if (!badRoleField.ok) {
      expect(badRoleField.issues.map((i) => i.code)).toContain("waterfall-invalid-role-field");
    }

    const badStepRole = validateChart(
      {
        ...base,
        rows: [
          { step: "A", amount: 100, step_role: "start" },
          { step: "B", amount: 10, step_role: "CANARY_BAD_ROLE" },
        ],
      },
      spec,
    );
    expect(badStepRole.ok).toBe(false);
    if (!badStepRole.ok) {
      expect(badStepRole.issues.map((i) => i.code)).toContain("waterfall-invalid-step-role");
      expect(badStepRole.issues[0]?.message).not.toContain("CANARY_BAD_ROLE");
    }

    const startLate = validateChart(
      {
        ...base,
        rows: [
          { step: "A", amount: 100, step_role: "delta" },
          { step: "B", amount: 200, step_role: "start" },
        ],
      },
      spec,
    );
    expect(startLate.ok).toBe(false);
    if (!startLate.ok) {
      expect(startLate.issues.map((i) => i.code)).toContain("waterfall-start-not-first");
    }

    const unmarked = validateChart(
      dataset({
        fields: [
          { id: "step", label: "Step", type: "string", role: "dimension", nullable: false },
          { id: "val", label: "Amount", type: "number", role: "measure", nullable: false },
        ],
        rows: [
          { step: "Q1", val: 100 },
          { step: "Q2", val: -30 },
          { step: "Grand Total", val: 70 },
        ],
      }),
      {
        schemaVersion: "1",
        id: "wf-unmarked",
        datasetId: "ds",
        title: "Unmarked total",
        type: "waterfall",
        category: "step",
        value: "val",
      },
    );
    expect(unmarked.ok).toBe(false);
    if (!unmarked.ok) {
      expect(unmarked.issues.map((i) => i.code)).toContain("waterfall-unmarked-total");
      expect(unmarked.issues[0]?.message).not.toContain("Grand Total");
    }
  });

  it("refuses non-additive, null values, and > 30 steps", () => {
    const base = waterfallFixture();
    const spec = waterfallSpec();

    const nonAdd = validateChart(
      {
        ...base,
        fields: [base.fields[0]!, { ...base.fields[1]!, aggregation: "avg" }, base.fields[2]!],
      },
      spec,
    );
    expect(nonAdd.ok).toBe(false);
    if (!nonAdd.ok) expect(nonAdd.issues.map((i) => i.code)).toContain("waterfall-not-additive");

    const tooMany = validateChart(
      {
        ...base,
        rows: Array.from({ length: 31 }, (_, i) => ({
          step: `Step ${i}`,
          amount: 10,
          step_role: i === 0 ? "start" : "delta",
        })),
      },
      spec,
    );
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok)
      expect(tooMany.issues.map((i) => i.code)).toContain("waterfall-too-many-steps");

    const withNull = validateChart(
      {
        ...base,
        fields: [base.fields[0]!, { ...base.fields[1]!, nullable: true }, base.fields[2]!],
        rows: [
          { step: "A", amount: 100, step_role: "start" },
          { step: "B", amount: null, step_role: "delta" },
        ],
      },
      spec,
    );
    expect(withNull.ok).toBe(false);
    if (!withNull.ok) expect(withNull.issues.map((i) => i.code)).toContain("waterfall-null-value");
  });

  it("refuses omitting roleField on retail-profit-bridge and on datasets with unmarked totals/openings, while allowing pure deltas", () => {
    const base = waterfallFixture();
    const spec = waterfallSpec();
    if (spec.type !== "waterfall") throw new Error("expected waterfall");
    const { roleField: _omitted, ...withoutRole } = spec;

    // Dataset has a step-role column (`step_role`): omitting roleField is refused so totals never double-count.
    const missingRole = validateChart(base, withoutRole);
    expect(missingRole.ok).toBe(false);
    if (!missingRole.ok) {
      expect(missingRole.issues.map((i) => i.code)).toContain("waterfall-role-required");
      expect(missingRole.issues[0]?.fieldId).toBe("step_role");
      expect(missingRole.issues[0]?.message).toContain('"step_role"');
    }

    // Without any step-role column, opening/profit/closing/ebitda category rows still fail with waterfall-unmarked-total.
    const noRoleColProfit = dataset({
      id: "wf-no-role-col",
      fields: [
        {
          id: "step",
          label: "CANARY_STEP_LABEL",
          type: "string",
          role: "dimension",
          nullable: false,
        },
        { id: "amount", label: "Amount", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { step: "Opening ARR", amount: 1000 },
        { step: "Expansion", amount: 250 },
        { step: "Operating profit", amount: 1250 },
      ],
    });
    const unmarked = validateChart(noRoleColProfit, {
      schemaVersion: "1",
      id: "wf-no-role",
      datasetId: noRoleColProfit.id,
      title: "Bridge",
      type: "waterfall",
      category: "step",
      value: "amount",
    });
    expect(unmarked.ok).toBe(false);
    if (!unmarked.ok) {
      expect(unmarked.issues.map((i) => i.code)).toContain("waterfall-unmarked-total");
      expect(unmarked.issues[0]?.message).toContain('"step"');
      expect(unmarked.issues[0]?.message).not.toContain("CANARY_STEP_LABEL");
      expect(unmarked.issues[0]?.message).not.toContain("Opening ARR");
      expect(unmarked.issues[0]?.message).not.toContain("Operating profit");
    }

    // Pure delta dataset without totals or a step-role column validates cleanly.
    const pureDeltas = dataset({
      id: "wf-pure-deltas",
      fields: [
        { id: "step", label: "Quarter", type: "string", role: "dimension", nullable: false },
        { id: "delta", label: "Cash delta", type: "number", role: "measure", nullable: false },
      ],
      rows: [
        { step: "Q1", delta: 120 },
        { step: "Q2", delta: -45 },
        { step: "Q3", delta: 80 },
      ],
    });
    const validPure = validateChart(pureDeltas, {
      schemaVersion: "1",
      id: "wf-pure",
      datasetId: pureDeltas.id,
      title: "Quarterly deltas",
      type: "waterfall",
      category: "step",
      value: "delta",
    });
    expect(validPure.ok).toBe(true);
  });
});

describe("heatmap validation and lints", () => {
  it("refuses same axes, duplicate (x,y), and oversized grids (>24 bins or >400 cells)", () => {
    const ds = heatmapFixture();
    const spec = heatmapSpec();
    if (spec.type !== "heatmap") throw new Error("expected heatmap");

    const sameAxis = validateChart(ds, { ...spec, y: spec.x });
    expect(sameAxis.ok).toBe(false);
    if (!sameAxis.ok) expect(sameAxis.issues.map((i) => i.code)).toContain("heatmap-same-axes");

    const dup = validateChart({ ...ds, rows: [...ds.rows, ds.rows[0]!] }, spec);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.issues.map((i) => i.code)).toContain("duplicate-keys");

    // 21 x 21 = 441 > 400 cells (even though each axis <= 24)
    const bigRows = Array.from({ length: 21 }, (_, xi) =>
      Array.from({ length: 21 }, (_, yi) => ({ x: `X${xi}`, y: `Y${yi}`, v: xi + yi })),
    ).flat();
    const bigDs = dataset({
      fields: [
        { id: "x", label: "X", type: "string", role: "dimension", nullable: false },
        { id: "y", label: "Y", type: "string", role: "dimension", nullable: false },
        { id: "v", label: "V", type: "number", role: "measure", nullable: false },
      ],
      rows: bigRows,
    });
    const tooBig = validateChart(bigDs, {
      schemaVersion: "1",
      id: "hm-big",
      datasetId: bigDs.id,
      title: "Too big",
      type: "heatmap",
      x: "x",
      y: "y",
      value: "v",
    });
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.issues.map((i) => i.code)).toContain("heatmap-too-many-cells");
  });

  it("warns lint/heatmap-diverging-recommended on sequential scale with mixed signs", () => {
    const spec = heatmapSpec();
    if (spec.type !== "heatmap") throw new Error("expected heatmap");
    const seq = validateChart(heatmapFixture(), { ...spec, scale: "sequential" });
    expect(seq.ok).toBe(true);
    if (seq.ok) {
      expect(seq.warnings.map((w) => w.code)).toContain(LINT_CODES.heatmapDivergingRecommended);
    }
  });
});

describe("suggestCharts for BI chart types", () => {
  it("suggests dual-axis combo for mixed-unit datasets and honors preferredType", () => {
    const s = suggestCharts(comboFixture(), { preferredType: "combo" });
    expect(s[0]?.spec).toMatchObject({
      type: "combo",
      category: "month",
      barMeasures: ["revenue"],
      lineMeasures: ["gross_margin"],
      dualAxis: true,
      barAxisLabel: "Revenue",
      lineAxisLabel: "Gross margin",
    });
  });

  it("suggests funnel for ordered monotonic additive stages", () => {
    const auto = suggestCharts(funnelFixture(), { maxSuggestions: 10 });
    expect(auto.map((x) => x.spec.type)).toContain("funnel");
    const pref = suggestCharts(funnelFixture(), { preferredType: "funnel" });
    expect(pref[0]?.spec).toMatchObject({
      type: "funnel",
      stage: "stage",
      value: "sessions",
      showConversion: true,
    });
  });

  it("suggests waterfall with detected roleField as top candidate for profit bridge", () => {
    const s = suggestCharts(waterfallFixture());
    expect(s[0]?.spec).toMatchObject({
      type: "waterfall",
      category: "step",
      value: "amount",
      roleField: "step_role",
    });
  });

  it("suggests diverging heatmap for two dimensions + mixed-sign measure", () => {
    const auto = suggestCharts(heatmapFixture(), { maxSuggestions: 10 });
    expect(auto.map((x) => x.spec.type)).toContain("heatmap");
    const pref = suggestCharts(heatmapFixture(), { preferredType: "heatmap" });
    expect(pref[0]?.spec).toMatchObject({
      type: "heatmap",
      x: "quarter",
      y: "region",
      value: "growth_pct",
      scale: "diverging",
    });
  });
});
