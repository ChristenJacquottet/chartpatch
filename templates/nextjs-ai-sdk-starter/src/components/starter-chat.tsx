"use client";

import type { ChartDataset } from "@chartpatch/core";
import { ChartRenderer } from "@chartpatch/react/renderer";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Eye,
  Lock,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { Intent, Turn } from "@/lib/starter";

interface StarterState {
  turn?: Turn;
  provider: string;
  model: string;
  live: boolean;
  tokenRequired: boolean;
}

const ENDPOINT = "/api/chat";

async function fetchStarter(
  signal?: AbortSignal,
  action?: Intent | "retry",
  token?: string,
): Promise<StarterState> {
  const response = await fetch(action ? `${ENDPOINT}?action=${action}` : ENDPOINT, {
    method: action ? "POST" : "GET",
    signal,
    headers: action && token ? { "x-starter-token": token } : {},
  });
  const body = (await response.json()) as StarterState & { error?: string };
  if (!response.ok) {
    throw new Error(typeof body.error === "string" ? body.error : "Session unavailable.");
  }
  return body;
}

function formatCell(value: unknown, field: ChartDataset["fields"][number]): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") {
    if (field.unit === "currency") {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: field.currency ?? "USD",
      }).format(value);
    }
    return new Intl.NumberFormat("en-US").format(value);
  }
  return String(value);
}

function countLeakedCells(turn: Turn): number {
  const dataset =
    turn.fallback ?? (turn.result.status !== "error" ? turn.result.dataset : undefined);
  if (!dataset) return 0;
  const serialized = JSON.stringify(turn.trace);
  return dataset.rows
    .flatMap((row) => Object.values(row).map(String))
    .filter((cell) => serialized.includes(cell)).length;
}

export function StarterChat() {
  const [state, setState] = useState<StarterState>();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchStarter(controller.signal)
      .then(setState)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setFailure(
            error instanceof Error
              ? error.message
              : "Could not restore session. Reload to try again.",
          );
        }
      });
    return () => controller.abort();
  }, []);

  async function runAction(action: Intent | "retry") {
    setFailure("");
    setBusy(true);
    try {
      setState(await fetchStarter(undefined, action, state?.live ? token : undefined));
    } catch (error: unknown) {
      setFailure(error instanceof Error ? error.message : "No answer. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  const turn = state?.turn;
  const leakCount = turn ? countLeakedCells(turn) : 0;

  return (
    <div className="space-y-6">
      <section
        aria-label="Provider status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-[var(--surface)] px-4 py-3 text-sm"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--surface-muted)] px-2.5 py-1 font-medium">
            <ShieldCheck className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            {state
              ? state.live
                ? `Live · ${state.provider} (${state.model})`
                : "Scripted offline mode · zero API keys"
              : "Restoring session…"}
          </span>
          <span className="text-[var(--muted-foreground)]">
            HttpOnly session cookie · synthetic order dataset
          </span>
        </div>
        {turn && (
          <output
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium"
            aria-label="Row leak check"
          >
            <Lock className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            {leakCount === 0
              ? "0 row cells in model prompts"
              : `${leakCount} leaked cells detected`}
          </output>
        )}
      </section>

      {state?.tokenRequired && (
        <div className="rounded-xl border bg-[var(--surface)] p-4 text-sm">
          <label className="flex flex-wrap items-center gap-3">
            <span className="font-medium">Local starter token</span>
            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="Matches CHARTPATCH_STARTER_TOKEN"
              className="min-w-64 flex-1 rounded-md border bg-[var(--background)] px-3 py-1.5 text-sm"
            />
          </label>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !state}
          onClick={() => runAction("donut")}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] transition hover:opacity-90 disabled:opacity-50"
        >
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          {turn ? "Start again" : "Try a donut of averages"}
        </button>

        {turn && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => runAction("bars")}
              className="rounded-lg border bg-[var(--surface)] px-3.5 py-2 text-sm font-medium transition hover:bg-[var(--surface-muted)] disabled:opacity-50"
            >
              Ask for bars
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => runAction("repeat")}
              className="rounded-lg border bg-[var(--surface)] px-3.5 py-2 text-sm font-medium transition hover:bg-[var(--surface-muted)] disabled:opacity-50"
            >
              Repeat the mistake
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => runAction("retry")}
              className="inline-flex items-center gap-1.5 rounded-lg border bg-[var(--surface)] px-3.5 py-2 text-sm font-medium transition hover:bg-[var(--surface-muted)] disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry last turn
            </button>
          </>
        )}
      </div>

      {failure && (
        <p
          role="alert"
          className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive)]"
        >
          {failure}
        </p>
      )}

      {busy ? (
        <div
          aria-live="polite"
          className="rounded-xl border bg-[var(--surface)] p-6 text-sm text-[var(--muted-foreground)]"
        >
          Running tools and checking the model boundary…
        </div>
      ) : turn ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <AnswerPanel turn={turn} />
          <TraceInspector turn={turn} />
        </div>
      ) : (
        <ol className="grid gap-4 sm:grid-cols-3">
          {[
            {
              title: "1. Authorized query",
              body: "The query tool returns only an opaque user-scoped datasetId and field metadata. Rows never leave the server.",
            },
            {
              title: "2. Refusal & 1-repair cap",
              body: "A donut of averages is refused with a structured CHART_INVALID code. The model gets one repair attempt before falling back to an exact table.",
            },
            {
              title: "3. Replay-safe history",
              body: "Every turn runs convertToModelMessages(uiMessages, { tools }) plus a wrapLanguageModel canary check so reloads and retries never leak rows.",
            },
          ].map((item) => (
            <li key={item.title} className="rounded-xl border bg-[var(--surface)] p-5">
              <h2 className="mb-1.5 text-base font-semibold">{item.title}</h2>
              <p className="text-sm leading-relaxed text-[var(--muted-foreground)]">{item.body}</p>
            </li>
          ))}
        </ol>
      )}

      <aside className="rounded-xl border bg-[var(--surface)] p-5 text-sm">
        <div className="flex items-start gap-3">
          <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <div className="min-w-0 space-y-2">
            <h2 className="font-semibold">Upgrade to copy-and-own shadcn blocks</h2>
            <p className="text-[var(--muted-foreground)]">
              This starter uses <code>ChartRenderer</code> from{" "}
              <code>@chartpatch/react/renderer</code> for zero-setup rendering. When you want full
              source control over card chrome, tooltips, and accessibility controls, copy the
              Chartpatch registry block into your app:
            </p>
            <pre className="overflow-x-auto rounded-lg bg-[var(--surface-muted)] px-3 py-2 font-mono text-xs">
              npx shadcn@4.23.0 add https://chartpatch.dev/r/answer-card.json
            </pre>
          </div>
        </div>
      </aside>
    </div>
  );
}

function AnswerPanel({ turn }: { turn: Turn }) {
  const { result, fallback } = turn;

  return (
    <section
      aria-live="polite"
      className="min-w-0 space-y-4 rounded-xl border bg-[var(--surface)] p-5"
    >
      <div className="space-y-1">
        <p className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
          Question
        </p>
        <h2 className="text-lg font-semibold">{turn.question}</h2>
      </div>

      {turn.refusals.length > 0 && (
        <ul className="space-y-2" aria-label="Chart refusals">
          {turn.refusals.map((message, index) => (
            <li
              key={index}
              className="flex items-start gap-2 rounded-lg border border-[var(--destructive)]/30 bg-[var(--surface-muted)] px-3 py-2 text-sm"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--destructive)]"
                aria-hidden="true"
              />
              <div>
                <span className="mr-2 inline-block rounded bg-[var(--destructive)]/15 px-1.5 py-0.5 text-xs font-semibold text-[var(--destructive)]">
                  Refused · attempt {index + 1}
                </span>
                <span>{message}</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="text-sm text-[var(--muted-foreground)]">{turn.narrative}</p>

      {fallback ? (
        <ExactValueTable dataset={fallback} />
      ) : result.status === "complete" ? (
        <div className="rounded-lg border bg-[var(--background)] p-4">
          <ChartRenderer dataset={result.dataset} spec={result.spec} height={300} />
        </div>
      ) : result.status === "needs-mapping" ? (
        <div className="rounded-lg border bg-[var(--background)] p-4">
          <ChartRenderer dataset={result.dataset} spec={result.suggestions[0]?.spec} height={300} />
        </div>
      ) : (
        <p role="alert" className="rounded-lg border p-4 text-sm text-[var(--destructive)]">
          {result.error.message}
        </p>
      )}

      {turn.summary && (
        <details className="rounded-lg border bg-[var(--surface-muted)]/60 px-3.5 py-2.5 text-sm">
          <summary className="flex cursor-pointer items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            Server summary · computed outside model history
          </summary>
          <p className="mt-2 font-medium tabular-nums">{turn.summary}</p>
        </details>
      )}
    </section>
  );
}

function ExactValueTable({ dataset }: { dataset: ChartDataset }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full border-collapse text-sm tabular-nums">
        <caption className="sr-only">
          Exact values fallback for Average order value by account
        </caption>
        <thead className="bg-[var(--surface-muted)]">
          <tr>
            {dataset.fields.map((field) => (
              <th
                key={field.id}
                scope="col"
                className={`border-b px-3 py-2 font-semibold ${
                  field.type === "number" ? "text-right" : "text-left"
                }`}
              >
                {field.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dataset.rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b last:border-b-0">
              {dataset.fields.map((field) => (
                <td
                  key={field.id}
                  className={`px-3 py-2 ${field.type === "number" ? "text-right" : "text-left"}`}
                >
                  {formatCell(row[field.id], field)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TraceInspector({ turn }: { turn: Turn }) {
  return (
    <aside
      aria-label="Model boundary trace inspector"
      className="min-w-0 space-y-4 rounded-xl border bg-[var(--surface)] p-5"
    >
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Eye className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          What the model saw
        </h2>
        <p className="text-xs text-[var(--muted-foreground)]">
          Exact SDK requests captured inside <code>wrapLanguageModel</code> before each model call.
          Notice zero row values appear in any prompt or replayed history.
        </p>
      </div>

      <div className="space-y-2">
        {turn.trace.map((step, index) => (
          <JsonDisclosure key={index} title={`${index + 1}. ${step.tool} request`} data={step} />
        ))}
      </div>

      <div className="space-y-1 border-t pt-4">
        <h2 className="text-base font-semibold">What the UI got</h2>
        <p className="text-xs text-[var(--muted-foreground)]">
          Full server-resolved rows stay on the UI side of the tool boundary.
        </p>
      </div>

      <div className="space-y-2">
        <JsonDisclosure title="ChartToolResult" data={turn.result} />
        {turn.fallback && (
          <JsonDisclosure title="Authorized fallback dataset" data={turn.fallback} />
        )}
      </div>
    </aside>
  );
}

function JsonDisclosure({ title, data }: { title: string; data: unknown }) {
  return (
    <details className="rounded-lg border bg-[var(--surface-muted)]/50 p-3">
      <summary className="cursor-pointer font-mono text-xs font-medium">{title}</summary>
      <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded bg-[var(--background)] p-2.5 font-mono text-[11px] leading-relaxed">
        {JSON.stringify(data, null, 2)}
      </pre>
    </details>
  );
}
