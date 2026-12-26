import { summarizeDataset } from "@chartpatch/agent";
import { EXAMPLES } from "@/lib/examples";
import { urlInstallCommand } from "@/lib/install";
import { lineUp } from "@/lib/line-up";
import { Hero } from "./_home/hero";
import s from "./_home/home.module.css";
import { BossItAround, Outfits } from "./_home/later";
import { LineUp } from "./_home/line-up";
import { LogoStrip } from "./_home/logo-strip";
import { Deeper, Setup } from "./_home/setup";
import { type Band, TwoViews } from "./_home/two-views";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/** Every figure on the page is computed from the synthetic revenue-by-region fixture. */
function story() {
  const { dataset } = EXAMPLES["line-time-series"];
  const rows = dataset.rows as unknown as { month: string; region: string; revenue: number }[];
  const byRegion = (name: string): Band => ({
    name,
    values: rows.filter((r) => r.region === name).map((r) => r.revenue),
  });
  const summary = summarizeDataset(dataset);
  const revenue = summary.fields.find((f) => f.id === "revenue")!;
  const latest =
    rows
      .map((r) => r.month)
      .sort()
      .at(-1) ?? "";
  return {
    total: usd.format(rows.reduce((sum, r) => sum + r.revenue, 0)),
    bands: ["East", "Central", "West"].map(byRegion),
    sees: [
      `revenue: ${[revenue.type, revenue.unit, revenue.currency, revenue.aggregation].filter(Boolean).join(", ")}`,
      `rowCount: ${summary.rowCount}`,
      `completeness: ${summary.completeness.status}`,
    ],
    held: ["East", "West"].map((region) => ({
      month: latest.slice(0, 7),
      region,
      revenue: usd.format(
        rows.find((r) => r.month === latest && r.region === region)?.revenue ?? 0,
      ),
    })),
  };
}

export default function Home() {
  const { total, bands, sees, held } = story();
  return (
    <main className={s.home}>
      <Hero rows={held} command={urlInstallCommand("bar-basic")} />
      <TwoViews total={total} bands={bands} sees={sees} />
      <LineUp suspects={lineUp()} />
      <BossItAround id="chat" />
      <Outfits id="charts" />
      <Setup />
      <LogoStrip />
      <Deeper />
    </main>
  );
}
