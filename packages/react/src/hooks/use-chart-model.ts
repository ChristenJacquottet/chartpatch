import type { ChartDataset } from "@chartpatch/core";
import { useMemo } from "react";
import { buildChartModel, type ChartModel, type ChartModelOptions } from "../compiler/model.js";

/**
 * Everything a registry block needs to render: validated series data, a ChartConfig keyed by
 * series, formatters, accessible text, table rows, and structured issues. No layout or style.
 *
 * Memoized on the dataset identity, the spec value, and the format options. Theme changes do
 * not affect the model: colors are CSS variables, so they switch without re-rendering.
 */
export function useChartModel(
  dataset: ChartDataset,
  spec: unknown,
  options: ChartModelOptions = {},
): ChartModel {
  const specKey = JSON.stringify(spec);
  const { locale, timeZone } = options;
  return useMemo(
    () =>
      buildChartModel(dataset, spec, {
        ...(locale ? { locale } : {}),
        ...(timeZone ? { timeZone } : {}),
      }),
    [dataset, specKey, locale, timeZone],
  );
}
