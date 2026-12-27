import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CodeBlock } from "@/components/code-block";
import { CopyButton } from "@/components/copy-button";
import { InstallTabs } from "@/components/install-tabs";
import { PageHeader } from "@/components/page-header";
import { Window } from "@/components/window";
import { blockSource } from "@/lib/block-source";
import type { IconName } from "@/lib/brand/art";
import { BLOCKS, type BlockExample, type BlockName, EXAMPLES } from "@/lib/examples";
import { urlInstallCommand } from "@/lib/install";
import { aiPrompt, chartPageMarkdown, usageSnippet } from "@/lib/markdown-pages";
import { ChartDetail } from "./chart-detail";

/** The bar family has an icon per arrangement; every other family maps safely to a brand icon. */
const HEADER_ICON: Partial<Record<BlockName, IconName>> = {
  "bar-grouped": "grouped",
  "bar-stacked": "stacked",
};

const FAMILY_ICON: Record<BlockExample["family"], IconName> = {
  bar: "bar",
  line: "line",
  area: "area",
  donut: "donut",
  scatter: "scatter",
  combo: "dashboard",
  funnel: "stacked",
  waterfall: "grouped",
  heatmap: "gallery",
  kpi: "kpi",
  table: "table",
};

export function generateStaticParams() {
  return BLOCKS.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const ex = EXAMPLES[(await params).slug as BlockName];
  return ex
    ? {
        title: `${ex.title} · Chartpatch`,
        description: ex.summary,
        alternates: { types: { "text/markdown": `/charts/${ex.name}.md` } },
        openGraph: { images: [{ url: `/og/${ex.name}.png`, width: 1280, height: 640 }] },
      }
    : {};
}

export default async function ChartPage({ params }: { params: Promise<{ slug: string }> }) {
  const ex = EXAMPLES[(await params).slug as BlockName];
  if (!ex) notFound();
  const source = blockSource(ex.name);
  return (
    <main>
      <PageHeader
        title={ex.title}
        icon={HEADER_ICON[ex.name] ?? FAMILY_ICON[ex.family]}
        width="max-w-5xl"
        above={
          <p>
            <a href="/charts" className="font-medium underline underline-offset-4">
              Gallery
            </a>{" "}
            / <code>{ex.name}</code>
          </p>
        }
      >
        <p>{ex.summary}</p>
        <div className="mt-3 -ml-3 flex flex-wrap gap-1">
          <CopyButton
            text={urlInstallCommand(ex.name)}
            label="Copy install"
            trackInstallCopy={{ item: ex.name, surface: "chart-header" }}
          />
          <CopyButton text={aiPrompt(ex)} label="Copy prompt for AI" />
          <CopyButton text={chartPageMarkdown(ex)} label="Copy page as Markdown" />
        </div>
      </PageHeader>
      <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 py-10">
        <ChartDetail name={ex.name} />
        <section className="flex flex-col gap-3" aria-labelledby="install">
          <h2 id="install" className="font-display text-2xl">
            Install
          </h2>
          <InstallTabs item={ex.name} surface="chart-install" />
          <Window title="page.tsx" copy={{ text: usageSnippet(ex), label: "Copy code" }}>
            <CodeBlock className="overflow-x-auto p-4 text-sm">
              <code>{usageSnippet(ex)}</code>
            </CodeBlock>
          </Window>
        </section>
        <section className="flex flex-col gap-3" aria-labelledby="rules">
          <h2 id="rules" className="font-display text-2xl">
            Mapping rules
          </h2>
          <ul className="list-disc pl-5 text-muted-foreground">
            {ex.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </section>
        <section className="flex flex-col gap-3" aria-labelledby="spec">
          <h2 id="spec" className="font-display text-2xl">
            Spec and data
          </h2>
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">ChartSpec</summary>
            <CodeBlock className="mt-2 overflow-x-auto text-xs">
              <code>{JSON.stringify(ex.spec, null, 2)}</code>
            </CodeBlock>
          </details>
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              Dataset ({ex.dataset.rows.length} rows, synthetic)
            </summary>
            <CodeBlock className="mt-2 max-h-96 overflow-auto text-xs">
              <code>{JSON.stringify(ex.dataset, null, 2)}</code>
            </CodeBlock>
          </details>
        </section>
        <section className="flex flex-col gap-3" aria-labelledby="code">
          <h2 id="code" className="font-display text-2xl">
            Source
          </h2>
          <p className="text-sm text-muted-foreground">
            This is the file the CLI copies into <code>components/chartpatch/{ex.name}/</code>. You
            own it.
          </p>
          <Window title={`${ex.name}.tsx`} copy={{ text: source, label: "Copy source" }}>
            <CodeBlock className="max-h-[560px] overflow-auto p-4 text-xs">
              <code>{source}</code>
            </CodeBlock>
          </Window>
        </section>
      </div>
    </main>
  );
}
