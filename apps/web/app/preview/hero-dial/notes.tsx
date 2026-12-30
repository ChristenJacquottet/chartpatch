import type { PrivacyMode } from "./dial";
import { Figures } from "./figures";
import s from "./notes.module.css";
import { Sentence } from "./split-poster";
import type { Story } from "./story";

/** What the user reads on the poster. The same on every setting: the dial is about the model. */
export function UserNote({ mode, story }: { mode: PrivacyMode; story: Story }) {
  return (
    <>
      <b className={s.title}>Your user sees</b>
      {mode === "strict-zero-row" ? (
        "A year of revenue in three regions, down to the dollar."
      ) : mode === "pseudonymized-vault" ? (
        <Sentence said={story.vault.said} as="name" />
      ) : (
        "Every row they are allowed to, down to the dollar."
      )}
    </>
  );
}

/** What the model gets, in the words of the payload. */
export function ModelNote({ mode, story }: { mode: PrivacyMode; story: Story }) {
  const { strict, aggregated } = story;
  return (
    <>
      <b className={s.title}>The model sees</b>
      {mode === "pseudonymized-vault" ? (
        <Sentence said={story.vault.said} as="token" />
      ) : (
        (mode === "strict-zero-row"
          ? [
              `revenue: ${strict.revenue}`,
              `rowCount: ${strict.rowCount}`,
              `completeness: ${strict.completeness}`,
              `tags: ${strict.tags.join(", ")}`,
            ]
          : [
              "sum(revenue) by region",
              ...aggregated.rows.map((r) => `${r.region}: ${r.revenue}`),
              `${aggregated.stripped.join(", ")}: dropped`,
            ]
        ).map((line) => (
          <span className={s.line} key={line}>
            <Figures>{line}</Figures>
          </span>
        ))
      )}
    </>
  );
}
