/**
 * A18 repeatable release (SPEC.md §20, §21.4): record that the versioned packages, registry, and
 * docs build come from one clean source commit. Packs every published package, hashes the
 * tarballs and the built registry JSON, and writes `.release/<version>/manifest.json`.
 *
 * Run after `pnpm build && pnpm registry:build`. Fails on a dirty worktree, mixed versions, a
 * registry item whose meta.version differs, or a registry.json pinned to another tag.
 * Nothing is published.
 */
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { V01_PACKAGES } from "./release-scope.ts";
import { isShim, shellLine } from "./windows-shell.mjs";

const root = path.resolve(import.meta.dirname, "..");
/** Runs a command; routes pnpm/npm/npx through cmd.exe on Windows where they are `.cmd` shims. */
const sh = (cmd: string, args: string[], cwd = root) => {
  const options = { cwd, encoding: "utf8" } as const;
  return (
    isShim(cmd) ? execSync(shellLine(cmd, args), options) : execFileSync(cmd, args, options)
  ).trim();
};
const sha256 = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const fail = (message: string): never => {
  console.error(`release:manifest failed: ${message}`);
  process.exit(1);
};

const dirty = sh("git", ["status", "--porcelain", "--untracked-files=no"]);
if (dirty && process.env.CHARTPATCH_ALLOW_DIRTY !== "1")
  fail(`the worktree has uncommitted changes:\n${dirty}`);
const commit = sh("git", ["rev-parse", "HEAD"]);

const packages = readdirSync(path.join(root, "packages"))
  .sort()
  .map((dir) => ({
    dir,
    json: JSON.parse(readFileSync(path.join(root, "packages", dir, "package.json"), "utf8")),
  }))
  .filter((p) => p.json.private !== true);
const publicNames = new Set(packages.map((p) => p.json.name as string));
for (const name of V01_PACKAGES) {
  if (!publicNames.has(name)) fail(`v0.1 package ${name} is missing or marked private`);
}
const versions = new Set(packages.map((p) => p.json.version as string));
if (versions.size !== 1) fail(`packages disagree on version: ${[...versions].join(", ")}`);
const version = [...versions][0] as string;

const out = path.join(root, ".release", version);
rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, "packages"), { recursive: true });

const tarballs = packages.map(({ dir, json }) => {
  const before = new Set(readdirSync(path.join(out, "packages")));
  sh(
    "pnpm",
    ["pack", "--pack-destination", path.join(out, "packages")],
    path.join(root, "packages", dir),
  );
  const file = readdirSync(path.join(out, "packages")).find((f) => !before.has(f));
  if (!file) return fail(`pnpm pack produced no tarball for ${json.name}`);
  // workspace: ranges must be rewritten to the exact version in the packed manifest.
  const manifest = sh("tar", ["-xzOf", path.join(out, "packages", file), "package/package.json"]);
  if (manifest.includes("workspace:")) fail(`${file} still contains a workspace: range`);
  return {
    name: json.name as string,
    version,
    file,
    sha256: sha256(path.join(out, "packages", file)),
  };
});

const registryDir = path.join(root, "apps/web/public/r");
const registry = readdirSync(registryDir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((file) => {
    const full = path.join(registryDir, file);
    const item = JSON.parse(readFileSync(full, "utf8")) as { meta?: { version?: string } };
    if (file !== "registry.json" && item.meta?.version !== version)
      fail(`registry item ${file} has meta.version ${item.meta?.version}, expected ${version}`);
    return { file, sha256: sha256(full) };
  });
const rootRegistryPath = path.join(root, "registry.json");
const rootRegistry = JSON.parse(readFileSync(rootRegistryPath, "utf8")) as {
  items?: { name?: string; registryDependencies?: string[] }[];
};
for (const item of rootRegistry.items ?? []) {
  for (const dep of item.registryDependencies ?? []) {
    const hash = dep.indexOf("#");
    if (hash < 0) continue;
    const ref = dep.slice(hash);
    if (ref !== `#v${version}`)
      fail(`registry.json (${item.name ?? "unknown"}) pins ${ref}, expected #v${version}`);
  }
}

const manifest = {
  version,
  commit,
  tag: `v${version}`,
  createdAt: new Date().toISOString(),
  node: process.version,
  packages: tarballs,
  registry: {
    origin: process.env.CHARTPATCH_REGISTRY_ORIGIN ?? "http://localhost:3000",
    items: registry,
  },
  rootRegistrySha256: sha256(path.join(root, "registry.json")),
  published: false,
};
writeFileSync(path.join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(
  `Wrote .release/${version}/manifest.json: ${tarballs.length} packages and ${registry.length} registry files from ${commit.slice(0, 7)}.`,
);
