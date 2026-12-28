"use client";

import { ArrowUpRight, ChevronDown, ChevronUp, Moon, Sun } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type PreviewSurface = "light" | "dark";

export interface BlockPreviewFrameProps {
  item: string;
  title: string;
  note: string;
  /** Optional scroll-bounded height class for larger multi-chart blocks. */
  maxHeightClass?: string;
  /** Start collapsed behind a compact launch card (used for heavy multi-panel previews). */
  collapsible?: boolean;
  collapsedSummary?: string;
  liveHref?: string;
  children: React.ReactNode;
}

/**
 * Bounded, zero-iframe preview frame with a per-shelf Light / Dark surface switch.
 */
export function BlockPreviewFrame({
  item,
  title,
  note,
  maxHeightClass,
  collapsible = false,
  collapsedSummary,
  liveHref,
  children,
}: BlockPreviewFrameProps) {
  const [docDark, setDocDark] = React.useState(false);
  const [surfaceOverride, setSurfaceOverride] = React.useState<PreviewSurface | null>(null);
  const [expanded, setExpanded] = React.useState(!collapsible);

  React.useEffect(() => {
    const root = document.documentElement;
    const sync = () => setDocDark(root.classList.contains("dark"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  const activeSurface: PreviewSurface = surfaceOverride ?? (docDark ? "dark" : "light");
  const isDarkSurface = activeSurface === "dark";

  return (
    <div
      data-testid={`preview-frame-${item}`}
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-muted/50"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-card/70 px-3.5 py-2 text-xs">
        <span className="font-medium text-muted-foreground">Live preview · sample data</span>
        <div className="flex items-center gap-2">
          {expanded ? (
            <fieldset
              aria-label={`Preview theme for ${title}`}
              className="m-0 inline-flex items-center rounded-md border bg-muted/60 p-0.5"
            >
              <button
                type="button"
                aria-pressed={!isDarkSurface}
                onClick={() => setSurfaceOverride("light")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] font-medium transition-colors",
                  !isDarkSurface
                    ? "bg-secondary text-secondary-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Sun className="size-3" aria-hidden="true" />
                <span>Light</span>
              </button>
              <button
                type="button"
                aria-pressed={isDarkSurface}
                onClick={() => setSurfaceOverride("dark")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1 rounded-sm px-2 py-0.5 text-[11px] font-medium transition-colors",
                  isDarkSurface
                    ? "bg-secondary text-secondary-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Moon className="size-3" aria-hidden="true" />
                <span>Dark</span>
              </button>
            </fieldset>
          ) : null}

          {collapsible ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? (
                <>
                  <ChevronUp className="size-3.5" aria-hidden="true" />
                  <span>Hide preview</span>
                </>
              ) : (
                <>
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                  <span>Load interactive preview</span>
                </>
              )}
            </Button>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <div
          className={cn(
            "min-w-0 p-3 sm:p-4 transition-colors",
            isDarkSurface ? "dark bg-background text-foreground" : "bg-background/60",
            maxHeightClass,
          )}
        >
          {children}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm">
          <p className="max-w-xl text-xs leading-relaxed text-muted-foreground">
            {collapsedSummary ?? note}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={() => setExpanded(true)}>
              Load interactive preview
            </Button>
            {liveHref ? (
              <Link
                href={liveHref}
                className="inline-flex h-8 items-center gap-1 rounded-md border bg-card px-3 text-xs font-medium text-foreground hover:bg-accent"
              >
                <span>Open live</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-card/50 px-3.5 py-2 text-xs text-muted-foreground">
        <span>{note}</span>
        {liveHref ? (
          <Link
            href={liveHref}
            className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4 hover:no-underline"
          >
            <span>Open live</span>
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </div>
  );
}
