"use client";

import type { ChartSpec } from "@chartpatch/core";
import { useChartEditor } from "@chartpatch/react";
import * as React from "react";
import { Live } from "@/components/brand/live";
import { ChartView } from "@/components/chartpatch/chart-view/chart-view";
import type { Mood } from "@/lib/brand/art";
import { cue } from "@/lib/brand/cue";
import { EXAMPLES } from "@/lib/examples";
import { cn } from "@/lib/utils";
import s from "./home.module.css";

const { dataset, spec: lines } = EXAMPLES["line-time-series"];
const base = {
  schemaVersion: "1" as const,
  id: lines.id,
  datasetId: dataset.id,
  title: lines.title,
  ...(lines.description ? { description: lines.description } : {}),
};
const bars: ChartSpec = {
  ...base,
  type: "bar",
  category: "month",
  measures: ["revenue"],
  series: "region",
  orientation: "vertical",
  stacking: "none",
};
const donut: ChartSpec = { ...base, type: "donut", category: "region", value: "revenue" };

/** What Patch says never quotes a value: it stands in for a model that cannot see the rows. */
const ORDERS: { ask: string; spec: ChartSpec; reply: string }[] = [
  { ask: "Show it as bars", spec: bars, reply: "Bars it is. Same rows, no new query." },
  { ask: "Back to lines", spec: lines, reply: "Lines again. Still the same 36 rows." },
  {
    ask: "Dash the lines",
    spec: { ...lines, presentation: { variant: "dashed" } },
    reply: "Dashed. Purely cosmetic.",
  },
  {
    ask: "Hatch the bars",
    spec: { ...bars, presentation: { variant: "hatched" } },
    reply: "Hatched. Reads fine in black and white, too.",
  },
  { ask: "Make it a donut", spec: donut, reply: "A donut. Who knew." },
];

const START = {
  ask: "Show monthly revenue by region",
  reply: "Here you go: one line per region. You’ll have to read the numbers, I can’t.",
  mood: "idle" as Mood,
};

/** The real edit engine on a real block: every order is validated, and none of them refetches. */
export function BossItAround() {
  const editor = useChartEditor(dataset, lines);
  const [turn, setTurn] = React.useState(START);
  const [edits, setEdits] = React.useState(0);

  function order({ ask, spec, reply }: (typeof ORDERS)[number]) {
    const result = editor.apply({ op: "replaceSpec", value: spec });
    if (result.ok) {
      setEdits((n) => n + 1);
      setTurn({ ask, reply, mood: "happy" });
      cue("nod");
      return;
    }
    const why = result.issues[0]?.message ?? "That spec does not fit this data.";
    setTurn({ ask, reply: `Refused. ${why} I kept the last good chart.`, mood: "refused" });
    cue("nope");
  }

  return (
    <section id="chat" className={s.chat}>
      <div className={cn(s.in, s.chatGrid)}>
        <div>
          <h2>Boss it around. Nothing reruns.</h2>
          <p className={s.sub}>
            “Show it as bars” changes the drawing, not the data. One query, as many opinions as you
            like, and ten steps of undo.
          </p>
          <div className={s.chips}>
            {ORDERS.map((o) => (
              <button key={o.ask} type="button" className={s.chip} onClick={() => order(o)}>
                {o.ask}
              </button>
            ))}
            <button
              type="button"
              className={s.chip}
              disabled={!editor.canUndo}
              onClick={() => {
                editor.undo();
                setTurn({ ask: "Undo", reply: "Undone. The rows never moved.", mood: "idle" });
              }}
            >
              Undo
            </button>
          </div>
        </div>
        <div className={cn("dark", s.win)}>
          <p className={s.me}>{turn.ask}</p>
          <div className={s.bot}>
            <Live mood={turn.mood} watch idle className="brand-reversed" />
            <p aria-live="polite">{turn.reply}</p>
          </div>
          <ChartView dataset={dataset} spec={editor.spec} className="border-0 shadow-none" />
          <ul className={s.count}>
            <li>
              <b>1</b> query run
            </li>
            <li>
              <b>{edits}</b> {edits === 1 ? "edit" : "edits"} made
            </li>
            <li>
              <b>0</b> rows shown to the model
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
