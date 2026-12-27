/**
 * Consumer smoke test (SPEC.md §12.2, §19.5; gates A01, A02, A14).
 *
 * Installs Chartpatch blocks into clean projects from built artifacts only:
 * 1. builds and packs the packages, then publishes the tarballs to a throwaway local npm
 *    registry (Verdaccio on localhost, scoped to `@chartpatch` in the consumer's .npmrc). Nothing
 *    is published publicly.
 * 2. builds the registry JSON for a local origin and serves it with a static server;
 * 3. scaffolds clean Next.js and Vite projects with the pinned shadcn CLI;
 * 4. installs `bar-basic` through the `@chartpatch` namespace, a direct URL, or a pinned GitHub ref;
 * 5. edits the copied card (A02), runs the production build, and checks the page in a browser.
 *
 * Usage: pnpm test:consumer [--mode namespace|url|github] [--framework next|vite|all]
 *        [--github-ref <ref>] [--keep]
 * The github mode needs a pushed ref whose root registry.json pins its dependencies to an
 * existing ref, plus GitHub read access (GH_TOKEN or an authenticated `gh`).
 */
import {
  type ChildProcess,
  execFileSync,
  execSync,
  type StdioOptions,
  spawn,
} from "node:child_process";
import {
  closeSync,
  cpSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildRegistry, SHADCN_VERSION, shadcn } from "./build-registry.ts";
import { isShim, shellLine, WINDOWS } from "./windows-shell.mjs";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1]! : fallback;
};
const mode = arg("mode", "namespace") as "namespace" | "url" | "github";
const frameworks =
  arg("framework", "all") === "all" ? ["next", "vite"] : [arg("framework", "next")];
const githubRepo = process.env.CHARTPATCH_GITHUB_REPO ?? "christenjacquottet/chartpatch";
const githubRef = arg("github-ref", "");
const REGISTRY_PORT = 4310;
const NPM_PORT = 4873;
// The real path: on Windows os.tmpdir() can be an 8.3 short name (C:\Users\NAME~1\...), and
// build tools that compare resolved paths then see two names for the same project.
const work =
  process.env.CHARTPATCH_CONSUMER_DIR ??
  path.join(realpathSync.native(os.tmpdir()), "chartpatch-consumers", String(Date.now()));
const VERDACCIO = "verdaccio@6.2.4";
const children: ChildProcess[] = [];
const EXTRA_ITEMS = [
  "bar-grouped",
  "bar-stacked",
  "line-time-series",
  "area-time-series",
  "donut-share",
  "scatter-correlation",
  "kpi-single",
  "kpi-trend",
  "data-table",
  "combo-bar-line",
  "funnel-conversion",
  "waterfall-variance",
  "heatmap-matrix",
  "chart-insights",
  "chart-view",
  "chart-toolbar",
  "field-mapping",
  "analytics-overview",
  "analytics-workbench",
  "answer-card",
  "analytics-chat",
];
/** One after the other: each replaces the colors of the one before. */
const THEMES = ["chartpatch-theme", "chartpatch-lilac"];

function run(cmd: string, argv: string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
  console.log(`$ ${cmd} ${argv.join(" ")}  (${path.relative(work, cwd) || "."})`);
  const options = { cwd, stdio: "inherit", env: { ...process.env, CI: "1", ...env } } as const;
  if (isShim(cmd)) execSync(shellLine(cmd, argv), options);
  else execFileSync(cmd, argv, options);
}

function background(cmd: string, argv: string[], cwd: string, log: string) {
  // These servers must keep writing while synchronous installs and builds block our event loop.
  const fd = openSync(path.join(work, log), "a");
  try {
    const stdio: StdioOptions = ["ignore", fd, fd];
    const options = { cwd, detached: !WINDOWS, windowsHide: true, stdio };
    const child = isShim(cmd)
      ? spawn(shellLine(cmd, argv), { ...options, shell: true })
      : spawn(cmd, argv, options);
    children.push(child);
  } finally {
    closeSync(fd);
  }
}

/** End a background command and everything it started (a shim runs Node as a grandchild). */
function stop(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null) return;
  try {
    if (WINDOWS)
      execFileSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    else process.kill(-child.pid, "SIGTERM");
  } catch (error) {
    // A process may have already exited while a synchronous build held the event loop.
    try {
      process.kill(child.pid, 0);
    } catch (probeError) {
      if ((probeError as NodeJS.ErrnoException).code === "ESRCH") return;
    }
    console.error(`Could not stop consumer process tree ${child.pid}`, error);
    process.exitCode = 1;
  }
}

async function waitFor(url: string, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function serveStatic(dir: string, port: number) {
  // A separate process: this script blocks on synchronous child commands while the CLI fetches.
  background(
    process.execPath,
    [path.join(root, "scripts/static-server.mjs"), dir, String(port)],
    root,
    "static-server.log",
  );
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

async function startNpmRegistry() {
  const dir = path.join(work, "verdaccio");
  mkdirSync(path.join(dir, "storage"), { recursive: true });
  writeFileSync(
    path.join(dir, "config.yaml"),
    [
      "storage: ./storage",
      "auth: { htpasswd: { file: ./htpasswd, max_users: 1 } }",
      "uplinks: {}",
      'packages: { "@chartpatch/*": { access: $all, publish: $anonymous }, "**": { access: $all } }',
      "log: { type: stdout, format: pretty, level: warn }",
    ].join("\n"),
  );
  background(
    "npx",
    ["--yes", VERDACCIO, "--config", "./config.yaml", "--listen", `localhost:${NPM_PORT}`],
    dir,
    "verdaccio.log",
  );
  await waitFor(`http://localhost:${NPM_PORT}/-/ping`, 120_000);
}

function packAndPublish() {
  const tarballs = path.join(work, "tarballs");
  mkdirSync(tarballs, { recursive: true });
  run("pnpm", ["-r", "--filter", "./packages/*", "build"], root);
  for (const pkg of ["core", "react", "agent", "assistant-ui"]) {
    run("pnpm", ["pack", "--pack-destination", tarballs], path.join(root, "packages", pkg));
  }
  for (const t of readdirSync(tarballs).filter((f) => f.endsWith(".tgz"))) {
    // A relative archive name: GNU tar reads a drive letter ("C:") as a remote host.
    const contents = execFileSync("tar", ["-xOzf", t, "package/package.json"], {
      cwd: tarballs,
      encoding: "utf8",
    });
    if (contents.includes("workspace:"))
      throw new Error(`${t} still contains a workspace: protocol.`);
    run(
      "npm",
      [
        "publish",
        path.join(tarballs, t),
        "--registry",
        `http://localhost:${NPM_PORT}`,
        `--//localhost:${NPM_PORT}/:_authToken=local-only`,
        "--tag",
        "preview",
      ],
      tarballs,
    );
  }
}

/** Fail if the consumer resolved a different build of a package than the one just packed. */
function verifyInstalledPackages(dir: string) {
  for (const pkg of ["core", "react"]) {
    const installed = readFileSync(
      path.join(dir, "node_modules/@chartpatch", pkg, "dist/index.js"),
      "utf8",
    );
    const built = readFileSync(path.join(root, "packages", pkg, "dist/index.js"), "utf8");
    if (installed !== built)
      throw new Error(`@chartpatch/${pkg} in the consumer does not match the packed build.`);
  }
}

const PAGE = (
  dataImport: string,
) => `import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import { BarBasic } from "@/components/chartpatch/bar-basic/bar-basic";
import dataset from "${dataImport}/revenue-by-region.json";
import spec from "${dataImport}/revenue-by-region-bar.json";

export default function Page() {
  return (
    <main className="mx-auto max-w-3xl p-6">
      <BarBasic dataset={dataset as ChartDataset} spec={spec as ChartSpec} />
    </main>
  );
}
`;

async function consumer(framework: string) {
  const name = `${framework}-${mode}`;
  const dir = path.join(work, name);
  run(
    ...shadcn(
      "init",
      "-t",
      framework,
      "-n",
      name,
      "-b",
      "radix",
      "-p",
      "nova",
      "--no-monorepo",
      "-y",
    ),
    work,
  );
  // A per-run metadata cache: every run republishes the same version, and a shared cache would
  // resolve a previous run's tarball instead of the one just built.
  // Forward slashes: .npmrc is an ini file, where a backslash starts an escape.
  const cacheDir = path.join(work, "pnpm-cache").replaceAll("\\", "/");
  const cacheEnv = {
    pnpm_config_cache_dir: cacheDir,
    npm_config_cache_dir: cacheDir,
  };
  writeFileSync(
    path.join(dir, ".npmrc"),
    `@chartpatch:registry=http://localhost:${NPM_PORT}/\ncache-dir=${cacheDir}\n`,
  );
  const cfgPath = path.join(dir, "components.json");
  const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
  if (mode === "namespace")
    cfg.registries = { "@chartpatch": `http://localhost:${REGISTRY_PORT}/r/{name}.json` };
  writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  const address =
    mode === "namespace"
      ? "@chartpatch/bar-basic"
      : mode === "url"
        ? `http://localhost:${REGISTRY_PORT}/r/bar-basic.json`
        : `${githubRepo}/bar-basic#${githubRef}`;
  run(...shadcn("add", address, "-y"), dir, cacheEnv);
  // A14: every presentation and product block must also install and pass the production build.
  if (mode !== "github" && process.env.CHARTPATCH_SMOKE_ALL !== "0") {
    const ref = (n: string) =>
      mode === "namespace" ? `@chartpatch/${n}` : `http://localhost:${REGISTRY_PORT}/r/${n}.json`;
    run(...shadcn("add", ...EXTRA_ITEMS.map(ref), "-y"), dir, cacheEnv);
    for (const theme of THEMES) {
      run(...shadcn("add", ref(theme), "-y"), dir, cacheEnv);
      const { cssVars } = JSON.parse(
        readFileSync(path.join(work, "registry", "r", `${theme}.json`), "utf8"),
      );
      const css = readFileSync(path.join(dir, cfg.tailwind.css), "utf8");
      for (const [token, value] of Object.entries({ ...cssVars.light, ...cssVars.dark }))
        if (!css.includes(`--${token}: ${value};`))
          throw new Error(`${theme} did not set --${token} to ${value} in ${cfg.tailwind.css}.`);
    }
  }

  verifyInstalledPackages(dir);
  const src = framework === "vite" ? path.join(dir, "src") : dir;
  const installed = walk(path.join(src, "components", "chartpatch"));
  for (const f of installed) {
    const text = readFileSync(f, "utf8");
    if (/workspace:|localhost|\.\.\/\.\.\/registry|@\/registry\//.test(text)) {
      throw new Error(`${f} contains a workspace import or a local origin.`);
    }
  }
  const dataDir = framework === "vite" ? path.join(src, "data") : path.join(dir, "lib", "data");
  mkdirSync(dataDir, { recursive: true });
  cpSync(
    path.join(root, "fixtures/datasets/revenue-by-region.json"),
    path.join(dataDir, "revenue-by-region.json"),
  );
  cpSync(
    path.join(root, "fixtures/specs/revenue-by-region-bar.json"),
    path.join(dataDir, "revenue-by-region-bar.json"),
  );
  const page = framework === "vite" ? path.join(src, "App.tsx") : path.join(dir, "app", "page.tsx");
  writeFileSync(page, PAGE(framework === "vite" ? "@/data" : "@/lib/data"));

  // A02: the developer edits the copied card layout; the build must still pass.
  const card = path.join(src, "components/chartpatch/chart-card/chart-card.tsx");
  const before = readFileSync(card, "utf8");
  const after = before.replace(
    'className="truncate leading-snug" title={model.title}',
    'className="truncate leading-snug uppercase tracking-wide" data-consumer-edit="title" title={model.title}',
  );
  if (after === before) throw new Error("A02 edit target not found in the copied chart card.");
  writeFileSync(card, after);

  run("pnpm", ["build"], dir);
  const port = framework === "vite" ? 3102 : 3101;
  if (framework === "vite")
    background(
      "pnpm",
      ["exec", "vite", "preview", "--port", String(port), "--strictPort"],
      dir,
      `${name}.log`,
    );
  else background("pnpm", ["exec", "next", "start", "-p", String(port)], dir, `${name}.log`);
  await waitFor(`http://localhost:${port}/`);
  return {
    name,
    files: installed.map((f) => path.relative(dir, f)),
    ...(await inspect(`http://localhost:${port}/`, name)),
  };
}

async function inspect(url: string, name: string) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url, { waitUntil: "networkidle" });
  await page.locator(".recharts-bar-rectangle").first().waitFor();
  const result = await page.evaluate(() => ({
    bars: document.querySelectorAll(".recharts-bar-rectangle").length,
    iframes: document.querySelectorAll("iframe").length,
    sampleLabel: (document.body.textContent ?? "").includes("Sample data"),
    consumerEdit: !!document.querySelector('[data-consumer-edit="title"]'),
    ticks: [...document.querySelectorAll(".recharts-cartesian-axis-tick-value")].map(
      (t) => t.textContent,
    ),
  }));
  await page.getByRole("button", { name: "Show table" }).click();
  const table = await page.locator("table tbody tr").allInnerTexts();
  await page.screenshot({ path: path.join(work, `${name}.png`) });
  await browser.close();
  const pass =
    result.bars === 3 &&
    result.iframes === 0 &&
    result.sampleLabel &&
    result.consumerEdit &&
    ["$0", "East", "West", "Central"].every((t) => result.ticks.includes(t)) &&
    table.join("|") === "East\t$125,000|West\t$98,000|Central\t$112,000" &&
    errors.length === 0;
  return { pass, ...result, table, errors };
}

async function main() {
  if (mode === "github" && !githubRef) throw new Error("--github-ref is required in github mode.");
  mkdirSync(work, { recursive: true });
  console.log(`Consumer workspace: ${work}`);
  await startNpmRegistry();
  packAndPublish();
  if (mode !== "github") {
    const out = path.join(work, "registry", "r");
    buildRegistry({
      origin: `http://localhost:${REGISTRY_PORT}`,
      githubRepo,
      githubRef: "unused",
      outDir: out,
      githubManifest: null,
    });
    serveStatic(path.join(work, "registry"), REGISTRY_PORT);
    await waitFor(`http://localhost:${REGISTRY_PORT}/r/bar-basic.json`);
  }
  const results = [];
  for (const fw of frameworks) results.push(await consumer(fw));
  const report = {
    date: new Date().toISOString(),
    mode,
    shadcn: SHADCN_VERSION,
    githubRef: githubRef || undefined,
    results,
  };
  writeFileSync(path.join(work, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (results.some((r) => !r.pass)) throw new Error("Consumer smoke test failed.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const child of children) stop(child);
    setTimeout(() => process.exit(), 500);
  });
