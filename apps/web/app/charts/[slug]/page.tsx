import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CodeBlock } from "@/components/code-block";
import { CopyButton } from "@/components/copy-button";
import { InstallTabs } from "@/components/install-tabs";
import { blockSource } from "@/lib/block-source";
import { BLOCKS, type BlockName, EXAMPLES } from "@/lib/examples";
import { urlInstallCommand } from "@/lib/install";
import { aiPrompt, chartPageMarkdown, usageSnippet } from "@/lib/markdown-pages";
import { ChartDetail } from "./chart-detail";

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
    <main className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-10">
      <header className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          <a href="/charts" className="underline-offset-4 hover:underline">
            Gallery
          </a>{" "}
          / <code>{ex.name}</code>
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{ex.title}</h1>
        <p className="max-w-2xl text-muted-foreground">{ex.summary}</p>
        <div className="flex flex-wrap gap-1">
          <CopyButton text={urlInstallCommand(ex.name)} label="Copy install" />
          <CopyButton text={aiPrompt(ex)} label="Copy prompt for AI" />
          <CopyButton text={chartPageMarkdown(ex)} label="Copy page as Markdown" />
        </div>
      </header>
      <ChartDetail name={ex.name} />
      <section className="flex flex-col gap-3" aria-labelledby="install">
        <h2 id="install" className="text-xl font-semibold">
          Install
        </h2>
        <InstallTabs item={ex.name} />
        <CodeBlock className="overflow-x-auto rounded-md border bg-muted p-3 text-sm">
          <code>{usageSnippet(ex)}</code>
        </CodeBlock>
      </section>
      <section className="flex flex-col gap-3" aria-labelledby="rules">
        <h2 id="rules" className="text-xl font-semibold">
          Mapping rules
        </h2>
        <ul className="list-disc pl-5 text-muted-foreground">
          {ex.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-3" aria-labelledby="spec">
        <h2 id="spec" className="text-xl font-semibold">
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
        <h2 id="code" className="text-xl font-semibold">
          Source
        </h2>
        <p className="text-sm text-muted-foreground">
          This is the file the CLI copies into <code>components/chartpatch/{ex.name}/</code>. You
          own it.
        </p>
        <CodeBlock className="max-h-[560px] overflow-auto rounded-md border bg-muted p-3 text-xs">
          <code>{source}</code>
        </CodeBlock>
      </section>
    </main>
  );
}
