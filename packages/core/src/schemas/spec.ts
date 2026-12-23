import * as z from "zod/mini";
import { LIMITS } from "../limits.js";
import { IdSchema } from "./dataset.js";

/**
 * Display text inside a ChartSpec. Specs carry no HTML, URLs, or script-like content
 * (SPEC.md §8, §17.1). Rendering still escapes text; this check rejects intent.
 */
const safeTextChecks = [
  z.maxLength(LIMITS.textMaxLength),
  z.refine<string>((v) => !/<\s*[a-z!/?]/i.test(v), "Markup is not allowed in chart text."),
  z.refine<string>(
    (v) => !/(?:[a-z][a-z0-9+.-]*:\/\/|javascript:|data:|vbscript:)/i.test(v),
    "URLs are not allowed in chart text.",
  ),
] as const;
export const SafeTextSchema = z.string().check(...safeTextChecks);
/** Non-empty safe text (titles). */
export const SafeTitleSchema = z.string().check(z.minLength(1), ...safeTextChecks);

export const VARIANTS = ["default", "gradient", "dotted", "hatched", "dashed", "glow"] as const;
export const VariantSchema = z.enum(VARIANTS);
export type Variant = z.infer<typeof VariantSchema>;

export const PALETTES = ["default", "categorical", "sequential", "diverging"] as const;
export const PaletteSchema = z.enum(PALETTES);
export type Palette = z.infer<typeof PaletteSchema>;

export const CHART_TYPES = ["bar", "line", "area", "donut", "scatter", "kpi", "table"] as const;
export type ChartType = (typeof CHART_TYPES)[number];

/** Variants each chart type supports (§8, §10.5). Unsupported variants are validation errors. */
export const SUPPORTED_VARIANTS: Record<ChartType, readonly Variant[]> = {
  bar: ["default", "gradient", "dotted", "hatched", "glow"],
  line: ["default", "dashed", "glow"],
  area: ["default", "gradient", "dotted", "hatched", "dashed", "glow"],
  donut: ["default", "gradient"],
  scatter: ["default", "glow"],
  kpi: ["default", "gradient"],
  table: ["default"],
};

export const COLOR_TOKENS = [
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "chart-6",
  "chart-7",
  "chart-8",
  "chart-9",
  "chart-10",
  "chart-11",
  "chart-12",
] as const;
export const ColorTokenSchema = z.enum(COLOR_TOKENS);
export type ColorToken = z.infer<typeof ColorTokenSchema>;

export const SortSchema = z.strictObject({
  by: z.enum(["category", "value"]),
  direction: z.enum(["asc", "desc"]),
});
export type SortSpec = z.infer<typeof SortSchema>;

export const LegendSchema = z.enum(["auto", "show", "hide"]);

export const PresentationSchema = z.strictObject({
  palette: z.optional(PaletteSchema),
  variant: z.optional(VariantSchema),
  legend: z.optional(LegendSchema),
  height: z.optional(z.int().check(z.gte(LIMITS.specHeightMin), z.lte(LIMITS.specHeightMax))),
  showGrid: z.optional(z.boolean()),
  showLabels: z.optional(z.boolean()),
  sort: z.optional(SortSchema),
  series: z.optional(
    z
      .record(
        z.string().check(z.minLength(1), z.maxLength(LIMITS.idMaxLength)),
        z.strictObject({ label: z.optional(SafeTextSchema), color: z.optional(ColorTokenSchema) }),
      )
      .check(
        z.refine(
          (r) => Object.keys(r).length <= LIMITS.seriesPerPlot * 2,
          "Too many series entries.",
        ),
      ),
  ),
});
export type Presentation = z.infer<typeof PresentationSchema>;

const base = {
  schemaVersion: z.literal("1"),
  id: IdSchema,
  datasetId: IdSchema,
  title: SafeTitleSchema,
  description: z.optional(SafeTextSchema),
  presentation: z.optional(PresentationSchema),
};

const measures = z.array(IdSchema).check(z.minLength(1), z.maxLength(LIMITS.seriesPerPlot));

export const BarSpecSchema = z.strictObject({
  ...base,
  type: z.literal("bar"),
  category: IdSchema,
  measures,
  series: z.optional(IdSchema),
  orientation: z.enum(["vertical", "horizontal"]),
  stacking: z.enum(["none", "normal"]),
});

const temporal = {
  ...base,
  x: IdSchema,
  measures,
  series: z.optional(IdSchema),
  connectNulls: z.optional(z.literal(false)),
};
export const LineSpecSchema = z.strictObject({ ...temporal, type: z.literal("line") });
export const AreaSpecSchema = z.strictObject({ ...temporal, type: z.literal("area") });

export const DonutSpecSchema = z.strictObject({
  ...base,
  type: z.literal("donut"),
  category: IdSchema,
  value: IdSchema,
});

export const ScatterSpecSchema = z.strictObject({
  ...base,
  type: z.literal("scatter"),
  x: IdSchema,
  y: IdSchema,
  color: z.optional(IdSchema),
  label: z.optional(IdSchema),
});

export const KpiSpecSchema = z.strictObject({
  ...base,
  type: z.literal("kpi"),
  value: IdSchema,
  trend: z.optional(z.strictObject({ x: IdSchema, value: IdSchema })),
});

export const TableSpecSchema = z.strictObject({
  ...base,
  type: z.literal("table"),
  columns: z.array(IdSchema).check(z.minLength(1), z.maxLength(LIMITS.fields)),
});

export const ChartSpecSchema = z.discriminatedUnion("type", [
  BarSpecSchema,
  LineSpecSchema,
  AreaSpecSchema,
  DonutSpecSchema,
  ScatterSpecSchema,
  KpiSpecSchema,
  TableSpecSchema,
]);
export type ChartSpec = z.infer<typeof ChartSpecSchema>;
export type BarSpec = z.infer<typeof BarSpecSchema>;
export type LineSpec = z.infer<typeof LineSpecSchema>;
export type AreaSpec = z.infer<typeof AreaSpecSchema>;
export type DonutSpec = z.infer<typeof DonutSpecSchema>;
export type ScatterSpec = z.infer<typeof ScatterSpecSchema>;
export type KpiSpec = z.infer<typeof KpiSpecSchema>;
export type TableSpec = z.infer<typeof TableSpecSchema>;

export const ChartEditSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("setTitle"), value: SafeTitleSchema }),
  z.strictObject({ op: z.literal("setLegend"), value: LegendSchema }),
  z.strictObject({ op: z.literal("setPalette"), value: PaletteSchema }),
  z.strictObject({ op: z.literal("setVariant"), value: VariantSchema }),
  z.strictObject({ op: z.literal("setSort"), value: z.nullable(SortSchema) }),
  z.strictObject({ op: z.literal("replaceSpec"), value: ChartSpecSchema }),
]);
export type ChartEdit = z.infer<typeof ChartEditSchema>;

export interface ChartSuggestion {
  spec: ChartSpec;
  /** Ranking heuristic, not a probability. */
  score: number;
  reasons: string[];
  warnings: string[];
  requiresConfirmation: boolean;
}
