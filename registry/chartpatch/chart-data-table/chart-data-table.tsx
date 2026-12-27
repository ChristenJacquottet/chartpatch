"use client";

import type { TableModel } from "@chartpatch/react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

export interface ChartDataTableProps {
  table: TableModel;
  /** Names the table and its scrollable region for assistive technology. */
  caption: string;
  pageSize?: number;
  /** Fill exactly this many CSS px and scroll the rows inside. Without it, the table grows to 420 px. */
  height?: number | undefined;
  className?: string;
}

/**
 * Exact-value alternative to a chart. Values are pre-formatted by `useChartModel` without
 * rounding. Pagination is client-side over rows that were already authorized.
 */
export function ChartDataTable({
  table,
  caption,
  pageSize = 50,
  height,
  className,
}: ChartDataTableProps) {
  const [page, setPage] = React.useState(0);
  const pages = Math.max(1, Math.ceil(table.rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  const rows = table.rows.slice(current * pageSize, (current + 1) * pageSize);

  return (
    <div className={cn("flex flex-col gap-2", className)} style={{ height }}>
      <section
        className={cn(
          "overflow-auto rounded-md border",
          // This section scrolls, not the primitive's own wrapper, or the header could not stick.
          "[&>[data-slot=table-container]]:overflow-visible",
          height === undefined ? "max-h-[420px]" : "min-h-0 flex-1",
          // A KPI card is short: tighten the rows so one of them always fits.
          height !== undefined && height < 120 && "[&_td]:py-1 [&_th]:h-8",
        )}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard reachable
        tabIndex={0}
        aria-label={caption}
      >
        <Table className="tabular-nums">
          <TableCaption className="sr-only">
            {caption}
            {table.partialSummary ? `. ${table.partialSummary}` : ""}
          </TableCaption>
          {/* A pinned header leaves its row's border behind, so it draws the line itself. */}
          <TableHeader className="sticky top-0 z-10 bg-card after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-border [&_tr]:border-transparent">
            <TableRow>
              {table.columns.map((c) => (
                <TableHead
                  key={c.id}
                  scope="col"
                  className={cn("whitespace-normal", c.align === "right" && "text-right")}
                >
                  {c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={Math.max(1, table.columns.length)}
                  className="text-center text-muted-foreground"
                >
                  No rows
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.key}>
                  {row.cells.map((cell, i) => (
                    <TableCell
                      key={table.columns[i]?.id ?? i}
                      className={cn(
                        "whitespace-normal break-words",
                        table.columns[i]?.align === "right" && "text-right",
                      )}
                    >
                      {cell.raw === null ? (
                        <>
                          <span aria-hidden="true">{cell.text}</span>
                          <span className="sr-only">No value</span>
                        </>
                      ) : (
                        cell.text
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </section>
      {pages > 1 ? (
        <nav
          className="flex items-center justify-end gap-2 text-xs text-muted-foreground"
          aria-label={`${caption} pages`}
        >
          <span aria-live="polite">
            Rows {current * pageSize + 1}–{Math.min(table.rows.length, (current + 1) * pageSize)} of{" "}
            {table.rows.length}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage(current - 1)}
            disabled={current === 0}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage(current + 1)}
            disabled={current >= pages - 1}
          >
            Next
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
