"use client";

import { Patchboard, type PatchboardProps } from "@/components/chartpatch/patchboard/patchboard";
import { AskPanel } from "./ask-panel";
import {
  fetchPatchboardResource,
  fetchPatchboardUnderlyingDetail,
  PATCHBOARD_TENANTS,
} from "./fixtures";

const BOARD: Pick<PatchboardProps, "dimensions" | "kpis" | "tiles"> = {
  dimensions: [
    { id: "region", label: "Region", allLabel: "All regions" },
    { id: "channel", label: "Channel", allLabel: "All channels" },
    { id: "month", label: "Month", allLabel: "All months", temporal: true },
  ],
  kpis: [
    {
      id: "revenue",
      resourceKey: "kpi-revenue",
      title: "Revenue",
      measure: "revenue",
      noun: "revenue",
    },
    { id: "orders", resourceKey: "kpi-orders", title: "Orders", measure: "orders", noun: "orders" },
    {
      id: "aov",
      resourceKey: "kpi-aov",
      title: "Average order",
      measure: "aov",
      noun: "average order",
    },
  ],
  tiles: [
    {
      id: "region",
      resourceKey: "revenue-by-region",
      title: "Revenue by region",
      measure: "revenue",
      noun: "revenue",
      dimension: "region",
      chart: "bar",
    },
    {
      id: "channel",
      resourceKey: "revenue-by-channel",
      title: "Revenue by channel",
      measure: "revenue",
      noun: "revenue",
      dimension: "channel",
      chart: "donut",
    },
    {
      id: "monthly",
      resourceKey: "monthly-revenue",
      title: "Monthly revenue",
      measure: "revenue",
      noun: "revenue",
      dimension: "month",
      chart: "line",
      size: "full",
    },
  ],
};

/**
 * The studio around the neutral block: the site's ground, the push-rail inspector, and Patch.
 * The block itself knows none of them.
 */
export function PatchboardDemo() {
  return (
    <Patchboard
      {...BOARD}
      tenants={PATCHBOARD_TENANTS}
      fetchResource={fetchPatchboardResource}
      fetchUnderlyingDetail={fetchPatchboardUnderlyingDetail}
      devtools
      inspector="rail"
      storageKey="chartpatch-patchboard"
      askLabel="Ask Patch about"
      renderAsk={(mark) => <AskPanel mark={mark} />}
      // The compact page header sits above the board, so the rail leaves room for it.
      className="[--patchboard-offset:56px]"
    />
  );
}
