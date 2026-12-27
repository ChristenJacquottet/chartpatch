import * as z from "zod/mini";
import type { FormatOptions } from "../formatting/format.js";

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
