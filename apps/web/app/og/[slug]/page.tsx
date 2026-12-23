import type { ChartSpec } from "@chartpatch/core";
import { notFound } from "next/navigation";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import { BLOCKS, type BlockName, EXAMPLES } from "@/lib/examples";
import { SITE_TAGLINE } from "@/lib/site";

export function generateStaticParams() {
  return [...BLOCKS, "home"].map((slug) => ({ slug }));
}

/** 1280×640 Open Graph frame around the same block the page shows (scripts/og-images.ts). */
export default async function OgFrame({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const name = (slug === "home" ? "line-time-series" : slug) as BlockName;
  const ex = EXAMPLES[name];
  if (!ex) notFound();
  return (
    <div
      data-og-frame
      className="flex h-[640px] w-[1280px] items-center gap-12 bg-background px-16"
    >
      <div className="flex w-[420px] shrink-0 flex-col gap-4">
        <p className="text-lg font-medium text-muted-foreground">Chartpatch</p>
        {slug === "home" ? (
          // The site tagline is longer than a block title, so it sets one size smaller.
          <p className="text-4xl font-semibold tracking-tight text-balance">{SITE_TAGLINE}</p>
        ) : (
          <p className="text-5xl font-semibold tracking-tight text-balance">{ex.title}</p>
        )}
        <p className="text-xl text-muted-foreground">
          {slug === "home" ? "shadcn/ui · Recharts · Vercel AI SDK · assistant-ui" : ex.summary}
        </p>
      </div>
      <div className="min-w-0 flex-1">
        <ChartView
          block={name}
          dataset={ex.dataset}
          spec={
            {
              ...ex.spec,
              presentation: {
                ...ex.spec.presentation,
                variant: slug === "home" ? "default" : (ex.variants[1] ?? "default"),
              },
            } as ChartSpec
          }
          size="md"
        />
      </div>
    </div>
  );
}
