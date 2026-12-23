import {
  AggregationSchema,
  FieldTypeSchema,
  IdSchema,
  LIMITS,
  SemanticRoleSchema,
  TimeGrainSchema,
} from "@chartpatch/core";
import * as z from "zod/mini";
import type { FieldMap } from "../../types.js";
import { ThoughtSpotError } from "../errors.js";

/** Runtime check for the trusted field map. Strict: a typo in server config fails loudly. */
export const FieldMapColumnSchema = z.strictObject({
  column: z.string().check(z.maxLength(LIMITS.textMaxLength)),
  id: IdSchema,
  label: z.optional(z.string().check(z.maxLength(LIMITS.textMaxLength))),
  type: FieldTypeSchema,
  role: SemanticRoleSchema,
  nullable: z.optional(z.boolean()),
  unit: z.optional(z.enum(["currency", "percent", "count", "duration", "number"])),
  currency: z.optional(z.string().check(z.regex(/^[A-Z]{3}$/))),
  percentScale: z.optional(z.enum(["fraction", "whole"])),
  timeGrain: z.optional(TimeGrainSchema),
  timeZone: z.optional(z.string().check(z.minLength(1), z.maxLength(64))),
  aggregation: z.optional(AggregationSchema),
});

export const FieldMapSchema = z.strictObject({
  columns: z.array(FieldMapColumnSchema).check(z.maxLength(LIMITS.fields)),
  grain: z.optional(z.enum(["raw", "aggregated", "unknown"])),
  label: z.optional(z.string().check(z.maxLength(LIMITS.textMaxLength))),
});

// Compile-time guard: the schema and the shared interface must agree.
type _FieldMapMatches = [z.infer<typeof FieldMapSchema>] extends [FieldMap]
  ? [FieldMap] extends [z.infer<typeof FieldMapSchema>]
    ? true
    : never
  : never;
const _fieldMapCheck: _FieldMapMatches = true;
void _fieldMapCheck;

export function parseFieldMap(input: FieldMap | undefined): FieldMap | undefined {
  if (input === undefined) return undefined;
  const result = FieldMapSchema.safeParse(input);
  const ids = new Set<string>();
  const duplicate =
    result.success && result.data.columns.some((c) => ids.size === ids.add(c.id).size);
  if (!result.success || duplicate) {
    throw new ThoughtSpotError(
      "CONFIG_MISSING",
      { endpoint: "system", reason: "field-map-invalid" },
      { message: "The configured field map for this resource is not valid." },
    );
  }
  return result.data;
}
