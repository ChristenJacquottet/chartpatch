"use client";

import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  MessagePrimitive,
  type TextMessagePartComponent,
  ThreadPrimitive,
  useAuiState,
} from "@assistant-ui/react";
import {
  type AssistantChatMessage,
  type ChartpatchRuntimeOptions,
  type ChartToolPartView,
  type ChatMode,
  type ChatState,
  type ChatTransport,
  chartToolComponents,
  createHttpTransport,
  latestCompleteResult,
  readMessageMeta,
  STATUS_LABELS,
  useChartpatchRuntime,
} from "@chartpatch/assistant-ui";
import { ArrowDown, ArrowRight, ArrowUp, RotateCcw, Square } from "lucide-react";
import * as React from "react";
import { AnswerCard } from "@/components/chartpatch/answer-card/answer-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type AnalyticsChatLayout = "contained" | "inline";

export interface AnalyticsChatProps {
  /** Where questions go. Defaults to the same-origin HTTP transport at /api/chartpatch. */
  transport?: ChatTransport;
  /** Shown as a badge. Fixture mode must use a scripted or sample-data transport. */
  mode?: ChatMode;
  /** Badge text. Defaults to "Scripted demo · sample data" (fixture) or "Live". */
  modeLabel?: string;
  title?: string;
  /**
   * Layout mode:
   * - `"inline"` (default): flows with the document while pinning the composer with `sticky bottom-4`.
   * - `"contained"`: fills its parent's height (`h-full min-h-0`) with an internal scrolling
   *   viewport and a pinned composer dock. The host page sets the container height.
   */
  layout?: AnalyticsChatLayout;
  /** One-click questions shown in the empty state before the first turn. */
  starterPrompts?: string[];
  /**
   * Context-aware follow-up chips shown in a single compact row above the composer once a chart
   * exists in the thread (at most 3).
   */
  followUpPrompts?: string[];
  /**
   * Optional empty-state content rendered above the starter prompts when the thread has no
   * messages. Keeps this block theme- and brand-neutral while allowing host customization.
   */
  emptyState?: React.ReactNode;
  /** Answer follow-ups such as "show it as bars" as a presentation edit, without a request. */
  resolvePresentationEdit?: ChartpatchRuntimeOptions["resolvePresentationEdit"];
  className?: string;
}

const defaultTransport = createHttpTransport();

/**
 * An analytics chat: an assistant-ui thread with empty-state starter prompts, contextual
 * follow-ups, a short streaming status, plain-text narrative, an inline Answer card per chart
 * result, Stop and Retry, and a clear fixture/live badge. History stays in memory: a page
 * refresh clears it.
 */
export function AnalyticsChat({
  transport = defaultTransport,
  mode = "live",
  modeLabel,
  title = "Ask about your data",
  layout = "inline",
  starterPrompts = [],
  followUpPrompts,
  emptyState,
  resolvePresentationEdit,
  className,
}: AnalyticsChatProps) {
  const chat = useChartpatchRuntime({
    transport,
    mode,
    ...(resolvePresentationEdit ? { resolvePresentationEdit } : {}),
  });
  const reducedMotion = usePrefersReducedMotion();
  const isContained = layout === "contained";
  const lastId = lastAnswerId(chat.state);
  const hasMessages = chat.state.messages.length > 0;
  const hasChart = latestCompleteResult(chat.state) !== undefined;
  const activeFollowUps = (
    hasChart && followUpPrompts !== undefined ? followUpPrompts : starterPrompts
  ).slice(0, 3);

  return (
    <AssistantRuntimeProvider runtime={chat.runtime}>
      <section
        aria-label={title}
        data-layout={layout}
        className={cn(
          "flex min-w-0 flex-col rounded-xl border bg-card text-card-foreground",
          isContained && "h-full min-h-0 overflow-hidden",
          className,
        )}
      >
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
          <h2 className="text-base font-semibold">{title}</h2>
          <Badge variant={mode === "fixture" ? "secondary" : "outline"}>
            {modeLabel ?? (mode === "fixture" ? "Scripted demo · sample data" : "Live")}
          </Badge>
        </header>

        <ThreadPrimitive.Root
          className={cn("flex min-w-0 flex-col", isContained && "min-h-0 flex-1")}
        >
          <div className={cn("relative flex min-w-0 flex-col", isContained && "min-h-0 flex-1")}>
            <ThreadPrimitive.Viewport
              turnAnchor={isContained ? "top" : "bottom"}
              autoScroll={isContained ? undefined : false}
              scrollToBottomOnRunStart={isContained ? undefined : false}
              scrollToBottomOnInitialize={false}
              tabIndex={isContained ? 0 : undefined}
              data-chat-viewport=""
              className={cn(
                "flex min-w-0 flex-col px-4 py-6",
                isContained
                  ? "min-h-0 flex-1 overflow-y-auto overscroll-y-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:overscroll-y-auto"
                  : "min-h-64",
              )}
            >
              <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col gap-3">
                {!hasMessages ? (
                  <div className="my-auto flex flex-col items-center gap-5 py-4 text-center">
                    {emptyState ?? (
                      <p className="max-w-sm text-sm text-muted-foreground">
                        Ask a question about your data, or start with a suggestion below.
                      </p>
                    )}
                    {starterPrompts.length > 0 ? (
                      <ul
                        aria-label="Suggested questions"
                        className="flex w-full max-w-md flex-col gap-2"
                      >
                        {starterPrompts.map((prompt) => (
                          <li key={prompt} className="min-w-0">
                            <ThreadPrimitive.Suggestion prompt={prompt} send asChild>
                              <Button
                                type="button"
                                variant="outline"
                                className="h-auto min-h-11 w-full justify-between gap-3 px-4 py-2.5 text-left whitespace-normal"
                                disabled={chat.isRunning}
                              >
                                <span className="min-w-0">{prompt}</span>
                                <ArrowRight
                                  aria-hidden="true"
                                  className="size-4 shrink-0 text-muted-foreground"
                                />
                              </Button>
                            </ThreadPrimitive.Suggestion>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}

                <ThreadPrimitive.Messages>
                  {({ message }) =>
                    message.role === "user" ? (
                      <UserMessage />
                    ) : (
                      <AssistantMessage
                        isLast={message.id === lastId}
                        canRetry={chat.canRetry}
                        onRetry={chat.retry}
                      />
                    )
                  }
                </ThreadPrimitive.Messages>
              </div>
            </ThreadPrimitive.Viewport>

            {isContained ? (
              <ThreadPrimitive.ScrollToBottom behavior={reducedMotion ? "auto" : "smooth"} asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="absolute bottom-3 left-1/2 z-10 min-h-9 -translate-x-1/2 rounded-full bg-card shadow-sm hover:bg-accent disabled:hidden dark:bg-card dark:hover:bg-accent motion-safe:transition-opacity"
                >
                  <ArrowDown aria-hidden="true" />
                  Jump to latest
                </Button>
              </ThreadPrimitive.ScrollToBottom>
            ) : null}
          </div>

          <p role="status" aria-live="polite" className="sr-only">
            {announcement(chat.state)}
          </p>

          <div
            data-chat-composer-dock=""
            className={cn(
              "flex min-w-0 flex-col border-t px-4 py-3",
              isContained
                ? "shrink-0 bg-card"
                : "sticky bottom-4 z-10 rounded-b-xl bg-card/90 backdrop-blur [@media(prefers-reduced-transparency:reduce)]:bg-card [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none",
            )}
          >
            <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-2.5">
              {hasMessages && activeFollowUps.length > 0 ? (
                <ul
                  aria-label="Follow-up questions"
                  className="flex min-w-0 max-w-full items-center gap-2 overflow-x-auto pb-0.5"
                >
                  {activeFollowUps.map((prompt) => (
                    <li key={prompt} className="shrink-0">
                      <ThreadPrimitive.Suggestion prompt={prompt} send asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="min-h-11 whitespace-nowrap sm:min-h-8"
                          disabled={chat.isRunning}
                        >
                          {prompt}
                        </Button>
                      </ThreadPrimitive.Suggestion>
                    </li>
                  ))}
                </ul>
              ) : null}

              <ComposerPrimitive.Root className="flex min-w-0 items-end gap-2 rounded-lg border bg-background p-2 focus-within:ring-[3px] focus-within:ring-ring/50">
                <ComposerPrimitive.Input
                  aria-label="Message"
                  placeholder="Ask a question…"
                  minRows={1}
                  maxRows={6}
                  className="max-h-40 min-h-11 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2.5 text-base leading-6 outline-none placeholder:text-muted-foreground sm:min-h-8 sm:py-1.5 sm:text-sm sm:leading-5"
                />
                {chat.isRunning ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 shrink-0 sm:min-h-8"
                    onClick={() => void chat.stop()}
                  >
                    <Square aria-hidden="true" className="fill-current" />
                    Stop
                  </Button>
                ) : (
                  <ComposerPrimitive.Send asChild>
                    <Button size="icon-sm" className="size-11 shrink-0 sm:size-8" aria-label="Send">
                      <ArrowUp aria-hidden="true" />
                    </Button>
                  </ComposerPrimitive.Send>
                )}
              </ComposerPrimitive.Root>

              <p className="text-xs text-muted-foreground">
                This chat is kept in memory only. Refreshing the page clears it.
              </p>
            </div>
          </div>
        </ThreadPrimitive.Root>
      </section>
    </AssistantRuntimeProvider>
  );
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(false);
  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(media.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

function UserMessage() {
  const text = useAuiState((s) =>
    s.message.parts.map((p) => (p.type === "text" ? p.text : "")).join(""),
  );
  return (
    <MessagePrimitive.Root className="mt-3 flex justify-end first:mt-0">
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-muted px-4 py-2 text-sm">
        <span className="sr-only">You: </span>
        {text}
      </p>
    </MessagePrimitive.Root>
  );
}

/** Narrative text as escaped plain text. Never HTML or rendered Markdown. */
const PlainText: TextMessagePartComponent = ({ text }) => (
  <p className="whitespace-pre-wrap break-words text-sm leading-6">{text}</p>
);

const messageParts = {
  Text: PlainText,
  tools: chartToolComponents((view) => <ChartPart view={view} />),
};

function ChartPart({ view }: { view: ChartToolPartView }) {
  if (view.state === "input") {
    return (
      <AnswerCard
        pendingLabel="Loading chart data"
        className="min-h-[416px] [&>div]:flex-1 [&>div>div]:h-auto [&>div>div]:min-h-44 [&>div>div]:flex-1"
      />
    );
  }
  if (view.state === "error") {
    return (
      <AnswerCard
        result={{
          schemaVersion: "1",
          resultId: view.toolCallId,
          status: "error",
          error: view.error,
        }}
      />
    );
  }
  // A new revision (an update or a presentation edit) starts a fresh card with the new spec.
  return <AnswerCard key={`${view.toolCallId}:${view.revision}`} result={view.result} />;
}

function AssistantMessage({
  isLast,
  canRetry,
  onRetry,
}: {
  isLast: boolean;
  canRetry: boolean;
  onRetry: () => Promise<void>;
}) {
  const meta = readMessageMeta(useAuiState((s) => s.message.metadata.custom));
  const terminal = meta?.terminal ?? null;
  return (
    <MessagePrimitive.Root asChild>
      <article aria-label="Answer from assistant" className="flex min-w-0 flex-col gap-3">
        {meta?.status ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-primary motion-safe:animate-pulse"
            />
            {STATUS_LABELS[meta.status]}…
          </p>
        ) : null}
        <MessagePrimitive.Parts components={messageParts} />
        {terminal?.type === "cancelled" ? (
          <Outcome
            message="Stopped. This answer was not completed."
            retry={isLast && canRetry ? onRetry : undefined}
          />
        ) : terminal?.type === "error" ? (
          <Outcome
            tone="error"
            message={terminal.message}
            retry={isLast && canRetry ? onRetry : undefined}
          />
        ) : null}
      </article>
    </MessagePrimitive.Root>
  );
}

function Outcome({
  message,
  tone = "muted",
  retry,
}: {
  message: string;
  tone?: "muted" | "error";
  retry?: (() => Promise<void>) | undefined;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm",
        tone === "error" ? "border-destructive/40 text-destructive" : "text-muted-foreground",
      )}
    >
      <p>{message}</p>
      {retry ? (
        <Button type="button" variant="outline" size="sm" onClick={() => void retry()}>
          <RotateCcw aria-hidden="true" />
          Retry
        </Button>
      ) : null}
    </div>
  );
}

function lastAnswerId(state: ChatState): string | undefined {
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (m?.role === "assistant" && !m.local) return m.id;
  }
  return undefined;
}

/** One short announcement per state change, never per token. */
function announcement(state: ChatState): string {
  const last = state.messages.at(-1);
  if (last?.role !== "assistant") return "";
  return describe(last);
}

function describe(m: AssistantChatMessage): string {
  if (!m.terminal) return m.status ? `${STATUS_LABELS[m.status]}…` : "Working…";
  if (m.terminal.type === "cancelled") return "Stopped.";
  if (m.terminal.type === "error") return `Error: ${m.terminal.message}`;
  const charts = m.results.length;
  return charts > 0
    ? `Answer ready with ${charts === 1 ? "a chart" : `${charts} charts`}.`
    : "Answer ready.";
}
