import { allBlogPosts } from "@/lib/blog";
import { allDocs, docHref, OPTIONAL_DOCS } from "@/lib/docs";
import { BLOCKS, EXAMPLES } from "@/lib/examples";
import { installCommand, namespaceConfig, urlInstallCommand } from "@/lib/install";
import { SITE_DESCRIPTION } from "@/lib/site";
import { siteUrl } from "@/lib/site-url";

export const dynamic = "force-static";

/** llms.txt per llmstxt.org: H1, summary, then linked Markdown pages. */
export function GET() {
  const site = siteUrl() ?? "";
  const docs = allDocs();
  const docLine = (d: (typeof docs)[number]) =>
    `- [${d.title}](${site}${docHref(d.slug) === "/docs" ? "/docs/index" : docHref(d.slug)}.md): ${d.description}`;
  const body = [
    "# Chartpatch",
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    `- Install any item with one command: \`${urlInstallCommand("<item>")}\`. Or add \`${namespaceConfig()}\` to \`components.json\` and run \`${installCommand("<item>")}\`.`,
    "- Blocks are copied into the project and owned by it. Validation, formatting, and edits live in `@chartpatch/core` and `@chartpatch/react`.",
    "- For a model that charts data, `chartTool()` from `@chartpatch/ai-sdk` returns the full result to the UI and a row-free summary to the model (`toModelOutput`): field metadata and counts, never row values.",
    "- `validateChart` checks a ChartSpec against its dataset and rejects charts that would misstate it (summed duplicates, stacked percentages, a donut over a partial total).",
    "- Presentation edits (type, palette, variant, sort) apply to the spec without a new data request, with a 10-step Undo.",
    "- Packages: `@chartpatch/core`, `@chartpatch/react`, `@chartpatch/agent`, `@chartpatch/ai-sdk`, `@chartpatch/assistant-ui`, `@chartpatch/mcp`. Status: 0.1 preview.",
    "",
    "## Docs",
    "",
    ...docs.filter((d) => !OPTIONAL_DOCS.includes(d.slug)).map(docLine),
    "",
    "## Charts",
    "",
    ...BLOCKS.map(
      (b) => `- [${EXAMPLES[b].title}](${site}/charts/${b}.md): ${EXAMPLES[b].summary}`,
    ),
    "",
    "## Examples",
    "",
    `- [Workbench example](${site}/examples/workbench): split-view AI + dashboard workbench with deterministic insights, Prompt Inspector, and 5 interactive Chart Crimes`,
    `- [Liveboard example](${site}/examples/liveboard): interactive BI Liveboard with toggleable drill-down, cross-filtering, pinning, underlying data drawer, formula-safe exports, and tenant-safe SWR cache telemetry`,
    `- [High-density Canvas example](${site}/examples/high-density): 50,000-point opt-in Apache ECharts browser demo with client Canvas & SVG rendering toggle (Node.js SSR SVG is provided separately via \`renderChartToSvg\` in \`@chartpatch/echarts\`)`,
    `- [Chat example](${site}/examples/chat): a scripted analytics chat with inline, editable answer cards`,
    `- [Dashboard example](${site}/examples/dashboard): KPI cards, a trend, a breakdown, and a table behind a query gateway`,
    `- [Blocks](${site}/blocks): live previews of \`analytics-workbench\`, \`analytics-overview\`, \`answer-card\`, and \`analytics-chat\``,
    `- [Studio](${site}/playground): map fields, switch chart types and variants, and export a ChartSpec`,
    "",
    "## Blog",
    "",
    ...allBlogPosts().map((p) => `- [${p.title}](${site}/blog/${p.slug}.md): ${p.description}`),
    "",
    "## Optional",
    "",
    `- [Full docs in one file](${site}/llms-full.txt)`,
    `- [ChartSpec JSON Schema](${site}/schema/v1/chart-spec.json)`,
    `- [ChartDataset JSON Schema](${site}/schema/v1/chart-dataset.json)`,
    `- [ChartToolResult JSON Schema](${site}/schema/v1/chart-tool-result.json)`,
    ...docs.filter((d) => OPTIONAL_DOCS.includes(d.slug)).map(docLine),
    "",
  ].join("\n");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
