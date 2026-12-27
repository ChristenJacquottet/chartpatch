import {
  type ChartDataset,
  type ChartSpec,
  type ChartType,
  canBeDimension,
  canBeMeasure,
  type DataWarning,
  type Field,
  type Issue,
  isCalendarDate,
  issue,
  isTemporal,
  LIMITS,
  type Scalar,
  validateChart,
  validateDataset,
} from "@chartpatch/core";
import type { TypeOption } from "@chartpatch/react";

export type TabularFormat = "csv" | "tsv" | "json";
export type DeclaredRole = "dimension" | "measure" | "time";
export type DeclaredAggregation = "sum" | "avg" | "count" | "none";
export type DeclaredUnit = "none" | "currency" | "percent";
export type DeclaredCurrency = "USD" | "EUR" | "GBP";
export type DeclaredCompleteness = "complete" | "partial";

/** Raw text size cap to protect the browser tab from giant pastes or dropped files. */
export const MAX_TABULAR_BYTES = 5 * 1024 * 1024;

const UNSAFE_IDS = new Set(["__proto__", "prototype", "constructor"]);
const CURRENCY_SYMBOLS: Record<string, DeclaredCurrency> = {
  $: "USD",
  "€": "EUR",
  "£": "GBP",
};

export interface InferredFieldHint {
  /** Currency symbol seen in raw strings; never applied silently as `unit: "currency"`. */
  currencySymbol?: "$" | "€" | "£";
  /** Suggested ISO 4217 code if the user chooses to declare currency explicitly. */
  suggestedCurrency?: DeclaredCurrency;
  /** Raw strings contained a trailing `%`; never applied silently as `unit: "percent"`. */
  detectedPercent?: boolean;
  /** Suggested percentScale if the user chooses to declare percent explicitly. */
  suggestedPercentScale?: "whole" | "fraction";
  /** Raw strings contained thousands commas such as "1,234.50". */
  detectedCommas?: boolean;
}

export interface ParsedField {
  id: string;
  label: string;
  type: "string" | "number" | "date" | "boolean";
  role: DeclaredRole;
  nullable: boolean;
  originalHeader: string;
}

export interface ParsedTabular {
  format: TabularFormat;
  fields: ParsedField[];
  rows: Record<string, Scalar>[];
  inferredHints: Record<string, InferredFieldHint>;
  warnings: DataWarning[];
}

export type ParseTabularResult =
  | { ok: true; value: ParsedTabular }
  | { ok: false; issues: Issue[] };

export interface FieldSemanticOverride {
  role?: DeclaredRole;
  aggregation?: DeclaredAggregation;
  unit?: DeclaredUnit;
  currency?: DeclaredCurrency;
  percentScale?: "whole" | "fraction";
}

export interface PastedDatasetOverrides {
  datasetId?: string;
  resourceLabel?: string;
  retrievedAt?: string;
  completeness?: DeclaredCompleteness;
  fields?: Record<string, FieldSemanticOverride>;
}

export type BuildPastedDatasetResult =
  | { ok: true; dataset: ChartDataset; warnings: DataWarning[] }
  | { ok: false; issues: Issue[] };

export interface PastePreset {
  id: string;
  label: string;
  summary: string;
  /** Explicitly marks that all preset data is synthetic. */
  synthetic: true;
  input: string;
  overrides: PastedDatasetOverrides;
}

/**
 * Three synthetic paste presets so visitors can exercise Chartpatch's semantic guardrails
 * immediately in the browser without uploading any private data.
 */
export const PASTE_PRESETS: readonly PastePreset[] = [
  {
    id: "synthetic-account-averages",
    label: "Account averages CSV (synthetic)",
    summary: "3 synthetic accounts with avg_order_value (aggregation: avg) — refuses donut.",
    synthetic: true,
    input: [
      "account,avg_order_value",
      "Northwind Co,412.50",
      "Contoso Retail,285.00",
      "Fabrikam Direct,540.25",
    ].join("\n"),
    overrides: {
      completeness: "complete",
      fields: {
        account: { role: "dimension" },
        avg_order_value: {
          role: "measure",
          aggregation: "avg",
          unit: "currency",
          currency: "USD",
        },
      },
    },
  },
  {
    id: "synthetic-monthly-revenue",
    label: "Monthly revenue CSV (synthetic)",
    summary: "Synthetic monthly revenue time series across two regions.",
    synthetic: true,
    input: [
      "month,region,revenue",
      "2026-01-01,East,124000",
      "2026-01-01,West,98500",
      "2026-02-01,East,131200",
      "2026-02-01,West,104800",
      "2026-03-01,East,142600",
      "2026-03-01,West,112300",
      "2026-04-01,East,138900",
      "2026-04-01,West,119400",
    ].join("\n"),
    overrides: {
      completeness: "complete",
      fields: {
        month: { role: "time" },
        region: { role: "dimension" },
        revenue: {
          role: "measure",
          aggregation: "sum",
          unit: "currency",
          currency: "USD",
        },
      },
    },
  },
  {
    id: "synthetic-duplicate-regions",
    label: "Duplicate regions CSV (synthetic)",
    summary: "Synthetic rows with repeated East keys — refuses bar and donut.",
    synthetic: true,
    input: ["region,revenue", "East,120000", "East,95000", "West,140000", "North,88000"].join("\n"),
    overrides: {
      completeness: "complete",
      fields: {
        region: { role: "dimension" },
        revenue: {
          role: "measure",
          aggregation: "sum",
          unit: "currency",
          currency: "USD",
        },
      },
    },
  },
];

interface RawCell {
  value: Scalar | undefined;
  quoted: boolean;
}

const PLAIN_NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
const COMMA_NUMBER = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const CURRENCY_PREFIX = /^([+-]?)\s*([$€£])\s*(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d+))?$/;
const CURRENCY_SIGNED_AFTER = /^([$€£])\s*([+-]?)\s*(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d+))?$/;
const PERCENT_NUMBER = /^([+-]?(?:\d{1,3}(?:,\d{3})*|\d+)(?:\.\d+)?)%$/;

/**
 * Parse CSV, TSV, or a JSON array of flat objects strictly in memory (zero network or storage).
 * Infers initial field types and roles without silently guessing currency or aggregation,
 * and preserves the distinction between 0, null, and empty strings.
 */
export function parseTabular(
  rawInput: string,
  options: { format?: TabularFormat | "auto" } = {},
): ParseTabularResult {
  if (rawInput.length > MAX_TABULAR_BYTES) {
    return fail([
      issue(
        "input-too-large",
        `Input exceeds the ${Math.round(MAX_TABULAR_BYTES / (1024 * 1024))} MB browser limit.`,
      ),
    ]);
  }

  const stripped = rawInput.startsWith("\uFEFF") ? rawInput.slice(1) : rawInput;
  const trimmed = stripped.trim();
  if (trimmed.length === 0) {
    return fail([issue("empty-input", "Paste CSV, TSV, or a JSON array of objects to begin.")]);
  }

  const requested = options.format ?? "auto";
  const format = requested === "auto" ? detectFormat(stripped, trimmed) : requested;

  if (format === "json") {
    return parseJsonInput(trimmed);
  }
  return parseDelimitedInput(stripped, format === "tsv" ? "\t" : ",", format);
}

function detectFormat(raw: string, trimmed: string): TabularFormat {
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    return "json";
  }
  // Inspect the first non-empty logical line outside quotes to choose TSV vs CSV.
  let inQuotes = false;
  let tabs = 0;
  let commas = 0;
  let seenContent = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          i++;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      seenContent = true;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (seenContent) break;
      continue;
    }
    if (ch !== " ") seenContent = true;
    if (ch === "\t") tabs++;
    else if (ch === ",") commas++;
  }
  return tabs > 0 && tabs >= commas ? "tsv" : "csv";
}

interface ParsedRecord {
  cells: { text: string; quoted: boolean }[];
}

function parseDelimitedRecords(
  input: string,
  delimiter: "," | "\t",
): { ok: true; records: ParsedRecord[] } | { ok: false; issues: Issue[] } {
  const records: ParsedRecord[] = [];
  let row: { text: string; quoted: boolean }[] = [];
  let field = "";
  let inQuotes = false;
  let quoted = false;
  let afterClosingQuote = false;
  let fieldStarted = false;

  const pushField = () => {
    row.push({ text: field, quoted });
    field = "";
    quoted = false;
    afterClosingQuote = false;
    fieldStarted = false;
  };

  const pushRow = () => {
    // Skip completely empty unquoted blank lines.
    const isBlankLine = row.length === 1 && !row[0]!.quoted && row[0]!.text.trim().length === 0;
    if (!isBlankLine) {
      records.push({ cells: row });
    }
    row = [];
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
          afterClosingQuote = true;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (afterClosingQuote) {
      if (ch === delimiter) {
        pushField();
        continue;
      }
      if (ch === "\r") {
        if (input[i + 1] === "\n") i++;
        pushField();
        pushRow();
        continue;
      }
      if (ch === "\n") {
        pushField();
        pushRow();
        continue;
      }
      if (ch === " " || (delimiter === "," && ch === "\t")) {
        // Ignore harmless trailing spaces after a closing quote before a delimiter or newline.
        continue;
      }
      return fail([
        issue(
          "malformed-delimited",
          `Unexpected character ${JSON.stringify(ch)} after closing quote on row ${records.length + 1}.`,
        ),
      ]);
    }

    if (!fieldStarted && ch === '"') {
      inQuotes = true;
      quoted = true;
      fieldStarted = true;
      continue;
    }

    if (ch === delimiter) {
      pushField();
      continue;
    }

    if (ch === "\r") {
      if (input[i + 1] === "\n") i++;
      pushField();
      pushRow();
      continue;
    }

    if (ch === "\n") {
      pushField();
      pushRow();
      continue;
    }

    fieldStarted = true;
    field += ch;
  }

  if (inQuotes) {
    return fail([issue("malformed-delimited", "Unterminated quoted field in delimited input.")]);
  }

  if (fieldStarted || row.length > 0) {
    pushField();
    pushRow();
  }

  return { ok: true, records };
}

function parseDelimitedInput(
  input: string,
  delimiter: "," | "\t",
  format: "csv" | "tsv",
): ParseTabularResult {
  const parsed = parseDelimitedRecords(input, delimiter);
  if (!parsed.ok) return parsed;

  const { records } = parsed;
  if (records.length === 0) {
    return fail([issue("empty-input", "Input has no header or data rows.")]);
  }

  const headerCells = records[0]!.cells;
  if (headerCells.length === 0) {
    return fail([issue("empty-headers", "Header row has no columns.")]);
  }
  if (headerCells.length > LIMITS.fields) {
    return fail([
      issue(
        "too-many-fields",
        `Input has ${headerCells.length} columns; the limit is ${LIMITS.fields}.`,
      ),
    ]);
  }

  const dataRecords = records.slice(1);
  if (dataRecords.length === 0) {
    return fail([issue("empty-rows", "Input has a header row but no data rows.")]);
  }
  if (dataRecords.length > LIMITS.rows) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${dataRecords.length} rows; the limit is ${LIMITS.rows}.`,
        { path: ["rows"] },
      ),
    ]);
  }

  const warnings: DataWarning[] = [];
  const rawHeaders = headerCells.map((c) => c.text);
  const columns = buildColumnHeaders(rawHeaders, warnings);

  let shortRows = 0;
  const matrix: RawCell[][] = [];
  for (let r = 0; r < dataRecords.length; r++) {
    const cells = dataRecords[r]!.cells;
    if (cells.length > columns.length) {
      return fail([
        issue(
          "column-count-mismatch",
          `Row ${r + 1} has ${cells.length} values, but the header row defines ${columns.length} columns.`,
          { path: ["rows", r] },
        ),
      ]);
    }
    if (cells.length < columns.length) shortRows++;
    const rowCells: RawCell[] = [];
    for (let c = 0; c < columns.length; c++) {
      const cell = cells[c];
      if (!cell) {
        rowCells.push({ value: null, quoted: false });
      } else {
        const cleaned = cell.quoted ? cell.text : cell.text.trim();
        rowCells.push({
          value: cleaned.length === 0 ? null : cleaned,
          quoted: cell.quoted,
        });
      }
    }
    matrix.push(rowCells);
  }

  if (shortRows > 0) {
    warnings.push({
      code: "short-row",
      message: `${shortRows} row(s) had fewer cells than headers; missing cells were kept as null.`,
    });
  }

  return inferTabular(format, columns, matrix, warnings, "delimited");
}

function parseJsonInput(trimmed: string): ParseTabularResult {
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch (err) {
    return fail([
      issue(
        "invalid-json",
        `Invalid JSON: ${err instanceof Error ? err.message : "could not parse input"}.`,
      ),
    ]);
  }

  if (!Array.isArray(raw)) {
    return fail([
      issue("json-not-array", "JSON input must be an array of flat objects (e.g. [{ ... }])."),
    ]);
  }
  if (raw.length === 0) {
    return fail([issue("empty-rows", "JSON array has no rows.")]);
  }
  if (raw.length > LIMITS.rows) {
    return fail([
      issue(
        "result-too-large",
        `The dataset has ${raw.length} rows; the limit is ${LIMITS.rows}.`,
        { path: ["rows"] },
      ),
    ]);
  }

  const keyOrder: string[] = [];
  const seenKeys = new Set<string>();
  const rawObjects: Record<string, unknown>[] = [];

  for (let r = 0; r < raw.length; r++) {
    const item = raw[r];
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      return fail([
        issue(
          "json-row-not-object",
          `Row ${r} must be a plain JSON object with scalar properties.`,
          { path: ["rows", r] },
        ),
      ]);
    }
    const obj = item as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      const val = obj[key];
      if (val !== null && val !== undefined && typeof val === "object") {
        return fail([
          issue(
            "json-nested-value",
            `Row ${r}, field "${key}" contains a nested object or array. Only flat scalar values are supported.`,
            { path: ["rows", r, key] },
          ),
        ]);
      }
      if (typeof val === "number" && !Number.isFinite(val)) {
        return fail([
          issue("invalid-number", `Row ${r}, field "${key}" must be a finite number.`, {
            path: ["rows", r, key],
          }),
        ]);
      }
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        keyOrder.push(key);
      }
    }
    rawObjects.push(obj);
  }

  if (keyOrder.length === 0) {
    return fail([issue("empty-headers", "JSON objects contain no properties.")]);
  }
  if (keyOrder.length > LIMITS.fields) {
    return fail([
      issue(
        "too-many-fields",
        `Input has ${keyOrder.length} fields; the limit is ${LIMITS.fields}.`,
      ),
    ]);
  }

  const warnings: DataWarning[] = [];
  const columns = buildColumnHeaders(keyOrder, warnings);
  const matrix: RawCell[][] = rawObjects.map((obj) =>
    keyOrder.map((key) => {
      if (!Object.hasOwn(obj, key)) return { value: null, quoted: false };
      const val = obj[key];
      if (val === undefined || val === null) return { value: null, quoted: false };
      return { value: val as Scalar, quoted: typeof val === "string" };
    }),
  );

  return inferTabular("json", columns, matrix, warnings, "json");
}

interface ColumnHeader {
  id: string;
  label: string;
  originalHeader: string;
}

function buildColumnHeaders(rawHeaders: string[], warnings: DataWarning[]): ColumnHeader[] {
  const used = new Set<string>();
  return rawHeaders.map((raw, index) => {
    const trimmed = raw.trim();
    const label = (trimmed || `Column ${index + 1}`).slice(0, LIMITS.textMaxLength);
    let base = sanitizeId(trimmed, index);
    if (UNSAFE_IDS.has(base)) base = `col_${base}`;
    let id = base;
    let suffix = 2;
    while (used.has(id)) {
      id = `${base.slice(0, LIMITS.idMaxLength - String(suffix).length - 1)}_${suffix}`;
      suffix++;
    }
    if (id !== base) {
      warnings.push({
        code: "duplicate-header",
        message: `Column "${label}" appeared more than once; assigned id "${id}".`,
        fieldId: id,
      });
    }
    used.add(id);
    return { id, label, originalHeader: raw };
  });
}

function sanitizeId(raw: string, index: number): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, LIMITS.idMaxLength - 8);
  return cleaned || `col_${index + 1}`;
}

interface ParsedNumberToken {
  value: number;
  currencySymbol?: "$" | "€" | "£";
  detectedPercent?: boolean;
  detectedCommas?: boolean;
}

function tryParseNumericString(raw: string): ParsedNumberToken | null {
  const s = raw.trim();
  if (s.length === 0) return null;

  if (PLAIN_NUMBER.test(s)) {
    const n = Number(s);
    return isSafePlotNumber(n) ? { value: n } : null;
  }

  if (COMMA_NUMBER.test(s)) {
    const n = Number(s.replace(/,/g, ""));
    return isSafePlotNumber(n) ? { value: n, detectedCommas: true } : null;
  }

  const pct = PERCENT_NUMBER.exec(s);
  if (pct) {
    const rawNum = pct[1]!;
    const n = Number(rawNum.replace(/,/g, ""));
    return isSafePlotNumber(n)
      ? { value: n, detectedPercent: true, detectedCommas: rawNum.includes(",") || undefined }
      : null;
  }

  const curPrefix = CURRENCY_PREFIX.exec(s);
  if (curPrefix) {
    const [, sign, sym, intPart, fracPart] = curPrefix;
    const rawNum = `${sign}${intPart!.replace(/,/g, "")}${fracPart ? `.${fracPart}` : ""}`;
    const n = Number(rawNum);
    return isSafePlotNumber(n)
      ? {
          value: n,
          currencySymbol: sym as "$" | "€" | "£",
          detectedCommas: intPart!.includes(",") || undefined,
        }
      : null;
  }

  const curAfter = CURRENCY_SIGNED_AFTER.exec(s);
  if (curAfter) {
    const [, sym, sign, intPart, fracPart] = curAfter;
    const rawNum = `${sign}${intPart!.replace(/,/g, "")}${fracPart ? `.${fracPart}` : ""}`;
    const n = Number(rawNum);
    return isSafePlotNumber(n)
      ? {
          value: n,
          currencySymbol: sym as "$" | "€" | "£",
          detectedCommas: intPart!.includes(",") || undefined,
        }
      : null;
  }

  return null;
}

function isSafePlotNumber(n: number): boolean {
  if (!Number.isFinite(n)) return false;
  if (Number.isInteger(n) && !Number.isSafeInteger(n)) return false;
  return true;
}

function inferTabular(
  format: TabularFormat,
  columns: ColumnHeader[],
  matrix: RawCell[][],
  warnings: DataWarning[],
  sourceKind: "delimited" | "json",
): ParseTabularResult {
  const fields: ParsedField[] = [];
  const inferredHints: Record<string, InferredFieldHint> = {};
  const colValues: Scalar[][] = [];

  for (let c = 0; c < columns.length; c++) {
    const col = columns[c]!;
    const rawCol = matrix.map((r) => r[c]!.value);

    // Non-empty values determine type inference; null / empty strings NEVER become 0.
    const nonEmpty: Scalar[] = [];
    for (const v of rawCol) {
      if (v === null || v === undefined) continue;
      if (typeof v === "string" && v.trim().length === 0) continue;
      nonEmpty.push(v);
    }

    if (nonEmpty.length === 0) {
      const vals: Scalar[] = rawCol.map((v) => (sourceKind === "json" && v === "" ? "" : null));
      fields.push({
        id: col.id,
        label: col.label,
        type: "string",
        role: "dimension",
        nullable: vals.some((v) => v === null),
        originalHeader: col.originalHeader,
      });
      colValues.push(vals);
      continue;
    }

    // 1. Boolean
    const allBoolean = nonEmpty.every(
      (v) =>
        typeof v === "boolean" || (typeof v === "string" && /^(?:true|false)$/i.test(v.trim())),
    );
    if (allBoolean) {
      const vals: Scalar[] = rawCol.map((v) => {
        if (v === null || v === undefined) return null;
        if (typeof v === "boolean") return v;
        const s = String(v).trim().toLowerCase();
        if (s.length === 0) return null;
        return s === "true";
      });
      fields.push({
        id: col.id,
        label: col.label,
        type: "boolean",
        role: "dimension",
        nullable: vals.some((v) => v === null),
        originalHeader: col.originalHeader,
      });
      colValues.push(vals);
      continue;
    }

    // 2. Calendar Date (YYYY-MM-DD)
    const allDate = nonEmpty.every((v) => typeof v === "string" && isCalendarDate(v.trim()));
    if (allDate) {
      const vals: Scalar[] = rawCol.map((v) => {
        if (v === null || v === undefined) return null;
        const s = String(v).trim();
        return s.length === 0 ? null : s;
      });
      fields.push({
        id: col.id,
        label: col.label,
        type: "date",
        role: "time",
        nullable: vals.some((v) => v === null),
        originalHeader: col.originalHeader,
      });
      colValues.push(vals);
      continue;
    }

    // 3. Number (plain numbers, comma numbers, or currency/percent-formatted strings without guessing semantics)
    let allNumeric = true;
    const currencySymbolsSeen = new Set<"$" | "€" | "£">();
    let sawPercent = false;
    let sawCommas = false;
    const parsedNums: (number | null)[] = [];

    for (const v of rawCol) {
      if (v === null || v === undefined) {
        parsedNums.push(null);
        continue;
      }
      if (typeof v === "number") {
        if (!isSafePlotNumber(v)) {
          allNumeric = false;
          break;
        }
        parsedNums.push(v);
        continue;
      }
      if (typeof v === "string") {
        if (v.trim().length === 0) {
          // Empty string in a numeric column is missing (null), NEVER 0.
          parsedNums.push(null);
          continue;
        }
        const token = tryParseNumericString(v);
        if (!token) {
          allNumeric = false;
          break;
        }
        if (token.currencySymbol) currencySymbolsSeen.add(token.currencySymbol);
        if (token.detectedPercent) sawPercent = true;
        if (token.detectedCommas) sawCommas = true;
        parsedNums.push(token.value);
        continue;
      }
      allNumeric = false;
      break;
    }

    if (
      allNumeric &&
      (currencySymbolsSeen.size > 1 || (currencySymbolsSeen.size > 0 && sawPercent))
    ) {
      warnings.push({
        code: "mixed-format-column",
        fieldId: col.id,
        message: `Column "${col.label}" mixes incompatible currency/percent symbols and was kept as text.`,
      });
      allNumeric = false;
    }

    if (allNumeric) {
      const hint: InferredFieldHint = {};
      if (currencySymbolsSeen.size === 1) {
        const sym = [...currencySymbolsSeen][0]!;
        hint.currencySymbol = sym;
        hint.suggestedCurrency = CURRENCY_SYMBOLS[sym];
        warnings.push({
          code: "currency-hint",
          fieldId: col.id,
          message: `Column "${col.label}" contained "${sym}" formatting. Numbers were parsed without guessing a currency; declare a currency in Semantics if needed.`,
        });
      }
      if (sawPercent) {
        hint.detectedPercent = true;
        hint.suggestedPercentScale = "whole";
        warnings.push({
          code: "percent-hint",
          fieldId: col.id,
          message: `Column "${col.label}" contained "%" formatting. Numbers were parsed without guessing a percent unit; declare unit "percent" in Semantics if needed.`,
        });
      }
      if (sawCommas) {
        hint.detectedCommas = true;
      }
      if (Object.keys(hint).length > 0) {
        inferredHints[col.id] = hint;
      }

      fields.push({
        id: col.id,
        label: col.label,
        type: "number",
        role: "measure",
        nullable: parsedNums.some((v) => v === null),
        originalHeader: col.originalHeader,
      });
      colValues.push(parsedNums);
      continue;
    }

    // 4. Fallback: String
    const vals: Scalar[] = rawCol.map((v) => {
      if (v === null || v === undefined) return null;
      return typeof v === "string" ? v : String(v);
    });
    fields.push({
      id: col.id,
      label: col.label,
      type: "string",
      role: "dimension",
      nullable: vals.some((v) => v === null),
      originalHeader: col.originalHeader,
    });
    colValues.push(vals);
  }

  const rows: Record<string, Scalar>[] = [];
  for (let r = 0; r < matrix.length; r++) {
    const entries: [string, Scalar][] = [];
    for (let c = 0; c < fields.length; c++) {
      entries.push([fields[c]!.id, colValues[c]![r]!]);
    }
    rows.push(Object.fromEntries(entries));
  }

  return {
    ok: true,
    value: {
      format,
      fields,
      rows,
      inferredHints,
      warnings,
    },
  };
}

/**
 * Convert parsed tabular data plus explicit user semantic overrides into a validated ChartDataset.
 * Never guesses currency or aggregation silently; always validates through `@chartpatch/core`.
 */
export function buildPastedDataset(
  parsed: ParsedTabular,
  overrides: PastedDatasetOverrides = {},
): BuildPastedDatasetResult {
  const completenessStatus: DeclaredCompleteness = overrides.completeness ?? "complete";
  const fields: Field[] = parsed.fields.map((pf) => {
    const ov = overrides.fields?.[pf.id];
    const declaredRole: DeclaredRole = ov?.role ?? pf.role;

    const fieldType: Field["type"] =
      declaredRole === "time"
        ? "date"
        : declaredRole === "dimension" && pf.type === "date"
          ? "string"
          : pf.type;

    const coreRole: Field["role"] = declaredRole === "measure" ? "measure" : "dimension";
    const field: Field = {
      id: pf.id,
      label: pf.label,
      type: fieldType,
      role: coreRole,
      nullable: pf.nullable,
    };

    if (ov?.aggregation !== undefined) {
      field.aggregation = ov.aggregation;
    }

    if (fieldType === "number") {
      if (ov?.unit === "currency") {
        field.unit = "currency";
        field.currency = ov.currency ?? "USD";
      } else if (ov?.unit === "percent") {
        field.unit = "percent";
        field.percentScale =
          ov.percentScale ?? parsed.inferredHints[pf.id]?.suggestedPercentScale ?? "whole";
      }
    }

    return field;
  });

  const rows = parsed.rows.map((row) => {
    const entries: [string, Scalar][] = fields.map((f) => [f.id, row[f.id] ?? null]);
    return Object.fromEntries(entries);
  });

  const candidate = {
    schemaVersion: "1" as const,
    id: overrides.datasetId ?? "pasted-browser-dataset",
    fields,
    rows,
    grain: "aggregated" as const,
    completeness:
      completenessStatus === "complete"
        ? {
            status: "complete" as const,
            returnedRows: rows.length,
            totalRows: rows.length,
          }
        : {
            status: "partial" as const,
            returnedRows: rows.length,
            reason: "limit" as const,
          },
    source: {
      provider: "custom" as const,
      resourceLabel: overrides.resourceLabel ?? "Pasted data (browser only)",
      retrievedAt: overrides.retrievedAt ?? new Date().toISOString(),
    },
    warnings: parsed.warnings,
  };

  const validated = validateDataset(candidate);
  if (!validated.ok) {
    return { ok: false, issues: validated.issues };
  }

  return {
    ok: true,
    dataset: validated.value,
    warnings: validated.value.warnings,
  };
}

export interface ValidatorAuditEntry {
  type: Exclude<ChartType, "table">;
  code: string;
  message: string;
  severity: "error" | "warning";
}

const AUDIT_TYPES: readonly Exclude<ChartType, "table">[] = [
  "bar",
  "line",
  "area",
  "donut",
  "scatter",
  "kpi",
];

/**
 * Check every chart type unavailable in `typeOptions` by running a realistic candidate spec
 * through `validateChart` so the UI displays the exact verbatim validator code and message.
 */
export function auditDatasetChartTypes(
  dataset: ChartDataset,
  typeOptions: readonly TypeOption[],
): ValidatorAuditEntry[] {
  if (dataset.fields.length === 0 || dataset.rows.length === 0) return [];

  const optionByType = new Map(typeOptions.map((o) => [o.type, o]));
  const measures = dataset.fields.filter(canBeMeasure);
  const temporal = dataset.fields.filter((f) => canBeDimension(f) && isTemporal(f));
  const categorical = dataset.fields.filter((f) => canBeDimension(f) && !isTemporal(f));
  const dimensions = dataset.fields.filter(canBeDimension);

  const m0 = measures[0] ?? dataset.fields[0]!;
  const m1 = measures[1] ?? dataset.fields.find((f) => f.id !== m0.id);
  const c0 = categorical[0] ?? dimensions[0] ?? dataset.fields[0]!;
  const t0 = temporal[0] ?? dimensions[0] ?? dataset.fields[0]!;

  const base = (type: string) => ({
    schemaVersion: "1" as const,
    id: `audit-${type}`,
    datasetId: dataset.id,
    title: "Audit",
  });

  const out: ValidatorAuditEntry[] = [];

  for (const type of AUDIT_TYPES) {
    const opt = optionByType.get(type);
    if (opt?.spec) continue;

    let candidate: ChartSpec | null = null;
    switch (type) {
      case "bar":
        candidate = {
          ...base("bar"),
          type: "bar",
          category: c0.id,
          measures: [m0.id],
          orientation: "vertical",
          stacking: "none",
        };
        break;
      case "line":
      case "area":
        candidate = {
          ...base(type),
          type,
          x: t0.id,
          measures: [m0.id],
        };
        break;
      case "donut":
        candidate = {
          ...base("donut"),
          type: "donut",
          category: c0.id,
          value: m0.id,
        };
        break;
      case "scatter":
        if (m1) {
          candidate = {
            ...base("scatter"),
            type: "scatter",
            x: m0.id,
            y: m1.id,
          };
        }
        break;
      case "kpi":
        candidate = {
          ...base("kpi"),
          type: "kpi",
          value: m0.id,
        };
        break;
    }

    if (candidate) {
      const result = validateChart(dataset, candidate);
      if (!result.ok && result.issues[0]) {
        out.push({
          type,
          code: result.issues[0].code,
          message: result.issues[0].message,
          severity: "error",
        });
        continue;
      }
      const relevantWarning = result.warnings.find(
        (w) => w.code === "lint/line-unordered-x" || w.code === "area-not-additive",
      );
      if (relevantWarning) {
        out.push({
          type,
          code: relevantWarning.code,
          message: relevantWarning.message,
          severity: "warning",
        });
        continue;
      }
    }

    if (opt?.reason) {
      out.push({
        type,
        code: type === "scatter" ? "needs-two-measures" : "unavailable",
        message: opt.reason,
        severity: "error",
      });
    }
  }

  return out;
}

function fail(issues: Issue[]): { ok: false; issues: Issue[] } {
  return { ok: false, issues };
}
