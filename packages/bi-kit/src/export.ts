import {
  type ChartDataset,
  type Field,
  type FormatOptions,
  formatValue,
  isNumeric,
  type Scalar,
} from "@chartpatch/core";

export interface CsvExportOptions {
  /** Neutralize spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`). Default: `true`. */
  formulaSafe?: boolean;
  /** Also neutralize finite negative values in numeric fields. Defaults to `false`. */
  neutralizeNegativeNumbers?: boolean;
  /** Include the header row. Defaults to `true`. */
  includeHeader?: boolean;
  /** Export only a specific ordered subset of field IDs. */
  fieldIds?: readonly string[];
  /** Line ending sequence. Defaults to RFC-4180 `"\r\n"`. */
  lineEnding?: "\r\n" | "\n";
}

export interface JsonExportOptions {
  /** Pretty-print with 2-space indentation. Defaults to `false`. */
  pretty?: boolean;
  /** Export only a specific ordered subset of field IDs. */
  fieldIds?: readonly string[];
}

export interface MarkdownExportOptions {
  /** Export only a specific ordered subset of field IDs. */
  fieldIds?: readonly string[];
  /** Explicit BCP 47 locale for `formatValue`. */
  locale?: string;
}

const FORMULA_TRIGGER_RE = /^[\t\r]|^[ \t\r\n]*[=+\-@]/;
const EXACT_NUMERIC_RE = /^-?\d+(?:\.\d+)?$/;

/**
 * Protects a CSV cell against spreadsheet formula injection (OWASP CSV Injection defense).
 * Any cell beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` — including leading ASCII whitespace
 * preceding a formula operator — is prefixed with a single quote (`'`).
 */
export function neutralizeCsvFormula(cell: string): string {
  if (cell.length === 0) return cell;
  return FORMULA_TRIGGER_RE.test(cell) ? `'${cell}` : cell;
}

function selectFields(dataset: ChartDataset, fieldIds?: readonly string[]): readonly Field[] {
  if (!fieldIds) return dataset.fields;
  const byId = new Map(dataset.fields.map((field) => [field.id, field]));
  const selected: Field[] = [];
  for (const id of fieldIds) {
    const field = byId.get(id);
    if (field) selected.push(field);
  }
  return selected;
}

function isPlainNumericValue(field: Field, value: Scalar): boolean {
  if (field.type === "number") {
    return typeof value === "number" && Number.isFinite(value);
  }
  if (field.type === "decimal") {
    if (typeof value === "number") return Number.isFinite(value);
    if (typeof value === "string") return EXACT_NUMERIC_RE.test(value);
  }
  return false;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Exports a `ChartDataset` to RFC-4180 CSV with exact unrounded numbers, verbatim decimal
 * strings, and formula-injection protection enabled by default.
 */
export function exportDatasetCsv(dataset: ChartDataset, options: CsvExportOptions = {}): string {
  const formulaSafe = options.formulaSafe ?? true;
  const neutralizeNegativeNumbers = options.neutralizeNegativeNumbers ?? false;
  const includeHeader = options.includeHeader ?? true;
  const lineEnding = options.lineEnding ?? "\r\n";
  const fields = selectFields(dataset, options.fieldIds);

  if (fields.length === 0) return "";

  const lines: string[] = [];

  if (includeHeader) {
    const headerCells = fields.map((field) => {
      const label = field.label || field.id;
      const safe = formulaSafe ? neutralizeCsvFormula(label) : label;
      return escapeCsvCell(safe);
    });
    lines.push(headerCells.join(","));
  }

  for (const row of dataset.rows) {
    const cells = fields.map((field) => {
      const value = row[field.id];
      if (value === null || value === undefined) return "";

      const raw = typeof value === "string" ? value : String(value);
      if (!formulaSafe) {
        return escapeCsvCell(raw);
      }

      if (isPlainNumericValue(field, value) && !neutralizeNegativeNumbers) {
        return escapeCsvCell(raw);
      }

      return escapeCsvCell(neutralizeCsvFormula(raw));
    });
    lines.push(cells.join(","));
  }

  return lines.join(lineEnding);
}

/**
 * Exports a `ChartDataset` as exact machine-readable JSON with metadata and rows.
 */
export function exportDatasetJson(dataset: ChartDataset, options: JsonExportOptions = {}): string {
  const fields = selectFields(dataset, options.fieldIds);
  const rows = dataset.rows.map((row) => {
    const entries: [string, Scalar][] = [];
    for (const field of fields) {
      const value = row[field.id];
      entries.push([field.id, value === undefined ? null : value]);
    }
    return Object.fromEntries(entries);
  });

  const payload = {
    schemaVersion: dataset.schemaVersion,
    id: dataset.id,
    source: dataset.source,
    completeness: dataset.completeness,
    fields,
    rows,
  };

  return JSON.stringify(payload, null, options.pretty ? 2 : undefined);
}

function escapeMarkdownCell(text: string): string {
  return text.replace(/\r\n|\r|\n/g, " ").replace(/\|/g, "\\|");
}

/**
 * Exports a `ChartDataset` as a GitHub-Flavored Markdown table with formatted exact values,
 * escaped pipes/newlines, and right-aligned numeric columns.
 */
export function exportMarkdownTable(
  dataset: ChartDataset,
  options: MarkdownExportOptions = {},
): string {
  const fields = selectFields(dataset, options.fieldIds);
  if (fields.length === 0) return "";

  const formatOptions: FormatOptions = options.locale ? { locale: options.locale } : {};
  const header = `| ${fields.map((f) => escapeMarkdownCell(f.label || f.id)).join(" | ")} |`;
  const alignment = `| ${fields.map((f) => (isNumeric(f) ? "---:" : "---")).join(" | ")} |`;
  const body = dataset.rows.map(
    (row) =>
      `| ${fields
        .map((field) => escapeMarkdownCell(formatValue(field, row[field.id], formatOptions)))
        .join(" | ")} |`,
  );

  return [header, alignment, ...body].join("\n");
}

/**
 * Triggers a browser file download from an in-memory text payload. Safe no-op during SSR.
 */
export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = "text/plain;charset=utf-8",
): void {
  if (
    typeof document === "undefined" ||
    typeof Blob === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return;
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    if (typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(url);
    }
  }
}
