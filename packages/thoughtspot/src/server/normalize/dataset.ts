import {
  type ChartDataset,
  ChartpatchError,
  type DataWarning,
  type Field,
  LIMITS,
  parseDataset,
  type Scalar,
} from "@chartpatch/core";
import type { EndpointCategory, FieldMap, FieldMapColumn } from "../../types.js";
import { ThoughtSpotError } from "../errors.js";
import type { ResolvedColumn } from "./columns.js";

export type Completeness = ChartDataset["completeness"];

export interface AssembleInput {
  endpoint: EndpointCategory;
  datasetId: string;
  resourceRef?: string;
  fieldMap?: FieldMap;
  fields: Field[];
  rows: Record<string, Scalar>[];
  completeness: Completeness;
  warnings: DataWarning[];
  retrievedAt: string;
}

/** Build the dataset and validate it with core. Failures become safe ThoughtSpotErrors. */
export function assembleDataset(input: AssembleInput): ChartDataset {
  const candidate = {
    schemaVersion: "1" as const,
    id: input.datasetId,
    fields: input.fields,
    rows: input.rows,
    grain: input.fieldMap?.grain ?? "unknown",
    completeness: input.completeness,
    source: {
      provider: "thoughtspot" as const,
      ...(input.fieldMap?.label ? { resourceLabel: input.fieldMap.label } : {}),
      ...(input.resourceRef ? { resourceRef: input.resourceRef } : {}),
      retrievedAt: input.retrievedAt,
    },
    warnings: dedupeWarnings(input.warnings).map(clipWarning),
  };
  try {
    return parseDataset(candidate);
  } catch (error) {
    if (error instanceof ChartpatchError) {
      throw new ThoughtSpotError(
        error.code,
        { endpoint: input.endpoint, reason: "dataset-invalid" },
        {
          message:
            error.code === "RESULT_TOO_LARGE"
              ? error.message
              : "The normalized data did not pass validation. Check the field map for this resource.",
          issues: [...error.issues],
        },
      );
    }
    throw error;
  }
}

/** The field definition for a resolved column, with metadata from the trusted map. */
export function fieldFor(
  column: ResolvedColumn,
  type: Field["type"],
  nullable: boolean,
  upstreamName: string,
): Field {
  const m: FieldMapColumn | undefined = column.mapping;
  const field: Field = {
    id: column.id,
    label: column.label,
    type,
    role: m && m.type === type ? m.role : "unknown",
    nullable: m?.nullable ?? nullable,
  };
  if (m && m.type === type) {
    if (m.unit) field.unit = m.unit;
    if (m.currency) field.currency = m.currency;
    if (m.percentScale) field.percentScale = m.percentScale;
    if (m.timeGrain) field.timeGrain = m.timeGrain;
    if (m.aggregation) field.aggregation = m.aggregation;
    if (m.timeZone && type === "datetime") field.timeZone = m.timeZone;
  }
  if (upstreamName !== "" && upstreamName.length <= LIMITS.idMaxLength) {
    field.originalColumnId = upstreamName;
  }
  return field;
}

/** Reject results wider than the core field limit with an actionable message. */
export function checkWidth(count: number, endpoint: EndpointCategory): void {
  if (count > LIMITS.fields) {
    throw new ThoughtSpotError(
      "RESULT_TOO_LARGE",
      { endpoint, reason: "too-many-columns" },
      {
        message: `The result has ${count} columns; the limit is ${LIMITS.fields}.`,
        action: "Ask for fewer columns.",
      },
    );
  }
}

function dedupeWarnings(warnings: DataWarning[]): DataWarning[] {
  const seen = new Set<string>();
  return warnings.filter((w) => {
    const key = `${w.code}\u0000${w.fieldId ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function clipWarning(w: DataWarning): DataWarning {
  return w.message.length > LIMITS.textMaxLength
    ? { ...w, message: `${w.message.slice(0, LIMITS.textMaxLength - 1)}…` }
    : w;
}
