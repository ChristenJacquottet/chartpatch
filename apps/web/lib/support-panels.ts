import type { OverviewPanel } from "@/components/chartpatch/analytics-overview/analytics-overview";

const meta = { schemaVersion: "1" as const };

/**
 * Multi-tenant support operations panels backed by registered server resources
 * (`apps/web/server/resources.ts`). Used on `/examples/dashboard` to show server-enforced RBAC.
 */
export const SUPPORT_PANELS: OverviewPanel[] = [
  {
    id: "open-tickets",
    resource: "support-open-tickets-trend",
    className: "md:col-span-2",
    spec: {
      ...meta,
      id: "support-kpi-open",
      title: "Open tickets",
      description: "Active queue · 8-week trend",
      type: "kpi",
      value: "open_tickets",
      trend: { x: "week", value: "open_tickets" },
    },
  },
  {
    id: "first-response",
    resource: "support-first-response-trend",
    className: "md:col-span-2",
    spec: {
      ...meta,
      id: "support-kpi-response",
      title: "Median first response",
      description: "Target under 20m · 8-week trend",
      type: "kpi",
      value: "first_response_sec",
      trend: { x: "week", value: "first_response_sec" },
    },
  },
  {
    id: "csat",
    resource: "support-csat-trend",
    className: "md:col-span-2",
    spec: {
      ...meta,
      id: "support-kpi-csat",
      title: "CSAT score",
      description: "Post-resolution survey · 8-week trend",
      type: "kpi",
      value: "csat_score",
      trend: { x: "week", value: "csat_score" },
    },
  },
  {
    id: "queues",
    resource: "support-tickets-by-queue",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "support-by-queue",
      title: "Tickets by queue",
      description: "Latest week open volume",
      type: "bar",
      category: "queue",
      measures: ["open_tickets"],
      orientation: "horizontal",
      stacking: "none",
    },
  },
  {
    id: "regions",
    resource: "support-tickets-by-region",
    className: "md:col-span-3",
    spec: {
      ...meta,
      id: "support-by-region",
      title: "Tickets by region",
      description: "Latest week open volume",
      type: "bar",
      category: "region",
      measures: ["open_tickets"],
      orientation: "vertical",
      stacking: "none",
    },
  },
  {
    id: "volume",
    resource: "support-weekly-volume",
    className: "md:col-span-6",
    spec: {
      ...meta,
      id: "support-weekly-volume",
      title: "Weekly ticket volume",
      description: "Open vs resolved tickets by week",
      type: "line",
      x: "week",
      measures: ["open_tickets", "resolved_tickets"],
    },
  },
];
