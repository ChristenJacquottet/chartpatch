import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { isShim, shellLine, WINDOWS } from "./windows-shell.mjs";

test("only package manager shims need cmd.exe, and only on Windows", () => {
  for (const cmd of ["pnpm", "npm", "npx"]) {
    assert.equal(isShim(cmd, true), true);
    assert.equal(isShim(cmd, false), false);
  }
  assert.equal(isShim("node", true), false);
  assert.throws(() => shellLine("unrecognized", []));
});

const args = ["", "a b", "web^...", "a&b", "a|b", "C:\\with spaces\\", "plus+"];

test("quotes empty arguments, shell metacharacters and trailing backslashes", () => {
  assert.equal(
    shellLine("pnpm", args),
    'pnpm "" "a b" "web^..." "a&b" "a|b" "C:\\with spaces\\\\" "plus+"',
  );
  for (const arg of ['a"b', "%PATH%", "!PATH!", "a\nb", "a\rb", "a\0b"]) {
    assert.throws(() => shellLine("npm", [arg]));
  }
});

test("cmd.exe passes the original argument vector through a real shim", { skip: !WINDOWS }, () => {
  const cwd = mkdtempSync(path.join(os.tmpdir(), "chartpatch shim "));
  try {
    writeFileSync(
      path.join(cwd, "npm.cmd"),
      `@echo off\r\n"${process.execPath}" "%~dp0record.cjs" %*\r\n`,
    );
    writeFileSync(
      path.join(cwd, "record.cjs"),
      "console.log(JSON.stringify(process.argv.slice(2)));",
    );
    assert.deepEqual(JSON.parse(execSync(shellLine("npm", args), { cwd, encoding: "utf8" })), args);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
