import type { WorkbenchPanel } from "@/components/chartpatch/analytics-workbench/analytics-workbench";

const meta = { schemaVersion: "1" as const };

/**
 * B2B marketing growth & funnel workbench panels backed by registered server resources
 * (`apps/web/server/resources.ts`). Showcases Chartpatch's four unique BI chart families:
 * funnel, dual-axis combo, ARR bridge waterfall, and diverging heatmap alongside trend KPIs.
 */
export const WORKBENCH_PANELS: WorkbenchPanel[] = [
  {
    id: "pipeline-kpi",
    resource: "marketing-qualified-pipeline",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-kpi-pipeline",
      title: "Qualified pipeline value",
      description: "Latest month · 6-month trend",
      type: "kpi",
      value: "pipeline",
      trend: { x: "month", value: "pipeline" },
    },
  },
  {
    id: "conversion-kpi",
    resource: "marketing-trial-conversion",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-kpi-conversion",
      title: "Trial-to-paid conversion rate",
      description: "Latest month · 6-month trend",
      type: "kpi",
      value: "win_rate",
      trend: { x: "month", value: "win_rate" },
    },
  },
  {
    id: "funnel",
    resource: "marketing-funnel",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-acquisition-funnel",
      title: "Acquisition funnel",
      description: "Prospects by lifecycle stage",
      type: "funnel",
      stage: "stage",
      value: "prospects",
      showConversion: true,
    },
  },
  {
    id: "combo",
    resource: "marketing-pipeline-combo",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-pipeline-combo",
      title: "Pipeline & win rate",
      description: "Monthly qualified pipeline vs conversion",
      type: "combo",
      category: "month",
      barMeasures: ["pipeline"],
      lineMeasures: ["win_rate"],
      dualAxis: true,
      barAxisLabel: "Pipeline (USD)",
      lineAxisLabel: "Win rate (%)",
    },
  },
  {
    id: "waterfall",
    resource: "marketing-arr-bridge",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-arr-bridge",
      title: "Quarterly ARR bridge",
      description: "Opening, deltas, and ending ARR",
      type: "waterfall",
      category: "step",
      value: "amount",
      roleField: "step_role",
    },
  },
  {
    id: "heatmap",
    resource: "marketing-channel-heatmap",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "wb-channel-heatmap",
      title: "Channel pipeline growth",
      description: "QoQ growth rate by channel",
      type: "heatmap",
      x: "quarter",
      y: "channel",
      value: "growth_rate",
      scale: "diverging",
    },
  },
];
