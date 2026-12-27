"use client";

import { type ChartSpec, VARIANTS, type Variant } from "@chartpatch/core";
import Link from "next/link";
import * as React from "react";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import { CopyButton } from "@/components/copy-button";
import { type BlockName, EXAMPLES } from "@/lib/examples";
import { urlInstallCommand } from "@/lib/install";
import { cn } from "@/lib/utils";
import s from "./home.module.css";

/** Which block, how wide, and on which surface: the brand's ink, paper, or pink. */
const TILES: { block: BlockName; skin?: "dark" | "pink"; span?: "wide" | "narrow" }[] = [
  { block: "bar-stacked", skin: "dark", span: "wide" },
  { block: "donut-share", span: "narrow" },
  { block: "bar-basic", skin: "pink" },
  { block: "line-time-series" },
  { block: "scatter-correlation", skin: "dark" },
  { block: "area-time-series", span: "narrow" },
  { block: "bar-grouped", skin: "dark", span: "wide" },
];

export function Outfits() {
  const [look, setLook] = React.useState<Variant>("hatched");
  return (
    <section id="charts">
      <div className={s.in}>
        <h2>Same data. Different outfit.</h2>
        <p className={s.sub}>
          Ten blocks on shadcn/ui and Recharts, from bars to KPI cards. The source lands in your
          repo, so restyle it or tear it apart. Pick a look and watch who can wear it.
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
          {TILES.map(({ block, skin, span }) => {
            const { dataset, spec, variants, title } = EXAMPLES[block];
            const fits = variants.includes(look);
            const presentation = {
              ...spec.presentation,
              variant: fits ? look : ("default" as const),
              height: 230,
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
        </ul>
        <div className={s.btns}>
          <Link href="/charts" className={s.btn}>
            Browse all ten charts
          </Link>
          <Link href="/docs/theming" className={cn(s.btn, s.ghost)}>
            Steal our colors
          </Link>
        </div>
      </div>
    </section>
  );
}
