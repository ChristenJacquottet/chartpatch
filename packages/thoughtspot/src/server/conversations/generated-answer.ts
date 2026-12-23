import {
  type ChartDataset,
  type DataWarning,
  type Field,
  isCalendarDate,
  isDecimalString,
  LIMITS,
  type Scalar,
} from "@chartpatch/core";
import Papa from "papaparse";
import type { AuthContext, FieldMap, ThoughtSpotResource } from "../../types.js";
import { ThoughtSpotError } from "../errors.js";
import { resolveColumns } from "../normalize/columns.js";
import { assembleDataset, checkWidth, fieldFor } from "../normalize/dataset.js";
import type { Transport } from "../transport/transport.js";

type GeneratedAnswer = Extract<ThoughtSpotResource, { kind: "generated-answer" }>;

const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const DATETIME_OFFSET =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export interface GeneratedAnswerOptions {
  fieldMap?: FieldMap;
  signal?: AbortSignal;
  rowLimit?: number;
  datasetId: string;
  resourceRef?: string;
  retrievedAt: string;
}

export interface CsvDatasetResult {
  dataset: ChartDataset;
  warnings: DataWarning[];
  /** Values could not be read safely (or no metadata applies): present a table. */
  preferTable: boolean;
}

/**
 * Generated (Spotter) answer data through the documented export path (SPEC.md §13.7):
 * `POST /report/answer` with `session_identifier`, `generation_number`, and
 * `file_format: "CSV"`. Never the saved-Answer route, and no query is rebuilt from text.
 * The transport enforces the byte limit before the body is materialized.
 */
export async function fetchGeneratedAnswer(
  transport: Transport,
  context: AuthContext,
  resource: GeneratedAnswer,
  options: GeneratedAnswerOptions,
): Promise<CsvDatasetResult> {
  const { sessionId, generationNumber } = resource;
  if (
    typeof sessionId !== "string" ||
    !/^\S{1,256}$/.test(sessionId) ||
    typeof generationNumber !== "number" ||
    !Number.isSafeInteger(generationNumber) ||
    generationNumber < 0
  ) {
    throw new ThoughtSpotError("RESOURCE_NOT_FOUND", {
      endpoint: "report-answer",
      reason: "answer-ref-invalid",
    });
  }
  const response = await transport.request(context, {
    route: "report-answer",
    body: {
      session_identifier: sessionId,
      generation_number: generationNumber,
      file_format: "CSV",
    },
    ...(options.signal ? { signal: options.signal } : {}),
  });
  return parseCsvDataset(response.bytes, options);
}

/**
 * Parse an exported CSV into a validated dataset with papaparse: quoted delimiters, quotes,
 * and newlines, BOM, and CRLF are handled by the parser, never by splitting strings.
 *
 * - Headers become labels; ids come from the trusted field map or are positional (`c0`…), so
 *   duplicate and empty headers stay distinct.
 * - Unmapped columns stay strings. A mapped column whose values do not all parse strictly
 *   (for example locale-formatted `1.234,56`) keeps its original strings, gets a warning,
 *   and the result prefers a table.
 * - The export does not establish completeness, so status is `unknown`, or `partial` with
 *   reason `limit` when rows were cut at the row limit.
 */
export function parseCsvDataset(
  bytes: Uint8Array,
  options: Omit<GeneratedAnswerOptions, "signal">,
): CsvDatasetResult {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    throw unsupported("zip-archive", "The export is an archive, not a single CSV file.");
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw unsupported("not-utf8", "The export is not UTF-8 text.");
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const rowLimit = Math.min(Math.max(1, Math.floor(options.rowLimit ?? LIMITS.rows)), LIMITS.rows);
  const parsed = Papa.parse<string[]>(text, {
    delimiter: ",",
    quoteChar: '"',
    escapeChar: '"',
    skipEmptyLines: true,
    // Header + rowLimit rows + one more to detect overflow without materializing the rest.
    preview: rowLimit + 2,
  });
  const quoteError = parsed.errors.find((e) => e.type === "Quotes");
  if (quoteError) {
    throw unsupported(
      "malformed-csv",
      `The exported CSV is malformed near row ${(quoteError.row ?? 0) + 1}.`,
    );
  }
  const [header, ...body] = parsed.data;
  if (!header || header.length === 0) throw unsupported("empty-export", "The export is empty.");
  checkWidth(header.length, "report-answer");
  const overflow = body.length > rowLimit;
  const rawRows = overflow ? body.slice(0, rowLimit) : body;
  rawRows.forEach((row, r) => {
    if (row.length !== header.length) {
      throw unsupported(
        "row-width-mismatch",
        `Row ${r + 2} of the exported CSV has ${row.length} fields; the header has ${header.length}.`,
      );
    }
  });

  const { columns, warnings: columnWarnings } = resolveColumns(header, options.fieldMap);
  const warnings: DataWarning[] = [...columnWarnings];
  let preferTable = options.fieldMap === undefined;
  const fields: Field[] = [];
  const values: Scalar[][] = rawRows.map(() => []);

  for (const column of columns) {
    const raw = rawRows.map((row) => row[column.index] ?? "");
    const name = header[column.index] ?? "";
    let type: Field["type"] = "string";
    let converted: Scalar[] = raw;
    if (column.mapping && column.mapping.type !== "string") {
      const strict = raw.map((cell) => parseStrict(cell, column.mapping!.type));
      if (strict.every((v) => v !== FAILED)) {
        type = column.mapping.type;
        converted = strict as Scalar[];
      } else {
        preferTable = true;
        warnings.push({
          code: "unparsed-values",
          message: `Some values in field "${column.id}" use a format Chartpatch cannot read safely (for example, locale-formatted numbers), so the field is shown as text.`,
          fieldId: column.id,
        });
      }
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

  if (overflow) {
    warnings.push({
      code: "row-limit",
      message: `Showing the first ${rowLimit} rows of the export; the limit is ${rowLimit}.`,
    });
  }
  const dataset = assembleDataset({
    endpoint: "report-answer",
    datasetId: options.datasetId,
    ...(options.resourceRef ? { resourceRef: options.resourceRef } : {}),
    ...(options.fieldMap ? { fieldMap: options.fieldMap } : {}),
    fields,
    rows,
    completeness: overflow
      ? { status: "partial", returnedRows: rows.length, reason: "limit" }
      : { status: "unknown", returnedRows: rows.length },
    warnings,
    retrievedAt: options.retrievedAt,
  });
  return { dataset, warnings: dataset.warnings, preferTable };
}

const FAILED: unique symbol = Symbol("failed");

/** Strict, locale-free parsing. An empty cell is null for typed columns. */
function parseStrict(cell: string, type: Field["type"]): Scalar | typeof FAILED {
  if (cell === "") return null;
  switch (type) {
    case "string":
      return cell;
    case "number": {
      if (!NUMBER.test(cell)) return FAILED;
      const n = Number(cell);
      if (!Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n))) return FAILED;
      return n;
    }
    case "decimal":
      return isDecimalString(cell) ? cell : FAILED;
    case "boolean":
      return cell === "true" ? true : cell === "false" ? false : FAILED;
    case "date":
      return isCalendarDate(cell) ? cell : FAILED;
    case "datetime":
      return DATETIME_OFFSET.test(cell) && !Number.isNaN(Date.parse(cell)) ? cell : FAILED;
  }
}

function unsupported(reason: string, message: string): ThoughtSpotError {
  return new ThoughtSpotError(
    "UPSTREAM_SCHEMA_UNSUPPORTED",
    { endpoint: "report-answer", reason },
    {
      message,
    },
  );
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Spreadsheet-safe mode for user-facing CSV downloads (SPEC.md §17.1): prefix a value that a
 * spreadsheet could read as a formula with `'`. This changes the exported cell, so use it only
 * for downloads, never for analysis or the dataset itself.
 */
export function neutralizeSpreadsheetFormula(value: string): string {
  return FORMULA_PREFIX.test(value) ? `'${value}` : value;
}
