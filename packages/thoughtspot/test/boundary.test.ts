import { execFileSync, execSync, type StdioOptions } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { packageRoot } from "./helpers.js";

/**
 * Server/browser boundary (SPEC.md §6.1, §19.3). Bundles the BUILT package through its
 * export conditions with esbuild. The package `test` script builds `dist` first.
 */
const ESBUILD = "esbuild@0.25.12";
const EXTERNALS = ["@chartpatch/core", "@chartpatch/agent", "zod", "papaparse"];
let work: string;

function bundle(entry: string, platform: "browser" | "node"): string {
  const outfile = join(work, `${platform}.mjs`);
  const args = [
    "--yes",
    ESBUILD,
    entry,
    "--bundle",
    "--format=esm",
    `--platform=${platform}`,
    `--outfile=${outfile}`,
    "--log-level=error",
    ...EXTERNALS.map((e) => `--external:${e}`),
  ];
  const stdio: StdioOptions = ["ignore", "pipe", "pipe"];
  const options = { cwd: packageRoot, stdio };
  // npx is a `.cmd` shim on Windows, which Node only starts through cmd.exe. The command name
  // stays unquoted: a quoted name found on PATH makes the shim's %~dp0 point at the cwd.
  if (process.platform === "win32") {
    execSync(["npx", ...args.map((arg) => `"${arg}"`)].join(" "), options);
  } else {
    execFileSync("npx", args, options);
  }
  return outfile;
}

beforeAll(() => {
  if (!existsSync(join(packageRoot, "dist/server/index.js"))) {
    throw new Error("Build the package first: pnpm --filter @chartpatch/thoughtspot build");
  }
  work = mkdtempSync(join(tmpdir(), "chartpatch-ts-boundary-"));
});

afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true });
});

describe("browser import boundary", () => {
  // The entry file lives inside the package so the self-reference resolves through `exports`.
  const entry = join(packageRoot, "test/fixtures/import-server.js");

  it("a browser bundle of /server contains only the guard, which throws at import", async () => {
    const out = bundle(entry, "browser");
    const code = readFileSync(out, "utf8");
    expect(code).toContain("is server-only");
    expect(code).not.toContain("Authorization");
    expect(code).not.toContain("Bearer");
    expect(code).not.toContain("createTransport");
    expect(code).not.toContain("/api/rest/2.0");
    await expect(import(pathToFileURL(out).href)).rejects.toThrow(/server-only/);
  }, 120_000);

  it("a node bundle of /server contains the real entry", () => {
    const out = bundle(entry, "node");
    const code = readFileSync(out, "utf8");
    expect(code).toContain("/api/rest/2.0");
    expect(code).not.toContain("is server-only");
  }, 120_000);

  it("the root entry is types only and bundles to nothing privileged", () => {
    const local = join(packageRoot, "test/fixtures/import-root.js");
    const out = bundle(local, "browser");
    const code = readFileSync(out, "utf8");
    expect(code).not.toContain("Bearer");
    expect(code).not.toContain("/api/rest/2.0");
    expect(code).not.toContain("is server-only");
  }, 120_000);
});
