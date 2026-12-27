import type { Issue, Result } from "../errors.js";
import { issue, warning } from "../errors.js";
import {
  canBeDimension,
  canBeMeasure,
  decimalIsPlottable,
  fieldMap,
  findWaterfallRoleField,
  isAdditiveInDataset,
  isNumeric,
  isTemporal,
  toPlotNumber,
  unitSignature,
  WATERFALL_ROLES,
} from "../fields.js";
import { lintChart } from "../inference/lints.js";
import { LIMITS } from "../limits.js";
import type { ChartDataset, Field } from "../schemas/dataset.js";
import { type ChartSpec, ChartSpecSchema, SUPPORTED_VARIANTS } from "../schemas/spec.js";
import { fromZodError } from "./zod-issues.js";

/**
 * Validate an untrusted ChartSpec against a validated dataset (SPEC.md §8).
 * Returns structured issues; never throws for invalid input. Lint findings are warnings.
 */
export function validateChart(dataset: ChartDataset, input: unknown): Result<ChartSpec> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return {
      ok: false,
      issues: [issue("not-an-object", "A chart spec must be a JSON object.")],
      warnings: [],
    };
  }
  const version = (input as { schemaVersion?: unknown }).schemaVersion;
  if (version !== undefined && version !== "1") {
    return {
      ok: false,
      issues: [
        issue(
          "unsupported-version",
          `ChartSpec schemaVersion ${JSON.stringify(version)} is not supported; expected "1".`,
          { path: ["schemaVersion"] },
        ),
      ],
      warnings: [],
    };
  }
  const parsed = ChartSpecSchema.safeParse(input);
  if (!parsed.success) return { ok: false, issues: fromZodError(parsed.error), warnings: [] };
  const spec = parsed.data;
  const issues: Issue[] = [];
  const warnings: Issue[] = [];

  if (spec.datasetId !== dataset.id) {
    issues.push(
      issue(
        "dataset-mismatch",
        `The spec targets dataset "${spec.datasetId}", not "${dataset.id}".`,
        {
          path: ["datasetId"],
        },
      ),
    );
  }

  const variant = spec.presentation?.variant;
  if (variant && !SUPPORTED_VARIANTS[spec.type].includes(variant)) {
    issues.push(
      issue(
        "unsupported-variant",
        `A ${spec.type} chart does not support the "${variant}" variant. Supported: ${SUPPORTED_VARIANTS[spec.type].join(", ")}.`,
        { path: ["presentation", "variant"] },
      ),
    );
  }

  const ctx = new Checker(dataset, issues, warnings);
  switch (spec.type) {
    case "bar":
      ctx.checkBar(spec);
      break;
    case "line":
    case "area":
      ctx.checkTemporal(spec);
      break;
    case "donut":
      ctx.checkDonut(spec);
      break;
    case "scatter":
      ctx.checkScatter(spec);
      break;
    case "kpi":
      ctx.checkKpi(spec);
      break;
    case "table":
      spec.columns.forEach((c, i) => {
        ctx.field(c, ["columns", i]);
      });
      break;
    case "combo":
      ctx.checkCombo(spec);
      break;
    case "funnel":
      ctx.checkFunnel(spec);
      break;
    case "waterfall":
      ctx.checkWaterfall(spec);
      break;
    case "heatmap":
      ctx.checkHeatmap(spec);
      break;
  }

  if (issues.length > 0) return { ok: false, issues, warnings };
  warnings.push(...lintChart(dataset, spec));
  return { ok: true, value: spec, warnings };
}

class Checker {
  readonly fields: Map<string, Field>;
  constructor(
    readonly dataset: ChartDataset,
    readonly issues: Issue[],
    readonly warnings: Issue[],
  ) {
    this.fields = fieldMap(dataset);
  }

  get rows() {
    return this.dataset.rows;
  }

  field(id: string, path: (string | number)[]): Field | undefined {
    const f = this.fields.get(id);
    if (!f) {
      this.issues.push(
        issue("unknown-field", `Field "${id}" does not exist in dataset "${this.dataset.id}".`, {
          path,
          fieldId: id,
        }),
      );
    }
    return f;
  }

  measure(id: string, path: (string | number)[]): Field | undefined {
    const f = this.field(id, path);
    if (!f) return undefined;
    if (!canBeMeasure(f)) {
      const why =
        f.role === "dimension" && isNumeric(f)
          ? "is numeric but its metadata marks it as a dimension"
          : "is not numeric";
      this.issues.push(
        issue("incompatible-field", `Field "${id}" ${why}, so it cannot be plotted as a measure.`, {
          path,
          fieldId: id,
        }),
      );
      return undefined;
    }
    if (f.type === "decimal") {
      const unsafe = this.rows.some(
        (r) => typeof r[id] === "string" && !decimalIsPlottable(r[id] as string),
      );
      if (unsafe) {
        this.issues.push(
          issue(
            "decimal-precision",
            `Field "${id}" has values with more than 15 significant digits. Plotting would round them; use the table.`,
            { path, fieldId: id },
          ),
        );
        return undefined;
      }
    }
    return f;
  }

  dimension(id: string, path: (string | number)[]): Field | undefined {
    const f = this.field(id, path);
    if (!f) return undefined;
    if (!canBeDimension(f)) {
      this.issues.push(
        issue(
          "incompatible-field",
          `Field "${id}" is a measure and cannot be used as a category.`,
          {
            path,
            fieldId: id,
          },
        ),
      );
      return undefined;
    }
    return f;
  }

  nullDimensionWarning(f: Field) {
    const n = this.rows.filter((r) => r[f.id] === null).length;
    if (n > 0) {
      this.warnings.push(
        warning(
          "excluded-null-dimension",
          `${n} row(s) with no "${f.id}" value are not plotted; they remain in the table.`,
          { fieldId: f.id },
        ),
      );
    }
  }

  uniqueKeys(keyFields: Field[]) {
    const seen = new Set<string>();
    for (const row of this.rows) {
      if (keyFields.some((f) => row[f.id] === null)) continue;
      const key = JSON.stringify(keyFields.map((f) => row[f.id]));
      if (seen.has(key)) {
        const keyNames = keyFields.map((f) => f.id).join(" and ");
        this.issues.push(
          issue(
            "duplicate-keys",
            `More than one row has the same ${keyNames}. Chartpatch does not sum them silently; aggregate upstream or use the table.`,
          ),
        );
        return;
      }
      seen.add(key);
    }
  }

  seriesCount(series: Field) {
    const values = new Set(this.rows.map((r) => r[series.id]).filter((v) => v !== null));
    if (values.size > LIMITS.seriesPerPlot) {
      this.issues.push(
        issue(
          "too-many-series",
          `"${series.id}" has ${values.size} values; a plot shows at most ${LIMITS.seriesPerPlot} series. Choose a narrower mapping.`,
          { fieldId: series.id },
        ),
      );
    }
  }

  measuresWithSeries(measures: string[], series: string | undefined, base: (string | number)[]) {
    const ms = measures.map((m, i) => this.measure(m, [...base, "measures", i]));
    let s: Field | undefined;
    if (series !== undefined) {
      s = this.dimension(series, [...base, "series"]);
      if (measures.length !== 1) {
        this.issues.push(
          issue("series-needs-one-measure", "With `series`, use exactly one measure.", {
            path: ["measures"],
          }),
        );
      }
      if (s) this.seriesCount(s);
    }
    return { ms: ms.filter((m): m is Field => m !== undefined), s };
  }

  checkBar(spec: Extract<ChartSpec, { type: "bar" }>) {
    const cat = this.dimension(spec.category, ["category"]);
    const { ms, s } = this.measuresWithSeries(spec.measures, spec.series, []);
    if (!cat || ms.length !== spec.measures.length) return;
    this.nullDimensionWarning(cat);
    this.uniqueKeys(s ? [cat, s] : [cat]);
    if (spec.stacking === "normal")
      this.checkStack(ms, spec.measures.length > 1 || s !== undefined);
    const categories = new Set(this.rows.map((r) => r[cat.id]).filter((v) => v !== null)).size;
    if (categories > LIMITS.visibleBarCategories) {
      this.warnings.push(
        warning(
          "too-many-categories",
          `${categories} categories exceed the ${LIMITS.visibleBarCategories} that fit legibly. The chart shows the first ${LIMITS.visibleBarCategories}; the table has all rows.`,
          { fieldId: cat.id },
        ),
      );
    }
  }

  checkStack(ms: Field[], multiple: boolean) {
    if (!multiple) return;
    const units = new Set(ms.map(unitSignature));
    if (units.size > 1) {
      this.issues.push(issue("stack-mixed-units", "Stacked measures must share one unit."));
    }
    if (ms.some((m) => !isAdditiveInDataset(this.dataset, m))) {
      this.issues.push(
        issue(
          "stack-not-additive",
          "Percentages, averages, minimums, and maximums are not additive and cannot be stacked.",
        ),
      );
    }
    const negative = this.rows.some((r) =>
      ms.some((m) => typeof r[m.id] === "number" && (r[m.id] as number) < 0),
    );
    if (negative) {
      this.issues.push(issue("stack-negative", "Stacking requires nonnegative values in v0.1."));
    }
  }

  checkTemporal(spec: Extract<ChartSpec, { type: "line" | "area" }>) {
    const x = this.dimension(spec.x, ["x"]);
    const { ms, s } = this.measuresWithSeries(spec.measures, spec.series, []);
    if (!x || ms.length !== spec.measures.length) return;
    this.nullDimensionWarning(x);
    this.uniqueKeys(s ? [x, s] : [x]);
    const points = this.rows.reduce((n, r) => n + ms.filter((m) => r[m.id] !== null).length, 0);
    if (points > LIMITS.plottedPoints) {
      this.issues.push(
        issue(
          "too-many-points",
          `${points} points exceed the ${LIMITS.plottedPoints}-point limit. Ask for a smaller result.`,
        ),
      );
    }
    if (
      spec.type === "area" &&
      (ms.length > 1 || s) &&
      ms.some((m) => !isAdditiveInDataset(this.dataset, m))
    ) {
      this.warnings.push(
        warning(
          "area-not-additive",
          "Overlapping areas of non-additive measures can mislead; consider a line.",
        ),
      );
    }
  }

  checkDonut(spec: Extract<ChartSpec, { type: "donut" }>) {
    const cat = this.dimension(spec.category, ["category"]);
    const value = this.measure(spec.value, ["value"]);
    if (!cat || !value) return;
    if (this.rows.length === 0) return;
    if (this.dataset.completeness.status !== "complete") {
      this.issues.push(
        issue(
          "donut-incomplete",
          "A donut needs a complete result; this result is partial or of unknown completeness. Use bars or the table.",
        ),
      );
    }
    if (!isAdditiveInDataset(this.dataset, value)) {
      this.issues.push(
        issue(
          "donut-not-additive",
          `Field "${value.id}" is not additive, so it cannot be shown as parts of a whole.`,
          { path: ["value"], fieldId: value.id },
        ),
      );
    }
    this.uniqueKeys([cat]);
    let total = 0;
    let positive = 0;
    for (const r of this.rows) {
      const v = r[value.id];
      if (v === null) {
        this.issues.push(
          issue(
            "donut-null-value",
            "A donut cannot include missing values; use bars or the table.",
          ),
        );
        return;
      }
      const n = typeof v === "number" ? v : Number(v);
      if (n < 0) {
        this.issues.push(issue("donut-negative", "A donut cannot show negative values."));
        return;
      }
      total += n;
      if (n > 0) positive++;
    }
    if (total <= 0) this.issues.push(issue("donut-zero-total", "A donut needs a positive total."));
    if (positive > LIMITS.donutCategories) {
      this.issues.push(
        issue(
          "donut-too-many-slices",
          `A donut shows at most ${LIMITS.donutCategories} slices; this result has ${positive}. Use bars.`,
        ),
      );
    }
    const zeros = this.rows.length - positive;
    if (zeros > 0) {
      this.warnings.push(
        warning(
          "donut-zero-slices",
          `${zeros} zero-valued categor${zeros === 1 ? "y is" : "ies are"} omitted from the donut.`,
        ),
      );
    }
  }

  checkScatter(spec: Extract<ChartSpec, { type: "scatter" }>) {
    const x = this.measure(spec.x, ["x"]);
    const y = this.measure(spec.y, ["y"]);
    if (spec.color !== undefined) {
      const c = this.dimension(spec.color, ["color"]);
      if (c) this.seriesCount(c);
    }
    if (spec.label !== undefined) this.field(spec.label, ["label"]);
    if (spec.x === spec.y) {
      this.issues.push(
        issue("scatter-same-axes", "A scatter plot requires two distinct measures for x and y.", {
          path: ["y"],
          fieldId: spec.y,
        }),
      );
    }
    if (!x || !y || spec.x === spec.y) return;
    const points = this.rows.filter((r) => r[x.id] !== null && r[y.id] !== null).length;
    if (points > LIMITS.plottedPoints) {
      this.issues.push(
        issue(
          "too-many-points",
          `${points} points exceed the ${LIMITS.plottedPoints}-point limit.`,
        ),
      );
    }
  }

  checkKpi(spec: Extract<ChartSpec, { type: "kpi" }>) {
    const value = this.measure(spec.value, ["value"]);
    if (!value) return;
    if (!spec.trend) {
      if (this.rows.length > 1) {
        this.issues.push(
          issue(
            "kpi-needs-one-row",
            `A KPI shows one validated value, but the result has ${this.rows.length} rows. Chartpatch never sums them implicitly.`,
          ),
        );
      }
      return;
    }
    const x = this.dimension(spec.trend.x, ["trend", "x"]);
    const tv = this.measure(spec.trend.value, ["trend", "value"]);
    if (!x || !tv) return;
    if (!isTemporal(x)) {
      this.issues.push(
        issue("kpi-trend-not-temporal", `A KPI trend needs a date field; "${x.id}" is ${x.type}.`, {
          path: ["trend", "x"],
          fieldId: x.id,
        }),
      );
    }
    if (spec.trend.value !== spec.value) {
      this.issues.push(
        issue(
          "kpi-trend-value-mismatch",
          "A trend KPI displays the latest point of its trend; use the same field for `value` and `trend.value`.",
          {
            path: ["trend", "value"],
          },
        ),
      );
    }
    this.uniqueKeys([x]);
  }

  checkCombo(spec: Extract<ChartSpec, { type: "combo" }>) {
    const cat = this.dimension(spec.category, ["category"]);
    const barMs = spec.barMeasures.map((m, i) => this.measure(m, ["barMeasures", i]));
    const lineMs = spec.lineMeasures.map((m, i) => this.measure(m, ["lineMeasures", i]));

    const seen = new Set<string>();
    const dupReported = new Set<string>();
    spec.barMeasures.forEach((m, i) => {
      if (seen.has(m) && !dupReported.has(m)) {
        dupReported.add(m);
        this.issues.push(
          issue(
            "combo-duplicate-measure",
            `Field "${m}" cannot be plotted more than once in a combo chart.`,
            { path: ["barMeasures", i], fieldId: m },
          ),
        );
      }
      seen.add(m);
    });
    spec.lineMeasures.forEach((m, i) => {
      if (seen.has(m) && !dupReported.has(m)) {
        dupReported.add(m);
        this.issues.push(
          issue(
            "combo-duplicate-measure",
            `Field "${m}" cannot appear in both barMeasures and lineMeasures.`,
            { path: ["lineMeasures", i], fieldId: m },
          ),
        );
      }
      seen.add(m);
    });
    if (spec.barMeasures.length + spec.lineMeasures.length > LIMITS.seriesPerPlot) {
      this.issues.push(
        issue(
          "too-many-series",
          `A combo chart shows at most ${LIMITS.seriesPerPlot} series across bars and lines.`,
        ),
      );
    }

    const validBars = barMs.filter((m): m is Field => m !== undefined);
    const validLines = lineMs.filter((m): m is Field => m !== undefined);
    if (
      !cat ||
      validBars.length !== spec.barMeasures.length ||
      validLines.length !== spec.lineMeasures.length
    ) {
      return;
    }

    const barUnits = new Set(validBars.map(unitSignature));
    if (barUnits.size > 1) {
      this.issues.push(
        issue("combo-bar-mixed-units", "Bar measures in a combo chart must share one unit.", {
          path: ["barMeasures"],
        }),
      );
    }
    const lineUnits = new Set(validLines.map(unitSignature));
    if (lineUnits.size > 1) {
      this.issues.push(
        issue("combo-line-mixed-units", "Line measures in a combo chart must share one unit.", {
          path: ["lineMeasures"],
        }),
      );
    }

    const singleBarUnit = barUnits.size === 1 ? [...barUnits][0] : undefined;
    const singleLineUnit = lineUnits.size === 1 ? [...lineUnits][0] : undefined;
    if (spec.dualAxis === true) {
      if (!spec.barAxisLabel?.trim() || !spec.lineAxisLabel?.trim()) {
        this.issues.push(
          issue(
            "combo-dual-axis-unlabeled",
            "A dual-axis combo chart requires both barAxisLabel and lineAxisLabel so both scales are explicitly labeled.",
            { path: !spec.barAxisLabel?.trim() ? ["barAxisLabel"] : ["lineAxisLabel"] },
          ),
        );
      }
      if (
        singleBarUnit !== undefined &&
        singleLineUnit !== undefined &&
        singleBarUnit === singleLineUnit
      ) {
        this.issues.push(
          issue(
            "combo-dual-axis-same-unit",
            "Dual axes are refused when bar and line measures share the same unit; omit dualAxis to compare them on one shared scale.",
            { path: ["dualAxis"] },
          ),
        );
      }
    } else if (
      singleBarUnit !== undefined &&
      singleLineUnit !== undefined &&
      singleBarUnit !== singleLineUnit
    ) {
      const mixedPercentScale =
        validBars[0]?.unit === "percent" && validLines[0]?.unit === "percent";
      this.issues.push(
        issue(
          "combo-dual-axis-required",
          mixedPercentScale
            ? "Bar and line measures use different percentage scales and cannot share one axis. Set dualAxis: true with barAxisLabel and lineAxisLabel, or normalize their percentScale upstream."
            : "Bar and line measures use different units. Set dualAxis: true with barAxisLabel and lineAxisLabel, or split into separate charts.",
          { path: ["dualAxis"] },
        ),
      );
    }

    this.nullDimensionWarning(cat);
    this.uniqueKeys([cat]);
    const categories = new Set(this.rows.map((r) => r[cat.id]).filter((v) => v !== null)).size;
    if (categories > LIMITS.visibleBarCategories) {
      this.warnings.push(
        warning(
          "too-many-categories",
          `${categories} categories exceed the ${LIMITS.visibleBarCategories} that fit legibly. The chart shows the first ${LIMITS.visibleBarCategories}; the table has all rows.`,
          { fieldId: cat.id },
        ),
      );
    }
  }

  checkFunnel(spec: Extract<ChartSpec, { type: "funnel" }>) {
    const stage = this.dimension(spec.stage, ["stage"]);
    const value = this.measure(spec.value, ["value"]);
    if (!stage || !value) return;
    if (!isAdditiveInDataset(this.dataset, value)) {
      this.issues.push(
        issue(
          "funnel-not-additive",
          `Field "${value.id}" is not additive, so it cannot be shown as a conversion funnel.`,
          { path: ["value"], fieldId: value.id },
        ),
      );
    }
    if (this.rows.length === 0) return;
    if (this.dataset.completeness.status !== "complete") {
      this.issues.push(
        issue(
          "funnel-incomplete",
          "A funnel requires a complete result; this result is partial or of unknown completeness. Use bars or the table.",
        ),
      );
    }
    this.nullDimensionWarning(stage);
    this.uniqueKeys([stage]);

    let firstVal: number | null = null;
    let validStages = 0;
    for (const r of this.rows) {
      const v = r[value.id];
      if (v === null || v === undefined) {
        this.issues.push(
          issue(
            "funnel-null-value",
            "A funnel cannot include missing stage values; filter upstream or use the table.",
            { path: ["value"], fieldId: value.id },
          ),
        );
        return;
      }
      const n = toPlotNumber(value, v);
      if (n === null || n < 0) {
        this.issues.push(
          issue("funnel-negative", "A funnel cannot show negative values.", {
            path: ["value"],
            fieldId: value.id,
          }),
        );
        return;
      }
      if (r[stage.id] !== null) {
        if (validStages === 0) firstVal = n;
        validStages++;
      }
    }
    if (validStages < 2) {
      this.issues.push(
        issue(
          "funnel-too-few-stages",
          "A funnel requires at least 2 stages; use a KPI or table for a single value.",
        ),
      );
    }
    if (validStages > LIMITS.funnelStages) {
      this.issues.push(
        issue(
          "funnel-too-many-stages",
          `A funnel shows at most ${LIMITS.funnelStages} stages; this result has ${validStages}. Use bars.`,
        ),
      );
    }
    if (firstVal !== null && firstVal <= 0) {
      this.issues.push(
        issue(
          "funnel-zero-start",
          "The first funnel stage must be greater than zero so conversion rates are defined.",
          { path: ["value"], fieldId: value.id },
        ),
      );
    }
  }

  checkWaterfall(spec: Extract<ChartSpec, { type: "waterfall" }>) {
    const cat = this.dimension(spec.category, ["category"]);
    const value = this.measure(spec.value, ["value"]);
    let roleField: Field | undefined;
    if (spec.roleField !== undefined) {
      const rf = this.field(spec.roleField, ["roleField"]);
      if (rf) {
        if (!canBeDimension(rf) || rf.type !== "string") {
          this.issues.push(
            issue(
              "waterfall-invalid-role-field",
              `Field "${rf.id}" must be a string dimension to classify waterfall steps.`,
              { path: ["roleField"], fieldId: rf.id },
            ),
          );
        } else {
          roleField = rf;
        }
      }
    }
    if (!cat || !value) return;
    if (!isAdditiveInDataset(this.dataset, value)) {
      this.issues.push(
        issue(
          "waterfall-not-additive",
          `Field "${value.id}" is not additive, so it cannot form a running waterfall bridge.`,
          { path: ["value"], fieldId: value.id },
        ),
      );
    }
    if (this.rows.length === 0) return;

    this.nullDimensionWarning(cat);
    this.uniqueKeys([cat]);

    if (this.rows.length > LIMITS.waterfallSteps) {
      this.issues.push(
        issue(
          "waterfall-too-many-steps",
          `A waterfall shows at most ${LIMITS.waterfallSteps} steps; this result has ${this.rows.length}. Use the table.`,
        ),
      );
    }

    for (const r of this.rows) {
      const v = r[value.id];
      if (v === null || v === undefined) {
        this.issues.push(
          issue(
            "waterfall-null-value",
            "A waterfall cannot include missing step values; filter upstream or use the table.",
            { path: ["value"], fieldId: value.id },
          ),
        );
        return;
      }
    }

    if (spec.roleField !== undefined) {
      if (!roleField) return;
      let running = 0;
      for (let i = 0; i < this.rows.length; i++) {
        const r = this.rows[i]!;
        const rawRole = r[roleField.id];
        if (typeof rawRole !== "string" || !WATERFALL_ROLES.has(rawRole)) {
          this.issues.push(
            issue(
              "waterfall-invalid-step-role",
              `Every row in "${roleField.id}" must be one of "start", "delta", "subtotal", or "total".`,
              { path: ["roleField"], fieldId: roleField.id },
            ),
          );
          return;
        }
        if (rawRole === "start" && i > 0) {
          this.issues.push(
            issue(
              "waterfall-start-not-first",
              'A "start" step is only allowed as the first row of a waterfall.',
              { path: ["roleField"], fieldId: roleField.id },
            ),
          );
          return;
        }
        if (r[cat.id] === null) continue;
        const n = toPlotNumber(value, r[value.id]) ?? 0;
        if (rawRole === "start") {
          running = n;
        } else if (rawRole === "delta") {
          running += n;
        } else {
          const tol = Math.max(1e-6, Math.abs(running) * 1e-6);
          if (Math.abs(n - running) > tol) {
            this.issues.push(
              issue(
                "waterfall-total-mismatch",
                `A ${rawRole} step does not match the running sum of preceding steps. Check upstream aggregation or step roles.`,
                { path: ["value"], fieldId: value.id },
              ),
            );
            return;
          }
        }
      }
    } else {
      const detectedRole = findWaterfallRoleField(this.dataset, { excludeFieldId: cat.id });
      if (detectedRole) {
        this.issues.push(
          issue(
            "waterfall-role-required",
            `This dataset includes a step-role field ("${detectedRole.id}"); specify \`roleField\` so opening, subtotal, and total rows are never double-counted.`,
            { path: ["roleField"], fieldId: detectedRole.id },
          ),
        );
      } else if (cat.type === "string") {
        const hasTotal = this.rows.some(
          (r) =>
            typeof r[cat.id] === "string" &&
            WATERFALL_TOTAL_LABEL.test((r[cat.id] as string).trim()),
        );
        if (hasTotal) {
          this.issues.push(
            issue(
              "waterfall-unmarked-total",
              `A row in "${cat.id}" looks like an opening, subtotal, or total step. Provide \`roleField\` to separate totals from deltas so they are never double-counted.`,
              { path: ["roleField"], fieldId: cat.id },
            ),
          );
        }
      }
    }
  }

  checkHeatmap(spec: Extract<ChartSpec, { type: "heatmap" }>) {
    const x = this.dimension(spec.x, ["x"]);
    const y = this.dimension(spec.y, ["y"]);
    const value = this.measure(spec.value, ["value"]);
    if (spec.x === spec.y) {
      this.issues.push(
        issue("heatmap-same-axes", "A heatmap requires two distinct dimensions for x and y.", {
          path: ["y"],
          fieldId: spec.y,
        }),
      );
    }
    if (!x || !y || !value || spec.x === spec.y) return;
    if (this.rows.length === 0) return;

    this.nullDimensionWarning(x);
    this.nullDimensionWarning(y);
    this.uniqueKeys([x, y]);

    const xCount = new Set(this.rows.map((r) => r[x.id]).filter((v) => v !== null)).size;
    const yCount = new Set(this.rows.map((r) => r[y.id]).filter((v) => v !== null)).size;
    if (
      xCount > LIMITS.heatmapMaxBins ||
      yCount > LIMITS.heatmapMaxBins ||
      xCount * yCount > LIMITS.heatmapMaxCells
    ) {
      this.issues.push(
        issue(
          "heatmap-too-many-cells",
          `A heatmap supports at most ${LIMITS.heatmapMaxBins}×${LIMITS.heatmapMaxBins} bins and ${LIMITS.heatmapMaxCells} cells; this grid is ${xCount}×${yCount} (${xCount * yCount} cells). Narrow the dimensions or use the table.`,
        ),
      );
    }
  }
}

const WATERFALL_TOTAL_LABEL =
  /^(?:grand\s+)?(?:sub[-\s]?)?totals?$|^all$|\b(?:opening|starting|closing|ending|sub[-\s]?totals?|totals?|gross\s+profit|operating\s+profit|net\s+profit|net\s+income|ebitda)\b/i;
