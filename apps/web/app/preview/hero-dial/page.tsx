import type { Metadata } from "next";
import { PRODUCTION_ORIGIN, urlInstallCommand } from "@/lib/install";
import { founderBookingUrl } from "@/lib/site";
import "./brand.css";
import { Sandbox } from "./sandbox";
import { buildStory } from "./story";

export const metadata: Metadata = {
  title: "Hero & Privacy Dial Concepts — Chartpatch Preview",
  description: "Four concepts for the home page hero and privacy dial. Not a product page.",
  robots: { index: false, follow: false },
};

/** Four ways to show the hero and the privacy dial, to choose between. Nothing links here. */
export default async function HeroDialConcepts({
  searchParams,
}: {
  searchParams: Promise<{ option?: string | string[] }>;
}) {
  const { option } = await searchParams;
  return (
    <Sandbox
      initial={typeof option === "string" ? option : undefined}
      story={buildStory()}
      starters={[
        { item: "analytics-workbench", label: "Workbench" },
        { item: "analytics-chat", label: "AI chat" },
        { item: "bar-basic", label: "One chart" },
      ].map((starter) => ({
        ...starter,
        command: urlInstallCommand(starter.item, "npx", PRODUCTION_ORIGIN),
      }))}
      bookingUrl={founderBookingUrl()}
    />
  );
}
