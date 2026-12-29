import * as z from "zod/mini";
import type { FormatOptions } from "../formatting/format.js";
import { ChartDatasetSchema, DataWarningSchema, type Scalar, ScalarSchema } from "./dataset.js";
import { WaterfallSpecSchema } from "./spec.js";

export const INSIGHT_KINDS = [
  "leader",
  "trailer",
  "share",
  "trend",
  "concentration",
  "outlier",
  "nulls",
  "completeness",
  "conversion",
  "variance",
] as const;
export const InsightKindSchema = z.enum(INSIGHT_KINDS);
export type InsightKind = z.infer<typeof InsightKindSchema>;

export const INSIGHT_SEVERITIES = ["info", "positive", "negative", "caution"] as const;
export const InsightSeveritySchema = z.enum(INSIGHT_SEVERITIES);
export type InsightSeverity = z.infer<typeof InsightSeveritySchema>;

/**
 * Strictly row-free structural tags safe to send to an LLM.
 * NEVER contains cell text, category labels, or numeric figures from rows.
 */
export const MODEL_INSIGHT_DESCRIPTORS = [
  "has-leader",
  "has-trailer",
  "has-complete-share",
  "trend-up",
  "trend-down",
  "trend-flat",
  "concentrated-top-share",
  "has-outlier",
  "has-nulls",
  "partial-completeness",
  "unknown-completeness",
  "empty-dataset",
  "has-negative-values",
  "has-conversion-dropoff",
  "has-net-positive-variance",
  "has-net-negative-variance",
] as const;
export const ModelInsightDescriptorSchema = z.enum(MODEL_INSIGHT_DESCRIPTORS);
export type ModelInsightDescriptor = z.infer<typeof ModelInsightDescriptorSchema>;

/**
 * Browser-only deterministic callout derived from validated rows.
 * NEVER send UiInsight objects or their strings to an LLM.
 */
export const UiInsightSchema = z.strictObject({
  id: z.string(),
  kind: InsightKindSchema,
  severity: InsightSeveritySchema,
  /** Short pill label, e.g. "Leader", "Trend", "Share", "Outlier", "Missing values". */
  label: z.string(),
  /** Exact locale-formatted headline value, e.g. "$125,000", "+18.4%", "41.2%". */
  value: z.string(),
  /** Concise human takeaway sentence for the browser UI. */
  detail: z.string(),
  /** Optional field id referenced by this insight. */
  fieldId: z.optional(z.string()),
});
export type UiInsight = z.infer<typeof UiInsightSchema>;

export const ChartInsightsSchema = z.strictObject({
  schemaVersion: z.literal("1"),
  datasetId: z.string(),
  specId: z.string(),
  /** Browser-only deterministic callouts (may contain formatted values; NEVER send to an LLM). */
  uiInsights: z.array(UiInsightSchema),
  /** Strictly row-free structural tags safe for LLM prompts and tool outputs. */
  modelDescriptors: z.array(ModelInsightDescriptorSchema),
});
export type ChartInsights = z.infer<typeof ChartInsightsSchema>;

export interface SummarizeInsightsOptions extends FormatOptions {
  /** Maximum number of UI insights to return (default 5). */
  maxInsights?: number;
  /** Concentration threshold as a fraction of total (default 0.5). */
  concentrationThreshold?: number;
  /** Outlier z-score threshold (default 2.0, requires >= 4 points). */
  outlierZThreshold?: number;
}

// ---------------------------------------------------------------------------
// Deterministic Multi-Dimensional Change-Driver Engine (`explainChange`)
// ---------------------------------------------------------------------------

export const EXPLAIN_CHANGE_MODES = ["additive", "ratio"] as const;
export const ExplainChangeModeSchema = z.enum(EXPLAIN_CHANGE_MODES);
export type ExplainChangeMode = z.infer<typeof ExplainChangeModeSchema>;

export const EXPLAIN_CHANGE_DIRECTIONS = ["up", "down", "flat"] as const;
export const ExplainChangeDirectionSchema = z.enum(EXPLAIN_CHANGE_DIRECTIONS);
export type ExplainChangeDirection = z.infer<typeof ExplainChangeDirectionSchema>;

export const CONCENTRATION_CLASSES = ["single-driver", "few-drivers", "broad-based"] as const;
export const ConcentrationClassSchema = z.enum(CONCENTRATION_CLASSES);
export type ConcentrationClass = z.infer<typeof ConcentrationClassSchema>;

export const DOMINANT_EFFECTS = ["mix", "rate", "balanced"] as const;
export const DominantEffectSchema = z.enum(DOMINANT_EFFECTS);
export type DominantEffect = z.infer<typeof DominantEffectSchema>;

export interface ExplainChangeOptions {
  /** Target measure field ID (e.g. "revenue" or "conversions"). */
  measure: string;
  /**
   * Optional denominator field ID for ratio / rate decomposition (e.g. "visits" or "orders").
   * Activates exact Mix vs. Rate (PVM) decomposition preventing Simpson's Paradox.
   */
  denominator?: string;
  /** Comparison period/cohort field ID (e.g. "month" or "quarter"). */
  compareField: string;
  /** Baseline bucket value (e.g. "2026-09"). */
  baseline: Scalar;
  /** Current bucket value (e.g. "2026-10"). */
  current: Scalar;
  /** Candidate breakdown dimension field IDs (defaults to all other dimension fields in dataset). */
  dimensions?: readonly string[];
  /** Maximum top drivers returned per dimension (default 5, integer in [0, LIMITS.rows]). */
  maxDrivers?: number;
  /**
   * When `true`, forces `modelFacts.primaryDimensionId` to use a deterministic opaque identifier
   * (`"dim_<index>"`) even if `approvedModelFieldIds` is provided.
   * Note: `modelFacts.primaryDimensionId` is already opaque by default unless explicitly allowlisted
   * via `approvedModelFieldIds`.
   */
  opaqueModelFieldIds?: boolean;
  /**
   * Explicit opt-in allowlist of field IDs permitted verbatim in `modelFacts.primaryDimensionId`.
   * Any dimension ID not listed here is replaced with an opaque identifier (`"dim_<index>"`) by default.
   */
  approvedModelFieldIds?: readonly string[];
  /** Formatting locale/options for human-readable browser summaries. */
  format?: FormatOptions;
}

/**
 * Browser-only per-segment change driver.
 * Contains exact segment labels and figures — NEVER send to an LLM in `strict-zero-row` mode.
 */
export const ChangeDriverSchema = z.strictObject({
  /** Canonical deterministic segment key. */
  key: z.string(),
  /** Original raw scalar value for this dimension segment. */
  rawValue: ScalarSchema,
  /** Locale-formatted display label for this dimension segment. */
  label: z.string(),
  /** Baseline value (sum in additive mode; segment rate in ratio mode, or null if denominator was 0). */
  baselineValue: z.nullable(z.number()),
  /** Current value (sum in additive mode; segment rate in ratio mode, or null if denominator was 0). */
  currentValue: z.nullable(z.number()),
  /**
   * Additive contribution of this segment to `netDelta`.
   * In additive mode, row totals, bucket deltas, and `otherDelta` are accumulated in exact base-10
   * decimal arithmetic before converting each value to its nearest IEEE-754 double (so exact decimal
   * sums match `netDelta` identically, and float64 sums reconcile within IEEE-754 rounding error).
   */
  delta: z.number(),
  /** Relative percent change of this segment's own value, or null when baseline is 0 or missing. */
  deltaPct: z.nullable(z.number()),
  /** Signed share of total net movement (`netDelta !== 0 ? delta / netDelta : null`). */
  contributionPct: z.nullable(z.number()),
  /** Segment share of baseline total (or baseline denominator weight in ratio mode). */
  baselineShare: z.nullable(z.number()),
  /** Segment share of current total (or current denominator weight in ratio mode). */
  currentShare: z.nullable(z.number()),
  /** Segment's own rate change (`r1 - r0`) in ratio mode, or null if either period had 0 denominator. */
  rateDelta: z.optional(z.nullable(z.number())),
  /** Exact PVM mix contribution `(w1 - w0) * (r0 - R0)` in ratio mode. */
  mixContribution: z.optional(z.number()),
  /** Exact PVM rate contribution `w1 * (r1 - r0)` in ratio mode. */
  rateContribution: z.optional(z.number()),
  /** Exact total rate contribution (`mixContribution + rateContribution`) in ratio mode. */
  totalContribution: z.optional(z.number()),
  /** Aggregated baseline numerator in ratio mode. */
  baselineNumerator: z.optional(z.number()),
  /** Aggregated current numerator in ratio mode. */
  currentNumerator: z.optional(z.number()),
  /** Aggregated baseline denominator in ratio mode. */
  baselineDenominator: z.optional(z.number()),
  /** Aggregated current denominator in ratio mode. */
  currentDenominator: z.optional(z.number()),
  /** Formatted baseline value for browser UI. */
  formattedBaseline: z.string(),
  /** Formatted current value for browser UI. */
  formattedCurrent: z.string(),
  /** Formatted signed delta/contribution for browser UI. */
  formattedDelta: z.string(),
  /** Formatted contribution share for browser UI, or null if netDelta is 0. */
  formattedContributionPct: z.nullable(z.string()),
});
export type ChangeDriver = z.infer<typeof ChangeDriverSchema>;

/**
 * Per-dimension change attribution breakdown ranked by `explanatoryPower + surprise`.
 * Browser-only — NEVER send to an LLM in `strict-zero-row` mode.
 */
export const DimensionBreakdownSchema = z.strictObject({
  dimensionId: z.string(),
  dimensionLabel: z.string(),
  baselineTotal: z.nullable(z.number()),
  currentTotal: z.nullable(z.number()),
  netDelta: z.nullable(z.number()),
  netDeltaPct: z.nullable(z.number()),
  /** Cumulative share `[0..1]` of `netDelta` explained by same-sign top drivers (Adtributor). */
  explanatoryPower: z.number(),
  /** Bounded symmetric base-2 Jensen-Shannon divergence `[0..1]` of baseline vs current share distributions. */
  surprise: z.number(),
  /** Combined dimension ranking score (`explanatoryPower + surprise`). */
  rankScore: z.number(),
  /** Total distinct segments evaluated in this dimension (including the explicit Unattributed bucket when null dimension values are present). */
  totalSegmentCount: z.int().check(z.nonnegative()),
  /** Count of compared-period rows skipped due to null/non-finite compare/measure/denominator values. */
  nullRowsSkipped: z.int().check(z.nonnegative()),
  /** Top drivers sorted by `|delta|` descending (capped at `maxDrivers`). */
  drivers: z.array(ChangeDriverSchema),
  /** Count of remaining segments rolled into the residual `otherDelta` bucket. */
  otherCount: z.int().check(z.nonnegative()),
  /** Residual delta of omitted segments (accumulated in exact decimal in additive mode so `sum_decimal(drivers.delta) + otherDelta === netDelta`). */
  otherDelta: z.number(),
  /** Exact total mix effect across all segments in ratio mode. */
  mixEffectTotal: z.optional(z.number()),
  /** Exact total rate effect across all segments in ratio mode. */
  rateEffectTotal: z.optional(z.number()),
  /** Dominant driver effect in ratio mode (`"mix" | "rate" | "balanced"`). */
  dominantEffect: z.optional(DominantEffectSchema),
  /** Residual mix contribution of segments beyond `maxDrivers` in ratio mode. */
  otherMixContribution: z.optional(z.number()),
  /** Residual rate contribution of segments beyond `maxDrivers` in ratio mode. */
  otherRateContribution: z.optional(z.number()),
});
export type DimensionBreakdown = z.infer<typeof DimensionBreakdownSchema>;

/** Browser-only formatted summary block for `explainChange`. NEVER send to an LLM in strict-zero-row. */
export const ExplainChangeUiSummarySchema = z.strictObject({
  headline: z.string(),
  detail: z.string(),
  formattedBaselineTotal: z.string(),
  formattedCurrentTotal: z.string(),
  formattedNetDelta: z.string(),
  formattedNetDeltaPct: z.nullable(z.string()),
  formattedMixEffect: z.optional(z.string()),
  formattedRateEffect: z.optional(z.string()),
  topDriverSummaries: z.array(z.string()),
  cautions: z.array(z.string()),
});
export type ExplainChangeUiSummary = z.infer<typeof ExplainChangeUiSummarySchema>;

/** Validated ready-to-render waterfall bridge for the primary breakdown dimension. */
export const ExplainChangeWaterfallSchema = z.strictObject({
  dataset: ChartDatasetSchema,
  spec: WaterfallSpecSchema,
});
export type ExplainChangeWaterfall = z.infer<typeof ExplainChangeWaterfallSchema>;

/**
 * Strictly zero-row-safe structural summary for `explainChange`.
 * Contains ZERO entity labels and ZERO raw cell numbers.
 * `primaryDimensionId` defaults to a deterministic opaque identifier (`"dim_<index>"`) and only
 * emits a raw dataset field ID when explicitly opt-in allowlisted via `approvedModelFieldIds`.
 */
export const ExplainChangeModelFactsSchema = z.strictObject({
  mode: ExplainChangeModeSchema,
  direction: ExplainChangeDirectionSchema,
  primaryDimensionId: z.nullable(z.string()),
  concentrationClass: ConcentrationClassSchema,
  dominantEffect: z.optional(DominantEffectSchema),
  driverCount: z.int().check(z.nonnegative()),
  isPartialData: z.boolean(),
  hasNullRows: z.boolean(),
});
export type ExplainChangeModelFacts = z.infer<typeof ExplainChangeModelFactsSchema>;

export const ExplainChangeResultSchema = z.strictObject({
  schemaVersion: z.literal("1"),
  datasetId: z.string(),
  mode: ExplainChangeModeSchema,
  measureId: z.string(),
  denominatorId: z.optional(z.string()),
  compareFieldId: z.string(),
  baseline: ScalarSchema,
  current: ScalarSchema,
  baselineLabel: z.string(),
  currentLabel: z.string(),
  baselineTotal: z.nullable(z.number()),
  currentTotal: z.nullable(z.number()),
  netDelta: z.nullable(z.number()),
  netDeltaPct: z.nullable(z.number()),
  nullRowsSkipped: z.int().check(z.nonnegative()),
  baselineRowCount: z.int().check(z.nonnegative()),
  currentRowCount: z.int().check(z.nonnegative()),
  mixEffectTotal: z.optional(z.number()),
  rateEffectTotal: z.optional(z.number()),
  dominantEffect: z.optional(DominantEffectSchema),
  dimensions: z.array(DimensionBreakdownSchema),
  primaryDimension: z.nullable(DimensionBreakdownSchema),
  waterfall: z.nullable(ExplainChangeWaterfallSchema),
  uiSummary: ExplainChangeUiSummarySchema,
  modelFacts: ExplainChangeModelFactsSchema,
  warnings: z.array(DataWarningSchema),
});
export type ExplainChangeResult = z.infer<typeof ExplainChangeResultSchema>;

// ---------------------------------------------------------------------------
// Rolling-Window / MAD Anomaly Detection (`detectAnomalies`)
// ---------------------------------------------------------------------------

export const ANOMALY_DIRECTIONS = ["spike", "drop"] as const;
export const AnomalyDirectionSchema = z.enum(ANOMALY_DIRECTIONS);
export type AnomalyDirection = z.infer<typeof AnomalyDirectionSchema>;

export const ANOMALY_METHODS = ["rolling-mad", "rolling-stddev", "period-delta"] as const;
export const AnomalyMethodSchema = z.enum(ANOMALY_METHODS);
export type AnomalyMethod = z.infer<typeof AnomalyMethodSchema>;

export interface DetectAnomaliesOptions {
  /** Target numeric measure field ID. */
  measure: string;
  /** Optional time or ordering dimension field ID (temporal fields sort chronologically). */
  timeField?: string;
  /** Optional grouping/series dimension field ID to evaluate each series independently. */
  seriesField?: string;
  /** Rolling window span around each observation (default 7, minimum 3). */
  windowSize?: number;
  /** Robust modified z-score threshold (default 3.5). */
  threshold?: number;
  /** Optional seasonal period length in buckets (e.g. 7 for weekly, 12 for monthly). */
  seasonLength?: number;
  /** Also evaluate period-over-period delta anomalies without bridging across null gaps (default false). */
  detectPeriodDelta?: boolean;
  /** Optional threshold for period-over-period delta anomalies (defaults to `threshold`). */
  deltaThreshold?: number;
  /** Formatting locale/options for human-readable labels. */
  format?: FormatOptions;
}

/** Browser-only detected anomaly entry referencing exact original `rowIndex`. */
export const AnomalyPointSchema = z.strictObject({
  /** Exact 0-based row index in `dataset.rows`. */
  rowIndex: z.int().check(z.nonnegative()),
  /** Locale-formatted bucket/time label (browser-only). */
  label: z.string(),
  /** Optional formatted series label when `seriesField` is provided. */
  seriesLabel: z.optional(z.string()),
  /** Observed numeric value. */
  value: z.number(),
  /** Expected local baseline (rolling median, seasonally adjusted baseline, or prior + median delta). */
  expected: z.number(),
  /** Signed residual (`value - expected`). */
  deviation: z.number(),
  /** Finite absolute robust deviation score (`|deviation| / scale`). */
  score: z.number(),
  /** Direction of the anomaly relative to expected baseline. */
  direction: AnomalyDirectionSchema,
  /** Detection method that triggered this anomaly. */
  method: AnomalyMethodSchema,
  /** Locale-formatted observed value for browser UI. */
  formattedValue: z.string(),
  /** Locale-formatted expected baseline for browser UI. */
  formattedExpected: z.string(),
});
export type AnomalyPoint = z.infer<typeof AnomalyPointSchema>;

/**
 * Strictly zero-row-safe summary for `detectAnomalies`.
 * Contains ZERO row values, timestamps, or entity labels.
 */
export const DetectAnomaliesModelSummarySchema = z.strictObject({
  anomalyCount: z.int().check(z.nonnegative()),
  directions: z.array(AnomalyDirectionSchema),
  hasNullGaps: z.boolean(),
  isPartialData: z.boolean(),
});
export type DetectAnomaliesModelSummary = z.infer<typeof DetectAnomaliesModelSummarySchema>;

export const DetectAnomaliesResultSchema = z.strictObject({
  schemaVersion: z.literal("1"),
  datasetId: z.string(),
  measureId: z.string(),
  timeFieldId: z.optional(z.string()),
  seriesFieldId: z.optional(z.string()),
  windowSize: z.int().check(z.positive()),
  threshold: z.number(),
  evaluatedPoints: z.int().check(z.nonnegative()),
  nullGapCount: z.int().check(z.nonnegative()),
  anomalies: z.array(AnomalyPointSchema),
  modelSummary: DetectAnomaliesModelSummarySchema,
  warnings: z.array(DataWarningSchema),
});
export type DetectAnomaliesResult = z.infer<typeof DetectAnomaliesResultSchema>;
