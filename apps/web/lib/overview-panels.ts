import type { OverviewPanel } from "@/components/chartpatch/analytics-overview/analytics-overview";

const meta = { schemaVersion: "1" as const };

/** Dashboard panels over registered fixture resources (apps/web/server/resources.ts). */
export const OVERVIEW_PANELS: OverviewPanel[] = [
  {
    id: "revenue",
    resource: "overview-revenue",
    className: "md:col-span-2",
    spec: {
      ...meta,
      id: "kpi-revenue",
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
      id: "kpi-orders",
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
      id: "kpi-aov",
      title: "Average order value",
      description: "Revenue ÷ orders",
      type: "kpi",
      value: "aov",
    },
  },
  {
    id: "trend",
    resource: "overview-monthly-revenue",
    className: "md:col-span-4",
    spec: {
      ...meta,
      id: "monthly-revenue",
      title: "Monthly revenue",
      type: "line",
      x: "month",
      measures: ["revenue"],
    },
  },
  {
    id: "regions",
    resource: "overview-revenue-by-region",
    className: "md:col-span-2",
    spec: {
      ...meta,
      id: "revenue-by-region",
      title: "Revenue by region",
      type: "bar",
      category: "region",
      measures: ["revenue"],
      orientation: "horizontal",
      stacking: "none",
    },
  },
  {
    id: "detail",
    resource: "overview-detail",
    className: "md:col-span-6",
    spec: {
      ...meta,
      id: "detail",
      title: "Detail",
      type: "table",
      columns: ["month", "region", "channel", "revenue", "orders"],
    },
  },
];
