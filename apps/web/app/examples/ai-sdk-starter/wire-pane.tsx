"use client";

import { ArrowUpRight, ShieldAlert, ShieldCheck, ShieldQuestion } from "lucide-react";
import { Tabs } from "radix-ui";
import * as React from "react";
import { CodeBlock } from "@/components/code-block";
import { CopyButton } from "@/components/copy-button";
import { GITHUB_URL } from "@/lib/site";
import { cn } from "@/lib/utils";
import type { Step } from "../../../../../packages/ai-sdk/examples/starter.ts";
import { newestMessage, type Shield, splitJson, type TurnRecord } from "./wire";

export const TABS = { model: "Model saw", browser: "Browser got", trace: "Trace" } as const;
export type TabName = keyof typeof TABS;

const SOURCE = `${GITHUB_URL}/blob/main/packages/ai-sdk/examples/starter.ts`;
const SHIELDS = { clear: ShieldCheck, leak: ShieldAlert, unknown: ShieldQuestion };

export function PrivacyBadge({ shield, className }: { shield: Shield; className?: string }) {
  const Icon = SHIELDS[shield.tone];
  return (
    <p
      data-shield={shield.tone}
      className={cn(
        "flex items-center gap-3 rounded-xl border px-3 py-2",
        shield.tone === "clear" && "border-patch/50 bg-slab text-patch",
        shield.tone === "leak" && "border-transparent bg-pop text-on-pop",
        shield.tone === "unknown" && "border-on-slab/30 bg-slab text-on-slab",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-6 shrink-0" />
      <span className="min-w-0 text-sm">
        <span className="font-semibold sm:text-base">{shield.title}</span>
        <span className="whitespace-nowrap"> · {shield.detail}</span>
      </span>
    </p>
  );
}

/** Exact JSON, scrolled to the lines that matter for this step. */
function Json({
  root,
  path,
  className,
}: {
  root: unknown;
  path: readonly (string | number)[];
  className?: string;
}) {
  const pre = React.useRef<HTMLPreElement>(null);
  const [before, target, after] = splitJson(root, path);
  React.useEffect(() => {
    const el = pre.current!;
    let shown = false;
    // Below 1024 px the pane may still be hidden, and nothing scrolls until it has a size.
    const sizes = new ResizeObserver(() => {
      if (!shown && el.clientHeight > 0) {
        const mark = el.querySelector("mark");
        el.scrollTop = mark ? mark.offsetTop - 8 : 0;
      }
      shown = el.clientHeight > 0;
    });
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [before, target]);
  return (
    <CodeBlock
      ref={pre}
      className={cn(
        "relative min-h-0 flex-1 overflow-auto rounded-lg bg-on-slab/5 p-3 break-words whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-on-slab",
        className,
      )}
    >
      {before}
      {target ? (
        <mark className="-mx-3 block border-l-4 border-on-slab bg-on-slab/15 pr-3 pl-2 text-inherit">
          {target}
        </mark>
      ) : null}
      {after}
    </CodeBlock>
  );
}

export function WirePane({
  turn,
  step,
  shield,
  empty,
  tab,
  onTab,
  className,
}: {
  turn: TurnRecord | undefined;
  step: Step | undefined;
  shield: Shield;
  /** Shown instead of a payload when there is no turn. */
  empty: string;
  tab: TabName;
  onTab: (tab: TabName) => void;
  className?: string;
}) {
  const request = turn && step ? turn.trace[step.requestIndex] : undefined;
  const browser = turn && {
    chartToolResult: turn.result,
    ...(turn.fallback ? { authorizedTable: turn.fallback } : {}),
  };
  const trace = turn && {
    question: turn.question,
    steps: turn.steps,
    privacy: turn.privacy,
    requests: turn.trace,
  };
  const payload = { model: request, browser, trace }[tab];

  return (
    <aside
      aria-labelledby="wire-title"
      className={cn("min-h-0 min-w-0 flex-col rounded-2xl bg-slab text-on-slab", className)}
    >
      <Tabs.Root
        value={tab}
        onValueChange={(value) => onTab(value as TabName)}
        className="flex min-h-0 flex-1 flex-col gap-3 p-4 pb-0"
      >
        <h2 id="wire-title" className="font-display text-lg max-lg:sr-only">
          On the wire
        </h2>
        <PrivacyBadge shield={shield} className="max-lg:hidden" />
        <Tabs.List aria-label="On the wire" className="flex gap-1 rounded-lg bg-on-slab/10 p-1">
          {Object.entries(TABS).map(([value, label]) => (
            <Tabs.Trigger
              key={value}
              value={value}
              className="min-h-8 flex-1 cursor-pointer rounded-md px-2 text-sm font-medium whitespace-nowrap outline-none hover:bg-on-slab/10 focus-visible:ring-2 focus-visible:ring-on-slab data-[state=active]:bg-on-slab data-[state=active]:text-slab pointer-coarse:min-h-11"
            >
              {label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content
          value={tab}
          tabIndex={-1}
          className="flex min-h-0 flex-1 flex-col gap-2 outline-none"
        >
          {!turn || !payload ? (
            <p className="m-auto max-w-xs text-center text-sm text-on-slab-soft">{empty}</p>
          ) : tab === "model" ? (
            <ModelSaw turn={turn} step={step!} />
          ) : tab === "browser" ? (
            <>
              <h3 className="text-sm font-semibold">{browserHeading(turn, shield)}</h3>
              <Json
                root={browser}
                path={
                  turn.fallback
                    ? ["authorizedTable", "rows"]
                    : ["chartToolResult", "dataset", "rows"]
                }
                className="font-mono text-xs leading-5"
              />
            </>
          ) : (
            <>
              <h3 className="text-sm font-semibold">Every step and request, in order</h3>
              <Json root={trace} path={[]} className="font-mono text-xs leading-5" />
            </>
          )}
        </Tabs.Content>
      </Tabs.Root>
      <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 px-2 pointer-coarse:[&>*]:min-h-11">
        {payload ? (
          <CopyButton
            key={`${tab}-${step?.id}`}
            label="Copy"
            text={() => JSON.stringify(payload, null, 2)}
          />
        ) : (
          <span />
        )}
        <a
          href={SOURCE}
          className="flex min-h-8 items-center gap-1 rounded-md px-2 text-sm font-medium underline-offset-4 hover:underline"
        >
          View source
          <ArrowUpRight aria-hidden="true" className="size-4" />
        </a>
      </div>
    </aside>
  );
}

function browserHeading(turn: TurnRecord, shield: Shield) {
  if (!turn.fallback && turn.result.status === "error") return "No rows went to your browser";
  return shield.tone === "clear"
    ? "These rows went to your browser, not to the model"
    : "These rows went to your browser";
}

function ModelSaw({ turn, step }: { turn: TurnRecord; step: Step }) {
  const request = turn.trace[step.requestIndex]!;
  const { path, note } = newestMessage(request);
  // A refusal the model got back sits in a later request than the proposal before it.
  const proposal = turn.steps[turn.steps.indexOf(step) - 1];
  const unsent = step.kind === "refused" && proposal?.requestIndex === step.requestIndex;
  return (
    <>
      <div>
        <h3 className="text-sm font-semibold">
          Request {step.requestIndex + 1} of {turn.trace.length} · {request.tool}
        </h3>
        <p className="text-xs text-on-slab-soft">
          {unsent ? "This refusal ended the turn, so the model never got it back. " : ""}
          Marked: {note}.
        </p>
      </div>
      <Json
        root={request}
        path={["prompt", path]}
        className="text-base leading-6 [font-family:var(--font-pixelify)]"
      />
    </>
  );
}
