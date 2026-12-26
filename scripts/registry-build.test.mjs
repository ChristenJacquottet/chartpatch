import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const ORIGIN = "https://registry.example.test";

/** Run a script as the entry point through tsx, the way `pnpm registry:build` does. */
function run(script, env) {
  const base = { ...process.env };
  // The build also rewrites the root GitHub manifest; keep that output at its defaults.
  delete base.CHARTPATCH_GITHUB_REPO;
  delete base.CHARTPATCH_GITHUB_REF;
  return execFileSync(process.execPath, ["--import", "tsx", path.join(root, "scripts", script)], {
    cwd: root,
    encoding: "utf8",
    env: { ...base, ...env },
  });
}

// The entry-point check once compared a file URL with a bare path. On Windows the two never
// matched, so the build wrote nothing and still exited 0.
test("registry:build writes every item for the requested origin, and it validates", () => {
  const out = mkdtempSync(path.join(os.tmpdir(), "chartpatch-registry-"));
  try {
    const env = { CHARTPATCH_REGISTRY_ORIGIN: `${ORIGIN}///`, CHARTPATCH_REGISTRY_OUT: out };
    const built = run("build-registry.ts", env);
    const count = Number(/Built (\d+) items/.exec(built)?.[1]);
    assert.ok(count > 0, `the build reported no items:\n${built}`);
    assert.match(built, new RegExp(`\\(origin ${ORIGIN}\\)`));

    const files = readdirSync(out).filter((f) => f.endsWith(".json") && f !== "registry.json");
    assert.equal(files.length, count);
    const item = JSON.parse(readFileSync(path.join(out, "bar-basic.json"), "utf8"));
    assert.deepEqual(
      item.registryDependencies.filter((dep) => dep.includes("://")),
      [`${ORIGIN}/r/chart-card.json`, `${ORIGIN}/r/chart-defs.json`],
    );

    // Lilac is a whole shadcn theme, so it must set every token the neutral one defines.
    const lilac = JSON.parse(readFileSync(path.join(out, "chartpatch-lilac.json"), "utf8")).cssVars;
    const globals = readFileSync(path.join(root, "apps/web/app/globals.css"), "utf8");
    for (const [mode, rule] of [
      ["light", "\n:root {"],
      ["dark", "\n.dark {"],
    ]) {
      const from = globals.indexOf(rule);
      const names = [...globals.slice(from, globals.indexOf("}", from)).matchAll(/--([\w-]+):/g)];
      assert.ok(names.length > 25, mode);
      for (const [, name] of names) assert.ok(lilac[mode][name], `${mode} --${name}`);
      assert.ok(lilac[mode]["sidebar-ring"], mode);
    }
    const theme = JSON.parse(readFileSync(path.join(out, "chartpatch-theme.json"), "utf8")).cssVars;
    assert.ok(Object.keys(theme.light).every((name) => name.startsWith("chart-")));

    for (const file of files) {
      const origins = readFileSync(path.join(out, file), "utf8").match(
        /https?:\/\/[^/"\\\s]+\/r\//g,
      );
      for (const origin of origins ?? []) assert.equal(origin, `${ORIGIN}/r/`, file);
    }

    // The validator runs the pinned shadcn CLI too; both must start on every platform.
    assert.match(run("validate-registry.ts", env), new RegExp(`${count} registry items valid`));
    assert.match(
      run("build-registry.ts", { ...env, CHARTPATCH_REGISTRY_ORIGIN: "" }),
      /\(origin http:\/\/localhost:3000\)/,
    );
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
