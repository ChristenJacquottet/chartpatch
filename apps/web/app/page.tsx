import { summarizeDataset } from "@chartpatch/agent";
import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { EXAMPLES } from "@/lib/examples";
import { PRODUCTION_ORIGIN, urlInstallCommand } from "@/lib/install";
import { lineUp } from "@/lib/line-up";
import { GITHUB_URL, SITE_DESCRIPTION } from "@/lib/site";
import { siteUrl } from "@/lib/site-url";
import { Hero } from "./_home/hero";
import s from "./_home/home.module.css";
import { BossItAround, Outfits } from "./_home/later";
import { LineUp } from "./_home/line-up";
import { LogoStrip } from "./_home/logo-strip";
import { Deeper, Setup } from "./_home/setup";
import { type Band, TwoViews } from "./_home/two-views";

function canonicalOrigin(): string {
  const configured = siteUrl();
  if (!configured) return PRODUCTION_ORIGIN;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured)) {
    return PRODUCTION_ORIGIN;
  }
  return configured;
}

export const metadata: Metadata = {
  alternates: { canonical: `${canonicalOrigin()}/` },
};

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
  const origin = canonicalOrigin();
  const websiteSchema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Chartpatch",
    url: origin,
    description: SITE_DESCRIPTION,
  };
  const softwareAppSchema = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Chartpatch",
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Cross-platform",
    url: origin,
    description: SITE_DESCRIPTION,
    license: "https://opensource.org/licenses/MIT",
    isAccessibleForFree: true,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
    codeRepository: GITHUB_URL,
    softwareVersion: "0.1.0-preview.2",
  };
  return (
    <main className={s.home}>
      <JsonLd data={[websiteSchema, softwareAppSchema]} />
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
