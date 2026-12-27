"use client";

import { useEffect, useState } from "react";
import { AnswerCard } from "@/components/chartpatch/answer-card/answer-card";
import { DataTable } from "@/components/chartpatch/data-table/data-table";
import { CodeBlock } from "@/components/code-block";
import { Button } from "@/components/ui/button";
import type { Intent, Turn } from "../../../../../packages/ai-sdk/examples/starter.ts";

type State = { turn?: Turn; live: boolean };
const endpoint = "/api/ai-sdk-starter";

async function load(
  signal?: AbortSignal,
  action?: Intent | "retry",
  token?: string,
): Promise<State> {
  const response = await fetch(action ? `${endpoint}?action=${action}` : endpoint, {
    method: action ? "POST" : "GET",
    signal,
    headers: action && token ? { "x-starter-token": token } : {},
  });
  const body = await response.json();
  if (!response.ok)
    throw new Error(typeof body.error === "string" ? body.error : "Session unavailable.");
  return body;
}

export function Starter({ serverless = false }: { serverless?: boolean }) {
  const [state, setState] = useState<State>();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .then(setState)
      .catch(() => {
        if (!controller.signal.aborted)
          setFailure("Could not restore the thread. Reload to try again.");
      });
    return () => controller.abort();
  }, []);

  async function ask(intent: Intent | "retry") {
    setFailure("");
    setBusy(true);
    try {
      setState(await load(undefined, intent, state?.live ? token : undefined));
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "No answer. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  const turn = state?.turn;
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <strong className="rounded-md bg-secondary px-3 py-1">
          {state
            ? state.live
              ? "Live model · sample data · calls may cost money"
              : "Scripted model · sample data · no API key"
            : "Restoring sample data…"}
        </strong>
        <span className="text-muted-foreground">
          {serverless
            ? "Server session is process-local · run locally for reliable reloads"
            : "Server session lasts 15 minutes"}
        </span>
      </div>
      {state?.live && (
        <label className="block text-sm">
          Local starter token
          <input
            className="ml-2 rounded border p-2"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !state} onClick={() => ask("donut")}>
          {turn ? "Start again" : "Try a donut of averages"}
        </Button>
        {turn && (
          <>
            <Button variant="outline" disabled={busy} onClick={() => ask("bars")}>
              Ask for bars
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => ask("repeat")}>
              Repeat the mistake
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => ask("retry")}>
              Retry last turn
            </Button>
          </>
        )}
      </div>
      {failure && (
        <p role="alert" className="text-destructive">
          {failure}
        </p>
      )}
      {busy ? (
        <AnswerCard pendingLabel="Running the tools" />
      ) : turn ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Answer key={turn.trace.length + turn.question} turn={turn} />
          <aside className="min-w-0 space-y-3 rounded-xl bg-slab p-5 text-on-slab">
            <h2 className="font-display text-xl">What the model saw</h2>
            <p className="text-sm text-on-slab-soft">
              Actual SDK inputs before each call, including restored history.
            </p>
            {turn.trace.map((step, i) => (
              <Payload key={i} title={`${i + 1}. ${step.tool} request`} data={step} />
            ))}
            <h2 className="pt-3 font-display text-xl">What the UI got</h2>
            <Payload title="Chart tool result" data={turn.result} />
            {turn.fallback && <Payload title="Authorized table" data={turn.fallback} />}
          </aside>
        </div>
      ) : (
        <ol className="grid gap-4 sm:grid-cols-3">
          {[
            [
              "Query",
              "The server returns an ID and field descriptions to the model. The rows stay with the app.",
            ],
            [
              "Check",
              "Averages don’t add up to a whole. See the exact refusal and how the model responds.",
            ],
            [
              "Inspect",
              "Compare the prompts with the chart result. Reload and ask again to check the history.",
            ],
          ].map(([title, body], i) => (
            <li className="rounded-xl border bg-card p-5" key={title}>
              <h2 className="mb-2 font-display text-xl">
                {i + 1}. {title}
              </h2>
              <p>{body}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Answer({ turn }: { turn: Turn }) {
  const data = turn.fallback;
  return (
    <section className="min-w-0 space-y-4" aria-live="polite">
      <h2 className="text-lg font-semibold">{turn.question}</h2>
      {turn.refusals.map((message, i) => (
        <p key={i} className="rounded-md bg-muted p-3 text-sm">
          <strong className="text-destructive">Refused · attempt {i + 1}</strong> {message}
        </p>
      ))}
      {data ? (
        <>
          <p>{turn.narrative}</p>
          <DataTable
            dataset={data}
            spec={{
              schemaVersion: "1",
              id: "fallback",
              datasetId: data.id,
              title: "Average order value by account",
              type: "table",
              columns: data.fields.map((f) => f.id),
            }}
          />
        </>
      ) : (
        <AnswerCard result={turn.result} narrative={turn.narrative} />
      )}
      {turn.summary && (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold">
            Server summary · outside model history
          </summary>
          <p className="pt-2">{turn.summary}</p>
        </details>
      )}
    </section>
  );
}

function Payload({ title, data }: { title: string; data: unknown }) {
  return (
    <details className="rounded-lg border border-current/30 p-3">
      <summary className="cursor-pointer font-mono text-sm">{title}</summary>
      <CodeBlock className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-all text-xs">
        {JSON.stringify(data, null, 2)}
      </CodeBlock>
    </details>
  );
}
