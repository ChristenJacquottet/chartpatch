/**
 * Validate the registry (SPEC.md §12.2, §19.5):
 * 1. `shadcn registry validate` on the root GitHub registry manifest (pinned CLI);
 * 2. Chartpatch checks on the built `apps/web/public/r` output: every item built, no workspace or
 *    relative imports, no hardcoded unpublished origins in file contents, pinned @chartpatch versions,
 *    every internal dependency resolvable, and declared variants supported by core.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { SUPPORTED_VARIANTS } from "../packages/core/src/schemas/spec.ts";
import { items } from "../registry/items.ts";
import { shadcn } from "./build-registry.ts";

const root = path.resolve(import.meta.dirname, "..");
const out = process.env.CHARTPATCH_REGISTRY_OUT ?? path.join(root, "apps/web/public/r");
const version = JSON.parse(readFileSync(path.join(root, "registry/package.json"), "utf8"))
  .version as string;
const problems: string[] = [];

execFileSync(...shadcn("registry", "validate", "./registry.json"), {
  cwd: root,
  stdio: "inherit",
});

const names = new Set(items.map((i) => i.name));
for (const item of items) {
  const file = path.join(out, `${item.name}.json`);
  if (!existsSync(file)) {
    problems.push(`${item.name}: not built (run pnpm registry:build)`);
    continue;
  }
  const built = JSON.parse(readFileSync(file, "utf8"));
  for (const f of built.files ?? []) {
    if (/from\s+["'](\.|@\/registry|workspace:)/.test(f.content))
      problems.push(`${item.name}: ${f.path} has an unresolvable import`);
    if (/https?:\/\/(localhost|127\.0\.0\.1)/.test(f.content))
      problems.push(`${item.name}: ${f.path} hardcodes a local origin`);
    if (!f.target?.startsWith(`components/chartpatch/${item.name}/`))
      problems.push(`${item.name}: ${f.path} has an unexpected target`);
  }
  for (const dep of built.dependencies ?? []) {
    if (dep.startsWith("@chartpatch/") && !dep.endsWith(`@${version}`))
      problems.push(`${item.name}: ${dep} is not pinned to ${version}`);
  }
  for (const dep of built.registryDependencies ?? []) {
    const m = /\/r\/([a-z0-9-]+)\.json$/.exec(dep);
    if (m && !names.has(m[1]!)) problems.push(`${item.name}: unknown internal dependency ${dep}`);
  }
  const variants = (item.meta?.variants as string[] | undefined) ?? [];
  const familyOf: Record<string, keyof typeof SUPPORTED_VARIANTS> = { data: "table" };
  const prefix = item.name.split("-")[0]!;
  const type = (familyOf[prefix] ?? prefix) as keyof typeof SUPPORTED_VARIANTS;
  if (variants.length && SUPPORTED_VARIANTS[type]) {
    for (const v of variants) {
      if (!(SUPPORTED_VARIANTS[type] as readonly string[]).includes(v))
        problems.push(`${item.name}: variant ${v} is not supported by ${type}`);
    }
  }
}

if (problems.length) {
  console.error(problems.map((p) => `✗ ${p}`).join("\n"));
  process.exit(1);
}
console.log(`✓ ${items.length} registry items valid (${path.relative(root, out)}).`);
