"use client";

import Link from "next/link";
import * as React from "react";
import { BrandIcon } from "@/components/brand/art";
import { Live } from "@/components/brand/live";
import { ChartView as BlockView } from "@/components/chartpatch/chart-view/chart-view";
import type { IconName } from "@/lib/brand/art";
import { BLOCKS, EXAMPLES } from "@/lib/examples";

const FAMILIES = [
  "all",
  "bar",
  "line",
  "area",
  "donut",
  "scatter",
  "combo",
  "funnel",
  "waterfall",
  "heatmap",
  "kpi",
  "table",
] as const;

const FAMILY_ICON: Record<(typeof FAMILIES)[number], IconName> = {
  all: "gallery",
  bar: "bar",
  line: "line",
  area: "area",
  donut: "donut",
  scatter: "scatter",
  combo: "dashboard",
  funnel: "stacked",
  waterfall: "grouped",
  heatmap: "gallery",
  kpi: "kpi",
  table: "table",
};

export function Gallery() {
  const [query, setQuery] = React.useState("");
  const [family, setFamily] = React.useState<(typeof FAMILIES)[number]>("all");
  const q = query.trim().toLowerCase();
  const shown = BLOCKS.map((b) => EXAMPLES[b]).filter(
    (e) =>
      (family === "all" || e.family === family) &&
      (!q || `${e.name} ${e.title} ${e.summary}`.toLowerCase().includes(q)),
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-2 sm:max-w-xs">
          <span className="sr-only">Search charts</span>
          <input
            type="search"
            placeholder="Search charts"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-9 w-full rounded-md border bg-background px-3 text-sm"
          />
        </label>
        <fieldset className="m-0 flex flex-wrap gap-1 border-0 p-0">
          <legend className="sr-only">Family</legend>
          {FAMILIES.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={family === f}
              onClick={() => setFamily(f)}
              className="flex items-center gap-2 rounded-lg border bg-card px-3 py-1.5 text-sm font-medium [--art-paper:var(--card)] hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:[--art-paper:var(--primary)] dark:aria-pressed:[--patch:var(--card)]"
            >
              <BrandIcon name={FAMILY_ICON[f]} className="size-5" />
              {f === "kpi" ? "KPI" : f[0]!.toUpperCase() + f.slice(1)}
            </button>
          ))}
        </fieldset>
      </div>
      <p className="sr-only" aria-live="polite">
        {shown.length} charts shown
      </p>
      <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((e) => (
          <li key={e.name} className="grid grid-rows-[1fr_auto] gap-2">
            {/* One preview height for every card so rows line up; the detail page shows each spec as authored. */}
            <BlockView
              block={e.name}
              dataset={e.dataset}
              spec={
                {
                  ...e.spec,
                  presentation: { ...e.spec.presentation, height: 180 },
                } as typeof e.spec
              }
              size="sm"
              className="h-full"
            />
            <Link
              href={`/charts/${e.name}`}
              className="text-sm font-medium underline-offset-4 hover:underline"
            >
              {e.title}{" "}
              <span className="font-normal text-muted-foreground">
                · {e.variants.length} variants
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {shown.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-10">
          <Live mood="puzzled" watch idle className="size-36" />
          <p className="text-muted-foreground">No charts match.</p>
        </div>
      ) : null}
    </div>
  );
}
