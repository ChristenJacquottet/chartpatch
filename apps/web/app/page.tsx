import { summarizeDataset } from "@chartpatch/agent";
import { summarizeInsights } from "@chartpatch/core";
import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { EXAMPLES } from "@/lib/examples";
import { PRODUCTION_ORIGIN, urlInstallCommand } from "@/lib/install";
import { lineUp } from "@/lib/line-up";
import { founderBookingUrl, GITHUB_URL } from "@/lib/site";
import { siteUrl } from "@/lib/site-url";
import { Hero } from "./_home/hero";
import s from "./_home/home.module.css";
import { BossItAround, Outfits } from "./_home/later";
import { LineUp } from "./_home/line-up";
import { LogoStrip } from "./_home/logo-strip";
import { Deeper, Setup } from "./_home/setup";
import { type Band, type Said, TwoViews } from "./_home/two-views";

function canonicalOrigin(): string {
  const configured = siteUrl();
  if (!configured) return PRODUCTION_ORIGIN;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured)) {
    return PRODUCTION_ORIGIN;
  }
  return configured;
}

const TITLE = "Chartpatch: the shadcn/ui for AI analytics & embedded BI";
const DESCRIPTION =
  "Open-source, copy-and-own React charts, Patchboards, and AI analyst UI on shadcn/ui, with semantic chart validation and a privacy dial for what the model reads.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${canonicalOrigin()}/` },
};

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/** Two months of made-up revenue per customer, for the vault. Nobody real, no real figures. */
const CUSTOMERS = [
  { token: "[[E01]]", name: "Kestrel Studio", november: 48_000, december: 36_336 },
  { token: "[[E02]]", name: "Northwind Bio", november: 52_000, december: 52_208 },
  { token: "[[E03]]", name: "Juniper Works", november: 61_000, december: 53_643 },
];

/** One finding about those customers: no name and no dollar amount, only tokens and percentages. */
function finding(): Said[] {
  const [worst, steady] = CUSTOMERS;
  const change = (c: (typeof CUSTOMERS)[number]) => c.december - c.november;
  const percent = (n: number, digits: number) => `${(Math.abs(n) * 100).toFixed(digits)}%`;
  const total = CUSTOMERS.reduce((sum, c) => sum + change(c), 0);
  return [
    { token: worst!.token, name: worst!.name },
    ` fell ${percent(change(worst!) / worst!.november, 1)} in December, ${percent(change(worst!) / total, 0)} of the total decline. `,
    { token: steady!.token, name: steady!.name },
    ` rose ${percent(change(steady!) / steady!.november, 1)}.`,
  ];
}

/** Every figure on the page is computed: here, or from the synthetic revenue-by-region fixture. */
function story() {
  const { dataset, spec } = EXAMPLES["line-time-series"];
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
  const bands = ["East", "Central", "West"].map(byRegion);
  return {
    total: usd.format(rows.reduce((sum, r) => sum + r.revenue, 0)),
    bands,
    sees: {
      strict: [
        `revenue: ${[revenue.type, revenue.unit, revenue.currency, revenue.aggregation].filter(Boolean).join(", ")}`,
        `rowCount: ${summary.rowCount}`,
        `completeness: ${summary.completeness.status}`,
        `tags: ${summarizeInsights(dataset, spec).modelDescriptors.join(", ")}`,
      ],
      vault: finding(),
      aggregated: [
        "sum(revenue) by region",
        ...bands.map(
          ({ name, values }) => `${name}: ${usd.format(values.reduce((sum, v) => sum + v, 0))}`,
        ),
        "customer_name, email: dropped",
      ],
    },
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
    description: DESCRIPTION,
  };
  const softwareAppSchema = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Chartpatch",
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Cross-platform",
    url: origin,
    description: DESCRIPTION,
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
      <Hero
        rows={held}
        starters={[
          { item: "analytics-workbench", label: "Workbench" },
          { item: "analytics-chat", label: "AI chat" },
          { item: "bar-basic", label: "One chart" },
        ].map((starter) => ({
          ...starter,
          // Always the public registry: a preview's own address is long, and gone after a while.
          command: urlInstallCommand(starter.item, "npx", PRODUCTION_ORIGIN),
        }))}
        bookingUrl={founderBookingUrl()}
      />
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
