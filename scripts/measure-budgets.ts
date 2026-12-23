/**
 * Measure the SPEC.md §18 budgets and print a Markdown report. Requires a production build of
 * apps/web running on http://localhost:3000 (`pnpm build && pnpm --filter @chartpatch/web start`).
 *
 * Methods:
 * - Package sizes: esbuild 0.25.12 bundle of each package's dist entry, minified ESM, `gzip -9`.
 *   react/agent/ai-sdk exclude React, Recharts, `ai`, and other @chartpatch packages.
 * - Route JS: gzip -9 bytes of every script the route's HTML references (not link prefetches),
 *   minus the same for the blank baseline route (`/bench/blank`).
 * - Render: /bench/render mounts a chart with data and code already loaded, waits for its marks
 *   to paint, unmounts, and repeats (reduced motion, so no reveal animation).
 * - Normalization: validateDataset on 5,000 rows × 10 fields, 30 runs after 5 warm-ups.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { type Field, validateDataset } from "../packages/core/src/index.ts";

declare global {
  interface Window {
    __bench?: {
      run(
        kind: "bar" | "line",
        iterations: number,
      ): Promise<{ times: number[]; liveObservers: number }>;
    };
  }
}

const root = path.resolve(import.meta.dirname, "..");
const base = process.env.CHARTPATCH_BENCH_URL ?? "http://localhost:3000";
const tmp = mkdtempSync(path.join(os.tmpdir(), "chartpatch-size-"));

function bundleSize(entry: string, externals: string[]) {
  const out = path.join(tmp, `${path.basename(path.dirname(path.dirname(entry)))}.js`);
  execFileSync(
    "npx",
    [
      "--yes",
      "esbuild@0.25.12",
      entry,
      "--bundle",
      "--minify",
      "--format=esm",
      `--outfile=${out}`,
      "--log-level=error",
      ...externals.map((e) => `--external:${e}`),
    ],
    { cwd: root },
  );
  const bytes = readFileSync(out);
  return { min: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
}

function pct(values: number[], p: number) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
}

function normalizationBench() {
  const fields: Field[] = Array.from({ length: 10 }, (_, i) =>
    i < 4
      ? { id: `d${i}`, label: `Dim ${i}`, type: "string", role: "dimension", nullable: false }
      : {
          id: `m${i}`,
          label: `Measure ${i}`,
          type: "number",
          role: "measure",
          nullable: true,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
  );
  const rows = Array.from({ length: 5000 }, (_, r) =>
    Object.fromEntries(
      fields.map((f, i) => [f.id, i < 4 ? `v${r % (7 + i)}` : r % 97 === 0 ? null : r * 1.5 + i]),
    ),
  );
  const input = {
    schemaVersion: "1",
    id: "bench",
    fields,
    rows,
    grain: "raw",
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: { provider: "custom", retrievedAt: "2026-11-04T00:00:00Z" },
    warnings: [],
  };
  const times: number[] = [];
  for (let i = 0; i < 35; i++) {
    const t = performance.now();
    const r = validateDataset(input);
    const dt = performance.now() - t;
    if (!r.ok) throw new Error("bench dataset invalid");
    if (i >= 5) times.push(dt);
  }
  return times;
}

/** gzip bytes of the scripts referenced by a route's HTML (excludes link prefetches). */
async function routeJs(url: string) {
  const html = await (await fetch(`${base}${url}`)).text();
  const srcs = [
    ...new Set(
      [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+\.js)"/g)].map((m) => m[1]!),
    ),
  ];
  let bytes = 0;
  for (const src of srcs) {
    const body = Buffer.from(await (await fetch(`${base}${src}`)).arrayBuffer());
    bytes += gzipSync(body, { level: 9 }).length;
  }
  return bytes;
}

async function main() {
  const sizes = {
    core: bundleSize("packages/core/dist/index.js", []),
    react: bundleSize("packages/react/dist/index.js", ["react", "@chartpatch/core"]),
    agent: bundleSize("packages/agent/dist/index.js", ["@chartpatch/core"]),
    "ai-sdk": bundleSize("packages/ai-sdk/dist/index.js", [
      "@chartpatch/core",
      "@chartpatch/agent",
      "ai",
    ]),
  };
  const norm = normalizationBench();

  const browser = await chromium.launch();
  const route: Record<string, number> = {};
  for (const url of ["/bench/blank", "/preview/bar-basic", "/preview/line-time-series"]) {
    route[url] = await routeJs(url);
  }
  const ctx = await browser.newContext({
    reducedMotion: "reduce",
    viewport: { width: 1280, height: 900 },
  });
  const page = await ctx.newPage();
  await page.goto(`${base}/bench/render`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => !!window.__bench);
  await page.evaluate(() => window.__bench!.run("bar", 5));
  const bar = await page.evaluate(() => window.__bench!.run("bar", 40));
  const line = await page.evaluate(() => window.__bench!.run("line", 40));
  const version = browser.version();
  await browser.close();

  const kib = (n: number) => `${(n / 1024).toFixed(1)} KiB`;
  const ms = (n: number) => `${n.toFixed(1)} ms`;
  const lines = [
    `Measured ${new Date().toISOString()} · Node ${process.version} · Chromium ${version} · ${os.cpus()[0]?.model ?? "unknown CPU"} × ${os.cpus().length} · ${os.platform()}`,
    "",
    "| Budget | Measured | Limit | Result |",
    "| --- | --- | --- | --- |",
    `| Core package (gzip, with zod/mini) | ${kib(sizes.core.gzip)} | 60 KiB | ${sizes.core.gzip < 60 * 1024 ? "pass" : "FAIL"} |`,
    `| React wrapper (gzip, excl. React, Recharts, core) | ${kib(sizes.react.gzip)} | 40 KiB | ${sizes.react.gzip < 40 * 1024 ? "pass" : "FAIL"} |`,
    `| Bar route incremental JS (gzip vs /bench/blank) | ${kib(route["/preview/bar-basic"]! - route["/bench/blank"]!)} | 300 KiB | ${route["/preview/bar-basic"]! - route["/bench/blank"]! < 300 * 1024 ? "pass" : "FAIL"} |`,
    `| Line route incremental JS (gzip vs /bench/blank) | ${kib(route["/preview/line-time-series"]! - route["/bench/blank"]!)} | 300 KiB | ${route["/preview/line-time-series"]! - route["/bench/blank"]! < 300 * 1024 ? "pass" : "FAIL"} |`,
    `| First render, bar (p95 of 40) | ${ms(pct(bar.times, 95))} (median ${ms(pct(bar.times, 50))}) | 300 ms | ${pct(bar.times, 95) < 300 ? "pass" : "FAIL"} |`,
    `| First render, line (p95 of 40) | ${ms(pct(line.times, 95))} (median ${ms(pct(line.times, 50))}) | 300 ms | ${pct(line.times, 95) < 300 ? "pass" : "FAIL"} |`,
    `| Normalize 5,000 × 10 (p95 of 30) | ${ms(pct(norm, 95))} (median ${ms(pct(norm, 50))}) | 100 ms | ${pct(norm, 95) < 100 ? "pass" : "FAIL"} |`,
    `| Cleanup: live ResizeObservers after 85 mount/unmount cycles | ${line.liveObservers} | 0 | ${line.liveObservers === 0 ? "pass" : "FAIL"} |`,
    "",
    `Other packages (gzip): agent ${kib(sizes.agent.gzip)}, ai-sdk ${kib(sizes["ai-sdk"].gzip)}. Blank route JS: ${kib(route["/bench/blank"]!)}.`,
  ];
  console.log(lines.join("\n"));
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
