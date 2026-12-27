#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type ChartDataset, validateDataset } from "@chartpatch/core";
import { csvToDataset } from "./csv.js";
import { createChartpatchMcpServer } from "./server.js";
import { type StdioHandle, type StdioInput, type StdioOutput, serveStdio } from "./stdio.js";

export const CLI_VERSION = "0.1.0-preview.2";

const HELP_TEXT = `chartpatch-mcp v${CLI_VERSION}

Zero-row Model Context Protocol (MCP) server for Chartpatch with MCP Apps views.
The model receives structural metadata and validation feedback; raw rows stay local.

Usage:
  chartpatch-mcp [options]
  npx -y @chartpatch/mcp [options]

Options:
  --demo                 Load built-in synthetic demo datasets (default when no --dataset is passed)
  --dataset <file>       Load a dataset file. Repeatable.
                         .json: a ChartDataset (or array of datasets)
                         .csv:  a header row and data rows; the file name becomes the dataset ID
  --empty                Start without built-in demo datasets
  -h, --help             Show this help message
  -v, --version          Show CLI version

Demo dataset IDs (when --demo is active):
  demo-regional-revenue  Additive monthly revenue by region (bar / line / area)
  demo-average-revenue   Non-additive average revenue per account (tests donut-not-additive refusal)
`;

export function createDemoDatasets(): Record<string, ChartDataset> {
  const rawDatasets: ChartDataset[] = [
    {
      schemaVersion: "1",
      id: "demo-regional-revenue",
      fields: [
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
        {
          id: "revenue",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows: [
        { region: "East", revenue: 125_000 },
        { region: "West", revenue: 98_000 },
        { region: "Central", revenue: 112_000 },
        { region: "South", revenue: 84_000 },
      ],
      grain: "aggregated",
      primaryKey: ["region"],
      completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
      source: {
        provider: "fixture",
        resourceLabel: "Synthetic regional revenue demo",
        retrievedAt: "2026-10-31T12:00:00Z",
      },
      warnings: [],
    },
    {
      schemaVersion: "1",
      id: "demo-average-revenue",
      fields: [
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
        {
          id: "avg_revenue",
          label: "Average revenue per account",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "avg",
        },
      ],
      rows: [
        { region: "East", avg_revenue: 48_200 },
        { region: "West", avg_revenue: 31_400 },
        { region: "Central", avg_revenue: 61_800 },
        { region: "South", avg_revenue: 26_900 },
      ],
      grain: "aggregated",
      primaryKey: ["region"],
      completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
      source: {
        provider: "fixture",
        resourceLabel: "Synthetic average revenue demo",
        retrievedAt: "2026-10-31T12:00:00Z",
      },
      warnings: [],
    },
  ];

  const out: Record<string, ChartDataset> = {};
  for (const ds of rawDatasets) {
    const checked = validateDataset(ds);
    if (!checked.ok) {
      throw new Error(`Invalid built-in demo dataset "${ds.id}": ${checked.issues[0]?.message}`);
    }
    out[checked.value.id] = checked.value;
  }
  return out;
}

export interface ParsedCliArgs {
  help: boolean;
  version: boolean;
  demo: boolean;
  empty: boolean;
  datasetFiles: string[];
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  let help = false;
  let version = false;
  let demo = false;
  let empty = false;
  const datasetFiles: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "-v" || arg === "--version") {
      version = true;
    } else if (arg === "--demo") {
      demo = true;
    } else if (arg === "--empty") {
      empty = true;
    } else if (arg === "--dataset") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error("Missing file path after --dataset.");
      }
      datasetFiles.push(next);
      i += 1;
    } else if (arg?.startsWith("--dataset=")) {
      const value = arg.slice("--dataset=".length);
      if (!value) throw new Error("Missing file path after --dataset=.");
      datasetFiles.push(value);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return { help, version, demo, empty, datasetFiles };
}

function loadCsvFile(filePath: string): ChartDataset {
  const name = path.basename(filePath, path.extname(filePath));
  try {
    // The decoder also removes a byte order mark, which spreadsheet exports often have.
    const text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(filePath));
    return csvToDataset(text, {
      id: name.trim().replace(/\s+/g, "-"),
      resourceLabel: path.basename(filePath),
    });
  } catch (err) {
    if (err instanceof TypeError) throw new Error(`Invalid CSV in ${filePath}: not UTF-8 text.`);
    if (err instanceof Error && "code" in err) throw err;
    throw new Error(`Invalid CSV in ${filePath}: ${err instanceof Error ? err.message : err}`);
  }
}

function loadDatasetFile(filePath: string): ChartDataset[] {
  const resolved = path.resolve(filePath);
  if (path.extname(resolved).toLowerCase() === ".csv") return [loadCsvFile(filePath)];
  const raw = readFileSync(resolved, "utf8");
  const parsed: unknown = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.map((item, idx) => {
    const checked = validateDataset(item);
    if (!checked.ok) {
      throw new Error(
        `Invalid ChartDataset in ${filePath}${list.length > 1 ? ` (entry ${idx})` : ""}: ${checked.issues[0]?.message ?? "schema mismatch"}`,
      );
    }
    return checked.value;
  });
}

export interface CliIo {
  input?: StdioInput;
  output?: StdioOutput;
  stderr?: StdioOutput;
}

export interface CliRunResult {
  exitCode: number;
  handle?: StdioHandle;
}

export function runCli(argv: readonly string[], io: CliIo = {}): CliRunResult {
  const output: StdioOutput = io.output ?? process.stdout;
  const stderr: StdioOutput = io.stderr ?? process.stderr;

  let parsed: ParsedCliArgs;
  try {
    parsed = parseCliArgs(argv);
  } catch (err) {
    stderr.write(
      `${err instanceof Error ? err.message : String(err)}\nRun with --help for usage.\n`,
    );
    return { exitCode: 1 };
  }

  if (parsed.help) {
    output.write(HELP_TEXT);
    return { exitCode: 0 };
  }

  if (parsed.version) {
    output.write(`${CLI_VERSION}\n`);
    return { exitCode: 0 };
  }

  const datasets: Record<string, ChartDataset> = {};
  const includeDemo = parsed.demo || (!parsed.empty && parsed.datasetFiles.length === 0);
  if (includeDemo) {
    Object.assign(datasets, createDemoDatasets());
  }

  for (const file of parsed.datasetFiles) {
    try {
      for (const ds of loadDatasetFile(file)) {
        datasets[ds.id] = ds;
      }
    } catch (err) {
      stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      return { exitCode: 1 };
    }
  }

  const server = createChartpatchMcpServer({
    datasets,
    version: CLI_VERSION,
  });
  const handle = serveStdio(server, {
    ...(io.input ? { input: io.input } : {}),
    output,
  });
  return { exitCode: 0, handle };
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectExecution()) {
  const result = runCli(process.argv.slice(2));
  if (result.exitCode !== 0) {
    process.exitCode = result.exitCode;
  } else if (result.handle) {
    void result.handle.done;
  }
}
