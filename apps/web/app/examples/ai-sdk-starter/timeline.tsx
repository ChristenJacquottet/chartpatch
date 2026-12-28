"use client";

import { Check, ChevronRight, X } from "lucide-react";
import type * as React from "react";
import { Live } from "@/components/brand/live";
import { AnswerCard } from "@/components/chartpatch/answer-card/answer-card";
import { DataTable } from "@/components/chartpatch/data-table/data-table";
import { cn } from "@/lib/utils";
import type { Step } from "../../../../../packages/ai-sdk/examples/starter.ts";
import { chartName, duration, privacyShield, type TurnRecord, turnTitle } from "./wire";

const marker = "z-10 grid size-5 shrink-0 place-items-center rounded-full";

function Marker({ kind }: { kind: Step["kind"] }) {
  if (kind === "refused") {
    return (
      <span aria-hidden="true" className={cn(marker, "bg-(--stamp) text-background")}>
        <X className="size-3.5" strokeWidth={3.5} />
      </span>
    );
  }
  const passed = kind === "repaired" || kind === "accepted";
  return (
    <span
      aria-hidden="true"
      className={cn(marker, passed ? "bg-primary text-primary-foreground" : "bg-foreground")}
    >
      {passed ? <Check className="size-3.5" strokeWidth={3.5} /> : null}
    </span>
  );
}

function detail(step: Step, turn: TurnRecord): string | undefined {
  if (step.kind === "refused") return undefined;
  if (step.kind === "fallback") return turn.narrative;
  if (step.kind !== "query") return chartName(step.chartType);
  // Said only when the scan of the real requests backs it up.
  return privacyShield(turn.privacy).tone === "clear" ? "ID + columns only" : "Not verified";
}

function Timeline({
  turn,
  shown,
  selected,
  patch,
  onPick,
}: {
  turn: TurnRecord;
  shown: number;
  selected: string | undefined;
  /** Let Patch say no. Only for a turn that just ran, so it never repeats itself. */
  patch: boolean;
  onPick: (step: Step) => void;
}) {
  const firstRefusal = turn.steps.findIndex((step) => step.kind === "refused");
  return (
    <ol aria-label="Steps">
      {turn.steps.slice(0, shown).map((step, i) => (
        <li
          key={step.id}
          className={cn(
            "relative motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1",
            i < shown - 1 &&
              "before:absolute before:top-4 before:-bottom-4 before:left-[17px] before:w-0.5 before:bg-border",
          )}
        >
          <button
            type="button"
            data-step={step.kind}
            aria-pressed={selected === step.id}
            onClick={() => onPick(step)}
            className="relative flex min-h-9 w-full cursor-pointer items-start gap-3 rounded-lg px-2 py-2 text-left text-sm outline-none hover:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring aria-pressed:bg-accent pointer-coarse:min-h-11"
          >
            <Marker kind={step.kind} />
            <span className="min-w-0 flex-1">
              <span className="font-semibold">
                <span className="mr-1">{i + 1}</span>{" "}
                {step.kind === "refused" ? (
                  <span className="inline-block -rotate-2 rounded border-2 border-(--stamp) px-1.5 text-xs leading-5 font-bold tracking-wide text-(--stamp) uppercase">
                    {step.label}
                  </span>
                ) : (
                  step.label
                )}
              </span>{" "}
              <span className="ml-1 text-muted-foreground">{detail(step, turn)}</span>
              {step.kind === "refused" ? (
                <span className="mt-1.5 flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-pretty">{step.issueText}</span>
                    <span className="block font-mono text-xs break-all text-muted-foreground">
                      {step.issueCode}
                    </span>
                  </span>
                  {patch && i === firstRefusal ? (
                    <Live mood="refused" className="size-14 shrink-0" />
                  ) : null}
                </span>
              ) : null}
            </span>
            <span className="flex shrink-0 items-center gap-2 text-xs leading-5 text-muted-foreground tabular-nums">
              {duration(step.durationMs)}
              <span className={cn("hidden sm:inline", selected === step.id && "font-semibold")}>
                Request {step.requestIndex + 1}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** The visitor's side of the conversation. */
export function Question({ children }: { children: React.ReactNode }) {
  return (
    <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-secondary px-3.5 py-2 text-sm text-pretty text-secondary-foreground">
      {children}
    </p>
  );
}

function Answer({ turn }: { turn: TurnRecord }) {
  const table = turn.fallback;
  return (
    <>
      {table ? (
        <DataTable
          dataset={table}
          size="sm"
          spec={{
            schemaVersion: "1",
            id: "fallback",
            datasetId: table.id,
            title: "Average order value by account",
            type: "table",
            columns: table.fields.map((f) => f.id),
          }}
        />
      ) : (
        <AnswerCard result={turn.result} narrative={turn.narrative} size="sm" />
      )}
      {turn.summary ? (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm">
          <span className="block text-xs text-muted-foreground">
            Server summary · outside model history
          </span>
          {turn.summary}
        </p>
      ) : null}
    </>
  );
}

/** One turn. Finished turns fold to a line when the next one starts, and open again on request. */
export function TurnItem({
  turn,
  latest,
  open,
  onToggle,
  shown,
  ...timeline
}: {
  turn: TurnRecord;
  latest: boolean;
  open: boolean;
  onToggle: () => void;
  shown: number;
  selected: string | undefined;
  patch: boolean;
  onPick: (step: Step) => void;
}) {
  const body = `turn-${turn.id}`;
  return (
    <li data-latest={latest ? "" : undefined} className="space-y-3">
      {turn.sessionNotice ? <Notice>{turn.sessionNotice}</Notice> : null}
      {latest ? null : (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={body}
          onClick={onToggle}
          className="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring pointer-coarse:min-h-11"
        >
          <ChevronRight
            aria-hidden="true"
            className={cn("size-4 shrink-0 motion-safe:transition-transform", open && "rotate-90")}
          />
          <span className="min-w-0 flex-1 font-medium">{turnTitle(turn)}</span>
        </button>
      )}
      <div id={body} hidden={!open} className="space-y-3">
        {open ? (
          <>
            <Question>{turn.question}</Question>
            <Timeline turn={turn} shown={shown} {...timeline} />
            {shown < turn.steps.length ? (
              // Holds the chart's place while the recorded steps play.
              <AnswerCard pendingLabel="Waiting for the last step" />
            ) : (
              <Answer turn={turn} />
            )}
          </>
        ) : null}
      </div>
    </li>
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed px-3 py-2 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}
