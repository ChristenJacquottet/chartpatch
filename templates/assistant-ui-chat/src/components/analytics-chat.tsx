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
  type CompleteChartToolResult,
  type NeedsMappingChartToolResult,
  summarizeChartToolResult,
} from "@chartpatch/agent";
import {
  type AssistantChatMessage,
  type ChartToolPartView,
  type ChatMode,
  type ChatState,
  chartToolComponents,
  createHttpTransport,
  createScriptedTransport,
  readMessageMeta,
  STATUS_LABELS,
  useChartpatchRuntime,
} from "@chartpatch/assistant-ui";
import { useChartModel } from "@chartpatch/react";
import { ChartRenderer } from "@chartpatch/react/renderer";
import {
  AlertTriangle,
  ArrowUp,
  BarChart3,
  Lock,
  RotateCcw,
  ShieldCheck,
  Square,
  Table2,
  Terminal,
} from "lucide-react";
import { useMemo, useState } from "react";
import { buildScriptedTurns, resolvePresentationEdit, STARTER_PROMPTS } from "@/lib/scripted-turns";

export interface AnalyticsChatProps {
  /** Defaults to offline scripted demo mode ("fixture"). Switch to "live" to call /api/chat. */
  mode?: ChatMode;
  /** Same-origin base URL passed to createHttpTransport when mode is "live". */
  baseUrl?: string;
}

export function AnalyticsChat({ mode = "fixture", baseUrl = "/api/chat" }: AnalyticsChatProps) {
  const transport = useMemo(
    () =>
      mode === "fixture"
        ? createScriptedTransport({ turns: buildScriptedTurns(), delayMs: 120 })
        : createHttpTransport({ baseUrl }),
    [mode, baseUrl],
  );

  const chat = useChartpatchRuntime({
    transport,
    mode,
    resolvePresentationEdit,
  });

  const lastId = lastAnswerId(chat.state);

  return (
    <div className="space-y-6">
      <AssistantRuntimeProvider runtime={chat.runtime}>
        <section
          aria-label="Analytics conversation"
          className="flex min-w-0 flex-col rounded-xl border bg-[var(--surface)]"
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Analytics thread</h2>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border bg-[var(--surface-muted)] px-2.5 py-0.5 text-xs font-medium">
              {mode === "fixture" ? "Scripted demo · sample data" : `Live · ${baseUrl}`}
            </span>
          </header>

          <ThreadPrimitive.Root className="flex min-w-0 flex-col">
            <ThreadPrimitive.Viewport className="flex min-h-72 min-w-0 flex-col gap-6 px-4 py-5">
              {chat.state.messages.length === 0 && (
                <div className="m-auto max-w-md space-y-2 text-center">
                  <p className="text-sm font-medium">
                    Try a revenue query, switch chart types locally, or test a semantic refusal.
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    Start with &ldquo;Show monthly revenue for the last 12 months&rdquo;, then click
                    &ldquo;Show it as bars&rdquo; to trigger a zero-round-trip local edit.
                  </p>
                </div>
              )}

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
              <ul aria-label="Suggested questions" className="flex flex-wrap gap-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <li key={prompt} className="min-w-0 max-w-full">
                    <ThreadPrimitive.Suggestion prompt={prompt} send asChild>
                      <button
                        type="button"
                        disabled={chat.isRunning}
                        className="rounded-lg border bg-[var(--background)] px-3 py-1.5 text-left text-xs font-medium transition hover:bg-[var(--surface-muted)] disabled:opacity-50"
                      >
                        {prompt}
                      </button>
                    </ThreadPrimitive.Suggestion>
                  </li>
                ))}
              </ul>

              <ComposerPrimitive.Root className="flex items-end gap-2 rounded-lg border bg-[var(--background)] p-2 focus-within:ring-2 focus-within:ring-[var(--accent)]/40">
                <ComposerPrimitive.Input
                  aria-label="Ask an analytics question"
                  placeholder="Ask about monthly revenue, switch to bars, or filter to West…"
                  rows={1}
                  className="min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none placeholder:text-[var(--muted-foreground)]"
                />
                {chat.isRunning ? (
                  <button
                    type="button"
                    onClick={() => void chat.stop()}
                    className="inline-flex items-center gap-1.5 rounded-md border bg-[var(--surface)] px-3 py-1.5 text-xs font-medium transition hover:bg-[var(--surface-muted)]"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Stop
                  </button>
                ) : (
                  <ComposerPrimitive.Send asChild>
                    <button
                      type="submit"
                      aria-label="Send message"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-[var(--accent)] text-[var(--accent-foreground)] transition hover:opacity-90 disabled:opacity-45"
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </ComposerPrimitive.Send>
                )}
              </ComposerPrimitive.Root>

              <p className="text-xs text-[var(--muted-foreground)]">
                Conversation history lives in memory only; refreshing the page resets the thread.
              </p>
            </div>
          </ThreadPrimitive.Root>
        </section>
      </AssistantRuntimeProvider>

      <aside className="rounded-xl border bg-[var(--surface)] p-5 text-sm">
        <div className="flex items-start gap-3">
          <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <div className="min-w-0 space-y-2">
            <h2 className="font-semibold">Upgrade to copy-and-own shadcn blocks</h2>
            <p className="text-[var(--muted-foreground)]">
              <code>components.json</code> points the <code>@chartpatch</code> registry namespace to{" "}
              <code>https://chartpatch.dev/r/&#123;name&#125;.json</code>. Install the full{" "}
              <code>analytics-chat</code> and <code>answer-card</code> blocks whenever you want to
              customize card chrome, tooltips, or toolbar controls:
            </p>
            <pre className="overflow-x-auto rounded-lg bg-[var(--surface-muted)] px-3 py-2 font-mono text-xs">
              npx shadcn@4.23.0 add @chartpatch/analytics-chat @chartpatch/answer-card
            </pre>
          </div>
        </div>
      </aside>
    </div>
  );
}

function UserMessage() {
  const text = useAuiState((state) =>
    state.message.parts.map((part) => (part.type === "text" ? part.text : "")).join(""),
  );
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-[var(--surface-muted)] px-4 py-2 text-sm">
        <span className="sr-only">You: </span>
        {text}
      </p>
    </div>
  );
}

/** Narrative text is always rendered as escaped plain text, never HTML. */
const PlainText: TextMessagePartComponent = ({ text }) => (
  <p className="whitespace-pre-wrap break-words text-sm leading-6">{text}</p>
);

const messageParts = {
  Text: PlainText,
  tools: chartToolComponents((view) => <ChartToolOutput view={view} />),
};

function ChartToolOutput({ view }: { view: ChartToolPartView }) {
  if (view.state === "input") {
    return (
      <div
        aria-live="polite"
        className="rounded-xl border bg-[var(--background)] p-4 text-xs text-[var(--muted-foreground)]"
      >
        Loading chart data…
      </div>
    );
  }

  if (view.state === "error") {
    return (
      <div
        role="alert"
        className="flex items-start gap-2 rounded-xl border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 p-4 text-sm text-[var(--destructive)]"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="space-y-0.5">
          <p className="font-mono text-xs font-semibold">{view.error.code}</p>
          <p>{view.error.message}</p>
        </div>
      </div>
    );
  }

  return <InlineAnswerCard key={`${view.toolCallId}:${view.revision}`} result={view.result} />;
}

function InlineAnswerCard({
  result,
}: {
  result: CompleteChartToolResult | NeedsMappingChartToolResult;
}) {
  const spec = result.status === "complete" ? result.spec : result.suggestions[0]?.spec;
  const model = useChartModel(result.dataset, spec);
  const [showTable, setShowTable] = useState(false);
  const modelSummary = useMemo(() => summarizeChartToolResult(result), [result]);

  return (
    <div className="space-y-3 rounded-xl border bg-[var(--background)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted-foreground)]">
          <Lock className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
          UI-only rows · 0 rows in model summary
        </span>
        <button
          type="button"
          aria-pressed={showTable}
          onClick={() => setShowTable((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-md border bg-[var(--surface)] px-2.5 py-1 text-xs font-medium transition hover:bg-[var(--surface-muted)]"
        >
          {showTable ? (
            <>
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              Show chart
            </>
          ) : (
            <>
              <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
              Exact table
            </>
          )}
        </button>
      </div>

      {showTable || model.type === "table" ? (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-sm tabular-nums">
            <caption className="sr-only">Exact values for {model.title}</caption>
            <thead className="bg-[var(--surface-muted)]">
              <tr>
                {model.table.columns.map((column) => (
                  <th
                    key={column.id}
                    scope="col"
                    className={`border-b px-3 py-2 font-semibold ${
                      column.align === "right" ? "text-right" : "text-left"
                    }`}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {model.table.rows.map((row) => (
                <tr key={row.key} className="border-b last:border-b-0">
                  {row.cells.map((cell, index) => (
                    <td
                      key={model.table.columns[index]?.id ?? index}
                      className={`px-3 py-2 ${
                        model.table.columns[index]?.align === "right" ? "text-right" : "text-left"
                      }`}
                    >
                      {cell.text}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ChartRenderer dataset={result.dataset} spec={spec} height={280} />
      )}

      <details className="rounded-lg border bg-[var(--surface-muted)]/50 px-3 py-2 text-xs">
        <summary className="cursor-pointer font-mono font-medium">
          Model feedback · summarizeChartToolResult() (0 rows)
        </summary>
        <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded bg-[var(--surface)] p-2 font-mono text-[11px] leading-relaxed">
          {JSON.stringify(modelSummary, null, 2)}
        </pre>
      </details>
    </div>
  );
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
  const meta = readMessageMeta(useAuiState((state) => state.message.metadata.custom));
  const terminal = meta?.terminal ?? null;

  return (
    <article aria-label="Assistant response" className="flex min-w-0 flex-col gap-3">
      {meta?.status && (
        <p className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-[var(--accent)] motion-safe:animate-pulse"
          />
          {STATUS_LABELS[meta.status]}…
        </p>
      )}

      {meta?.local && (
        <span className="w-fit rounded-md bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)]">
          Local presentation edit · 0 server requests
        </span>
      )}

      <MessagePrimitive.Parts components={messageParts} />

      {terminal?.type === "cancelled" ? (
        <Outcome
          message="Stopped. This answer was not completed."
          retry={isLast && canRetry ? onRetry : undefined}
        />
      ) : terminal?.type === "error" ? (
        <Outcome
          tone="error"
          code={terminal.code}
          message={terminal.message}
          retry={isLast && canRetry ? onRetry : undefined}
        />
      ) : null}
    </article>
  );
}

function Outcome({
  message,
  code,
  tone = "muted",
  retry,
}: {
  message: string;
  code?: string;
  tone?: "muted" | "error";
  retry?: (() => Promise<void>) | undefined;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm ${
        tone === "error"
          ? "border-[var(--destructive)]/40 bg-[var(--destructive)]/10 text-[var(--destructive)]"
          : "text-[var(--muted-foreground)]"
      }`}
    >
      <div className="space-y-0.5">
        {code && <p className="font-mono text-xs font-semibold">{code}</p>}
        <p>{message}</p>
      </div>
      {retry && (
        <button
          type="button"
          onClick={() => void retry()}
          className="inline-flex items-center gap-1.5 rounded-md border bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--foreground)] transition hover:bg-[var(--surface-muted)]"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
}

function lastAnswerId(state: ChatState): string | undefined {
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const message = state.messages[i];
    if (message?.role === "assistant" && !message.local) return message.id;
  }
  return undefined;
}

function announcement(state: ChatState): string {
  const last = state.messages.at(-1);
  if (last?.role !== "assistant") return "";
  return describe(last);
}

function describe(message: AssistantChatMessage): string {
  if (!message.terminal) {
    return message.status ? `${STATUS_LABELS[message.status]}…` : "Working…";
  }
  if (message.terminal.type === "cancelled") return "Stopped.";
  if (message.terminal.type === "error") return `Error: ${message.terminal.message}`;
  const charts = message.results.length;
  return charts > 0
    ? `Answer ready with ${charts === 1 ? "a chart" : `${charts} charts`}.`
    : "Answer ready.";
}
