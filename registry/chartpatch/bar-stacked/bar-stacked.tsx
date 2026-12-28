"use client";

import type { BarSpec } from "@chartpatch/core";
import { BarBasic, type BarBasicProps } from "@/components/chartpatch/bar-basic/bar-basic";

export const BAR_STACKED_VARIANTS = ["default", "gradient", "dotted", "hatched", "glow"] as const;

/**
 * Nonnegative additive parts stacked into a total, for example orders by channel per month.
 * Validation refuses percentages, averages, mixed units, and negative values (SPEC.md §8).
 * Set `showSegmentLabels` to write each value inside its segment.
 */
export function BarStacked({ spec, ...props }: Omit<BarBasicProps, "spec"> & { spec: BarSpec }) {
  return (
    <BarBasic
      {...props}
      spec={{ ...spec, stacking: "normal", presentation: { legend: "show", ...spec.presentation } }}
    />
  );
}
