import { ArrowUpRight, Code2, Package } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type * as React from "react";
import { AnalyticsChatDemo } from "@/app/examples/chat/demo";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { GITHUB_URL } from "@/lib/site";
import { AnswerCardDemo } from "./answer-demo";
import { getBlockManifest } from "./manifest";
import { AnalyticsOverviewPreview } from "./overview-demo";
import { BlockPreviewFrame } from "./preview-frame";
import { ShelfInstall } from "./shelf-install";
import { AnalyticsWorkbenchPreview } from "./workbench-demo";

export const metadata: Metadata = {
  title: "Blocks · Chartpatch",
  description:
    "Install-ready product blocks ordered smallest first: answer card, analytics chat, analytics overview, analytics workbench, and Patchboard v0.2 preview.",
};

interface InstallableBlock {
  id: string;
  item: string;
  title: string;
  summary: string;
  preview: React.ReactNode;
  previewNote: string;
  maxHeightClass?: string;
  collapsible?: boolean;
  collapsedSummary?: string;
  example?: { href: string; label: string };
}

const PATCHBOARD_SOURCE_URL = `${GITHUB_URL}/blob/main/registry/chartpatch/patchboard/patchboard.tsx`;

/** Ordered smallest first so visitors copy a single block without wading through 7,000px of apps. */
const BLOCKS: InstallableBlock[] = [
  {
    id: "block-answer",
    item: "answer-card",
    title: "Answer card",
    summary:
      "A narrative answer paired with its validated chart, safe in-place restyling, Undo, and table fallback.",
    preview: <AnswerCardDemo />,
    previewNote: "Open Customize chart to restyle in place with zero data requests, then Undo.",
    example: { href: "/examples/chat", label: "Open live" },
  },
  {
    id: "block-chat",
    item: "analytics-chat",
    title: "Analytics chat",
    summary:
      "An assistant-ui thread in a contained viewport that streams status, narrative text, and inline answer cards.",
    preview: (
      <AnalyticsChatDemo mode="fixture" browserFixture layout="contained" className="h-[520px]" />
    ),
    previewNote:
      "Contained 520 px thread over bundled sample data. Trying prompts scrolls inside the card.",
    example: { href: "/examples/chat", label: "Open live" },
  },
  {
    id: "block-overview",
    item: "analytics-overview",
    title: "Analytics overview",
    summary:
      "Governed KPI cards, trend line, and breakdown driven by one query prop and a server-side region filter.",
    preview: <AnalyticsOverviewPreview />,
    previewNote:
      "Resolved from bundled sample data in the browser with zero network requests. Switch Region to re-query.",
    maxHeightClass: "max-h-[540px] overflow-y-auto",
    example: { href: "/examples/dashboard", label: "Open live" },
  },
  {
    id: "block-workbench",
    item: "analytics-workbench",
    title: "Analytics workbench",
    summary:
      "Split-view executive dashboard and zero-row AI presentation assistant with 10-step Undo, insight pills, and Chart Crimes.",
    preview: <AnalyticsWorkbenchPreview />,
    previewNote:
      "Multi-panel workbench with zero-refetch presentation assistant and interactive Chart Crimes sandbox.",
    maxHeightClass: "max-h-[580px] overflow-y-auto",
    collapsible: true,
    collapsedSummary:
      "Includes 5 charts (KPIs, bar, dual-axis combo, conversion funnel), a zero-row presentation assistant, and the 5 Chart Crimes sandbox — load it inline or open the full interactive example.",
    example: { href: "/examples/workbench", label: "Open live" },
  },
];

export default function BlocksPage() {
  return (
    <main>
      <PageHeader title="Blocks" icon="blocks" width="max-w-5xl">
        <p>
          Copy-and-own product blocks ordered smallest first. Grab the install command up top,
          inspect exact files and dependencies, and try each block live on sample data.
        </p>
        <nav aria-label="Blocks on this page" className="mt-3 -ml-2 flex flex-wrap gap-1 text-sm">
          {BLOCKS.map((block) => (
            <a
              key={block.id}
              href={`#${block.id}`}
              className="rounded-md px-2 py-1 font-medium underline-offset-4 hover:bg-on-ground/10"
            >
              {block.title}
            </a>
          ))}
          <a
            href="#block-patchboard"
            className="rounded-md px-2 py-1 font-medium underline-offset-4 hover:bg-on-ground/10"
          >
            Patchboard
          </a>
        </nav>
      </PageHeader>

      <div className="mx-auto flex max-w-5xl flex-col gap-12 px-4 py-10">
        {BLOCKS.map((block) => {
          const manifest = getBlockManifest(block.item);
          return (
            <section
              key={block.id}
              className="flex flex-col gap-4 border-b pb-10 last:border-b-0"
              aria-labelledby={block.id}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex min-w-0 flex-col gap-1">
                  <h2 id={block.id} className="scroll-mt-20 font-display text-2xl sm:text-3xl">
                    {block.title}{" "}
                    <code className="font-mono text-sm font-normal tracking-normal text-muted-foreground">
                      {block.item}
                    </code>
                  </h2>
                  <p className="max-w-2xl text-sm text-muted-foreground">{block.summary}</p>
                </div>
                {block.example ? (
                  <Link
                    href={block.example.href}
                    className="inline-flex shrink-0 items-center gap-1 text-sm font-medium underline underline-offset-4 hover:no-underline"
                  >
                    <span>{block.example.label}</span>
                    <ArrowUpRight className="size-4" aria-hidden="true" />
                  </Link>
                ) : null}
              </div>

              {/* Install command sits ABOVE the preview — it is why developers open /blocks */}
              <ShelfInstall item={block.item} />

              {/* Exact file & dependency manifest from registry.json */}
              <details
                data-testid={`manifest-${block.item}`}
                className="rounded-xl border bg-card text-xs"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 font-medium text-foreground select-none hover:bg-muted/40">
                  <span className="inline-flex items-center gap-2">
                    <Package className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    <span>
                      Files &amp; dependencies · {manifest.files.length}{" "}
                      {manifest.files.length === 1 ? "file" : "files"} ·{" "}
                      {manifest.dependencies.length} npm{" "}
                      {manifest.dependencies.length === 1 ? "package" : "packages"} ·{" "}
                      {manifest.registryDependencies.length} registry{" "}
                      {manifest.registryDependencies.length === 1 ? "item" : "items"}
                    </span>
                  </span>
                  <span className="text-muted-foreground">Inspect</span>
                </summary>
                <div className="grid grid-cols-1 gap-3 border-t p-3.5 sm:grid-cols-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="font-medium text-muted-foreground">Files added</span>
                    <ul className="flex flex-col gap-1 font-mono text-[11px] break-all">
                      {manifest.files.map((file) => (
                        <li key={file}>{file}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="font-medium text-muted-foreground">npm dependencies</span>
                    <ul className="flex flex-col gap-1 font-mono text-[11px] break-all">
                      {manifest.dependencies.map((dep) => (
                        <li key={dep}>{dep}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="font-medium text-muted-foreground">Registry dependencies</span>
                    <ul className="flex flex-wrap gap-1 font-mono text-[11px]">
                      {manifest.registryDependencies.map((dep) => (
                        <li key={dep} className="rounded bg-muted px-1.5 py-0.5">
                          {dep}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </details>

              <BlockPreviewFrame
                item={block.item}
                title={block.title}
                note={block.previewNote}
                {...(block.maxHeightClass ? { maxHeightClass: block.maxHeightClass } : {})}
                {...(block.collapsible ? { collapsible: true } : {})}
                {...(block.collapsedSummary ? { collapsedSummary: block.collapsedSummary } : {})}
                {...(block.example ? { liveHref: block.example.href } : {})}
              >
                {block.preview}
              </BlockPreviewFrame>
            </section>
          );
        })}

        {/* Patchboard v0.2 Preview row — honest preview per ADR 0012 (no broken shadcn add command) */}
        <section
          aria-labelledby="block-patchboard"
          data-testid="patchboard-preview-row"
          className="flex flex-col gap-3 rounded-2xl border bg-card p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 id="block-patchboard" className="scroll-mt-20 font-display text-2xl">
                Patchboard
              </h2>
              <Badge variant="secondary">v0.2 Preview</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/examples/patchboard"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90"
              >
                <span>Open live</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
              <a
                href={PATCHBOARD_SOURCE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-background px-3 text-xs font-medium text-foreground hover:bg-accent"
              >
                <Code2 className="size-3.5" aria-hidden="true" />
                <span>View source</span>
              </a>
            </div>
          </div>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Interactive BI board where every action lives on the mark: click to cross-filter,
            right-click to drill anywhere, exclude values, inspect underlying rows, set drawn goal
            lines, or pin views with tenant-scoped SWR caching.
          </p>
          <p className="text-xs text-muted-foreground">
            Preview showcase built on workspace-private{" "}
            <code className="font-mono">@chartpatch/bi-kit</code> and{" "}
            <code className="font-mono">@chartpatch/cache</code> packages (not yet published to the
            shadcn registry).
          </p>
        </section>
      </div>
    </main>
  );
}
