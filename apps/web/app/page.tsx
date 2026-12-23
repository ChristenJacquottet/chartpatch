import Link from "next/link";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import { InstallTabs } from "@/components/install-tabs";
import { Button } from "@/components/ui/button";
import { EXAMPLES } from "@/lib/examples";
import { registryStats } from "@/lib/registry-stats";
import { GITHUB_URL } from "@/lib/site";

const PILLARS = [
  {
    title: "Rows never reach the model",
    body: (
      <>
        <code>chartTool()</code> for the Vercel AI SDK hands your UI the full result and hands the
        model a row-free summary through <code>toModelOutput</code>: field names, types, and counts.
        The model picks a chart; it never receives a row to quote and has no way to supply one.
      </>
    ),
  },
  {
    title: "Charts that refuse to mislead",
    body: (
      <>
        <code>validateChart</code> checks every spec against its data: duplicate categories are
        never summed, percentages never stack, a donut needs a complete total. A spec that does not
        fit shows the reason and the exact-value table instead of a wrong chart.
      </>
    ),
  },
  {
    title: "Edit without refetching",
    body: (
      <>
        &ldquo;Show it as bars&rdquo; is a presentation edit. Type, palette, variant, and sort
        change the spec in place with zero data requests, and a 10-step Undo walks them back.
      </>
    ),
  },
  {
    title: "Agent-native by default",
    body: (
      <>
        Coding agents can read <code>/llms.txt</code>, Markdown versions of the docs and chart
        detail pages, and JSON Schemas for ChartSpec and ChartToolResult.
      </>
    ),
  },
];

const DEMOS = [
  {
    href: "/examples/chat",
    title: "Chat demo",
    body: "Ask a question, get a streamed answer with an inline chart, then restyle it without a new query.",
    action: "Open the chat",
  },
  {
    href: "/examples/dashboard",
    title: "Dashboard demo",
    body: "KPI cards, a trend, a breakdown, and a table behind a query gateway with a server-side filter.",
    action: "Open the dashboard",
  },
  {
    href: "/playground",
    title: "Studio",
    body: "Map fields, switch chart types and variants, and copy the ChartSpec or the install command.",
    action: "Open Studio",
  },
];

const STACK = ["shadcn/ui", "Recharts", "Vercel AI SDK", "assistant-ui"];

export default function Home() {
  const stats = registryStats();
  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-16 px-4 py-12">
      <section className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
        <div className="flex min-w-0 flex-col gap-5">
          <p className="text-sm font-medium text-muted-foreground">
            Open source · MIT · v0.1 preview
          </p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Anti-hallucination chart blocks for AI chat and dashboards.
          </h1>
          <p className="max-w-xl text-lg text-pretty text-muted-foreground">
            Copy-and-own React charts built on shadcn/ui and Recharts, with adapters for the Vercel
            AI SDK and assistant-ui. The model chooses the chart; every number on it comes from rows
            your server returned.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href="/docs">Get started</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/examples/chat">Try the chat demo</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/charts">Browse charts</Link>
            </Button>
            <Button asChild variant="ghost">
              <a href={GITHUB_URL}>GitHub</a>
            </Button>
          </div>
          <InstallTabs item="bar-basic" className="max-w-2xl" />
          <ul aria-label="Built on" className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            {STACK.map((name) => (
              <li key={name} className="rounded-md border px-2 py-0.5">
                {name}
              </li>
            ))}
          </ul>
        </div>
        <ChartView
          dataset={EXAMPLES["line-time-series"].dataset}
          spec={EXAMPLES["line-time-series"].spec}
        />
      </section>
      <section
        className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="What makes Chartpatch different"
      >
        {PILLARS.map((p) => (
          <div key={p.title} className="flex flex-col gap-2">
            <h2 className="font-semibold">{p.title}</h2>
            <p className="text-sm text-muted-foreground">{p.body}</p>
          </div>
        ))}
      </section>
      <section className="flex flex-col gap-4" aria-labelledby="demos">
        <h2 id="demos" className="text-xl font-semibold tracking-tight">
          See it run
        </h2>
        <ul className="grid gap-4 md:grid-cols-3">
          {DEMOS.map((d) => (
            <li key={d.href} className="flex flex-col gap-2 rounded-xl border bg-card p-5">
              <h3 className="font-semibold">{d.title}</h3>
              <p className="flex-1 text-sm text-muted-foreground">{d.body}</p>
              <Link href={d.href} className="text-sm font-medium underline underline-offset-4">
                {d.action}
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Every demo runs on synthetic sample data, with no signup and no API key.
        </p>
      </section>
      <section className="grid gap-6 lg:grid-cols-3" aria-label="Examples">
        <ChartView dataset={EXAMPLES["kpi-trend"].dataset} spec={EXAMPLES["kpi-trend"].spec} />
        <ChartView dataset={EXAMPLES["donut-share"].dataset} spec={EXAMPLES["donut-share"].spec} />
        <ChartView dataset={stats.dataset} spec={stats.spec} />
      </section>
      <p className="text-sm text-muted-foreground">
        Bring your own data source: anything that returns a validated ChartDataset works. An
        experimental server-side adapter for ThoughtSpot® data is in the repository and is not part
        of v0.1.{" "}
        <Link href="/docs/thoughtspot" className="font-medium underline underline-offset-4">
          Read the adapter notes
        </Link>
        .
      </p>
    </main>
  );
}
