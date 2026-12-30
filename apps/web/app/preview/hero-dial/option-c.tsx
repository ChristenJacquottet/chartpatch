"use client";

import type * as React from "react";
import { CopyButton } from "@/components/copy-button";
import { cn } from "@/lib/utils";
import { type PrivacyMode, TIERS } from "./dial";
import { Meter } from "./meter";
import { ModelNote, UserNote } from "./notes";
import s from "./option-c.module.css";
import { SplitPoster } from "./split-poster";
import type { Story } from "./story";

interface Column {
  who: string;
  sent: [key: string, value: React.ReactNode][];
  rendered: React.ReactNode;
}

function columns(story: Story): Record<PrivacyMode, Column> {
  const { strict, vault, aggregated } = story;
  const [first] = vault.customers;
  return {
    "strict-zero-row": {
      who: "Where HIPAA and PCI teams start. The model picks the chart and never sees a value.",
      sent: [
        ["revenue", strict.revenue],
        ["rowCount", strict.rowCount],
        ["completeness", strict.completeness],
        ["tags", `${strict.tags.at(-1)}, +${strict.tags.length - 1} more`],
      ],
      rendered: story.total,
    },
    "pseudonymized-vault": {
      who: "For AI analysts that explain why. The model reasons over tokens and percentages.",
      sent: [
        ["customer", <mark key="token">{vault.row.customer}</mark>],
        ["deltaPct", vault.row.deltaPct],
        ["sharePct", vault.row.sharePct],
        ["rank", vault.row.rank],
      ],
      rendered: (
        <>
          <mark>{first!.name}</mark> {first!.change}
        </>
      ),
    },
    "aggregated-only": {
      who: "For a model in your warehouse, your VPC, or under zero data retention.",
      sent: [
        ...aggregated.rows.map((r) => [r.region, r.raw] as [string, number]),
        ["strippedFields", aggregated.stripped.join(", ")],
      ],
      rendered: (
        <>
          <mark>{aggregated.customers[0]}</mark> {aggregated.rows[0]!.revenue}
        </>
      ),
    },
  };
}

/** C: the poster says one thing, zero rows. The other settings get a comparison of their own. */
export function OptionC({ story }: { story: Story }) {
  const tiers = columns(story);
  return (
    <>
      <SplitPoster
        id="how"
        className={s.screen}
        aria-label="What your user sees next to what the model sees"
        never={TIERS[0].never}
        kept={story.total}
        bands={story.bands}
        user={<UserNote mode="strict-zero-row" story={story} />}
        model={<ModelNote mode="strict-zero-row" story={story} />}
      />
      <section className={s.tiers} aria-labelledby="dial-c">
        <div className={s.in}>
          <h2 id="dial-c">
            Need more than schema? <br />
            Turn the privacy dial.
          </h2>
          <ul>
            {TIERS.map((t, i) => {
              const { who, sent, rendered } = tiers[t.mode];
              // The real option on `chartTool` and `chartSystemPrompt`.
              const config = `privacyMode: "${t.mode}"`;
              return (
                <li key={t.mode} className={cn(s.tier, i === 0 && s.first)}>
                  <div className={s.top}>
                    <Meter level={i + 1} className={s.meter} />
                    <i>{t.status}</i>
                  </div>
                  <h3>{t.name}</h3>
                  <p className={s.who}>{who}</p>
                  <div className={s.sent}>
                    <p>
                      <span aria-hidden="true">
                        <i className={s.dot} />
                        <i className={s.dot} />
                        <i className={s.dot} />
                      </span>
                      Sent to LLM
                    </p>
                    <dl>
                      {sent.map(([key, value]) => (
                        <div key={key}>
                          <dt>{key}:</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                  <div className={s.rendered}>
                    <p>Rendered in browser</p>
                    <b>{rendered}</b>
                  </div>
                  <div className={s.config}>
                    <code>{config}</code>
                    <CopyButton text={config} label={`Copy ${t.name} config`} compact />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </>
  );
}
