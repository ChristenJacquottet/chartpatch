import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildEnv, resolveOrigin } from "./site-origin.mjs";

const root = path.resolve(import.meta.dirname, "..");

/** Every variable that takes part in origin resolution; removed so the host cannot leak in. */
const ORIGIN_VARIABLES = [
  "CHARTPATCH_REGISTRY_ORIGIN",
  "CHARTPATCH_SITE_URL",
  "NEXT_PUBLIC_CHARTPATCH_REGISTRY_ORIGIN",
  "NEXT_PUBLIC_CHARTPATCH_SITE_URL",
  "RAILWAY_PUBLIC_DOMAIN",
  "VERCEL_ENV",
  "VERCEL_PROJECT_PRODUCTION_URL",
  "VERCEL_URL",
];

const PRODUCTION = {
  VERCEL_ENV: "production",
  VERCEL_PROJECT_PRODUCTION_URL: "chartpatch.dev",
  VERCEL_URL: "chartpatch-preview-123.vercel.app",
};

/** [name, variables, expected registry origin, expected site URL when it differs]. */
const CASES = [
  ["Vercel production uses the production domain", PRODUCTION, "https://chartpatch.dev"],
  [
    "Vercel preview keeps its own deployment URL",
    { ...PRODUCTION, VERCEL_ENV: "preview" },
    "https://chartpatch-preview-123.vercel.app",
  ],
  [
    "Vercel production without a production domain falls back to the deployment URL",
    { VERCEL_ENV: "production", VERCEL_URL: "preview.example.com" },
    "https://preview.example.com",
  ],
  ["Vercel deployment URL", { VERCEL_URL: "preview.example.com" }, "https://preview.example.com"],
  ["Railway", { RAILWAY_PUBLIC_DOMAIN: "demo.example.com" }, "https://demo.example.com"],
  [
    "an explicit origin wins over Vercel production",
    { ...PRODUCTION, CHARTPATCH_REGISTRY_ORIGIN: "https://registry.example.com/" },
    "https://registry.example.com",
  ],
  [
    "Vercel wins over Railway",
    { VERCEL_URL: "preview.example.com", RAILWAY_PUBLIC_DOMAIN: "demo.example.com" },
    "https://preview.example.com",
  ],
  ["local development", {}, "http://localhost:3000"],
  [
    "an explicit site URL keeps its own origin",
    { ...PRODUCTION, CHARTPATCH_SITE_URL: "https://docs.example.com/" },
    "https://chartpatch.dev",
    "https://docs.example.com",
  ],
];

for (const [name, variables, origin, site = origin] of CASES) {
  test(`origin: ${name}`, () => {
    assert.equal(resolveOrigin(variables), origin);
    const env = buildEnv(variables);
    assert.equal(env.CHARTPATCH_REGISTRY_ORIGIN, origin);
    assert.equal(env.NEXT_PUBLIC_CHARTPATCH_REGISTRY_ORIGIN, origin);
    assert.equal(env.CHARTPATCH_SITE_URL, site);
    assert.equal(env.NEXT_PUBLIC_CHARTPATCH_SITE_URL, site);
  });
}

/**
 * Puts a fake `pnpm` first on PATH that records its arguments and the origin variables it was
 * given. POSIX gets a shell wrapper; Windows gets a `.cmd` shim that finds its script through
 * `%~dp0`, as the shim of a real pnpm install does.
 */
function fakePnpm(dir, log) {
  const recorder = path.join(dir, "record.cjs");
  writeFileSync(
    recorder,
    `require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify({
  args: process.argv.slice(2),
  origin: process.env.CHARTPATCH_REGISTRY_ORIGIN,
  browser: process.env.NEXT_PUBLIC_CHARTPATCH_REGISTRY_ORIGIN,
  site: process.env.CHARTPATCH_SITE_URL,
  browserSite: process.env.NEXT_PUBLIC_CHARTPATCH_SITE_URL,
}) + "\\n");\n`,
  );
  if (process.platform === "win32") {
    writeFileSync(
      path.join(dir, "pnpm.cmd"),
      `@echo off\r\n"${process.execPath}" "%~dp0${path.basename(recorder)}" %*\r\n`,
    );
  } else {
    const bin = path.join(dir, "pnpm");
    writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${recorder}" "$@"\n`);
    chmodSync(bin, 0o755);
  }
}

/** The host environment without the origin variables, and with `dir` first on PATH. */
function buildEnvironment(dir, variables) {
  const env = {};
  let hostPath = "";
  for (const [key, value] of Object.entries(process.env)) {
    // Windows names it `Path`; a second `PATH` key would make the lookup ambiguous.
    if (key.toUpperCase() === "PATH") hostPath = value ?? "";
    else if (!ORIGIN_VARIABLES.includes(key)) env[key] = value;
  }
  return { ...env, ...variables, PATH: `${dir}${path.delimiter}${hostPath}` };
}

for (const [name, variables, origin, site = origin] of CASES) {
  test(`build: ${name}: registry assets ship before Next.js with matching URLs`, () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "chartpatch-build-"));
    try {
      const log = path.join(dir, "calls.jsonl");
      fakePnpm(dir, log);
      execFileSync(process.execPath, [path.join(root, "scripts/build-site.mjs")], {
        cwd: root,
        env: buildEnvironment(dir, variables),
      });
      const calls = readFileSync(log, "utf8").trim().split("\n").map(JSON.parse);
      assert.deepEqual(
        calls.map((c) => c.args),
        [
          ["exec", "turbo", "run", "build", "--filter=./packages/*"],
          ["registry:build"],
          ["registry:validate"],
          ["--filter", "@chartpatch/web", "build"],
        ],
      );
      for (const call of calls) {
        assert.equal(call.origin, origin);
        assert.equal(call.browser, origin);
        assert.equal(call.site, site);
        assert.equal(call.browserSite, site);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("build: workspace package build filter covers all packages including @chartpatch/mcp and @chartpatch/ai-sdk", () => {
  const source = readFileSync(path.join(root, "scripts/build-site.mjs"), "utf8");
  assert.match(source, /--filter=\.\/packages\/\*/);
  assert.doesNotMatch(source, /--filter=@chartpatch\/web\^\.\.\./);
});

function readDeployWorkflow() {
  return readFileSync(path.join(root, ".github/workflows/deploy-production.yml"), "utf8");
}

function workflowSection(workflow, startMarker, endMarker) {
  const start = workflow.indexOf(startMarker);
  assert.notEqual(start, -1, `missing section marker ${startMarker}`);
  if (!endMarker) return workflow.slice(start);
  const end = workflow.indexOf(endMarker, start);
  assert.notEqual(end, -1, `missing section end marker ${endMarker}`);
  return workflow.slice(start, end);
}

test("deploy workflow: triggers strictly on workflow_dispatch (manual verified release) and not push", () => {
  // Vercel's native GitHub integration handles continuous production deploys on pushes to main.
  // deploy-production.yml is the manual verified release workflow (requiring a v<version> git tag
  // at HEAD and all 6 v0.1 npm packages), so auto-triggering on every push to main would fail red
  // on normal feature/docs/PR commits.
  const workflow = readDeployWorkflow();
  const triggerSection = workflowSection(workflow, "on:", "permissions:");
  assert.match(triggerSection, /^\s+workflow_dispatch:/m);
  assert.doesNotMatch(triggerSection, /^\s+push:/m);
});

test("deploy workflow: restricts production deploys strictly to refs/heads/main", () => {
  const workflow = readDeployWorkflow();
  const verifySection = workflowSection(workflow, "  verify:", "  deploy-vercel:");
  const vercelSection = workflowSection(workflow, "  deploy-vercel:", "  deploy-cloudflare:");
  const cloudflareSection = workflowSection(workflow, "  deploy-cloudflare:", "  smoke-check:");
  const smokeSection = workflowSection(workflow, "  smoke-check:");

  // Early fail-fast branch guard inside verify so non-main workflow_dispatch fails loudly.
  assert.match(verifySection, /GITHUB_REF:-\s*}"\s*!=\s*"refs\/heads\/main"/);
  assert.match(verifySection, /exit 1/);

  // Defense-in-depth job-level branch guards on every deploy and smoke job.
  for (const [name, section] of [
    ["deploy-vercel", vercelSection],
    ["deploy-cloudflare", cloudflareSection],
    ["smoke-check", smokeSection],
  ]) {
    assert.match(
      section,
      /github\.ref == 'refs\/heads\/main'/,
      `${name} must enforce github.ref == 'refs/heads/main'`,
    );
  }
});

test("deploy workflow: enforces mandatory npm readiness for all 6 v0.1 packages and v<version> git tag", () => {
  const workflow = readDeployWorkflow();

  // No skip_npm_check bypass input or branch anywhere in the workflow.
  assert.doesNotMatch(workflow, /skip_npm_check/i);

  // Full tag fetch + exact v<version> commit tag check against GITHUB_SHA.
  assert.match(workflow, /fetch-depth:\s*0/);
  assert.match(workflow, /git fetch --tags/);
  assert.match(workflow, /git rev-parse --verify "refs\/tags\/v\$\{version\}\^\{commit\}"/);
  assert.match(workflow, /"\$\{tag_commit\}" != "\$\{GITHUB_SHA\}"/);

  for (const pkg of [
    "@chartpatch/agent",
    "@chartpatch/ai-sdk",
    "@chartpatch/assistant-ui",
    "@chartpatch/core",
    "@chartpatch/mcp",
    "@chartpatch/react",
  ]) {
    assert.ok(workflow.includes(`"${pkg}"`), `missing npm readiness check for ${pkg}`);
  }
  assert.match(workflow, /npm view "\$\{pkg\}@\$\{version\}" version/);
});

test("deploy workflow: auto selects Vercel only and explicit cloudflare fails without open-next.config.ts + next >= 16.5.2", () => {
  const workflow = readDeployWorkflow();
  const verifySection = workflowSection(workflow, "  verify:", "  deploy-vercel:");
  const vercelSection = workflowSection(workflow, "  deploy-vercel:", "  deploy-cloudflare:");
  const cloudflareSection = workflowSection(workflow, "  deploy-cloudflare:", "  smoke-check:");

  // Vercel runs for target=vercel or target=auto and never defers to Cloudflare.
  assert.match(
    vercelSection,
    /requested_target == 'vercel' \|\| needs\.verify\.outputs\.requested_target == 'auto'/,
  );
  assert.doesNotMatch(vercelSection, /has_cloudflare/);

  // auto fails loudly when Vercel secrets are missing and NEVER falls back to Cloudflare.
  assert.match(verifySection, /auto\|vercel\)/);
  assert.match(verifySection, /never falls back to Cloudflare/i);

  // Cloudflare job ONLY runs on explicit target=cloudflare when preflight marks cloudflare_supported == 'true'.
  assert.match(cloudflareSection, /needs\.verify\.outputs\.requested_target == 'cloudflare'/);
  assert.match(cloudflareSection, /needs\.verify\.outputs\.cloudflare_supported == 'true'/);
  assert.doesNotMatch(cloudflareSection, /requested_target == 'auto'/);
  assert.doesNotMatch(cloudflareSection, /has_vercel != 'true'/);

  // Preflight checks both apps/web/open-next.config.ts and apps/web/package.json next >= 16.5.2.
  assert.match(verifySection, /existsSync\("apps\/web\/open-next\.config\.ts"\)/);
  assert.match(verifySection, /readFileSync\("apps\/web\/package\.json"/);
  assert.match(verifySection, /next >= 16\.5\.2/);

  // Current repo state (Next 16.4.5, no open-next.config.ts) must NOT satisfy Cloudflare preflight.
  const webPkg = JSON.parse(readFileSync(path.join(root, "apps/web/package.json"), "utf8"));
  assert.equal(existsSync(path.join(root, "apps/web/open-next.config.ts")), false);
  assert.equal(webPkg.dependencies.next, "16.4.5");
});

test("deploy workflow: smoke-check verifies live /api/health buildSha, /r/bar-basic.json meta.version, and /llms.txt", () => {
  const workflow = readDeployWorkflow();
  const smokeSection = workflowSection(workflow, "  smoke-check:");

  assert.match(
    smokeSection,
    /EXPECTED_VERSION:\s*\$\{\{\s*needs\.verify\.outputs\.train_version\s*\}\}/,
  );
  assert.match(smokeSection, /EXPECTED_SHA:\s*\$\{\{\s*github\.sha\s*\}\}/);
  assert.match(smokeSection, /health\?\.buildSha !== EXPECTED_SHA/);
  assert.match(smokeSection, /item\.meta\?\.version !== EXPECTED_VERSION/);
  assert.match(smokeSection, /\/llms\.txt/);
  assert.match(smokeSection, /https:\/\/chartpatch\.dev/);
});

test("health route: exposes public buildSha cleanly without reading secret env vars", () => {
  const healthRoute = readFileSync(path.join(root, "apps/web/app/api/health/route.ts"), "utf8");
  const envRefs = [...healthRoute.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1]);
  assert.deepEqual(envRefs, ["VERCEL_GIT_COMMIT_SHA", "CHARTPATCH_BUILD_SHA"]);
  assert.match(healthRoute, /buildSha:\s*resolveBuildSha\(\)/);
  assert.match(healthRoute, /"cache-control":\s*"no-store"/);
});

test("go-live checklist: documents Vercel as Path A and Cloudflare Workers as deferred", () => {
  const checklist = readFileSync(path.join(root, "docs/go-live-checklist.md"), "utf8");
  assert.match(checklist, /## Path A: Vercel/);
  assert.match(checklist, /## Path B: Cloudflare Workers.*Deferred/);
  assert.match(checklist, /apps\/web\/open-next\.config\.ts/);
  assert.match(checklist, /16\.5\.2/);
  assert.match(checklist, /buildSha/);
  assert.match(checklist, /v<version>/);
  assert.doesNotMatch(checklist, /auto prefers Cloudflare Workers/i);
  assert.doesNotMatch(checklist, /skip_npm_check=true/i);
});
