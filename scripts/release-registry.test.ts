import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { checkBuiltRegistry } from "./release-registry.ts";

test("the served catalog and its individual items must use the release origin and packages", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chartpatch-release-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = "https://registry.example.test";
  const item = {
    name: "chart",
    meta: { version: "1" },
    dependencies: ["@chartpatch/core", "@chartpatch/react@1", "recharts"],
    registryDependencies: [`${origin}/r/card.json`],
  };
  const write = (file: string, data: unknown) =>
    writeFileSync(path.join(dir, file), JSON.stringify(data));
  const check = () => checkBuiltRegistry(dir, ["chart"], "1", origin).failures;
  write("chart.json", item);
  write("registry.json", { items: [item] });
  assert.deepEqual(check(), []);
  write("registry.json", {
    items: [{ ...item, registryDependencies: ["https://stale.example.test/r/card.json"] }],
  });
  assert.match(check()[0]!.message, /several origins/);

  item.registryDependencies = ["card"];
  write("registry.json", { items: [item] });
  write("chart.json", { ...item, dependencies: ["@chartpatch/thoughtspot"] });
  const failures = check();
  assert.deepEqual(
    failures.map((f) => f.check),
    ["scope", "registry"],
  );
  assert.match(failures[0]!.message, /@chartpatch\/thoughtspot/);
  assert.match(failures[1]!.message, /no dependency URL/);
});
