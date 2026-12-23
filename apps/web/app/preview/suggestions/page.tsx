import { type ChartDataset, suggestCharts } from "@chartpatch/core";
import { BarBasic } from "@/components/chartpatch/bar-basic/bar-basic";
import { Badge } from "@/components/ui/badge";
import ambiguous from "@/fixtures/datasets/ambiguous-export.json";
import { revenueByRegion } from "@/lib/fixtures";

const FIXTURES: Record<string, ChartDataset> = {
  "revenue-by-region": revenueByRegion,
  "ambiguous-export": ambiguous as ChartDataset,
};

/**
 * Deterministic suggestions with their reasons (A03) and the table fallback for ambiguous
 * data (A04). The top suggestion renders through the same block; a table suggestion renders
 * the exact-value table with no analytical claim.
 */
export default async function Suggestions({
  searchParams,
}: {
  searchParams: Promise<{ fixture?: string }>;
}) {
  const { fixture = "revenue-by-region" } = await searchParams;
  const dataset = FIXTURES[fixture] ?? revenueByRegion;
  const suggestions = suggestCharts(dataset);
  const top = suggestions[0];
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-4">
      <nav className="flex gap-3 text-sm" aria-label="Fixtures">
        {Object.keys(FIXTURES).map((k) => (
          <a
            key={k}
            href={`?fixture=${k}`}
            aria-current={k === fixture ? "page" : undefined}
            className="underline-offset-4 hover:underline aria-[current=page]:font-semibold"
          >
            {k}
          </a>
        ))}
      </nav>
      {top ? <BarBasic dataset={dataset} spec={top.spec} /> : null}
      <section aria-labelledby="ranked" className="flex flex-col gap-3">
        <h2 id="ranked" className="text-lg font-semibold">
          Ranked suggestions
        </h2>
        <ol className="flex flex-col gap-3">
          {suggestions.map((s) => (
            <li key={s.spec.id} className="rounded-lg border p-3 text-sm" data-testid="suggestion">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{s.spec.type}</span>
                <span className="text-muted-foreground">score {s.score}</span>
                {s.requiresConfirmation ? (
                  <Badge variant="outline">Needs confirmation</Badge>
                ) : null}
              </div>
              <ul className="mt-2 list-disc pl-5 text-muted-foreground">
                {[...s.reasons, ...s.warnings].map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
