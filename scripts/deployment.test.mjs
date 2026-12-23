import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  VERCEL_PROJECT_PRODUCTION_URL: "chartpatch.vercel.app",
  VERCEL_URL: "chartpatch-preview-123.vercel.app",
};

/** [name, variables, expected registry origin, expected site URL when it differs]. */
const CASES = [
  ["Vercel production uses the production domain", PRODUCTION, "https://chartpatch.vercel.app"],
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
    "https://chartpatch.vercel.app",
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
          ["exec", "turbo", "run", "build", "--filter=@chartpatch/web^..."],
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
