"use client";

import type { BarSpec } from "@chartpatch/core";
import { BarBasic, type BarBasicProps } from "@/components/chartpatch/bar-basic/bar-basic";

export const BAR_GROUPED_VARIANTS = ["default", "gradient", "dotted", "hatched", "glow"] as const;

/**
 * Comparable series side by side within each category, for example revenue by region and
 * channel. Pass a bar spec with `series` (one measure) or several measures with one unit.
 * The plot is the BarBasic JSX; edit either file.
 */
export function BarGrouped({ spec, ...props }: Omit<BarBasicProps, "spec"> & { spec: BarSpec }) {
  return (
    <BarBasic
      {...props}
      spec={{ ...spec, stacking: "none", presentation: { legend: "show", ...spec.presentation } }}
    />
  );
}
