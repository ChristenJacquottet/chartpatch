"use client";

import type { ChartDataset } from "@chartpatch/core";
import {
  AnalyticsWorkbench,
  type WorkbenchPanel,
  type WorkbenchQuery,
} from "@/components/chartpatch/analytics-workbench/analytics-workbench";
import { WorkbenchCrimeTracker } from "@/components/workbench-crime-tracker";
import comboFixture from "@/fixtures/datasets/retail-combo-revenue-margin.json";
import funnelFixture from "@/fixtures/datasets/retail-conversion-funnel.json";
import { PREVIEW_REGIONS, previewDataset } from "@/lib/overview-preview";

const meta = { schemaVersion: "1" as const };

const WORKBENCH_PREVIEW_PANELS: WorkbenchPanel[] = [
  {
    id: "revenue",
    resource: "overview-revenue",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-prev-revenue",
      title: "Revenue",
      description: "Nov 2025 – Oct 2026",
      type: "kpi",
      value: "revenue",
    },
  },
  {
    id: "orders",
    resource: "overview-orders",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-prev-orders",
      title: "Orders",
      description: "Nov 2025 – Oct 2026",
      type: "kpi",
      value: "orders",
    },
  },
  {
    id: "regions",
    resource: "overview-revenue-by-region",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-prev-regions",
      title: "Revenue by region",
      type: "bar",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    },
  },
  {
    id: "combo",
    resource: "preview-combo",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-prev-combo",
      title: "Revenue & gross margin",
      type: "combo",
      category: "quarter",
      barMeasures: ["revenue"],
      lineMeasures: ["gross_margin"],
      dualAxis: true,
      barAxisLabel: "Revenue (USD)",
      lineAxisLabel: "Gross margin (%)",
    },
  },
  {
    id: "funnel",
    resource: "preview-funnel",
    className: "md:col-span-6",
    spec: {
      ...meta,
      id: "wb-prev-funnel",
      title: "Checkout conversion funnel",
      type: "funnel",
      stage: "stage",
      value: "sessions",
      showConversion: true,
    },
  },
];

const workbenchPreviewQuery: WorkbenchQuery = async (resource, filters) => {
  if (resource === "preview-combo") return comboFixture as unknown as ChartDataset;
  if (resource === "preview-funnel") return funnelFixture as unknown as ChartDataset;
  return previewDataset(resource, filters.region);
};

/** In-browser preview of AnalyticsWorkbench on /blocks with zero network requests. */
export function AnalyticsWorkbenchPreview() {
  return (
    <WorkbenchCrimeTracker>
      <AnalyticsWorkbench
        title="Executive workbench preview"
        panels={WORKBENCH_PREVIEW_PANELS}
        regions={PREVIEW_REGIONS}
        initialFocusedPanelId="regions"
        query={workbenchPreviewQuery}
      />
    </WorkbenchCrimeTracker>
  );
}
