import { mkdir, writeFile } from "node:fs/promises";
import { redactSecrets, resolveLiveModel } from "../model.ts";
import { benchmark, markdown } from "./compare.ts";

const usage =
  "Use `pnpm benchmark` or `pnpm benchmark -- --live [--provider openai|anthropic|gemini|gateway] [--model <id>]`.";

class BenchmarkConfigError extends Error {}

function parseArgs(rawArgs: string[]) {
  const args = rawArgs[0] === "--" ? rawArgs.slice(1) : rawArgs;
  let live = false;
  let provider: string | undefined;
  let modelId: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--live") {
      live = true;
    } else if (arg === "--provider") {
      const next = args[++i];
      if (!next || next.startsWith("--")) throw new BenchmarkConfigError(usage);
      provider = next;
    } else if (arg.startsWith("--provider=")) {
      provider = arg.slice("--provider=".length);
    } else if (arg === "--model") {
      const next = args[++i];
      if (!next || next.startsWith("--")) throw new BenchmarkConfigError(usage);
      modelId = next;
    } else if (arg.startsWith("--model=")) {
      modelId = arg.slice("--model=".length);
    } else {
      throw new BenchmarkConfigError(usage);
    }
  }

  if (!live && (provider || modelId)) {
    throw new BenchmarkConfigError(usage);
  }
  return { live, provider, modelId };
}

async function run() {
  const { live, provider, modelId } = parseArgs(process.argv.slice(2));

  let liveTarget:
    | { id: string; provider: string; model: ReturnType<typeof resolveLiveModel>["model"] }
    | undefined;
  if (live) {
    if (process.env.CHARTPATCH_BENCHMARK_APPROVED !== "1") {
      throw new BenchmarkConfigError(
        "Live benchmark blocked. Set CHARTPATCH_BENCHMARK_APPROVED=1, a model ID, and a provider API key explicitly.",
      );
    }
    try {
      const resolved = resolveLiveModel(process.env, {
        scope: "benchmark",
        ...(provider ? { provider } : {}),
        ...(modelId ? { modelId } : {}),
      });
      liveTarget = { id: resolved.label, provider: resolved.provider, model: resolved.model };
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Invalid provider configuration.";
      throw new BenchmarkConfigError(`Live benchmark blocked. ${detail}`);
    }
  }

  const report = await benchmark(liveTarget);
  const dir = new URL("../../../../.release/benchmark/", import.meta.url);
  await mkdir(dir, { recursive: true });
  const name = liveTarget ? `live-${liveTarget.id.replace(/[^a-zA-Z0-9_-]/g, "-")}` : "offline";
  const md = markdown(report);
  await writeFile(new URL(`${name}.json`, dir), `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(new URL(`${name}.md`, dir), md);
  console.log(md);
  if (report.rows.some((row) => row.leak)) process.exitCode = 1;
}

run().catch((error) => {
  // Provider exceptions may contain request headers or bodies.
  const secrets = [
    process.env.OPENAI_API_KEY,
    process.env.ANTHROPIC_API_KEY,
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    process.env.AI_GATEWAY_API_KEY,
  ];
  console.error(
    error instanceof BenchmarkConfigError
      ? redactSecrets(error.message, secrets)
      : "Benchmark failed. No completed score for this run. Check configuration and controls.",
  );
  process.exitCode = 1;
});
