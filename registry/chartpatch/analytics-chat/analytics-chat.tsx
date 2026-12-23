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
  readMessageMeta,
  STATUS_LABELS,
  useChartpatchRuntime,
} from "@chartpatch/assistant-ui";
import { ArrowUp, RotateCcw, Square } from "lucide-react";
import { AnswerCard } from "@/components/chartpatch/answer-card/answer-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface AnalyticsChatProps {
  /** Where questions go. Defaults to the same-origin HTTP transport at /api/chartpatch. */
  transport?: ChatTransport;
  /** Shown as a badge. Fixture mode must use a scripted or sample-data transport. */
  mode?: ChatMode;
  /** Badge text. Defaults to "Scripted demo · sample data" (fixture) or "Live". */
  modeLabel?: string;
  title?: string;
  /** One-click questions shown under the thread. */
  starterPrompts?: string[];
  /** Answer follow-ups such as "show it as bars" as a presentation edit, without a request. */
  resolvePresentationEdit?: ChartpatchRuntimeOptions["resolvePresentationEdit"];
  className?: string;
}

const defaultTransport = createHttpTransport();

/**
 * An analytics chat: an assistant-ui thread with starter prompts, a short streaming status,
 * plain-text narrative, an inline Answer card per chart result, Stop and Retry, and a clear
 * fixture/live badge. History stays in memory: a page refresh clears it.
 */
export function AnalyticsChat({
  transport = defaultTransport,
  mode = "live",
  modeLabel,
  title = "Ask about your data",
  starterPrompts = [],
  resolvePresentationEdit,
  className,
}: AnalyticsChatProps) {
  const chat = useChartpatchRuntime({
    transport,
    mode,
    ...(resolvePresentationEdit ? { resolvePresentationEdit } : {}),
  });
  const lastId = lastAnswerId(chat.state);

  return (
    <AssistantRuntimeProvider runtime={chat.runtime}>
      <section
        aria-label={title}
        className={cn(
          "flex min-w-0 flex-col rounded-xl border bg-card text-card-foreground",
          className,
        )}
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <Badge variant={mode === "fixture" ? "secondary" : "outline"}>
            {modeLabel ?? (mode === "fixture" ? "Scripted demo · sample data" : "Live")}
          </Badge>
        </header>

        <ThreadPrimitive.Root className="flex min-w-0 flex-col">
          <ThreadPrimitive.Viewport className="flex min-h-64 min-w-0 flex-col gap-6 px-4 py-5">
            {chat.state.messages.length === 0 ? (
              <p className="m-auto max-w-sm text-center text-sm text-muted-foreground">
                Ask a question about your data, or start with a suggestion below.
              </p>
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
          </ThreadPrimitive.Viewport>

          <p role="status" aria-live="polite" className="sr-only">
            {announcement(chat.state)}
          </p>

          <div className="flex flex-col gap-3 border-t px-4 py-3">
            {starterPrompts.length > 0 ? (
              <ul aria-label="Suggested questions" className="flex flex-wrap gap-2">
                {starterPrompts.map((prompt) => (
                  <li key={prompt} className="min-w-0 max-w-full">
                    <ThreadPrimitive.Suggestion prompt={prompt} send asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-auto max-w-full whitespace-normal py-1.5 text-left"
                        disabled={chat.isRunning}
                      >
                        {prompt}
                      </Button>
                    </ThreadPrimitive.Suggestion>
                  </li>
                ))}
              </ul>
            ) : null}
            <ComposerPrimitive.Root className="flex items-end gap-2 rounded-lg border bg-background p-2 focus-within:ring-[3px] focus-within:ring-ring/50">
              <ComposerPrimitive.Input
                aria-label="Message"
                placeholder="Ask a question…"
                rows={1}
                className="min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none placeholder:text-muted-foreground"
              />
              {chat.isRunning ? (
                <Button type="button" variant="outline" size="sm" onClick={() => void chat.stop()}>
                  <Square aria-hidden="true" className="fill-current" />
                  Stop
                </Button>
              ) : (
                <ComposerPrimitive.Send asChild>
                  <Button size="icon-sm" aria-label="Send">
                    <ArrowUp aria-hidden="true" />
                  </Button>
                </ComposerPrimitive.Send>
              )}
            </ComposerPrimitive.Root>
            <p className="text-xs text-muted-foreground">
              This chat is kept in memory only. Refreshing the page clears it.
            </p>
          </div>
        </ThreadPrimitive.Root>
      </section>
    </AssistantRuntimeProvider>
  );
}

function UserMessage() {
  const text = useAuiState((s) =>
    s.message.parts.map((p) => (p.type === "text" ? p.text : "")).join(""),
  );
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-muted px-4 py-2 text-sm">
        <span className="sr-only">You: </span>
        {text}
      </p>
    </div>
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
  if (view.state === "input") return <AnswerCard pendingLabel="Loading chart data" />;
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
