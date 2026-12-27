"use client";

import {
  AnalyticsWorkbench,
  type WorkbenchPanel,
} from "@/components/chartpatch/analytics-workbench/analytics-workbench";
import { WorkbenchCrimeTracker } from "@/components/workbench-crime-tracker";

const meta = { schemaVersion: "1" as const };

/**
 * Executive workbench panels backed by registered server resources (`apps/web/server/resources.ts`).
 * Governed Region filters query `POST /api/chartpatch/query`; presentation edits run locally.
 */
const WORKBENCH_PANELS: WorkbenchPanel[] = [
  {
    id: "revenue",
    resource: "overview-revenue",
    className: "md:col-span-2",
    spec: {
      ...meta,
      id: "wb-kpi-revenue",
      title: "Revenue",
      description: "Nov 2025 – Oct 2026",
      type: "kpi",
      value: "revenue",
    },
  },
  {
    id: "orders",
    resource: "overview-orders",
    className: "md:col-span-2",
    spec: {
      ...meta,
      id: "wb-kpi-orders",
      title: "Orders",
      description: "Nov 2025 – Oct 2026",
      type: "kpi",
      value: "orders",
    },
  },
  {
    id: "aov",
    resource: "overview-aov",
    className: "md:col-span-2",
    spec: {
      ...meta,
      id: "wb-kpi-aov",
      title: "Average order value",
      description: "Revenue ÷ orders",
      type: "kpi",
      value: "aov",
    },
  },
  {
    id: "regions",
    resource: "overview-revenue-by-region",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-revenue-by-region",
      title: "Revenue by region",
      type: "bar",
      category: "region",
      measures: ["revenue"],
      orientation: "vertical",
      stacking: "none",
    },
  },
  {
    id: "channels",
    resource: "overview-revenue-by-channel",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-revenue-by-channel",
      title: "Revenue by channel",
      type: "donut",
      category: "channel",
      value: "revenue",
    },
  },
  {
    id: "trend",
    resource: "overview-monthly-revenue",
    className: "md:col-span-6",
    spec: {
      ...meta,
      id: "wb-monthly-revenue",
      title: "Monthly revenue",
      type: "line",
      x: "month",
      measures: ["revenue"],
    },
  },
];

export function AnalyticsWorkbenchDemo() {
  return (
    <WorkbenchCrimeTracker>
      <AnalyticsWorkbench
        title="Retail executive workbench"
        panels={WORKBENCH_PANELS}
        regions={["East", "West", "Central"]}
        initialFocusedPanelId="regions"
      />
    </WorkbenchCrimeTracker>
  );
}
