"use client";

import * as React from "react";
import { type PrivacyMode, TIERS, tierOf } from "./dial";
import { Meter } from "./meter";
import { ModelNote, UserNote } from "./notes";
import s from "./option-a.module.css";
import { SplitPoster } from "./split-poster";
import type { Story } from "./story";

const WHAT: Record<PrivacyMode, React.ReactNode> = {
  "strict-zero-row": "Schema + tags only. Zero numbers or names ever leave.",
  "pseudonymized-vault": (
    <>
      Names become <code>[[E01]]</code>, dollars become %. Rehydrated on stream.
    </>
  ),
  "aggregated-only": "Pre-rolled totals for VPC / ZDR warehouses. PII dropped.",
};

/** A: a header band that asks the question and holds the dial, then a poster with no controls. */
export function OptionA({ story }: { story: Story }) {
  const [mode, setMode] = React.useState<PrivacyMode>("strict-zero-row");
  const tier = tierOf(mode);
  const kept = {
    "strict-zero-row": story.total,
    "pseudonymized-vault": story.vault.customers[0]!.name,
    "aggregated-only": "raw rows",
  }[mode];

  return (
    <div id="how" className={s.screen}>
      <section className={s.band} aria-labelledby="dial-a">
        <div className={s.in}>
          <header className={s.head}>
            <div>
              <p className={s.eyebrow}>Privacy dial</p>
              <h2 id="dial-a">You choose what the model sees.</h2>
            </div>
            <p className={s.key}>More bars, more for the model.</p>
          </header>
          <fieldset className={s.cards}>
            <legend className="sr-only">Privacy dial</legend>
            {TIERS.map((t, i) => (
              <label key={t.mode} className={s.card}>
                <input
                  type="radio"
                  name="privacy-dial-a"
                  value={t.mode}
                  checked={t.mode === mode}
                  onChange={() => setMode(t.mode)}
                />
                <span className={s.name}>
                  <Meter level={i + 1} className={s.meter} />
                  <b>{t.name}</b>
                  <i>{t.status}</i>
                </span>
                <span className={s.what}>{WHAT[t.mode]}</span>
              </label>
            ))}
          </fieldset>
        </div>
      </section>
      <SplitPoster
        aria-label="What your user sees next to what the model sees"
        never={tier.never}
        kept={kept}
        bands={story.bands}
        user={<UserNote mode={mode} story={story} />}
        model={<ModelNote mode={mode} story={story} />}
      />
    </div>
  );
}
