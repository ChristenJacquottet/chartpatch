import type { ChartDataset, ChartSpec, Variant } from "@chartpatch/core";
import { notFound } from "next/navigation";
import { ChartView as BlockView } from "@/components/chartpatch/chart-view/chart-view";
import { BLOCKS, type BlockName, EXAMPLES } from "@/lib/examples";

type Search = Promise<Record<string, string | undefined>>;

export function generateStaticParams() {
  return BLOCKS.map((block) => ({ block }));
}

/** Deterministic preview for visual review and tests: ?variant=&size=&state=&width=. */
export default async function Preview({
  params,
  searchParams,
}: {
  params: Promise<{ block: string }>;
  searchParams: Search;
}) {
  const { block } = await params;
  const q = await searchParams;
  const ex = EXAMPLES[block as BlockName];
  if (!ex) notFound();
  const variant = (q.variant ?? "default") as Variant;
  const spec = { ...ex.spec, presentation: { ...ex.spec.presentation, variant } } as ChartSpec;
  const state = q.state ?? "ready";
  const dataset: ChartDataset =
    state === "empty"
      ? {
          ...ex.dataset,
          rows: [],
          completeness: { status: "complete", returnedRows: 0, totalRows: 0 },
        }
      : ex.dataset;
  return (
    <main
      className="mx-auto p-4"
      style={{ maxWidth: q.width ? Number(q.width) : 768 }}
      data-testid="preview"
    >
      <BlockView
        block={block}
        dataset={dataset}
        spec={spec}
        size={(q.size ?? "md") as "sm" | "md" | "lg"}
        {...(state === "loading" ? { status: "loading" as const } : {})}
        {...(state === "error"
          ? { status: "error" as const, error: { message: "The data source timed out." } }
          : {})}
      />
    </main>
  );
}
