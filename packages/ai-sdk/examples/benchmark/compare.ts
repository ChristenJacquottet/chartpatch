import {
  ChartToolInputSchema,
  type ChartToolResult,
  ChartToolResultSchema,
  summarizeDataset,
} from "@chartpatch/agent";
import type { ChartDataset } from "@chartpatch/core";
import { convertToModelMessages } from "ai";
import { type ChartTool, chartTool } from "../../src/chart-tool.ts";
import {
  invoke,
  leakedCells,
  type Model,
  question,
  RowExposure,
  scriptedModel,
  type Trace,
} from "../model.ts";
import { matches, type Task, tasks } from "./cases.ts";

const system =
  "Use the chart tool with an explicit complete spec. Never send rows. If refused, repair once using the issues. Use a table when no chart fits.";
const arms = ["schema-only", "chartpatch"] as const;
type Arm = (typeof arms)[number];

function toolsFor(dataset: ChartDataset, arm: Arm) {
  const chart: ChartTool = chartTool({
    resolveDataset: (id) => (id === dataset.id ? dataset : undefined),
  });
  // Keep the SDK tool, description, input envelope and row-free model output identical.
  // Only the baseline's decision to hand a spec to the renderer is different.
  const execute = chart.execute!;
  chart.execute = async (input, context): Promise<ChartToolResult> => {
    // Require explicit proposals in both arms. Automatic suggestions are a separate feature.
    if (arm === "chartpatch" && input.spec !== undefined) {
      return ChartToolResultSchema.parse(await execute(input, context));
    }
    const parsed = ChartToolInputSchema.safeParse(input);
    const base = { schemaVersion: "1" as const, resultId: `chart-${context.toolCallId}` };
    if (!parsed.success || !parsed.data.spec || parsed.data.datasetId !== dataset.id) {
      return {
        ...base,
        status: "error",
        error: {
          code: "CHART_INVALID",
          retryable: false,
          message: "Provide a schema-valid spec for this dataset.",
          issues: [
            {
              code: "schema",
              message: parsed.success
                ? "Check the dataset ID and supply a spec."
                : "Invalid spec structure.",
            },
          ],
        },
      };
    }
    return { ...base, status: "complete", dataset, spec: parsed.data.spec };
  };
  return { chart };
}

type Outcome = "wrong" | "valid" | "refused";
type Attempt = { input: unknown; outcome: Outcome; reason?: string };
export type Row = {
  id: string;
  arm: Arm;
  outcome: Outcome;
  attempts: Attempt[];
  leak: boolean;
  initiallyInvalid: boolean;
  repaired: boolean;
};

function assess(task: Task, result: ChartToolResult): Omit<Attempt, "input"> {
  if (result.status === "error")
    return { outcome: "refused", reason: result.error.issues?.[0]?.code ?? result.error.code };
  if (result.status !== "complete" || result.spec.type === "table")
    return { outcome: "refused", reason: "no chart" };
  return matches(task, result.spec)
    ? { outcome: "valid" }
    : { outcome: "wrong", reason: "task mismatch" };
}

export async function compare(task: Task, arm: Arm, live?: Model) {
  const { dataset, id } = task;
  const tools = toolsFor(dataset, arm);
  const messages = [
    question(`${task.request}\nMetadata: ${JSON.stringify(summarizeDataset(dataset))}`),
  ];
  const trace: Trace = [];
  const attempts: Attempt[] = [];
  const model =
    live ??
    scriptedModel(() => ({
      name: "chart",
      input: {
        datasetId: dataset.id,
        spec: attempts.length ? (task.retry ?? task.first) : task.first,
      },
    }));
  for (let i = 0; i < 2; i++) {
    const call = await invoke(model, tools, messages, "chart", system, trace, dataset).catch(
      (error: unknown) => {
        // The middleware stopped this request before any canary reached a provider.
        if (error instanceof RowExposure) return undefined;
        throw error;
      },
    );
    if (!call) {
      attempts.push({ input: null, outcome: "refused", reason: "no tool result" });
      break;
    }
    const result = ChartToolResultSchema.parse(call.output);
    attempts.push({ input: call.input, ...assess(task, result) });
    if (result.status !== "error" || result.error.code !== "CHART_INVALID") break;
  }
  // A success on the last step has no subsequent generation. Exercise its next-turn serialization too.
  const replay = await convertToModelMessages(messages, { tools });
  const leak = leakedCells(dataset, [trace, replay]).length > 0;
  const outcome = attempts.at(-1)!.outcome;
  const first = attempts[0]!;
  const initiallyInvalid =
    first.input !== null &&
    first.outcome !== "valid" &&
    !(first.reason === "no chart" && task.expected === "refuse");
  const row: Row = {
    id,
    arm,
    outcome,
    attempts,
    leak,
    initiallyInvalid,
    repaired: initiallyInvalid && outcome === "valid",
  };
  return { row, messages, trace };
}

export function metrics(rows: Row[]) {
  const count = (test: (r: Row) => boolean) => rows.filter(test).length;
  const rate = (hits: number, total = rows.length) => ({
    hits,
    total,
    rate: total ? hits / total : null,
  });
  return {
    wrong: rate(count((r) => r.outcome === "wrong")),
    valid: rate(count((r) => r.outcome === "valid")),
    leak: rate(count((r) => r.leak)),
    refusal: rate(count((r) => r.outcome === "refused")),
    repair: rate(
      count((r) => r.repaired),
      count((r) => r.initiallyInvalid),
    ),
  };
}

export async function benchmark(live?: { id: string; provider?: string; model: Model }) {
  // Fail the run if the detector cannot see an intentionally unguarded UI result.
  const control = tasks[0]!;
  const { messages } = await compare(control, "chartpatch");
  const exposed = leakedCells(control.dataset, await convertToModelMessages(messages));
  if (!exposed.length || exposed.length !== control.dataset.rows.flatMap(Object.values).length) {
    throw new Error("Omit-tools positive control failed.");
  }
  const rows: Row[] = [];
  for (const task of tasks) {
    for (const arm of arms) {
      const { row } = await compare(task, arm, live?.model);
      rows.push(row);
    }
  }
  return {
    mode: live ? ("live" as const) : ("scripted" as const),
    provider: live?.provider ?? "scripted",
    model: live?.id ?? "offline script",
    synthetic: true,
    system,
    repairBudget: 1,
    control: { omittedToolsExposedCells: exposed.length },
    cases: tasks.map(({ id, request, dataset, expected }) => ({ id, request, dataset, expected })),
    summaries: arms.map((arm) => ({ arm, ...metrics(rows.filter((r) => r.arm === arm)) })),
    rows,
  };
}

export type BenchmarkReport = Awaited<ReturnType<typeof benchmark>>;

function formatRate({ hits, total, rate }: ReturnType<typeof metrics>["valid"]) {
  return rate === null ? "n/a" : `${hits}/${total} (${(100 * rate).toFixed(1)}%)`;
}

export function markdown(report: BenchmarkReport) {
  return `${[
    `# Chart validation · ${report.model}`,
    report.mode === "scripted"
      ? "Synthetic data · scripted proposals. Real-model scores pending owner keys and approval."
      : `Synthetic data · live model (${report.provider}).`,
    "Control passed. Omitting tools exposed " +
      report.control.omittedToolsExposedCells +
      " planted cells on replay.",
    "Rates use all requests except repair, which uses initially invalid proposals. Tables count as chart refusals. A leak means a planted cell in a prompt or reconstructed follow-up.",
    [
      "| Validator | Wrong | Valid | Leak | Refusal | Repair |",
      "|---|---|---|---|---|---|",
      ...report.summaries.map(
        (s) =>
          `| ${s.arm} | ${formatRate(s.wrong)} | ${formatRate(s.valid)} | ${formatRate(s.leak)} | ${formatRate(s.refusal)} | ${formatRate(s.repair)} |`,
      ),
    ].join("\n"),
    [
      "| Request | Validator | Attempts | Final | Leak | Repaired |",
      "|---|---|---|---|---|---|",
      ...report.rows.map(
        (r) =>
          `| ${r.id} | ${r.arm} | ${r.attempts.map((a) => a.reason ?? a.outcome).join(" → ")} | ${r.outcome} | ${r.leak} | ${r.initiallyInvalid ? r.repaired : "—"} |`,
      ),
    ].join("\n"),
  ].join("\n\n")}\n`;
}

/** Render a multi-model side-by-side Markdown comparison matrix from multiple benchmark reports. */
export function combineReports(reports: readonly BenchmarkReport[]): string {
  if (!reports.length) {
    return "# Chart validation · Multi-model comparison\n\nNo benchmark reports provided.\n";
  }

  const caseIds: string[] = [];
  for (const report of reports) {
    for (const c of report.cases) {
      if (!caseIds.includes(c.id)) caseIds.push(c.id);
    }
  }

  const summaryTable = [
    "| Model | Provider | Validator | Wrong | Valid | Leak | Refusal | Repair |",
    "|---|---|---|---|---|---|---|---|",
    ...reports.flatMap((report) =>
      report.summaries.map(
        (s) =>
          `| ${report.model} | ${report.provider} | ${s.arm} | ${formatRate(s.wrong)} | ${formatRate(s.valid)} | ${formatRate(s.leak)} | ${formatRate(s.refusal)} | ${formatRate(s.repair)} |`,
      ),
    ),
  ].join("\n");

  const matrixHeader = `| Request | ${reports.map((r) => `${r.model} (schema-only / chartpatch)`).join(" | ")} |`;
  const matrixDivider = `|---|${reports.map(() => "---").join("|")}|`;
  const matrixRows = caseIds.map((id) => {
    const cells = reports.map((report) => {
      const baseline = report.rows.find((r) => r.id === id && r.arm === "schema-only");
      const guarded = report.rows.find((r) => r.id === id && r.arm === "chartpatch");
      if (!baseline && !guarded) return "—";
      return `${baseline?.outcome ?? "—"} / ${guarded?.outcome ?? "—"}`;
    });
    return `| ${id} | ${cells.join(" | ")} |`;
  });

  return `${[
    "# Chart validation · Multi-model comparison",
    `Synthetic data · ${reports.length} run${reports.length === 1 ? "" : "s"} · ${caseIds.length} requests per arm.`,
    "Rates use all requests except repair, which uses initially invalid proposals. Tables count as chart refusals.",
    summaryTable,
    [matrixHeader, matrixDivider, ...matrixRows].join("\n"),
  ].join("\n\n")}\n`;
}
