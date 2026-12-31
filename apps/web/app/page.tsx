import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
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
import { story } from "./_home/story";
import { TwoViews } from "./_home/two-views";

function canonicalOrigin(): string {
  const configured = siteUrl();
  if (!configured) return PRODUCTION_ORIGIN;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured)) {
    return PRODUCTION_ORIGIN;
  }
  return configured;
}

const TITLE = "Chartpatch: The UI kit for AI analytics & BI";
const DESCRIPTION =
  "Charts your model can’t fake, and raw rows it never sees. Open-source React charts on shadcn/ui, Patchboards, and AI analyst UI for dashboards and embedded BI.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${canonicalOrigin()}/` },
};

export default function Home() {
  const { bands, held, door } = story();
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
    softwareVersion: "0.1.0-preview.3",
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
      <TwoViews bands={bands} door={door} />
      <LineUp suspects={lineUp()} />
      <BossItAround id="chat" />
      <Outfits id="charts" />
      <Setup />
      <LogoStrip />
      <Deeper />
    </main>
  );
}
