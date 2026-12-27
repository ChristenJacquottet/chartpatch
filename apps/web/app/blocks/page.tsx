import type { Metadata } from "next";
import Link from "next/link";
import type * as React from "react";
import { AnalyticsChatDemo } from "@/app/examples/chat/demo";
import { InstallTabs } from "@/components/install-tabs";
import { PageHeader } from "@/components/page-header";
import { AnswerCardDemo } from "./answer-demo";
import { AnalyticsOverviewPreview } from "./overview-demo";
import { AnalyticsWorkbenchPreview } from "./workbench-demo";

export const metadata: Metadata = {
  title: "Blocks · Chartpatch",
  description:
    "Four product blocks with live previews and install commands: analytics workbench, analytics overview, answer card, and analytics chat.",
};

interface Block {
  id: string;
  item: string;
  title: string;
  summary: string;
  points: string[];
  preview: React.ReactNode;
  previewNote: string;
  example?: { href: string; label: string };
}

const BLOCKS: Block[] = [
  {
    id: "block-workbench",
    item: "analytics-workbench",
    title: "Analytics workbench",
    summary:
      "Split-view executive dashboard and zero-row AI chart assistant with deterministic insight pills, Prompt Inspector, and live Chart Crimes validator.",
    points: [
      "Click any card to focus it in the assistant; presentation edits and 10-step Undo run locally with zero data refetch.",
      "Every card displays deterministic, zero-LLM takeaways via chart-insights while the model receives row-free descriptors only.",
      "Includes a live Prompt Inspector (rows sent to model: 0) and interactive Chart Crimes sandbox.",
    ],
    preview: <AnalyticsWorkbenchPreview />,
    previewNote:
      "This preview resolves bundled sample data in the browser with zero network requests. The workbench example routes global filters through the server gateway.",
    example: { href: "/examples/workbench", label: "Open the full workbench example" },
  },
  {
    id: "block-overview",
    item: "analytics-overview",
    title: "Analytics overview",
    summary:
      "A dashboard of KPI cards, a trend, and a breakdown, each drawn from a validated dataset.",
    points: [
      "One query prop is the only data access; point it at your own API.",
      "The region filter requests new data. Presentation changes inside a card never do.",
      "A failed refresh keeps the previous result on screen and marks it stale.",
    ],
    preview: <AnalyticsOverviewPreview />,
    previewNote:
      "This preview answers the block's query prop from bundled sample data in the browser. The dashboard example sends the same panels through a server gateway.",
    example: { href: "/examples/dashboard", label: "Open the full dashboard example" },
  },
  {
    id: "block-answer",
    item: "answer-card",
    title: "Answer card",
    summary: "A narrative answer with its chart, safe presentation controls, and Undo.",
    points: [
      "Renders a ChartToolResult: the same object your AI SDK tool returns.",
      "Type, palette, variant, and table view change in place with no data request.",
      "A result that needs field mapping shows the mapping panel instead of a guessed chart.",
    ],
    preview: <AnswerCardDemo />,
    previewNote: "Open Customize chart to restyle it, then Undo.",
  },
  {
    id: "block-chat",
    item: "analytics-chat",
    title: "Analytics chat",
    summary:
      "An assistant-ui thread that streams status and text and inserts an answer card per result.",
    points: [
      "Works with any transport that emits Chartpatch conversation events.",
      "“Show it as bars” edits the latest card in place; a new filter is a new question.",
      "Stop and Retry are built in, and history stays in memory.",
    ],
    preview: <AnalyticsChatDemo mode="fixture" browserFixture />,
    previewNote: "Pick a suggested question. Answers replay a fixed script over sample data.",
    example: { href: "/examples/chat", label: "Open the full chat example" },
  },
];

export default function BlocksPage() {
  return (
    <main>
      <PageHeader title="Blocks" icon="blocks" width="max-w-5xl">
        <p>
          Compositions built from the chart blocks. Each one is live below, runs on synthetic sample
          data, and installs as source you own.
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
        </nav>
      </PageHeader>
      <div className="mx-auto flex max-w-5xl flex-col gap-16 px-4 py-12">
        {BLOCKS.map((block) => (
          <section key={block.id} className="flex flex-col gap-4" aria-labelledby={block.id}>
            <div className="flex flex-col gap-2">
              <h2 id={block.id} className="scroll-mt-20 font-display text-3xl">
                {block.title}{" "}
                <code className="font-mono text-sm font-normal tracking-normal text-muted-foreground">
                  {block.item}
                </code>
              </h2>
              <p className="max-w-2xl text-muted-foreground">{block.summary}</p>
              <ul className="max-w-2xl list-disc pl-5 text-sm text-muted-foreground">
                {block.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
            <div className="flex min-w-0 flex-col gap-3 rounded-2xl bg-muted p-3 sm:p-5">
              <p className="text-xs font-medium text-muted-foreground">
                Live preview · sample data
              </p>
              {block.preview}
              <p className="text-xs text-muted-foreground">{block.previewNote}</p>
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Install {block.item}</h3>
              <InstallTabs item={block.item} surface="blocks" />
            </div>
            {block.example ? (
              <p className="text-sm">
                <Link
                  href={block.example.href}
                  className="font-medium underline underline-offset-4"
                >
                  {block.example.label}
                </Link>
              </p>
            ) : null}
          </section>
        ))}
      </div>
    </main>
  );
}
