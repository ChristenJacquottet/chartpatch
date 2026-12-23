import { type DataWarning, LIMITS } from "@chartpatch/core";
import type { AuthContext, EndpointCategory } from "../types.js";
import { ThoughtSpotError } from "./errors.js";
import type { Completeness } from "./normalize/dataset.js";
import type { RouteName } from "./transport/routes.js";
import type { Transport } from "./transport/transport.js";
import { type Cell, checkContent, type DataContent } from "./upstream-schemas/data.js";

export const DEFAULT_PAGE_SIZE = 1000;

export interface PageRequest {
  route: RouteName;
  endpoint: EndpointCategory;
  /** Route-specific body; paging fields are added here. */
  body: Record<string, unknown>;
  /** Validate the response and select exactly one content block. */
  select(json: unknown): DataContent;
  signal?: AbortSignal;
  pageSize?: number;
  rowLimit?: number;
}

export interface PagedTable {
  columnNames: string[];
  rows: Cell[][];
  completeness: Completeness;
  warnings: DataWarning[];
}

/**
 * Page a data route with explicit `record_offset` and `record_size` (SPEC.md §13.4). The
 * upstream default size is 10 and `-1` is forbidden, so the size is always sent and bounded.
 * Stops at the end of data, at the row limit, on a repeated page, or on an offset mismatch;
 * anything short of a verified end is reported as partial or unknown, never complete.
 * The byte budget covers all pages together.
 */
export async function fetchPages(
  transport: Transport,
  context: AuthContext,
  request: PageRequest,
): Promise<PagedTable> {
  const rowLimit = clampInt(request.rowLimit, LIMITS.rows, 1, LIMITS.rows);
  const pageSize = clampInt(request.pageSize, DEFAULT_PAGE_SIZE, 1, rowLimit);
  const maxPages = Math.ceil(rowLimit / pageSize) + 1;
  let remainingBytes = transport.maxResponseBytes;

  const rows: Cell[][] = [];
  const warnings: DataWarning[] = [];
  let columnNames: string[] | undefined;
  let available: number | undefined;
  let sampled = false;
  let previous: string | undefined;
  let stop: "end" | "limit" | "repeated" | "mismatch" | "exhausted" = "exhausted";

  for (let page = 0; page < maxPages; page++) {
    const offset = rows.length;
    const size = Math.min(pageSize, rowLimit - offset);
    const response = await transport.request(context, {
      route: request.route,
      body: { ...request.body, data_format: "COMPACT", record_offset: offset, record_size: size },
      ...(request.signal ? { signal: request.signal } : {}),
      maxBytes: remainingBytes,
    });
    remainingBytes -= response.bytes.byteLength;
    const json = parseJson(response.bytes, request.endpoint);
    const content = request.select(json);
    checkContent(content, request.endpoint);

    if (columnNames === undefined) columnNames = [...content.column_names];
    else if (!sameNames(columnNames, content.column_names)) {
      throw new ThoughtSpotError("UPSTREAM_SCHEMA_UNSUPPORTED", {
        endpoint: request.endpoint,
        reason: "columns-changed-between-pages",
      });
    }
    if (content.sampling_ratio !== undefined && content.sampling_ratio < 1) sampled = true;
    if (content.available_data_row_count !== undefined) {
      available = content.available_data_row_count;
    }
    if (content.record_offset !== undefined && content.record_offset !== offset) {
      stop = "mismatch";
      break;
    }

    const pageRows = content.data_rows;
    const fingerprint = JSON.stringify(pageRows);
    if (pageRows.length > 0 && fingerprint === previous) {
      stop = "repeated";
      break;
    }
    previous = fingerprint;

    // Never take more rows than were asked for.
    for (const row of pageRows.slice(0, size)) rows.push(row);

    if (pageRows.length < size) {
      stop = "end";
      break;
    }
    if (available !== undefined && rows.length >= available) {
      stop = "end";
      break;
    }
    if (rows.length >= rowLimit) {
      stop = "limit";
      break;
    }
  }

  const returnedRows = rows.length;
  let totalRows: number | undefined;
  if (available !== undefined) {
    if (available >= returnedRows) totalRows = available;
    else {
      warnings.push({
        code: "row-count-inconsistent",
        message: "The data source reported fewer available rows than it returned.",
      });
    }
  }
  const withTotal = totalRows !== undefined ? { totalRows } : {};

  let completeness: Completeness;
  if (sampled) {
    completeness = { status: "partial", returnedRows, ...withTotal, reason: "sampling" };
    warnings.push({ code: "sampled", message: "The data source returned a sample of the rows." });
  } else if (stop === "repeated" || stop === "mismatch" || stop === "exhausted") {
    completeness = { status: "partial", returnedRows, ...withTotal, reason: "pagination" };
    warnings.push({
      code: stop === "repeated" ? "repeated-page" : "pagination-incomplete",
      message:
        stop === "repeated"
          ? "The data source returned the same page twice, so paging stopped early."
          : "Paging stopped before the end of the data.",
    });
  } else if (stop === "limit" && (totalRows === undefined || totalRows > returnedRows)) {
    completeness = { status: "partial", returnedRows, ...withTotal, reason: "limit" };
    warnings.push({
      code: "row-limit",
      message: `Showing the first ${returnedRows} rows; the limit is ${rowLimit}.`,
    });
  } else if (totalRows === returnedRows) {
    completeness = { status: "complete", returnedRows, totalRows: returnedRows };
  } else if (totalRows !== undefined) {
    completeness = { status: "partial", returnedRows, totalRows, reason: "upstream" };
    warnings.push({
      code: "upstream-partial",
      message: "The data source returned fewer rows than it reported as available.",
    });
  } else {
    // A short page without a reported total does not establish completeness.
    completeness = { status: "unknown", returnedRows };
  }

  return { columnNames: columnNames ?? [], rows, completeness, warnings };
}

function parseJson(bytes: Uint8Array, endpoint: EndpointCategory): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new ThoughtSpotError("UPSTREAM_SCHEMA_UNSUPPORTED", { endpoint, reason: "invalid-json" });
  }
}

function sameNames(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name, i) => name === b[i]);
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.min(Math.max(n, min), max);
}
