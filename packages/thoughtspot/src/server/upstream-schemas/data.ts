import * as z from "zod/mini";
import type { EndpointCategory } from "../../types.js";
import { ThoughtSpotError } from "../errors.js";

/*
 * Response schemas for `metadata/answer/data` and `metadata/liveboard/data`, COMPACT format.
 *
 * UNVERIFIED AGAINST A TENANT. The prose docs do not document this response JSON
 * (docs/research/thoughtspot-api-notes.md §1). Field names follow SPEC.md §13.4:
 * `contents[]`, `column_names`, `data_rows`, `returned_data_row_count`,
 * `available_data_row_count`, `sampling_ratio`, `record_offset`, `record_size`, and for
 * Liveboards `visualization_id` / `visualization_name`. Secondary evidence (an MIT example)
 * supports only `contents[].data_rows` as an array of row arrays.
 *
 * Objects are loose: unknown extra keys are ignored. The fields Chartpatch relies on are
 * required. To support a new shape, add a separate schema here; never loosen these globally.
 */

/** Custom Calendar date cell `{v: {s, e?}}`, epoch seconds (DOC, rest-apiv2-getstarted). */
export const CalendarDateCellSchema = z.looseObject({
  v: z.looseObject({ s: z.number(), e: z.optional(z.number()) }),
});
export type CalendarDateCell = z.infer<typeof CalendarDateCellSchema>;

export const CellSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  CalendarDateCellSchema,
]);
export type Cell = z.infer<typeof CellSchema>;

const Count = z.int().check(z.nonnegative());

export const DataContentSchema = z.looseObject({
  column_names: z.array(z.string()),
  data_rows: z.array(z.array(CellSchema)),
  returned_data_row_count: z.optional(Count),
  available_data_row_count: z.optional(Count),
  sampling_ratio: z.optional(z.number().check(z.gte(0))),
  record_offset: z.optional(Count),
  record_size: z.optional(z.int()),
});
export type DataContent = z.infer<typeof DataContentSchema>;

export const AnswerDataResponseSchema = z.looseObject({
  contents: z.array(DataContentSchema),
});

export const LiveboardContentSchema = z.looseObject({
  ...DataContentSchema.shape,
  visualization_id: z.string(),
  visualization_name: z.optional(z.string()),
});
export type LiveboardContent = z.infer<typeof LiveboardContentSchema>;

/** A Liveboard response is a collection of visualizations; never flatten it. */
export const LiveboardDataResponseSchema = z.looseObject({
  contents: z.array(LiveboardContentSchema),
});

/** Parse or throw UPSTREAM_SCHEMA_UNSUPPORTED with safe diagnostics (no body, no values). */
export function parseUpstream<T>(
  schema: z.ZodMiniType<T>,
  value: unknown,
  endpoint: EndpointCategory,
  reason = "shape-mismatch",
): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ThoughtSpotError("UPSTREAM_SCHEMA_UNSUPPORTED", { endpoint, reason });
  }
  return result.data;
}

/** Structural checks the schema cannot express: row widths and declared counts. */
export function checkContent(content: DataContent, endpoint: EndpointCategory): void {
  const width = content.column_names.length;
  if (width === 0 || content.data_rows.some((row) => row.length !== width)) {
    throw new ThoughtSpotError("UPSTREAM_SCHEMA_UNSUPPORTED", {
      endpoint,
      reason: "row-width-mismatch",
    });
  }
  if (
    content.returned_data_row_count !== undefined &&
    content.returned_data_row_count !== content.data_rows.length
  ) {
    throw new ThoughtSpotError("UPSTREAM_SCHEMA_UNSUPPORTED", {
      endpoint,
      reason: "row-count-mismatch",
    });
  }
}
