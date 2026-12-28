import { ArrowRight, ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BrandIcon } from "@/components/brand/art";
import { PageHeader } from "@/components/page-header";
import { EXAMPLE_GROUPS } from "@/lib/site";

export const metadata: Metadata = {
  title: "Examples · Chartpatch",
  description:
    "Six interactive Chartpatch examples grouped by ask, explore, and ship — all running on synthetic data with zero rows sent to a model.",
};

export default function ExamplesIndexPage() {
  return (
    <main>
      <PageHeader
        variant="compact"
        title="Examples"
        icon="dashboard"
        actions={
          <Link
            href="/playground"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-on-ground/20 px-3 text-sm font-medium text-on-ground transition-colors hover:bg-on-ground/10"
          >
            Open Studio
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        }
      >
        Six interactive demos on synthetic data. Zero rows sent to a model.
      </PageHeader>

      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6">
        <div className="grid gap-6 lg:grid-cols-3">
          {EXAMPLE_GROUPS.map((group) => {
            const headingId = `examples-group-${group.id}`;
            return (
              <section key={group.id} aria-labelledby={headingId} className="flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                  <h2 id={headingId} className="font-display text-xl text-foreground">
                    {group.label}
                  </h2>
                  <p className="text-sm text-muted-foreground">{group.description}</p>
                </div>

                <ul className="flex flex-1 flex-col gap-4">
                  {group.items.map((example) => (
                    <li key={example.href} className="flex flex-1">
                      <Link
                        href={example.href}
                        className="group flex flex-1 flex-col rounded-xl border bg-card p-4 text-card-foreground transition-colors hover:border-foreground/30 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <div className="flex items-start gap-3">
                          <BrandIcon
                            name={example.icon}
                            className="size-9 [--art-paper:var(--card)]"
                          />
                          <div className="min-w-0 flex-1">
                            <h3 className="font-display text-lg text-foreground">
                              {example.label}
                            </h3>
                            <p className="mt-0.5 text-sm font-medium text-foreground">
                              {example.blurb}
                            </p>
                          </div>
                          <ArrowRight
                            className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                            aria-hidden="true"
                          />
                        </div>
                        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                          {example.summary}
                        </p>
                        <span className="mt-auto pt-3 font-mono text-xs text-muted-foreground">
                          {example.href}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>

        <p className="border-t pt-4 text-sm text-muted-foreground">
          Sample data powers every demo with no signup or API key. Want copy-and-own install
          commands?{" "}
          <Link
            href="/blocks"
            className="font-medium text-foreground underline underline-offset-4 hover:opacity-80"
          >
            Browse blocks
          </Link>{" "}
          or explore the{" "}
          <Link
            href="/charts"
            className="font-medium text-foreground underline underline-offset-4 hover:opacity-80"
          >
            chart gallery
          </Link>
          .
        </p>
      </div>
    </main>
  );
}
