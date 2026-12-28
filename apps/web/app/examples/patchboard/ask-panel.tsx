"use client";

import { summarizeInsights } from "@chartpatch/core";
import * as React from "react";
import type { PatchboardMark } from "@/components/chartpatch/patchboard/patchboard";
import { Button } from "@/components/ui/button";

/**
 * What "Ask Patch about West…" opens. The insights are arithmetic from `@chartpatch/core` over the
 * result already on screen. The question is only a draft: opening this panel sends nothing, and
 * this hosted demo has no model to send it to.
 */
export function AskPanel({ mark }: { mark: PatchboardMark }) {
  const [question, setQuestion] = React.useState(`What stands out about ${mark.label}?`);
  const fieldId = React.useId();
  const { uiInsights } = React.useMemo(
    () => summarizeInsights(mark.dataset, mark.spec, { maxInsights: 3 }),
    [mark.dataset, mark.spec],
  );
  const facts = [
    mark.formattedValue,
    mark.share ? `${mark.share} of the total on this chart` : null,
    mark.change,
  ].filter(Boolean);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4 text-sm">
      <section aria-labelledby={`${fieldId}-insights`} className="flex flex-col gap-3">
        <h3 id={`${fieldId}-insights`} className="font-semibold">
          Worked out in your browser
        </h3>
        <dl data-testid="local-insights" className="flex flex-col divide-y rounded-lg border">
          <div className="flex flex-col gap-0.5 px-3 py-2.5">
            <dt className="font-medium">{mark.label}</dt>
            <dd className="text-muted-foreground tabular-nums">{facts.join(" · ")}</dd>
          </div>
          {uiInsights.map((insight) => (
            <div key={insight.id} className="flex flex-col gap-0.5 px-3 py-2.5">
              <dt className="font-medium">
                {insight.label}: {insight.value}
              </dt>
              <dd className="text-muted-foreground">{insight.detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby={`${fieldId}-ask`} className="flex flex-col gap-3">
        <h3 id={`${fieldId}-ask`} className="font-semibold">
          Your question
        </h3>
        <textarea
          aria-labelledby={`${fieldId}-ask`}
          aria-describedby={`${fieldId}-notice ${fieldId}-demo`}
          rows={3}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:text-base"
        />
        <p id={`${fieldId}-notice`} className="font-medium">
          Sends your question and the column names. No rows.
        </p>
        <p className="text-muted-foreground">
          Columns: {mark.columns.join(", ")}.
          {question.includes(mark.label)
            ? ` “${mark.label}” is in your question, so edit it out if it is private.`
            : null}
        </p>
        <Button disabled className="self-start max-md:h-11">
          Send
        </Button>
        <p id={`${fieldId}-demo`} className="text-muted-foreground">
          This hosted demo has no model key, so sending is off. Everything above ran in your
          browser.
        </p>
      </section>
    </div>
  );
}
