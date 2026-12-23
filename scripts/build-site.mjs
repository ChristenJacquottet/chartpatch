import { execFileSync, execSync } from "node:child_process";
import { buildEnv } from "./site-origin.mjs";
import { isShim, shellLine } from "./windows-shell.mjs";

// Both the generated registry and browser install instructions must use the same origin.
const env = buildEnv();

/** Runs pnpm from PATH; through cmd.exe on Windows, where it is a `.cmd` shim. */
function pnpm(...args) {
  const options = { env, stdio: "inherit" };
  return isShim("pnpm")
    ? execSync(shellLine("pnpm", args), options)
    : execFileSync("pnpm", args, options);
}

pnpm("exec", "turbo", "run", "build", "--filter=@chartpatch/web^...");
pnpm("registry:build");
pnpm("registry:validate");
pnpm("--filter", "@chartpatch/web", "build");
