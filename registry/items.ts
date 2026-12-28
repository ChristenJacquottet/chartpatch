/**
 * Canonical registry manifest. `scripts/build-registry.ts` turns it into:
 * - `apps/web/public/r/*.json` (served registry; dependencies use the configured origin), and
 * - the root `registry.json` (GitHub registry; dependencies pinned to a Git ref).
 *
 * npm and registry dependencies are derived from each file's imports, so they cannot drift.
 */
export interface RegistryItemSource {
  name: string;
  type: "registry:block" | "registry:component" | "registry:theme";
  title: string;
  description: string;
  /**
   * Printed by the shadcn CLI after install. The CLI prints the messages of an item and all its
   * dependencies in install order, so `chart-card`, which every block uses, carries the banner
   * and each block adds its own `copied()` lines (docs/brand.md).
   */
  docs?: string;
  categories?: string[];
  files: string[];
  /** For a theme: the site stylesheet its colors come from, and the rules that hold them. */
  tokens?: {
    from: string;
    light: string;
    dark: string;
    only?: RegExp;
    /** Tokens the site has no use for, set in both modes from those it has. */
    also?: Record<string, string>;
  };
  meta?: Record<string, unknown>;
}

/** One face and one name per installed block, then how to use it. */
const copied = (name: string, usage: string) => `◗ ● ${name} copied to your repo\n    ${usage}`;

export const items: RegistryItemSource[] = [
  {
    name: "chartpatch-theme",
    type: "registry:theme",
    title: "Chartpatch theme",
    description: "Optional chart color tokens --chart-1 … --chart-12 for light and dark mode.",
    docs: "Optional. Chartpatch blocks work with any shadcn theme that defines --chart-1 … --chart-5.",
    categories: ["theme"],
    files: [],
    tokens: { from: "apps/web/app/globals.css", light: ":root", dark: ".dark", only: /^chart-/ },
  },
  {
    name: "chartpatch-lilac",
    type: "registry:theme",
    title: "Lilac theme",
    description:
      "The colors of the Chartpatch site as a full shadcn theme: surfaces, text, and chart tokens --chart-1 … --chart-12 for light and dark mode.",
    docs: "◗ ● Lilac is on\n    It replaced the shadcn color tokens in your CSS. Your version control has the old ones.",
    categories: ["theme"],
    files: [],
    tokens: {
      from: "apps/web/app/brand.css",
      light: "html:not(:has([data-neutral]))",
      dark: "html:not(:has([data-neutral])) .dark",
      also: {
        sidebar: "var(--card)",
        "sidebar-foreground": "var(--card-foreground)",
        "sidebar-primary": "var(--primary)",
        "sidebar-primary-foreground": "var(--primary-foreground)",
        "sidebar-accent": "var(--accent)",
        "sidebar-accent-foreground": "var(--accent-foreground)",
        "sidebar-border": "var(--border)",
        "sidebar-ring": "var(--ring)",
      },
    },
  },
  {
    name: "chart-data-table",
    type: "registry:component",
    title: "Chart data table",
    description:
      "Exact-value, paginated, keyboard-reachable table alternative for a Chartpatch chart.",
    categories: ["primitive"],
    files: ["registry/chartpatch/chart-data-table/chart-data-table.tsx"],
  },
  {
    name: "chart-defs",
    type: "registry:component",
    title: "Chart variant definitions",
    description:
      "SVG gradients, dot and hatch patterns, and a glow filter for the Chartpatch variant vocabulary; solid under forced colors.",
    categories: ["primitive"],
    files: ["registry/chartpatch/chart-defs/chart-defs.tsx"],
  },
  {
    name: "chart-toolbar",
    type: "registry:component",
    title: "Chart toolbar",
    description:
      "Type picker with disabled-with-reason options, palette and variant controls, Undo, and reset. Presentation only; never requests data.",
    categories: ["primitive"],
    files: ["registry/chartpatch/chart-toolbar/chart-toolbar.tsx"],
  },
  {
    name: "field-mapping",
    type: "registry:component",
    title: "Field mapping panel",
    description:
      "Explicit field assignment with incompatible fields disabled and the complete spec validated before it applies.",
    categories: ["primitive"],
    files: ["registry/chartpatch/field-mapping/field-mapping.tsx"],
  },
  {
    name: "chart-card",
    type: "registry:component",
    title: "Chart card",
    description:
      "Editable card chrome for Chartpatch charts: title, chart/table switch, loading skeleton, empty, error, stale, and source states.",
    docs: "▃▅█ chartpatch\n    rows sent to the model: 0",
    categories: ["primitive"],
    files: [
      "registry/chartpatch/chart-card/chart-card.tsx",
      "registry/chartpatch/chart-card/chart-states.tsx",
    ],
  },
  {
    name: "bar-basic",
    type: "registry:block",
    title: "Bar chart",
    description:
      "Categorical comparison from a zero baseline, vertical or horizontal, rendered from a validated Chartpatch dataset and ChartSpec.",
    docs: copied(
      "bar-basic",
      "Render <BarBasic dataset={dataset} spec={spec} />. Validate data at your server boundary; see the dataset contract in the Chartpatch docs.",
    ),
    categories: ["bar", "chart"],
    files: ["registry/chartpatch/bar-basic/bar-basic.tsx"],
    meta: {
      variants: ["default", "gradient", "dotted", "hatched", "glow"],
      fixture: "fixtures/datasets/revenue-by-region.json",
    },
  },
  {
    name: "chart-view",
    type: "registry:component",
    title: "Chart view",
    description: "Renders any validated ChartSpec with the Chartpatch block for its type.",
    categories: ["primitive"],
    files: ["registry/chartpatch/chart-view/chart-view.tsx"],
  },
  {
    name: "chart-insights",
    type: "registry:component",
    title: "Chart insights strip",
    description:
      "Deterministic, zero-LLM callout pills for validated chart takeaways. Browser-only; never sends row values to a model.",
    categories: ["primitive"],
    files: ["registry/chartpatch/chart-insights/chart-insights.tsx"],
  },
  {
    name: "analytics-workbench",
    type: "registry:block",
    title: "Analytics workbench",
    description:
      "AI + BI dashboard split view with KPIs, deterministic insight pills, click-to-focus zero-refetch edits with 10-step Undo, governed filters, Prompt Inspector, and live Chart Crimes sandbox.",
    docs: copied(
      "analytics-workbench",
      "Pass panels with application resource keys and an optional governed query function. Presentation edits run locally with zero refetch.",
    ),
    categories: ["dashboard", "chat", "block"],
    files: [
      "registry/chartpatch/analytics-workbench/analytics-workbench.tsx",
      "registry/chartpatch/analytics-workbench/workbench-crimes.tsx",
    ],
  },
  {
    name: "analytics-overview",
    type: "registry:block",
    title: "Analytics overview",
    description:
      "Dashboard with KPI cards, a trend, a breakdown, and a table, loaded through governed queries with a server-side region filter.",
    docs: copied(
      "analytics-overview",
      "Pass panels with application resource keys and a query function that calls your authorized server. The default calls POST /api/chartpatch/query.",
    ),
    categories: ["dashboard", "block"],
    files: ["registry/chartpatch/analytics-overview/analytics-overview.tsx"],
  },
  {
    name: "answer-card",
    type: "registry:block",
    title: "Answer card",
    description:
      "Narrative answer with an inline chart, chart/table switch, safe presentation controls with Undo, source, and a mapping fallback.",
    docs: copied(
      "answer-card",
      "Pass a validated ChartToolResult from @chartpatch/agent. Narrative text renders as plain text.",
    ),
    categories: ["chat", "block"],
    files: ["registry/chartpatch/answer-card/answer-card.tsx"],
  },
  {
    name: "analytics-chat",
    type: "registry:block",
    title: "Analytics chat",
    description:
      "assistant-ui thread with starter prompts, streaming status, plain-text narrative, inline Answer cards, Stop and Retry, and a fixture or live mode badge.",
    docs: copied(
      "analytics-chat",
      'Pass a ChatTransport from @chartpatch/assistant-ui (default: same-origin HTTP/SSE at /api/chartpatch). For demos use createScriptedTransport with mode="fixture". History is in memory only.',
    ),
    categories: ["chat", "block"],
    files: ["registry/chartpatch/analytics-chat/analytics-chat.tsx"],
  },
  ...blocks([
    [
      "bar-grouped",
      "Grouped bar chart",
      "Comparable series side by side within each category.",
      ["default", "gradient", "dotted", "hatched", "glow"],
      "retail-revenue-by-region-channel",
    ],
    [
      "bar-stacked",
      "Stacked bar chart",
      "Nonnegative additive parts stacked into a total; refuses percentages, averages, and negatives.",
      ["default", "gradient", "dotted", "hatched", "glow"],
      "retail-orders-by-month-channel",
    ],
    [
      "line-time-series",
      "Line chart",
      "One or several measures over time, in time order, with gaps for missing values.",
      ["default", "dashed", "glow"],
      "retail-monthly-revenue-by-region",
    ],
    [
      "area-time-series",
      "Area chart",
      "A single additive measure over time, filled from a zero baseline.",
      ["default", "gradient", "dotted", "hatched", "dashed", "glow"],
      "retail-monthly-orders",
    ],
    [
      "donut-share",
      "Donut chart",
      "Shares of a complete, positive total with at most eight slices.",
      ["default", "gradient", "hatched"],
      "retail-orders-by-channel",
    ],
    [
      "scatter-correlation",
      "Scatter chart",
      "Two numeric measures across records, with optional color groups.",
      ["default", "glow"],
      "retail-accounts",
    ],
    [
      "kpi-single",
      "KPI",
      "One validated value in large tabular numerals; never an implicit sum.",
      ["default", "gradient"],
      "retail-total-orders",
    ],
    [
      "kpi-trend",
      "KPI with trend",
      "The latest value, labeled as latest, with a sparkline of its history.",
      ["default", "gradient"],
      "retail-active-customers",
    ],
    [
      "data-table",
      "Data table",
      "Exact, unrounded values with unit formatting and 50-row pagination.",
      ["default"],
      "retail-detail",
    ],
    [
      "combo-bar-line",
      "Combo bar + line chart",
      "Bars from a zero baseline paired with lines, refusing unlabeled or deceptive dual axes.",
      ["default", "gradient", "dashed", "glow"],
      "retail-combo-revenue-margin",
    ],
    [
      "funnel-conversion",
      "Conversion funnel",
      "Ordered stage funnel with exact counts and deterministic step and overall conversion rates.",
      ["default", "gradient"],
      "retail-conversion-funnel",
    ],
    [
      "waterfall-variance",
      "Waterfall variance bridge",
      "Opening, delta, subtotal, and total steps with explicit role separation so totals never double-count.",
      ["default", "gradient", "hatched"],
      "retail-profit-bridge",
    ],
    [
      "heatmap-matrix",
      "Heatmap matrix",
      "Accessible 2D intensity grid with sequential and diverging ramps, arrow-key navigation, and table toggle.",
      ["default", "dotted"],
      "retail-region-quarter-heatmap",
    ],
  ]),
];

function blocks(defs: [string, string, string, string[], string][]): RegistryItemSource[] {
  return defs.map(([name, title, description, variants, fixture]) => ({
    name,
    type: "registry:block" as const,
    title,
    description,
    docs: copied(
      name,
      `Render with a validated Chartpatch dataset and spec. Example data: fixtures/datasets/${fixture}.json in the Chartpatch repository.`,
    ),
    categories: [name.split("-")[0]!, "chart"],
    files: [`registry/chartpatch/${name}/${name}.tsx`],
    meta: { variants, fixture: `fixtures/datasets/${fixture}.json` },
  }));
}
