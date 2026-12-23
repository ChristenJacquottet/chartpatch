import * as z from "zod/mini";
import { LIMITS, UNSAFE_KEYS } from "../limits.js";

/** Stable identifier: no whitespace, no prototype-polluting names. */
export const IdSchema = z.string().check(
  z.minLength(1),
  z.maxLength(LIMITS.idMaxLength),
  z.regex(/^[^\s]+$/, "Identifiers cannot contain whitespace."),
  z.refine((value) => !UNSAFE_KEYS.has(value), "This identifier is reserved."),
);

export const ScalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export type Scalar = z.infer<typeof ScalarSchema>;

export const FieldTypeSchema = z.enum([
  "string",
  "number",
  "decimal",
  "boolean",
  "date",
  "datetime",
]);
export type FieldType = z.infer<typeof FieldTypeSchema>;

export const SemanticRoleSchema = z.enum(["dimension", "measure", "unknown"]);
export type SemanticRole = z.infer<typeof SemanticRoleSchema>;

export const TimeGrainSchema = z.enum(["day", "week", "month", "quarter", "year"]);
export type TimeGrain = z.infer<typeof TimeGrainSchema>;

export const AggregationSchema = z.enum(["sum", "avg", "count", "min", "max", "none", "unknown"]);

export const FieldSchema = z
  .strictObject({
    id: IdSchema,
    label: z.string().check(z.maxLength(LIMITS.textMaxLength)),
    type: FieldTypeSchema,
    role: SemanticRoleSchema,
    nullable: z.boolean(),
    unit: z.optional(z.enum(["currency", "percent", "count", "duration", "number"])),
    currency: z.optional(
      z.string().check(z.regex(/^[A-Z]{3}$/, "Use an ISO 4217 currency code such as USD.")),
    ),
    percentScale: z.optional(z.enum(["fraction", "whole"])),
    timeZone: z.optional(z.string().check(z.minLength(1), z.maxLength(64))),
    timeGrain: z.optional(TimeGrainSchema),
    aggregation: z.optional(AggregationSchema),
    originalColumnId: z.optional(z.string().check(z.maxLength(LIMITS.idMaxLength))),
  })
  .check(
    z.superRefine((field, ctx) => {
      if (field.currency && field.unit !== "currency") {
        ctx.addIssue({
          code: "custom",
          message: "`currency` is only valid when `unit` is `currency`.",
          path: ["currency"],
        });
      }
      if (field.unit === "currency" && !field.currency) {
        ctx.addIssue({
          code: "custom",
          message: "A currency field needs an explicit ISO currency; it is never guessed.",
          path: ["currency"],
        });
      }
      if (field.percentScale && field.unit !== "percent") {
        ctx.addIssue({
          code: "custom",
          message: "`percentScale` is only valid when `unit` is `percent`.",
          path: ["percentScale"],
        });
      }
      if (field.unit === "percent" && !field.percentScale) {
        ctx.addIssue({
          code: "custom",
          message: "A percent field needs `percentScale` (`fraction` or `whole`).",
          path: ["percentScale"],
        });
      }
      if (field.unit && field.type !== "number" && field.type !== "decimal") {
        ctx.addIssue({
          code: "custom",
          message: "Units apply to numeric fields only.",
          path: ["unit"],
        });
      }
      if (field.timeZone) {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: field.timeZone });
        } catch {
          ctx.addIssue({ code: "custom", message: "Unknown IANA time zone.", path: ["timeZone"] });
        }
      }
    }),
  );
export type Field = z.infer<typeof FieldSchema>;

export const DataWarningSchema = z.strictObject({
  code: z.string().check(z.minLength(1), z.maxLength(100)),
  message: z.string().check(z.maxLength(LIMITS.textMaxLength)),
  fieldId: z.optional(z.string()),
});
export type DataWarning = z.infer<typeof DataWarningSchema>;

const IsoInstantSchema = z.iso.datetime({ offset: true });

const Count = z.int().check(z.nonnegative());
export const CompletenessSchema = z
  .strictObject({
    status: z.enum(["complete", "partial", "unknown"]),
    returnedRows: Count,
    totalRows: z.optional(Count),
    reason: z.optional(z.enum(["limit", "pagination", "sampling", "upstream"])),
  })
  .check(
    z.superRefine((c, ctx) => {
      if (c.totalRows !== undefined && c.totalRows < c.returnedRows) {
        ctx.addIssue({
          code: "custom",
          message: "`totalRows` cannot be smaller than `returnedRows`.",
          path: ["totalRows"],
        });
      }
      if (c.status === "complete" && c.totalRows !== undefined && c.totalRows !== c.returnedRows) {
        ctx.addIssue({
          code: "custom",
          message: "A complete result must return every row.",
          path: ["status"],
        });
      }
    }),
  );

const Text = z.string().check(z.maxLength(LIMITS.textMaxLength));
export const SourceSchema = z.strictObject({
  provider: z.enum(["fixture", "thoughtspot", "custom"]),
  resourceLabel: z.optional(Text),
  resourceRef: z.optional(z.string().check(z.maxLength(LIMITS.idMaxLength))),
  retrievedAt: IsoInstantSchema,
  dataAsOf: z.optional(IsoInstantSchema),
  modelLabel: z.optional(Text),
});

/**
 * Structural schema. Row-level semantics (keys match fields, typed values, nullability)
 * are checked by `validateDataset`, which reports precise issues.
 */
export const ChartDatasetSchema = z.strictObject({
  schemaVersion: z.literal("1"),
  id: IdSchema,
  fields: z.array(FieldSchema).check(z.minLength(1), z.maxLength(LIMITS.fields)),
  rows: z.array(z.record(z.string(), ScalarSchema)).check(z.maxLength(LIMITS.rows)),
  grain: z.enum(["raw", "aggregated", "unknown"]),
  primaryKey: z.optional(z.array(IdSchema)),
  completeness: CompletenessSchema,
  source: SourceSchema,
  warnings: z.array(DataWarningSchema),
});
export type ChartDataset = z.infer<typeof ChartDatasetSchema>;
export type ChartRow = ChartDataset["rows"][number];
