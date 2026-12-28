"use client";

import * as React from "react";
import { Live } from "@/components/brand/live";
import { AnswerCard } from "@/components/chartpatch/answer-card/answer-card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Ask, Intent } from "../../../../../packages/ai-sdk/examples/starter.ts";
import { Notice, Question, TurnItem } from "./timeline";
import {
  chartName,
  mergeTurns,
  privacyShield,
  type Shield,
  type StarterState,
  type TurnRecord,
} from "./wire";
import { PrivacyBadge, type TabName, WirePane } from "./wire-pane";

const endpoint = "/api/ai-sdk-starter";
const STEP_MS = 450;
const SCENARIOS: [Intent, string][] = [
  ["donut", "Try a donut of averages"],
  ["bars", "Ask for bars"],
  ["repeat", "Force two refusals"],
];

async function call(url: string, init?: RequestInit): Promise<StarterState> {
  const response = await fetch(url, init);
  const body = await response.json();
  if (!response.ok)
    throw new Error(typeof body.error === "string" ? body.error : "Session unavailable.");
  return body;
}

function useMedia(query: string, server: boolean) {
  return React.useSyncExternalStore(
    React.useCallback(
      (changed) => {
        const media = matchMedia(query);
        media.addEventListener("change", changed);
        return () => media.removeEventListener("change", changed);
      },
      [query],
    ),
    () => matchMedia(query).matches,
    () => server,
  );
}

/**
 * Keeps the newest turn in view while it grows, with its question at the top once it is taller
 * than the pane. Any scrolling, typing, or click in the pane hands control back to the reader.
 */
function useFollow() {
  const box = React.useRef<HTMLDivElement>(null);
  const following = React.useRef(true);
  React.useEffect(() => {
    const el = box.current!;
    const place = () => {
      if (!following.current) return;
      const newest = el.querySelector<HTMLElement>("[data-latest]");
      const bottom = el.scrollHeight - el.clientHeight;
      el.scrollTop = newest ? Math.min(bottom, newest.offsetTop - 16) : 0;
    };
    const stop = () => {
      following.current = false;
    };
    const events = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
    for (const name of events) el.addEventListener(name, stop, { passive: true });
    const sizes = new ResizeObserver(place);
    sizes.observe(el);
    sizes.observe(el.firstElementChild!);
    return () => {
      for (const name of events) el.removeEventListener(name, stop);
      sizes.disconnect();
    };
  }, []);
  const follow = React.useCallback(() => {
    following.current = true;
  }, []);
  return { box, follow };
}

/** The line from the selected step to its request, across the gap between the panes. */
function Wire({ box }: { box: React.RefObject<HTMLDivElement | null> }) {
  const line = React.useRef<HTMLSpanElement>(null);
  // Runs after every render, because any of them can move the selected step.
  React.useEffect(() => {
    const scroller = box.current!;
    const grid = line.current!.parentElement!;
    const place = () => {
      const row = scroller.querySelector('[data-step][aria-pressed="true"]');
      const from = row?.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      const outer = grid.getBoundingClientRect();
      const pane = grid.querySelector("aside")!.getBoundingClientRect();
      const y = (from?.top ?? 0) + 18;
      const visible = from !== undefined && y > view.top && y < view.bottom;
      line.current!.style.cssText = visible
        ? `top:${y - outer.top}px;left:${from.right - outer.left}px;width:${pane.left - from.right}px`
        : "visibility:hidden";
    };
    place();
    scroller.addEventListener("scroll", place, { passive: true });
    const sizes = new ResizeObserver(place);
    sizes.observe(scroller);
    sizes.observe(scroller.firstElementChild!);
    return () => {
      scroller.removeEventListener("scroll", place);
      sizes.disconnect();
    };
  });
  return (
    <span
      ref={line}
      aria-hidden="true"
      style={{ visibility: "hidden" }}
      className="pointer-events-none absolute hidden h-0.5 bg-foreground lg:block"
    />
  );
}

const subtle =
  "min-h-8 cursor-pointer rounded-md px-2 text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring aria-disabled:cursor-default aria-disabled:opacity-60 pointer-coarse:min-h-11";

export function Starter({
  prompts,
  heading,
}: {
  prompts: Record<Intent, string>;
  /** The icon, title, and sentence of the page's header row. */
  heading: React.ReactNode;
}) {
  const [state, setState] = React.useState<StarterState>();
  const [pending, setPending] = React.useState<string>();
  const [failure, setFailure] = React.useState<{ message: string; ask?: Ask }>();
  const [playing, setPlaying] = React.useState<{ id: string; shown: number }>();
  /** The turn that ran in this visit, as opposed to one restored from the session. */
  const [fresh, setFresh] = React.useState<string>();
  const [picked, setPicked] = React.useState<{ turn: string; step: string }>();
  const [reopened, setReopened] = React.useState<readonly string[]>([]);
  const [pane, setPane] = React.useState<"conversation" | "wire">("conversation");
  const [tab, setTab] = React.useState<TabName>("model");
  const [token, setToken] = React.useState("");
  const [draft, setDraft] = React.useState("");
  const still = useMedia("(prefers-reduced-motion: reduce)", true);
  const wireToggle = React.useRef<HTMLButtonElement>(null);
  const { box, follow } = useFollow();

  React.useEffect(() => {
    const controller = new AbortController();
    call(endpoint, { signal: controller.signal })
      .then(setState)
      .catch(() => {
        if (controller.signal.aborted) return;
        // Asking still works: the server starts a new session.
        setState({ live: false, viewer: "", turns: [] });
        setFailure({ message: "Could not restore the thread. You can start a new one." });
      });
    return () => controller.abort();
  }, []);

  const turns = state?.turns ?? [];
  const latest = turns.at(-1);
  const total = latest?.steps.length ?? 0;

  React.useEffect(() => {
    if (!playing) return;
    if (playing.shown >= total) return setPlaying(undefined);
    const timer = setTimeout(
      () => setPlaying({ id: playing.id, shown: playing.shown + 1 }),
      STEP_MS,
    );
    return () => clearTimeout(timer);
  }, [playing, total]);

  async function send(ask: Ask) {
    if (!state || pending) return;
    const question = typeof ask === "string" ? prompts[ask] : ask.question;
    setPending(question);
    setFailure(undefined);
    setPlaying(undefined);
    setPicked(undefined);
    setReopened([]);
    setPane("conversation");
    setTab("model");
    follow();
    // The big first button is about to go away; keep the keyboard in the conversation.
    if (turns.length === 0) box.current?.focus({ preventScroll: true });
    try {
      const action = typeof ask === "string" ? ask : "ask";
      const reply = await call(
        `${endpoint}?action=${action}${turns.length > 0 ? "&continues=1" : ""}`,
        {
          method: "POST",
          headers: state.live && token ? { "x-starter-token": token } : {},
          ...(typeof ask === "string" ? {} : { body: ask.question }),
        },
      );
      setState({ ...reply, turns: mergeTurns(state, reply) });
      setFresh(reply.turn?.id);
      if (reply.turn && !reply.live && !still) setPlaying({ id: reply.turn.id, shown: 1 });
      if (typeof ask !== "string") setDraft("");
    } catch (error) {
      setFailure({ message: error instanceof Error ? error.message : "No answer.", ask });
    } finally {
      setPending(undefined);
    }
  }

  async function startOver() {
    if (pending) return;
    try {
      const reply = await call(`${endpoint}?action=reset`, { method: "POST" });
      box.current?.focus({ preventScroll: true });
      setState(reply);
      setFailure(undefined);
      setPlaying(undefined);
      setPicked(undefined);
      setPane("conversation");
    } catch (error) {
      setFailure({ message: error instanceof Error ? error.message : "Could not start over." });
    }
  }

  function retry(turn: TurnRecord) {
    return send(turn.intent === "ask" ? { question: turn.question } : turn.intent);
  }

  function pick(turn: string, step: string) {
    setPicked({ turn, step });
    setTab("model");
    setPane("wire");
    if (!matchMedia("(min-width: 1024px)").matches) wireToggle.current?.focus();
  }

  const shownSteps = (turn: TurnRecord) =>
    playing?.id === turn.id ? playing.shown : turn.steps.length;
  const busy = pending !== undefined;
  // Without a pick, the wire follows the newest step.
  const unfinished = busy || (failure?.ask !== undefined && !picked);
  const turn = unfinished ? undefined : (turns.find((t) => t.id === picked?.turn) ?? latest);
  const step =
    turn &&
    (turn.steps.find((s) => s.id === picked?.step && turn.id === picked.turn) ??
      turn.steps[shownSteps(turn) - 1]);
  const shield: Shield = busy
    ? { tone: "unknown", title: "Checking this turn", detail: "waiting for the server" }
    : unfinished
      ? { tone: "unknown", title: "Not checked", detail: "the last turn did not finish" }
      : privacyShield(turn?.privacy);
  const started = turns.length > 0 || busy;
  const slowed = state?.live === false && !still;

  const scenario = ([intent, label]: (typeof SCENARIOS)[number], primary = false) => (
    <Button
      key={intent}
      variant={primary ? "default" : "outline"}
      size={primary ? "lg" : "default"}
      disabled={!state}
      aria-disabled={busy}
      onClick={() => send(intent)}
      className="rounded-full aria-disabled:cursor-default aria-disabled:opacity-60 pointer-coarse:min-h-11"
    >
      {label}
    </Button>
  );

  return (
    <>
      <div className="bg-ground text-on-ground">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4">
          {heading}
          <p className="ml-auto shrink-0 rounded-full bg-on-ground/10 px-3 py-1 text-xs font-medium">
            {state ? (
              <>
                {state.live ? "Live" : "Scripted"}
                <span className="max-sm:hidden"> model</span> · sample data
              </>
            ) : (
              "Sample data"
            )}
          </p>
        </div>
      </div>
      <div className="mx-auto max-w-7xl p-4">
        <div className="flex h-[calc(100dvh-var(--header,61px)-56px-32px)] max-h-[960px] min-h-[520px] flex-col gap-3">
          <div className="flex flex-col gap-3 lg:hidden">
            <PrivacyBadge shield={shield} />
            <fieldset className="flex gap-1 rounded-lg bg-secondary p-1" aria-label="View">
              {(["conversation", "wire"] as const).map((name) => (
                <button
                  key={name}
                  ref={name === "wire" ? wireToggle : undefined}
                  type="button"
                  aria-pressed={pane === name}
                  onClick={() => setPane(name)}
                  className="min-h-8 flex-1 cursor-pointer rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring aria-pressed:bg-background pointer-coarse:min-h-11"
                >
                  {name === "wire" ? "On the wire" : "Conversation"}
                </button>
              ))}
            </fieldset>
          </div>
          <div className="relative grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(380px,0.85fr)]">
            <section
              aria-labelledby="conversation-title"
              className={cn(
                "min-h-0 min-w-0 flex-col overflow-clip rounded-2xl border lg:flex",
                pane === "conversation" ? "flex" : "hidden",
              )}
            >
              <div className="flex min-h-14 shrink-0 items-center gap-1 border-b px-4 py-1.5">
                <div className="min-w-0 flex-1">
                  <h2 id="conversation-title" className="text-sm font-semibold max-lg:sr-only">
                    Conversation
                  </h2>
                  {slowed ? (
                    <p className="text-xs text-pretty text-muted-foreground">
                      Scripted model · steps slowed down so you can read them
                    </p>
                  ) : null}
                </div>
                {turns.length > 0 ? (
                  <>
                    <button
                      type="button"
                      aria-disabled={busy}
                      onClick={() => latest && retry(latest)}
                      className={subtle}
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      aria-disabled={busy}
                      onClick={startOver}
                      className={cn(subtle, "shrink-0")}
                    >
                      Start over
                    </button>
                  </>
                ) : null}
              </div>
              <div
                ref={box}
                tabIndex={-1}
                className="relative min-h-0 flex-1 overflow-y-auto outline-none"
              >
                <div className={cn("p-4", !started && "grid min-h-full place-items-center")}>
                  {started ? (
                    <ol aria-label="Turns" className="space-y-4">
                      {turns.map((t) => {
                        const newest = t === latest && !busy;
                        return (
                          <TurnItem
                            key={t.id}
                            turn={t}
                            latest={newest}
                            open={newest || reopened.includes(t.id)}
                            onToggle={() =>
                              setReopened((ids) =>
                                ids.includes(t.id)
                                  ? ids.filter((id) => id !== t.id)
                                  : [...ids, t.id],
                              )
                            }
                            shown={shownSteps(t)}
                            selected={t.id === turn?.id ? step?.id : undefined}
                            patch={t.id === fresh && newest}
                            onPick={(s) => pick(t.id, s.id)}
                          />
                        );
                      })}
                      {pending ? (
                        <li data-latest="" className="space-y-3">
                          <Question>{pending}</Question>
                          <AnswerCard pendingLabel="Running the tools" />
                        </li>
                      ) : null}
                    </ol>
                  ) : (
                    <div className="flex flex-col items-center gap-5 text-center">
                      <Live mood="idle" watch idle className="size-32" />
                      <p className="max-w-xs text-lg font-medium text-balance">
                        Averages can’t be slices. Watch what happens.
                      </p>
                      {scenario(SCENARIOS[0]!, true)}
                      {state?.sessionNotice ? <Notice>{state.sessionNotice}</Notice> : null}
                    </div>
                  )}
                  {failure ? (
                    <div
                      role="alert"
                      className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm"
                    >
                      <p className="min-w-0 flex-1">{failure.message}</p>
                      {failure.ask ? (
                        <button
                          type="button"
                          onClick={() => failure.ask && send(failure.ask)}
                          className={subtle}
                        >
                          Try again
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="shrink-0 space-y-3 border-t px-4 py-3">
                <div className="flex flex-wrap gap-2">
                  {SCENARIOS.slice(started ? 0 : 1).map((item) => scenario(item))}
                </div>
                {state?.live ? (
                  <LiveComposer
                    draft={draft}
                    onDraft={setDraft}
                    token={token}
                    onToken={setToken}
                    busy={busy}
                    onAsk={(question) => send({ question })}
                  />
                ) : null}
              </div>
            </section>
            <WirePane
              turn={turn}
              step={step}
              shield={shield}
              empty={
                busy
                  ? "Waiting for the first request…"
                  : unfinished
                    ? "The last turn did not finish, so there is nothing to show."
                    : "Every request the model gets shows up here, word for word."
              }
              tab={tab}
              onTab={setTab}
              className={cn("lg:flex", pane === "wire" ? "flex" : "hidden")}
            />
            <Wire box={box} />
          </div>
        </div>
        <p role="status" className="sr-only">
          {announcement(busy, turn, step)}
        </p>
      </div>
    </>
  );
}

function announcement(
  busy: boolean,
  turn: TurnRecord | undefined,
  step: TurnRecord["steps"][number] | undefined,
) {
  if (busy) return "Running the tools.";
  if (!turn || !step) return "";
  const text = step.issueText ?? (step.kind === "query" ? "" : chartName(step.chartType));
  return `Step ${turn.steps.indexOf(step) + 1}, ${step.label}. ${text}`;
}

function LiveComposer({
  draft,
  onDraft,
  token,
  onToken,
  busy,
  onAsk,
}: {
  draft: string;
  onDraft: (value: string) => void;
  token: string;
  onToken: (value: string) => void;
  busy: boolean;
  onAsk: (question: string) => void;
}) {
  const field =
    "min-h-9 min-w-0 rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring pointer-coarse:min-h-11";
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.trim() && !busy) onAsk(draft.trim());
      }}
    >
      <div className="flex gap-2">
        <input
          aria-label="Ask about average order value"
          placeholder="Ask about average order value by account"
          maxLength={500}
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          className={cn(field, "flex-1")}
        />
        <Button type="submit" aria-disabled={busy || !draft.trim()}>
          Ask
        </Button>
      </div>
      <label className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        Local starter token
        <input
          type="password"
          autoComplete="off"
          value={token}
          onChange={(event) => onToken(event.target.value)}
          className={cn(field, "min-h-8 flex-1")}
        />
        Each turn calls your model and may cost money.
      </label>
    </form>
  );
}
