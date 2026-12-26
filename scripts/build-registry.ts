/**
 * Build the Chartpatch registry from `registry/items.ts` (SPEC.md §12.2).
 *
 * Outputs:
 * - `apps/web/public/r/*.json` via the pinned shadcn CLI. Internal registry dependencies use
 *   `${CHARTPATCH_REGISTRY_ORIGIN}/r/<name>.json`, so URL and `@chartpatch` namespace installs work.
 * - root `registry.json`, a valid GitHub registry. Internal dependencies are pinned to
 *   `${CHARTPATCH_GITHUB_REPO}/<name>#${CHARTPATCH_GITHUB_REF}` because registry dependencies
 *   do not inherit the ref of the item being installed.
 *
 * Generated output is never edited by hand.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { items, type RegistryItemSource } from "../registry/items.ts";

export const SHADCN_VERSION = "4.23.0";
const root = path.resolve(import.meta.dirname, "..");

/**
 * The shadcn CLI from the root devDependencies, so its whole dependency tree is pinned by the
 * lockfile (SPEC.md §12.2). `pnpm dlx` re-resolved transitive dependencies on every run and
 * once failed CI on an npm publish lag. Callable from any cwd, including consumer test apps.
 *
 * Returns the command and its arguments: this Node binary running the CLI's entry file. The
 * `.bin/shadcn` shim is a shell script, which Windows cannot execute.
 */
export function shadcn(...args: string[]): [command: string, argv: string[]] {
  const dir = path.join(root, "node_modules/shadcn");
  const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
    version: string;
    bin: string | Record<string, string>;
  };
  if (pkg.version !== SHADCN_VERSION) {
    throw new Error(`shadcn ${pkg.version} is installed; the tested version is ${SHADCN_VERSION}.`);
  }
  const entry = typeof pkg.bin === "string" ? pkg.bin : pkg.bin.shadcn;
  if (!entry) throw new Error("The installed shadcn package declares no CLI entry.");
  return [process.execPath, [path.join(dir, entry), ...args]];
}
const registryPkg = JSON.parse(readFileSync(path.join(root, "registry/package.json"), "utf8")) as {
  version: string;
  dependencies: Record<string, string>;
};
const VERSION = registryPkg.version;

export interface BuildOptions {
  origin: string;
  githubRepo: string;
  githubRef: string;
  outDir: string;
  /** Path for the GitHub registry manifest; null to skip writing it. */
  githubManifest: string | null;
}

export function defaultOptions(): BuildOptions {
  return {
    origin: (process.env.CHARTPATCH_REGISTRY_ORIGIN || "http://localhost:3000").replace(/\/+$/, ""),
    githubRepo: process.env.CHARTPATCH_GITHUB_REPO || "christenjacquottet/chartpatch",
    githubRef: process.env.CHARTPATCH_GITHUB_REF || `v${VERSION}`,
    outDir: process.env.CHARTPATCH_REGISTRY_OUT || path.join(root, "apps/web/public/r"),
    githubManifest: path.join(root, "registry.json"),
  };
}

const IMPORT = /(?:import|export)\s+(?:type\s+)?(?:[^"';]*?\s+from\s+)?["']([^"']+)["']/g;
const PEERS = new Set(["react", "react-dom"]);

interface Analysis {
  dependencies: string[];
  shadcn: string[];
  internal: string[];
}

export function analyzeImports(item: RegistryItemSource): Analysis {
  const deps = new Set<string>();
  const shadcn = new Set<string>();
  const internal = new Set<string>();
  for (const file of item.files) {
    const source = readFileSync(path.join(root, file), "utf8");
    for (const match of source.matchAll(IMPORT)) {
      const spec = match[1]!;
      if (spec.startsWith("@/components/ui/")) {
        shadcn.add(spec.slice("@/components/ui/".length).split("/")[0]!);
      } else if (spec.startsWith("@/components/chartpatch/")) {
        const dep = spec.slice("@/components/chartpatch/".length).split("/")[0]!;
        if (dep !== item.name) internal.add(dep);
      } else if (spec === "@/lib/utils") {
        // The shadcn CLI rewrites `cn` to the consumer's utils alias.
      } else if (spec.startsWith(".") || spec.startsWith("@/")) {
        throw new Error(`${file}: import "${spec}" cannot be resolved in a consumer project.`);
      } else {
        const name = spec.startsWith("@")
          ? spec.split("/").slice(0, 2).join("/")
          : spec.split("/")[0]!;
        if (PEERS.has(name)) continue;
        const version = registryPkg.dependencies[name];
        if (!version)
          throw new Error(`${file}: "${name}" is not declared in registry/package.json.`);
        const pinned = version.startsWith("workspace:")
          ? version.slice("workspace:".length)
          : `^${version}`;
        deps.add(`${name}@${pinned}`);
      }
    }
  }
  return {
    dependencies: [...deps].sort(),
    shadcn: [...shadcn].sort(),
    internal: [...internal].sort(),
  };
}

/** A theme's colors, read from the site's own stylesheet so the two never differ. */
function themeVars(tokens: NonNullable<RegistryItemSource["tokens"]>) {
  const { from, light, dark, only = /./, also = {} } = tokens;
  const css = readFileSync(path.join(root, from), "utf8");
  const block = (selector: string) => {
    const start = css.indexOf(`\n${selector} {`);
    if (start < 0) throw new Error(`${from} has no rule "${selector}".`);
    const body = css.slice(start, css.indexOf("}", start));
    return Object.fromEntries(
      [...body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)]
        .map((m) => [m[1]!, m[2]!.trim()] as const)
        .filter(([name]) => only.test(name)),
    );
  };
  return { light: { ...block(light), ...also }, dark: { ...block(dark), ...also } };
}

function toItem(item: RegistryItemSource, depRef: (name: string) => string) {
  const a =
    item.files.length > 0 ? analyzeImports(item) : { dependencies: [], shadcn: [], internal: [] };
  return {
    $schema: "https://ui.shadcn.com/schema/registry-item.json",
    name: item.name,
    type: item.type,
    title: item.title,
    description: item.description,
    ...(item.docs ? { docs: item.docs } : {}),
    ...(item.categories ? { categories: item.categories } : {}),
    ...(a.dependencies.length ? { dependencies: a.dependencies } : {}),
    ...(a.shadcn.length + a.internal.length
      ? { registryDependencies: [...a.shadcn, ...a.internal.map(depRef)] }
      : {}),
    ...(item.files.length
      ? {
          files: item.files.map((file) => ({
            path: file,
            type: "registry:component",
            target: `components/chartpatch/${item.name}/${path.basename(file)}`,
          })),
        }
      : {}),
    ...(item.tokens ? { cssVars: themeVars(item.tokens) } : {}),
    meta: { version: VERSION, ...(item.meta ?? {}) },
  };
}

function manifest(depRef: (name: string) => string) {
  return {
    $schema: "https://ui.shadcn.com/schema/registry.json",
    name: "chartpatch",
    homepage: "https://github.com/christenjacquottet/chartpatch",
    items: items.map((i) => toItem(i, depRef)),
  };
}

export function buildRegistry(options: BuildOptions = defaultOptions()) {
  const names = new Set(items.map((i) => i.name));
  const check = (n: string) => {
    if (!names.has(n)) throw new Error(`Unknown internal registry dependency "${n}".`);
    return n;
  };
  if (options.githubManifest) {
    const gh = manifest((n) => `${options.githubRepo}/${check(n)}#${options.githubRef}`);
    writeFileSync(options.githubManifest, `${JSON.stringify(gh, null, 2)}\n`);
  }
  const tmp = path.join(root, ".registry-build", String(process.pid));
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const served = manifest((n) => `${options.origin}/r/${check(n)}.json`);
  writeFileSync(path.join(tmp, "registry.json"), `${JSON.stringify(served, null, 2)}\n`);
  rmSync(options.outDir, { recursive: true, force: true });
  execFileSync(
    ...shadcn("build", path.join(tmp, "registry.json"), "--output", options.outDir, "--cwd", root),
    { stdio: "inherit", cwd: root },
  );
  return { items: served.items.map((i) => i.name), outDir: options.outDir };
}

// Compared as URLs: on Windows `file://` plus a drive path never equals import.meta.url, and
// the build then did nothing and exited 0.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const o = defaultOptions();
  const result = buildRegistry(o);
  console.log(
    `Built ${result.items.length} items to ${path.relative(root, result.outDir)} (origin ${o.origin}).`,
  );
  console.log(`GitHub registry dependencies pinned to ${o.githubRepo}#${o.githubRef}.`);
}
