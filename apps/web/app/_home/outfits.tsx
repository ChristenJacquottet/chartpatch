"use client";

import { type ChartSpec, VARIANTS, type Variant } from "@chartpatch/core";
import Link from "next/link";
import * as React from "react";
import { BrandIcon } from "@/components/brand/art";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import { CopyButton } from "@/components/copy-button";
import { type BlockName, EXAMPLES } from "@/lib/examples";
import { urlInstallCommand } from "@/lib/install";
import { cn } from "@/lib/utils";
import s from "./home.module.css";

/** Which block, how wide, and on which surface: the brand's ink, paper, or pink. */
const TILES: {
  block: BlockName;
  skin?: "dark" | "pink";
  span?: "wide" | "narrow";
  height?: number;
}[] = [
  { block: "bar-stacked", skin: "dark", span: "wide" },
  { block: "donut-share", span: "narrow" },
  { block: "bar-basic", skin: "pink", span: "narrow" },
  { block: "combo-bar-line", span: "wide" },
  { block: "waterfall-variance", skin: "dark", span: "wide" },
  { block: "funnel-conversion", span: "narrow" },
  // Taller than its four rows, a heatmap gives all the extra room to the first one.
  { block: "heatmap-matrix", span: "narrow", height: 160 },
  { block: "line-time-series", skin: "dark", span: "wide" },
];

export function Outfits() {
  const [look, setLook] = React.useState<Variant>("hatched");
  return (
    <section id="charts">
      <div className={s.in}>
        <h2>Same data. Different outfit.</h2>
        <p className={s.sub}>
          14 chart blocks on shadcn/ui, from bars and funnels to heatmaps and KPI cards. The source
          lands in your repo, so restyle it or tear it apart. Pick a look and watch who can wear it.
        </p>
        <fieldset className={s.chips}>
          <legend className="sr-only">Look</legend>
          {VARIANTS.map((v) => (
            <button
              key={v}
              type="button"
              className={s.chip}
              aria-pressed={v === look}
              onClick={() => setLook(v)}
            >
              {v === "default" ? "Plain" : v[0]!.toUpperCase() + v.slice(1)}
            </button>
          ))}
        </fieldset>
        <ul className={s.wardrobe}>
          {TILES.map(({ block, skin, span, height = 230 }) => {
            const { dataset, spec, variants, title } = EXAMPLES[block];
            const fits = variants.includes(look);
            const presentation = {
              ...spec.presentation,
              variant: fits ? look : ("default" as const),
              height,
            };
            return (
              <li
                key={block}
                className={cn(
                  s.tile,
                  span && s[span],
                  skin === "dark" && "dark",
                  skin === "pink" && s.pink,
                )}
              >
                <ChartView
                  block={block}
                  dataset={dataset}
                  spec={{ ...spec, presentation } as ChartSpec}
                  className="flex-1 border-0 shadow-none"
                />
                <div className={s.tag}>
                  <Link href={`/charts/${block}`}>{title}</Link>
                  <span>{fits ? null : `Doesn’t come in ${look}`}</span>
                  <CopyButton
                    text={urlInstallCommand(block)}
                    label={`Copy ${block}`}
                    compact
                    trackInstallCopy={{ item: block, surface: "home-outfits" }}
                  />
                </div>
              </li>
            );
          })}
          <li className={cn(s.tile, s.board)}>
            <BrandIcon name="dashboard" className="size-16 [--art-paper:var(--slab)]" />
            <div>
              <h3 className={s.boardTitle}>Need the whole board? Patchboard.</h3>
              <p>
                Right-click any mark to drill in, filter it out, or read the rows behind it. Then
                pin, set goals, and export. A v0.2 preview, live on sample data.
              </p>
            </div>
            <Link className={s.btn} href="/examples/patchboard">
              Open Patchboard
            </Link>
          </li>
        </ul>
        <div className={s.btns}>
          <Link href="/charts" className={s.btn}>
            Browse all 14 charts
          </Link>
          <Link href="/docs/theming" className={cn(s.btn, s.ghost)}>
            Steal our colors
          </Link>
        </div>
      </div>
    </section>
  );
}
