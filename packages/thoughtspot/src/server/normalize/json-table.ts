import { type DataWarning, type Field, isCalendarDate, type Scalar } from "@chartpatch/core";
import type { EndpointCategory, FieldMap } from "../../types.js";
import { ThoughtSpotError } from "../errors.js";
import type { Cell } from "../upstream-schemas/data.js";
import { resolveColumns } from "./columns.js";
import { assembleDataset, type Completeness, checkWidth, fieldFor } from "./dataset.js";
import { epochSecondsOf, isCalendarCell, toCalendarDate, toIsoInstant } from "./dates.js";

const DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const DATETIME_OFFSET =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export interface JsonTableInput {
  endpoint: EndpointCategory;
  columnNames: readonly string[];
  rows: readonly (readonly Cell[])[];
  fieldMap?: FieldMap;
  completeness: Completeness;
  warnings: DataWarning[];
  datasetId: string;
  resourceRef?: string;
  retrievedAt: string;
}

/**
 * Normalize COMPACT `column_names` + `data_rows` into a validated ChartDataset.
 * Mapped columns convert to their configured type or fail clearly. Unmapped columns get
 * positional ids and conservative types: strings stay strings, and nothing is parsed from text.
 */
export function normalizeJsonTable(input: JsonTableInput) {
  checkWidth(input.columnNames.length, input.endpoint);
  const { columns, warnings: columnWarnings } = resolveColumns(input.columnNames, input.fieldMap);
  const warnings = [...input.warnings, ...columnWarnings];
  const fields: Field[] = [];
  const values: Scalar[][] = input.rows.map(() => []);

  for (const column of columns) {
    const cells = input.rows.map((row) => row[column.index] ?? null);
    const name = input.columnNames[column.index] ?? "";
    let type: Field["type"];
    let converted: Scalar[];
    if (column.mapping) {
      type = column.mapping.type;
      const timeZone = column.mapping.timeZone ?? "UTC";
      if (
        type === "date" &&
        !column.mapping.timeZone &&
        cells.some((c) => epochSecondsOf(c) !== undefined)
      ) {
        warnings.push(timezoneWarning(column.id));
      }
      converted = cells.map((cell) => {
        const value = convertMapped(cell, type, timeZone);
        if (value === MISMATCH) {
          throw new ThoughtSpotError(
            "DATA_INVALID",
            { endpoint: input.endpoint, reason: "mapped-type-mismatch" },
            {
              message: `Values in field "${column.id}" do not match its configured type "${type}". Check the field map for this resource.`,
            },
          );
        }
        return value;
      });
    } else {
      ({ type, converted } = inferUnmapped(cells, column.id, warnings));
    }
    fields.push(
      fieldFor(
        column,
        type,
        converted.some((v) => v === null),
        name,
      ),
    );
    converted.forEach((value, r) => {
      values[r]?.push(value);
    });
  }

  const rows = values.map((rowValues) => {
    const row: Record<string, Scalar> = {};
    fields.forEach((field, i) => {
      row[field.id] = rowValues[i] ?? null;
    });
    return row;
  });

  const dataset = assembleDataset({
    endpoint: input.endpoint,
    datasetId: input.datasetId,
    ...(input.resourceRef ? { resourceRef: input.resourceRef } : {}),
    ...(input.fieldMap ? { fieldMap: input.fieldMap } : {}),
    fields,
    rows,
    completeness: input.completeness,
    warnings,
    retrievedAt: input.retrievedAt,
  });
  return dataset;
}

const MISMATCH: unique symbol = Symbol("mismatch");

function convertMapped(
  cell: Cell,
  type: Field["type"],
  timeZone: string,
): Scalar | typeof MISMATCH {
  if (cell === null) return null;
  switch (type) {
    case "string":
      if (typeof cell === "string") return cell;
      if (typeof cell === "number" || typeof cell === "boolean") return String(cell);
      return MISMATCH;
    case "number":
      return typeof cell === "number" && Number.isFinite(cell) && !isUnsafeInteger(cell)
        ? cell
        : MISMATCH;
    case "decimal": {
      const text = typeof cell === "number" && !isUnsafeInteger(cell) ? String(cell) : cell;
      return typeof text === "string" && DECIMAL.test(text) ? text : MISMATCH;
    }
    case "boolean":
      return typeof cell === "boolean" ? cell : MISMATCH;
    case "date": {
      if (typeof cell === "string") return isCalendarDate(cell) ? cell : MISMATCH;
      const seconds = epochSecondsOf(cell);
      return seconds === undefined ? MISMATCH : (toCalendarDate(seconds, timeZone) ?? MISMATCH);
    }
    case "datetime": {
      if (typeof cell === "string") return DATETIME_OFFSET.test(cell) ? cell : MISMATCH;
      const seconds = epochSecondsOf(cell);
      return seconds === undefined ? MISMATCH : (toIsoInstant(seconds) ?? MISMATCH);
    }
  }
}

function inferUnmapped(
  cells: Cell[],
  fieldId: string,
  warnings: DataWarning[],
): { type: Field["type"]; converted: Scalar[] } {
  const present = cells.filter((c) => c !== null);
  if (present.length > 0 && present.every(isCalendarCell)) {
    const converted = cells.map((c) => (c === null ? null : calendarDate(c)));
    if (converted.every((v) => v !== undefined)) {
      warnings.push(timezoneWarning(fieldId));
      return { type: "date", converted: converted as Scalar[] };
    }
  }
  if (present.every((c) => typeof c === "string")) {
    return { type: "string", converted: cells as Scalar[] };
  }
  if (present.every((c) => typeof c === "boolean")) {
    return { type: "boolean", converted: cells as Scalar[] };
  }
  if (present.every((c) => typeof c === "number" && !isUnsafeInteger(c))) {
    return { type: "number", converted: cells as Scalar[] };
  }
  // Mixed or imprecise values: keep them as text rather than guessing a type.
  warnings.push({
    code: "mixed-column-types",
    message: `Field "${fieldId}" mixes value types or holds integers beyond exact range, so it is shown as text.`,
    fieldId,
  });
  return {
    type: "string",
    converted: cells.map((c) =>
      c === null ? null : typeof c === "object" ? (calendarDate(c) ?? null) : String(c),
    ),
  };
}

function calendarDate(cell: Cell): string | undefined {
  const seconds = epochSecondsOf(cell);
  return seconds === undefined ? undefined : toCalendarDate(seconds, "UTC");
}

function isUnsafeInteger(value: number): boolean {
  return Number.isInteger(value) && !Number.isSafeInteger(value);
}

function timezoneWarning(fieldId: string): DataWarning {
  return {
    code: "date-timezone-assumed",
    message: `Dates in field "${fieldId}" arrived as epoch times and were read in UTC. Set the field's timeZone to change this.`,
    fieldId,
  };
}
