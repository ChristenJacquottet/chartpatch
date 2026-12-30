"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { type PrivacyMode, TIERS, tierOf } from "./dial";
import { Figures } from "./figures";
import s from "./option-b.module.css";
import { SplitPoster } from "./split-poster";
import type { Story } from "./story";

/** One line of a card: what it is, what arrives, and what was done to it on the way. */
type Line = [label: React.ReactNode, value: React.ReactNode, done?: string];
interface Card {
  badge: string;
  lines: Line[];
  why: string;
}

/** One tag by name, the rest as a count. */
const tagLine = (tags: string[]) => `${tags.at(-1)} and ${tags.length - 1} more`;

/** The same lines in both cards, in the same order, so the change shows line by line. */
function cards(mode: PrivacyMode, story: Story): { kept: string; user: Card; model: Card } {
  const { strict, vault, aggregated } = story;
  if (mode === "strict-zero-row")
    return {
      kept: story.total,
      user: {
        badge: `${strict.rowCount} rows`,
        lines: [
          ["Revenue", story.total],
          ["Rows", strict.rowCount],
          ["Trend", "A line for each region"],
        ],
        why: "Exact figures go from your server to the browser. The model is not on that road.",
      },
      model: {
        badge: "0 values",
        lines: [
          ["revenue", strict.revenue, "no value"],
          ["rowCount", <Figures key="count">{String(strict.rowCount)}</Figures>],
          ["tags", tagLine(strict.tags)],
        ],
        why: "It gets the schema, a row count, and structural tags. Enough to pick a chart.",
      },
    };
  if (mode === "pseudonymized-vault")
    return {
      kept: vault.customers[0]!.name,
      user: {
        badge: "Names put back",
        lines: vault.customers.map((c) => [<mark key="name">{c.name}</mark>, c.december]),
        why: "Your server swaps the names back in while the answer streams.",
      },
      model: {
        badge: `${vault.customers.length} names hidden`,
        lines: vault.customers.map((c, i) => [
          <mark key="token">{c.token}</mark>,
          <Figures key="change">{c.change.replace("\u2212", "-")}</Figures>,
          i ? undefined : "vs. November",
        ]),
        why: "Names turn into tokens, dollars into percentages. It can still explain why.",
      },
    };
  return {
    kept: "raw rows",
    user: {
      badge: "Every row",
      lines: aggregated.rows.map((r, i) => [
        r.region,
        <React.Fragment key="row">
          <mark>{aggregated.customers[i]}</mark> {r.revenue}
        </React.Fragment>,
      ]),
      why: "Your user still sees every row they are allowed to, names included.",
    },
    model: {
      badge: `${aggregated.stripped.join(", ")} dropped`,
      lines: aggregated.rows.map((r) => [r.region, <Figures key="total">{r.revenue}</Figures>]),
      why: "Totals only, for a model in your warehouse, your VPC, or under zero retention.",
    },
  };
}

/** B: one screen. A slim dock names the settings; the two cards explain them, line by line. */
export function OptionB({ story }: { story: Story }) {
  const [mode, setMode] = React.useState<PrivacyMode>("pseudonymized-vault");
  const { kept, user, model } = cards(mode, story);
  return (
    <SplitPoster
      id="how"
      className={s.screen}
      wideNotes
      aria-label="What your user sees next to what the model sees"
      never={tierOf(mode).never}
      kept={kept}
      bands={story.bands}
      user={<Note title="Your user sees" card={user} />}
      model={<Note title="The model sees" card={model} pixel />}
    >
      <fieldset className={s.dock}>
        <legend className="sr-only">Privacy dial</legend>
        <span className={s.eyebrow} aria-hidden="true">
          Privacy dial
        </span>
        <div>
          {TIERS.map((t) => (
            <label key={t.mode}>
              <input
                type="radio"
                name="privacy-dial-b"
                value={t.mode}
                aria-label={t.name}
                checked={t.mode === mode}
                onChange={() => setMode(t.mode)}
              />
              <b>{t.short}</b>
              <i className={cn(t.status === "Default" && s.default)}>{t.status}</i>
            </label>
          ))}
        </div>
      </fieldset>
    </SplitPoster>
  );
}

function Note({ title, card, pixel = false }: { title: string; card: Card; pixel?: boolean }) {
  return (
    <div className={cn(s.note, pixel && s.pixel)} aria-live={pixel ? "polite" : undefined}>
      <p className={s.title}>
        <b>{title}</b>
        <span>{card.badge}</span>
      </p>
      <dl>
        {card.lines.map(([label, value, done], i) => (
          <div key={i}>
            <dt>{label}</dt>
            <dd>
              {value}
              {done ? <em>{done}</em> : null}
            </dd>
          </div>
        ))}
      </dl>
      <p className={s.why}>{card.why}</p>
    </div>
  );
}
