import type {
  Intent,
  PrivacyCheck,
  Step,
  Turn,
} from "../../../../../packages/ai-sdk/examples/starter.ts";

/** One finished turn as the session keeps it. Pure types and helpers: safe on server and client. */
export type TurnRecord = Turn & {
  id: string;
  /** The scenario to run again on Retry; `ask` is a free question to a live model. */
  intent: Intent | "ask";
  /** Set when this turn could not continue the earlier session. */
  sessionNotice?: string;
};

export interface StarterState {
  live: boolean;
  /** Changes with the signed-in identity, so a client never keeps another viewer's turns. */
  viewer: string;
  /** The newest turn. */
  turn?: TurnRecord;
  turns: TurnRecord[];
  sessionNotice?: string;
}

/**
 * The turns to show after a reply. When the server had to start a new session it only knows the
 * newest turn, so the ones already on screen stay, unless they belong to someone else.
 */
export function mergeTurns(shown: StarterState | undefined, reply: StarterState): TurnRecord[] {
  if (shown?.viewer !== reply.viewer) return reply.turns;
  const known = new Set(reply.turns.map((turn) => turn.id));
  return [...shown.turns.filter((turn) => !known.has(turn.id)), ...reply.turns];
}

export interface Shield {
  tone: "clear" | "leak" | "unknown";
  title: string;
  detail: string;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The privacy badge. It says zero only when every request was scanned and nothing was found. */
export function privacyShield(check: PrivacyCheck | undefined): Shield {
  if (!check) return { tone: "unknown", title: "Nothing to check yet", detail: "Run a scenario" };
  const checked = `${count(check.checkedRequests, "request")} checked`;
  if (check.cellsFound > 0) {
    return {
      tone: "leak",
      title: `${count(check.cellsFound, "row value")} found in model requests`,
      detail: checked,
    };
  }
  if (!check.checked || check.checkedRequests !== check.totalRequests || !check.totalRequests) {
    return {
      tone: "unknown",
      title: "Not checked",
      detail: `${check.checkedRequests} of ${count(check.totalRequests, "request")} checked`,
    };
  }
  return { tone: "clear", title: "0 data rows sent to the model", detail: checked };
}

const CHART_NAMES: Record<NonNullable<Step["chartType"]>, string> = {
  bar: "Bar chart",
  line: "Line chart",
  area: "Area chart",
  donut: "Donut",
  scatter: "Scatter plot",
  kpi: "KPI",
  table: "Table",
  combo: "Combo chart",
  funnel: "Funnel",
  waterfall: "Waterfall",
  heatmap: "Heatmap",
};
export const chartName = (type: Step["chartType"]) => (type ? CHART_NAMES[type] : "Chart");

/** A finished turn in one line, for example "Donut refused → bar chart". */
export function turnTitle({ steps }: Pick<Turn, "steps">): string {
  const refused = steps.filter((step) => step.kind === "refused");
  const end = steps.at(-1);
  if (refused.length === 0) return `${chartName(end?.chartType)}, first try`;
  const start = `${chartName(refused[0]?.chartType)} refused${refused.length > 1 ? " twice" : ""}`;
  if (end?.kind === "fallback") return `${start} → exact table`;
  if (end?.kind === "repaired") return `${start} → ${chartName(end.chartType).toLowerCase()}`;
  return start;
}

export function duration(ms: number) {
  if (ms < 1) return "<1 ms";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** Pretty-printed JSON, cut around the lines of one value so the page can point at it. */
export function splitJson(
  root: unknown,
  path: readonly (string | number)[],
): [before: string, target: string, after: string] {
  const text = JSON.stringify(root, null, 2);
  const key = path.at(-1);
  const value = path.reduce<unknown>(
    (at, part) => (at as Record<string | number, unknown> | undefined)?.[part],
    root,
  );
  if (key === undefined || value === undefined) return [text, "", ""];
  const indent = "  ".repeat(path.length);
  const body = JSON.stringify(value, null, 2).replaceAll("\n", `\n${indent}`);
  const target = `${indent}${typeof key === "string" ? `${JSON.stringify(key)}: ` : ""}${body}`;
  const from = text.lastIndexOf(target);
  if (from < 0) return [text, "", ""];
  const newline = text.indexOf("\n", from + target.length);
  const to = newline < 0 ? text.length : newline + 1;
  return [text.slice(0, from), text.slice(from, to), text.slice(to)];
}

type Message = { role?: string; content?: { toolName?: string; output?: { value?: unknown } }[] };

/** Where the newest message of a model request sits, and what it is. */
export function newestMessage(request: Turn["trace"][number]): { path: number; note: string } {
  const prompt = (Array.isArray(request.prompt) ? request.prompt : []) as Message[];
  const last = prompt.at(-1);
  const path = prompt.length - 1;
  if (last?.role !== "tool") return { path, note: "the question" };
  const part = last.content?.[0];
  if (part?.toolName === "query")
    return { path, note: "the query result: an ID, columns, and a row count" };
  const status = (part?.output?.value as { status?: string } | undefined)?.status;
  return { path, note: status === "error" ? "the refusal the model got back" : "the last result" };
}
