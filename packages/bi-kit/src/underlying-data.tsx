"use client";

import {
  type ChartDataset,
  type FormatOptions,
  formatValue,
  isNumeric,
  type Scalar,
} from "@chartpatch/core";
import { type CSSProperties, type ReactElement, useEffect, useId, useMemo, useState } from "react";
import {
  downloadTextFile,
  exportDatasetCsv,
  exportDatasetJson,
  exportMarkdownTable,
} from "./export.js";
import { useBiFeatures } from "./features.js";

export interface MarkSelectionFilter {
  fieldId: string;
  value: Scalar;
  seriesFieldId?: string;
  seriesValue?: Scalar;
}

export interface FilterUnderlyingRowsOptions {
  search?: string;
  locale?: string;
}

export interface UnderlyingDataDrawerProps {
  open: boolean;
  onClose: () => void;
  dataset: ChartDataset;
  selection?: MarkSelectionFilter | null;
  title?: string;
  locale?: string;
  pageSize?: number;
  enableExport?: boolean;
  enabled?: boolean;
  onExport?: (format: "csv" | "json" | "markdown", content: string, filename: string) => void;
  className?: string;
  style?: CSSProperties;
}

/**
 * Filters a dataset to the rows behind a clicked chart mark (dimension + optional series)
 * and optional case-insensitive substring search across raw and formatted values.
 * Updates `completeness.returnedRows` truthfully without mutating or re-aggregating rows.
 */
export function filterUnderlyingRows(
  dataset: ChartDataset,
  selection?: MarkSelectionFilter | null,
  options: FilterUnderlyingRowsOptions = {},
): ChartDataset {
  const fieldIds = new Set(dataset.fields.map((field) => field.id));
  const needle = options.search?.trim().toLowerCase() ?? "";
  const formatOptions: FormatOptions = options.locale ? { locale: options.locale } : {};

  const matchPrimary =
    selection !== undefined && selection !== null && fieldIds.has(selection.fieldId);
  const matchSeries =
    selection !== undefined &&
    selection !== null &&
    selection.seriesFieldId !== undefined &&
    selection.seriesValue !== undefined &&
    fieldIds.has(selection.seriesFieldId);

  if (!matchPrimary && !matchSeries && needle.length === 0) {
    return dataset;
  }

  const rows = dataset.rows.filter((row) => {
    if (matchPrimary && selection && !Object.is(row[selection.fieldId], selection.value)) {
      return false;
    }
    if (
      matchSeries &&
      selection?.seriesFieldId !== undefined &&
      !Object.is(row[selection.seriesFieldId], selection.seriesValue)
    ) {
      return false;
    }
    if (needle.length === 0) return true;

    return dataset.fields.some((field) => {
      const raw = row[field.id];
      if (raw !== null && raw !== undefined && String(raw).toLowerCase().includes(needle)) {
        return true;
      }
      return formatValue(field, raw, formatOptions).toLowerCase().includes(needle);
    });
  });

  const completeness: ChartDataset["completeness"] =
    dataset.completeness.status === "complete"
      ? {
          ...dataset.completeness,
          returnedRows: rows.length,
          totalRows: rows.length,
        }
      : {
          ...dataset.completeness,
          returnedRows: rows.length,
          ...(dataset.completeness.totalRows !== undefined &&
          dataset.completeness.totalRows >= rows.length
            ? { totalRows: dataset.completeness.totalRows }
            : {}),
        };

  return {
    ...dataset,
    rows,
    completeness,
  };
}

function buildSliceSummary(
  dataset: ChartDataset,
  selection: MarkSelectionFilter | null | undefined,
  rowCount: number,
  formatOptions: FormatOptions,
): string {
  const countLabel = `${rowCount} matching ${rowCount === 1 ? "row" : "rows"}`;
  if (!selection) return countLabel;

  const parts: string[] = [];
  const primaryField = dataset.fields.find((f) => f.id === selection.fieldId);
  const primaryLabel = primaryField?.label || selection.fieldId;
  const primaryValue = primaryField
    ? formatValue(primaryField, selection.value, formatOptions)
    : selection.value === null
      ? "—"
      : String(selection.value);
  parts.push(`${primaryLabel}: ${primaryValue}`);

  if (selection.seriesFieldId !== undefined && selection.seriesValue !== undefined) {
    const seriesField = dataset.fields.find((f) => f.id === selection.seriesFieldId);
    const seriesLabel = seriesField?.label || selection.seriesFieldId;
    const seriesValue = seriesField
      ? formatValue(seriesField, selection.seriesValue, formatOptions)
      : selection.seriesValue === null
        ? "—"
        : String(selection.seriesValue);
    parts.push(`${seriesLabel}: ${seriesValue}`);
  }

  parts.push(countLabel);
  return parts.join(" · ");
}

function sanitizeFilename(base: string): string {
  return (
    base
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "underlying-data"
  );
}

const overlayStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 50,
  display: "flex",
  justifyContent: "flex-end",
};

const backdropButtonStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  border: "none",
  padding: 0,
  margin: 0,
  backgroundColor: "rgba(15, 23, 42, 0.45)",
  cursor: "pointer",
};

const dialogStyle: CSSProperties = {
  position: "relative",
  zIndex: 1,
  display: "flex",
  flexDirection: "column",
  width: "min(760px, 100vw)",
  maxHeight: "100vh",
  height: "100%",
  backgroundColor: "var(--card, #ffffff)",
  color: "var(--card-foreground, #111827)",
  borderLeft: "1px solid var(--border, #e5e7eb)",
  boxShadow: "0 20px 50px rgba(0, 0, 0, 0.25)",
  overflow: "hidden",
};

const headerStyle: CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "12px",
  padding: "16px 20px",
  borderBottom: "1px solid var(--border, #e5e7eb)",
};

const titleStyle: CSSProperties = {
  margin: 0,
  fontSize: "16px",
  fontWeight: 600,
  color: "var(--card-foreground, #111827)",
};

const sliceBadgeStyle: CSSProperties = {
  display: "inline-block",
  marginTop: "6px",
  padding: "2px 8px",
  borderRadius: "9999px",
  border: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--muted, #f3f4f6)",
  color: "var(--card-foreground, #111827)",
  fontSize: "12px",
  fontWeight: 500,
};

const toolbarStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "8px",
  padding: "12px 20px",
  borderBottom: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--muted, #f3f4f6)",
};

const searchInputStyle: CSSProperties = {
  flex: "1 1 200px",
  minWidth: "160px",
  padding: "6px 10px",
  borderRadius: "6px",
  border: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--card, #ffffff)",
  color: "var(--card-foreground, #111827)",
  fontSize: "13px",
};

const actionButtonStyle: CSSProperties = {
  padding: "6px 10px",
  borderRadius: "6px",
  border: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--card, #ffffff)",
  color: "var(--card-foreground, #111827)",
  fontSize: "12px",
  fontWeight: 500,
  cursor: "pointer",
  lineHeight: 1.3,
};

const tableContainerStyle: CSSProperties = {
  flex: 1,
  overflow: "auto",
  padding: "0 20px",
};

const tableStyle: CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: "13px",
};

const thStyle: CSSProperties = {
  position: "sticky",
  top: 0,
  padding: "10px 8px",
  borderBottom: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--card, #ffffff)",
  color: "var(--muted-foreground, #4b5563)",
  fontWeight: 600,
  whiteSpace: "nowrap",
};

const tdStyle: CSSProperties = {
  padding: "8px",
  borderBottom: "1px solid var(--border, #e5e7eb)",
  color: "var(--card-foreground, #111827)",
  verticalAlign: "top",
};

const footerStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  padding: "12px 20px",
  borderTop: "1px solid var(--border, #e5e7eb)",
  backgroundColor: "var(--card, #ffffff)",
  fontSize: "12px",
  color: "var(--muted-foreground, #4b5563)",
};

const paginationGroupStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
};

/**
 * Accessible slide-over dialog showing the exact underlying rows for a chart or mark selection,
 * with live search, pagination, and one-click formula-safe CSV, JSON, and Markdown exports.
 */
export function UnderlyingDataDrawer({
  open,
  onClose,
  dataset,
  selection = null,
  title = "Underlying data",
  locale,
  pageSize = 25,
  enableExport,
  enabled,
  onExport,
  className,
  style,
}: UnderlyingDataDrawerProps): ReactElement | null {
  const features = useBiFeatures();
  const isEnabled = enabled ?? features.underlyingData;
  const canExport = enableExport ?? features.exportData;
  const titleId = useId();

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);

  const selectionKey = selection
    ? [
        selection.fieldId,
        String(selection.value),
        selection.seriesFieldId ?? "",
        String(selection.seriesValue ?? ""),
      ].join(":")
    : "";
  const resetKey = `${open ? "1" : "0"}|${dataset.id}|${selectionKey}`;
  const [lastResetKey, setLastResetKey] = useState(resetKey);

  if (lastResetKey !== resetKey) {
    setLastResetKey(resetKey);
    setSearch("");
    setPage(0);
  }

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const formatOptions = useMemo<FormatOptions>(() => (locale ? { locale } : {}), [locale]);

  const filtered = useMemo(
    () =>
      filterUnderlyingRows(dataset, selection, {
        search,
        ...(locale ? { locale } : {}),
      }),
    [dataset, selection, search, locale],
  );

  if (!open || !isEnabled) return null;

  const effectivePageSize = Math.max(1, Math.trunc(pageSize));
  const totalRows = filtered.rows.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / effectivePageSize));
  const safePage = Math.min(page, totalPages - 1);
  const startIndex = safePage * effectivePageSize;
  const pageRows = filtered.rows.slice(startIndex, startIndex + effectivePageSize);
  const sliceSummary = buildSliceSummary(dataset, selection, totalRows, formatOptions);
  const fileBase = sanitizeFilename(dataset.id || title);
  const rangeEnd = Math.min(startIndex + effectivePageSize, totalRows);
  const rangeLabel =
    totalRows === 0 ? "Showing 0 rows" : `Showing ${startIndex + 1}–${rangeEnd} of ${totalRows}`;

  const handleExportCsv = () => {
    const filename = `${fileBase}.csv`;
    const content = exportDatasetCsv(filtered);
    downloadTextFile(filename, content, "text/csv;charset=utf-8");
    onExport?.("csv", content, filename);
  };

  const handleExportJson = () => {
    const filename = `${fileBase}.json`;
    const content = exportDatasetJson(filtered, { pretty: true });
    downloadTextFile(filename, content, "application/json;charset=utf-8");
    onExport?.("json", content, filename);
  };

  const handleExportMarkdown = () => {
    const filename = `${fileBase}.md`;
    const content = exportMarkdownTable(filtered, locale ? { locale } : undefined);
    downloadTextFile(filename, content, "text/markdown;charset=utf-8");
    onExport?.("markdown", content, filename);
  };

  return (
    <div style={overlayStyle}>
      <button
        type="button"
        aria-label="Close underlying data backdrop"
        tabIndex={-1}
        onClick={onClose}
        style={backdropButtonStyle}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={className}
        style={{ ...dialogStyle, ...style }}
      >
        <div style={headerStyle}>
          <div>
            <h2 id={titleId} style={titleStyle}>
              {title}
            </h2>
            <div style={sliceBadgeStyle}>{sliceSummary}</div>
          </div>
          <button type="button" onClick={onClose} style={actionButtonStyle}>
            Close
          </button>
        </div>

        <div style={toolbarStyle}>
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }}
            placeholder="Search rows..."
            aria-label="Search underlying rows"
            style={searchInputStyle}
          />
          {canExport ? (
            <div style={{ display: "inline-flex", gap: "6px", flexWrap: "wrap" }}>
              <button type="button" onClick={handleExportCsv} style={actionButtonStyle}>
                Export CSV
              </button>
              <button type="button" onClick={handleExportJson} style={actionButtonStyle}>
                Export JSON
              </button>
              <button type="button" onClick={handleExportMarkdown} style={actionButtonStyle}>
                Export Markdown
              </button>
            </div>
          ) : null}
        </div>

        <div style={tableContainerStyle}>
          <table style={tableStyle}>
            <thead>
              <tr>
                {filtered.fields.map((field) => (
                  <th
                    key={field.id}
                    scope="col"
                    style={{
                      ...thStyle,
                      textAlign: isNumeric(field) ? "right" : "left",
                    }}
                  >
                    {field.label || field.id}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={Math.max(1, filtered.fields.length)}
                    style={{
                      ...tdStyle,
                      textAlign: "center",
                      color: "var(--muted-foreground, #4b5563)",
                      padding: "24px 8px",
                    }}
                  >
                    No matching rows.
                  </td>
                </tr>
              ) : (
                pageRows.map((row, rowIndex) => (
                  <tr key={startIndex + rowIndex}>
                    {filtered.fields.map((field) => {
                      const numeric = isNumeric(field);
                      return (
                        <td
                          key={field.id}
                          style={{
                            ...tdStyle,
                            textAlign: numeric ? "right" : "left",
                            fontVariantNumeric: numeric ? "tabular-nums" : undefined,
                          }}
                        >
                          {formatValue(field, row[field.id], formatOptions)}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div style={footerStyle}>
          <span>{rangeLabel}</span>
          <div style={paginationGroupStyle}>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={safePage <= 0}
              style={{
                ...actionButtonStyle,
                opacity: safePage <= 0 ? 0.5 : 1,
                cursor: safePage <= 0 ? "not-allowed" : "pointer",
              }}
            >
              Previous
            </button>
            <span>
              Page {safePage + 1} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={safePage >= totalPages - 1}
              style={{
                ...actionButtonStyle,
                opacity: safePage >= totalPages - 1 ? 0.5 : 1,
                cursor: safePage >= totalPages - 1 ? "not-allowed" : "pointer",
              }}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
