import type { Issue, Result } from "../errors.js";
import { issue, warning } from "../errors.js";
import {
  canBeDimension,
  canBeMeasure,
  decimalIsPlottable,
  fieldMap,
  isAdditive,
  isNumeric,
  isTemporal,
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
          `${n} row(s) with no ${f.label} value are not plotted; they remain in the table.`,
          { fieldId: f.id },
        ),
      );
    }
  }

  uniqueKeys(keyFields: Field[], label: string) {
    const seen = new Set<string>();
    for (const row of this.rows) {
      if (keyFields.some((f) => row[f.id] === null)) continue;
      const key = JSON.stringify(keyFields.map((f) => row[f.id]));
      if (seen.has(key)) {
        this.issues.push(
          issue(
            "duplicate-keys",
            `More than one row has the same ${label}. Chartpatch does not sum them silently; aggregate upstream or use the table.`,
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
          `"${series.label}" has ${values.size} values; a plot shows at most ${LIMITS.seriesPerPlot} series. Choose a narrower mapping.`,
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
    this.uniqueKeys(s ? [cat, s] : [cat], s ? `${cat.label} and ${s.label}` : cat.label);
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
    const units = new Set(ms.map((m) => `${m.unit ?? "number"}:${m.currency ?? ""}`));
    if (units.size > 1) {
      this.issues.push(issue("stack-mixed-units", "Stacked measures must share one unit."));
    }
    if (ms.some((m) => !isAdditive(m))) {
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
    this.uniqueKeys(s ? [x, s] : [x], s ? `${x.label} and ${s.label}` : x.label);
    const points = this.rows.reduce((n, r) => n + ms.filter((m) => r[m.id] !== null).length, 0);
    if (points > LIMITS.plottedPoints) {
      this.issues.push(
        issue(
          "too-many-points",
          `${points} points exceed the ${LIMITS.plottedPoints}-point limit. Ask for a smaller result.`,
        ),
      );
    }
    if (spec.type === "area" && (ms.length > 1 || s) && ms.some((m) => !isAdditive(m))) {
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
    if (!isAdditive(value)) {
      this.issues.push(
        issue(
          "donut-not-additive",
          `"${value.label}" is not additive, so it cannot be shown as parts of a whole.`,
        ),
      );
    }
    this.uniqueKeys([cat], cat.label);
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
    if (!x || !y) return;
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
        issue(
          "kpi-trend-not-temporal",
          `A KPI trend needs a date field; "${x.label}" is ${x.type}.`,
          {
            path: ["trend", "x"],
          },
        ),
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
    this.uniqueKeys([x], x.label);
  }
}
