import type { Metadata } from "next";
import Link from "next/link";
import { BrandIcon } from "@/components/brand/art";
import { CloudWaitlistForm } from "@/components/cloud-waitlist-form";
import { FounderBookingEmbed } from "@/components/founder-booking-embed";
import { PageHeader } from "@/components/page-header";
import type { IconName } from "@/lib/brand/art";
import { founderBookingUrl } from "@/lib/site";

export const metadata: Metadata = {
  title: "Cloud early access · Chartpatch",
  description:
    "Chartpatch stays MIT and free. Chartpatch Cloud, in early access, runs the parts around it: a privacy proxy, chart crime reports, and managed BI connectors.",
};

/** Edit with care: everything on the left can be installed today, nothing on the right can. */
const FREE = [
  "14 chart blocks and four product blocks, copied into your repo",
  "Chart validation, with errors the model can repair",
  "Zero-Row by default, with a token vault and aggregated mode for the AI SDK",
  "Adapters for Postgres, Snowflake, Databricks Genie, BigQuery, Cube, and more",
];
const CLOUD = [
  "A privacy proxy with a token vault and an audit log",
  "Reports on every chart your models get wrong",
  "Managed BI connectors and signed embeds",
  "Setup help from the founder",
];

const PILLARS: { icon: IconName; title: string; what: string; today: string }[] = [
  {
    icon: "no-peeking",
    title: "Privacy proxy and token vault",
    what: "A gateway between your app and the model. It swaps customer names for tokens on the way out, puts them back on the way in, and logs every request for your SOC 2 or HIPAA review. We host it, or you run it as a single-tenant container in your VPC.",
    today:
      "All three privacy modes, the token vault included, are open source. The hosted proxy and the audit log are in development.",
  },
  {
    icon: "refused",
    title: "Chart crime reports and evals",
    what: "See every chart your models proposed in production: what the validator refused, how many repairs it took, how long people waited, and how often each tenant hit the cache.",
    today:
      "The validator, the repair loop, and an offline eval suite are open source. The reports are in development.",
  },
  {
    icon: "dataset",
    title: "Managed connectors and signed embeds",
    what: "Hosted connections to Snowflake Cortex Analyst, Databricks Genie, BigQuery, ThoughtSpot Spotter, Cube, and Postgres, with an embed token signed for each viewer.",
    today:
      "The Snowflake, Databricks Genie, BigQuery, Postgres, and Cube adapters are open source. The ThoughtSpot adapter is experimental and tested on fixtures only. Hosting and signed embeds are in development.",
  },
  {
    icon: "ask",
    title: "Setup with the founder",
    what: "Bring your schema and one dashboard you would like to replace. Christen helps you pick a privacy mode, wire up the data, and get the first board running in your app.",
    today: "By request. Pick “Founder setup” in the form below.",
  },
];

const cta =
  "inline-flex min-h-12 w-fit items-center justify-center rounded-xl px-5 font-bold outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2";

function List({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {items.map((text) => (
        <li key={text} className="flex gap-3">
          <span aria-hidden="true" className="mt-2 size-2.5 shrink-0 rounded-[3px] bg-current" />
          {text}
        </li>
      ))}
    </ul>
  );
}

export default function CloudPage() {
  const booking = founderBookingUrl();
  const talk = "Talk to the founder";
  const talkHref = booking ? "#book" : "#waitlist";
  return (
    <main>
      <PageHeader title="Chartpatch Cloud" icon="no-peeking" width="max-w-5xl">
        <p className="text-lg">
          The charts are MIT and stay free. Cloud is for the parts you would rather not run
          yourself: the privacy proxy, the audit log, and the connectors. It is in early access, and
          nothing is for sale yet.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <a href="#waitlist" className={`${cta} bg-primary text-primary-foreground`}>
            Request early access
          </a>
          <a href={talkHref} className={`${cta} border-2 border-current hover:bg-on-ground/10`}>
            {talk}
          </a>
        </div>
      </PageHeader>

      <div className="mx-auto flex max-w-5xl flex-col gap-16 px-4 py-12 sm:py-16">
        <section aria-labelledby="split" className="flex flex-col gap-6">
          <h2 id="split" className="font-display text-3xl text-balance">
            What is free, and what is Cloud
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-5 rounded-2xl border bg-card p-6 text-card-foreground">
              <div>
                <h3 className="font-display text-2xl">Open source</h3>
                <p className="mt-1 text-muted-foreground">MIT, free forever. Install it today.</p>
              </div>
              <List items={FREE} />
              <Link href="/docs" className="mt-auto w-fit font-bold underline underline-offset-4">
                Get started
              </Link>
            </div>
            <div className="flex flex-col gap-5 rounded-2xl bg-slab p-6 text-on-slab">
              <div>
                <h3 className="font-display text-2xl">Cloud</h3>
                <p className="mt-1 text-on-slab-soft">Early access. We are building it now.</p>
              </div>
              <List items={CLOUD} />
              <a
                href="#waitlist"
                className="mt-auto w-fit font-bold text-patch underline underline-offset-4"
              >
                Request early access
              </a>
            </div>
          </div>
        </section>

        <section aria-labelledby="pillars" className="flex flex-col gap-2">
          <h2 id="pillars" className="font-display text-3xl text-balance">
            What we are building
          </h2>
          <ul className="divide-y">
            {PILLARS.map(({ icon, title, what, today }) => (
              <li key={title} className="grid gap-x-8 gap-y-3 py-8 md:grid-cols-[3.5rem_1.4fr_1fr]">
                <BrandIcon name={icon} className="size-12 [--art-paper:var(--background)]" />
                <div>
                  <h3 className="font-display text-xl text-balance">{title}</h3>
                  <p className="mt-2 text-pretty">{what}</p>
                </div>
                <div className="text-sm md:pt-1">
                  <p className="font-semibold">Where it stands</p>
                  <p className="mt-1 text-pretty text-muted-foreground">{today}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="max-w-3xl text-sm text-pretty text-muted-foreground">
            Chartpatch does not hold a SOC 2 report or a HIPAA attestation today. The audit log is
            meant to give your own review something to read, not to replace it.
          </p>
        </section>

        <section
          id="waitlist"
          aria-labelledby="waitlist-title"
          className="grid scroll-mt-20 gap-8 md:grid-cols-[1fr_1.25fr] md:gap-12"
        >
          <div className="flex flex-col gap-4">
            <h2 id="waitlist-title" className="font-display text-3xl text-balance">
              Get in early
            </h2>
            <p className="text-pretty">
              Tell us what you run and what you would want Cloud to take off your hands. That
              decides what we build first.
            </p>
            {booking ? (
              <>
                <p className="text-pretty">Rather talk it through?</p>
                <a
                  href={talkHref}
                  className={`${cta} border-2 border-current hover:bg-accent focus-visible:ring-offset-background`}
                >
                  {talk}
                </a>
              </>
            ) : (
              <p className="text-pretty">
                Want to talk to the founder first? Pick “Founder setup”, and put your time zone in
                the note.
              </p>
            )}
          </div>
          <CloudWaitlistForm
            bookable={booking !== null}
            className="rounded-2xl border bg-card p-6 text-card-foreground"
          />
        </section>

        <section
          id="book"
          aria-labelledby="book-title"
          className="flex scroll-mt-20 flex-col gap-6"
        >
          <h2 id="book-title" className="font-display text-3xl text-balance">
            {talk}
          </h2>
          <FounderBookingEmbed url={booking} />
        </section>

        <p className="border-t pt-6 text-sm text-pretty text-muted-foreground">
          ThoughtSpot, Snowflake, Databricks, Cube, and the other product names here are trademarks
          of their owners. Chartpatch is not affiliated with or endorsed by any of them.
        </p>
      </div>
    </main>
  );
}
