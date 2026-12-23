/**
 * Release hygiene checks (SPEC.md §22.1, docs/release-checklist.md): the release scope, package
 * metadata and the coordinated version, the built registry, dependency licenses, no ThoughtSpot
 * EULA artifacts, required notices, and trademark wording in public text. Secrets are checked by
 * `pnpm check:secrets`.
 *
 * v0.1 is the five packages in `V01_PACKAGES` plus the registry (decision 0006). The
 * experimental `@chartpatch/thoughtspot` adapter is unpublished and outside that scope, so its
 * live gates (A05–A09) and legal prerequisites do not block this check. `--include-thoughtspot`
 * (`pnpm release:check:thoughtspot`) gates the adapter too; that is the v0.2 gate. The EULA,
 * secret, and trademark checks always run, with or without the flag.
 *
 * Exit 0 when every check passes, 1 otherwise. This is a release checklist aid, not legal advice.
 */
import { execFileSync, execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { items } from "../registry/items.ts";
import { checkBuiltRegistry } from "./release-registry.ts";
import { ADAPTER, releaseScope } from "./release-scope.ts";
import { isShim, shellLine } from "./windows-shell.mjs";

const root = path.resolve(import.meta.dirname, "..");
const failures: string[] = [];
const fail = (check: string, message: string) => failures.push(`[${check}] ${message}`);
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
/** Collapses JSX line wrapping so wrapped prose compares equal to the one-line attribution. */
const squash = (text: string) => text.replace(/\s+/g, " ");

export const ATTRIBUTION =
  "ThoughtSpot, the ThoughtSpot logo, Spotter, and other ThoughtSpot marks are trademarks or registered trademarks of ThoughtSpot, Inc. in the United States and other countries. Chartpatch is not affiliated with or endorsed by ThoughtSpot, Inc.";

/** Licenses accepted in published packages' production dependency trees. */
const PERMISSIVE = new Set([
  "MIT",
  "ISC",
  "0BSD",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "(AFL-2.1 OR BSD-3-Clause)",
  "MIT AND ISC AND BSD-3-Clause",
]);
/**
 * Reviewed exceptions that reach only the reference app (never a published package or block):
 * Next.js image optimization's native libvips binary, browser-support data, and the Geist font.
 */
const APP_EXCEPTIONS: Record<string, RegExp> = {
  "LGPL-3.0-or-later": /^@img\/sharp-libvips-/,
  // The same libvips binary on Windows, where sharp ships it inside its own platform package.
  "Apache-2.0 AND LGPL-3.0-or-later": /^@img\/sharp-win32-/,
  "CC-BY-4.0": /^caniuse-lite$/,
  "SIL OPEN FONT LICENSE": /^geist$/,
};

/** The ThoughtSpot live gates A05–A09 passed (`pnpm test:live`). Only the adapter needs them. */
const liveGatesPassed = process.env.CHARTPATCH_LIVE_GATES_PASSED === "1";
const includeThoughtSpot = process.argv.includes("--include-thoughtspot");

// 1. Release scope, package metadata, and the coordinated version train.
const packages = readdirSync(path.join(root, "packages")).map((dir) => ({
  dir: `packages/${dir}`,
  json: JSON.parse(read(`packages/${dir}/package.json`)) as Record<string, unknown>,
}));
const scope = releaseScope({
  packages,
  includeThoughtSpot,
  liveGatesPassed,
  compatibility: read("docs/compatibility.md"),
});
for (const failure of scope.failures) fail(failure.check, failure.message);
const published = scope.released;
// Changesets versions every workspace package together, published or not.
const versions = new Set(packages.map((p) => p.json.version));
if (versions.size !== 1) fail("version", `packages disagree: ${[...versions].join(", ")}`);
for (const { dir, json } of published) {
  const name = String(json.name);
  if (!/^@chartpatch\/[a-z-]+$/.test(name)) fail("metadata", `${dir}: unexpected name ${name}`);
  if (json.license !== "MIT") fail("metadata", `${name}: license must be MIT`);
  if (!/^0\.\d+\.\d+(-preview\.\d+)?$/.test(String(json.version)))
    fail("version", `${name}@${json.version}: expected 0.x.y or 0.x.y-preview.N`);
  if (!json.repository) fail("metadata", `${name}: repository is missing`);
  if (!existsSync(path.join(root, dir, "LICENSE"))) fail("notice", `${name}: LICENSE is missing`);
  for (const entry of (json.files as string[] | undefined) ?? []) {
    if (entry !== "dist" && !existsSync(path.join(root, dir, entry)))
      fail("metadata", `${name}: "files" lists ${entry}, which does not exist`);
  }
  const readme = path.join(root, dir, "README.md");
  if (existsSync(readme) && /ThoughtSpot/.test(readFileSync(readme, "utf8"))) {
    if (!readFileSync(readme, "utf8").includes("not affiliated with or endorsed by ThoughtSpot"))
      fail("trademark", `${dir}/README.md mentions ThoughtSpot without the attribution line`);
  }
  for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
    const deps = (json[field] as Record<string, string> | undefined) ?? {};
    for (const [dep, range] of Object.entries(deps)) {
      if (dep.startsWith("@chartpatch/") && !String(range).startsWith("workspace:"))
        fail("version", `${name}: internal dependency ${dep} must use workspace:`);
    }
  }
}

// Version strings outside package.json must follow the train: the registry build reads
// registry/package.json, and the adapter sends its version in the User-Agent.
const train = String([...versions][0]);
const registryVersion = JSON.parse(read("registry/package.json")).version;
if (registryVersion !== train)
  fail("version", `registry/package.json is ${registryVersion}, packages are ${train}`);
const uaVersion = read("packages/thoughtspot/src/server/transport/transport.ts").match(
  /PACKAGE_VERSION = "([^"]+)"/,
)?.[1];
if (uaVersion !== train)
  fail("version", `thoughtspot PACKAGE_VERSION is ${uaVersion}, packages are ${train}`);
const rootRegistry = existsSync(path.join(root, "registry.json")) ? read("registry.json") : "";
for (const ref of new Set(rootRegistry.match(/#v[0-9A-Za-z.-]+/g) ?? [])) {
  if (ref !== `#v${train}`) fail("version", `registry.json pins ${ref}; expected #v${train}`);
}

// The registry ships with v0.1: every item is built at the train version, depends only on the
// v0.1 packages, and points its registry dependencies at one origin.
const outDir = process.env.CHARTPATCH_REGISTRY_OUT || path.join(root, "apps/web/public/r");
if (JSON.stringify(JSON.parse(read("registry/package.json")).dependencies).includes(ADAPTER))
  fail("scope", `registry/package.json depends on ${ADAPTER}`);
const { origin: builtOrigin, failures: registryFailures } = checkBuiltRegistry(
  outDir,
  items.map((item) => item.name),
  train,
  process.env.CHARTPATCH_REGISTRY_ORIGIN,
);
for (const failure of registryFailures) fail(failure.check, failure.message);

// 2. Dependency licenses.
type LicenseReport = Record<string, { name: string }[]>;
/** pnpm from PATH; through cmd.exe on Windows, where it is a `.cmd` shim. */
const pnpm = (args: string[]): string => {
  const options = { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 } as const;
  return isShim("pnpm")
    ? execSync(shellLine("pnpm", args), options)
    : execFileSync("pnpm", args, options);
};
const licenses = (args: string[]): LicenseReport =>
  JSON.parse(pnpm(["licenses", "list", "--prod", "--json", ...args]));
for (const [license, deps] of Object.entries(licenses(["--filter", "./packages/*"]))) {
  if (!PERMISSIVE.has(license))
    fail(
      "license",
      `published packages depend on ${license}: ${deps.map((d) => d.name).join(", ")}`,
    );
}
for (const [license, deps] of Object.entries(licenses([]))) {
  if (PERMISSIVE.has(license)) continue;
  const allowed = APP_EXCEPTIONS[license];
  const unexpected = deps.filter((d) => !allowed?.test(d.name)).map((d) => d.name);
  if (unexpected.length)
    fail("license", `workspace depends on ${license}: ${unexpected.join(", ")}`);
}

// 3. No ThoughtSpot EULA-licensed artifacts (SPEC.md §13.1).
const EULA = /["'/](@thoughtspot\/[a-z-]+|visual-embed-sdk|ts-chart-sdk|rest-api-sdk)["'@/]/;
const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" })
  .split("\n")
  .filter((f) => f && existsSync(path.join(root, f)));
for (const file of tracked.filter((f) => /(^|\/)package\.json$|pnpm-lock\.yaml$/.test(f))) {
  const m = read(file).match(EULA);
  if (m) fail("eula", `${file} references ${m[1]}`);
}
for (const file of tracked.filter((f) => /\.(ts|tsx|mjs|js)$/.test(f))) {
  if (file === "scripts/release-check.ts") continue;
  if (/from\s+["']@thoughtspot\//.test(read(file))) fail("eula", `${file} imports @thoughtspot/*`);
}

// 4. Required notices and attribution.
for (const file of ["LICENSE", "NOTICE", "CONTRIBUTING.md", "SECURITY.md", "CODE_OF_CONDUCT.md"]) {
  if (!existsSync(path.join(root, file))) fail("notice", `${file} is missing`);
}
if (existsSync(path.join(root, "NOTICE")) && !/Recharts/.test(read("NOTICE")))
  fail("notice", "NOTICE does not credit Recharts");
// The attribution line goes wherever the marks are used prominently: the README, and the docs
// site's adapter page. The site footer carries a general independence notice on every page.
const ADAPTER_PAGE = "apps/web/content/docs/thoughtspot.md";
for (const file of ["README.md", ADAPTER_PAGE]) {
  if (!existsSync(path.join(root, file))) {
    if (file === "README.md") fail("notice", "README.md is missing");
    continue;
  }
  const text = read(file);
  if (!/ThoughtSpot/.test(text)) continue;
  if (!squash(text).includes(ATTRIBUTION))
    fail("trademark", `${file} mentions ThoughtSpot without the attribution line`);
  if (!text.includes("ThoughtSpot®"))
    fail("trademark", `${file} does not mark the first prominent use with ®`);
}
const INDEPENDENCE = "not affiliated with or endorsed by";
const footer = tracked.filter(
  (f) => f.startsWith("apps/web/components/") && squash(read(f)).includes(INDEPENDENCE),
);
if (footer.length === 0)
  fail("trademark", "the docs site has no footer with an independence notice");

// 5. Trademark wording in public text (SPEC.md §22.1). The spec, research notes, and this file
// discuss the rules themselves and are excluded.
const EXCLUDED = /^(SPEC\.md|docs\/research\/|docs\/spec-review\.md|scripts\/release-check\.ts)/;
const PUBLIC = /\.(md|mdx|tsx?|json|ya?ml|txt)$/;
const RULES: [string, RegExp][] = [
  ["possessive mark", /\b(ThoughtSpot|Spotter)['’]s\b/],
  ["plural mark", /\b(ThoughtSpots|Spotters)\b/],
  ["abbreviated mark", /\bTS (API|tenant|data|answer|Liveboard|adapter|token|user)s?\b/],
  ["implied endorsement", /\b(official|certified|approved|endorsed) (ThoughtSpot|by ThoughtSpot)/i],
  ["implied partnership", /\bThoughtSpot (partner|certified|approved)\b/i],
];
if (!liveGatesPassed) {
  // "Compatible with" is reserved for integrations that pass their live gates (A05–A09).
  RULES.push([
    "compatibility claim before live gates",
    /compatible with ThoughtSpot|ThoughtSpot(®)?[- ]compatible|for use with ThoughtSpot/i,
  ]);
}
for (const file of tracked.filter((f) => PUBLIC.test(f) && !EXCLUDED.test(f))) {
  if (file.startsWith("fixtures/") || file.endsWith("pnpm-lock.yaml")) continue;
  read(file)
    .split("\n")
    .forEach((line, i) => {
      for (const [rule, pattern] of RULES) {
        const m = line.match(pattern);
        if (!m) continue;
        // "not affiliated with or endorsed by ThoughtSpot" is the required disclaimer.
        if (rule === "implied endorsement" && /not affiliated with or endorsed by/.test(line))
          continue;
        fail("trademark", `${file}:${i + 1}: ${rule}: "${m[0]}"`);
      }
    });
}
for (const file of tracked.filter((f) => /\.(svg|png|jpe?g|webp|ico)$/i.test(f))) {
  if (/thoughtspot|spotter/i.test(path.basename(file)))
    fail("trademark", `${file}: possible ThoughtSpot logo asset (word marks only)`);
}

if (failures.length) {
  console.error(`release:check failed (${failures.length}):\n${failures.join("\n")}`);
  process.exit(1);
}
const names = published.map((p) => String(p.json.name).replace("@chartpatch/", "")).join(", ");
console.log(
  `release:check passed: ${published.length} packages at ${train} (${names}), ${items.length} registry items` +
    `${builtOrigin ? ` for ${builtOrigin}` : ""}, licenses, EULA, notices, trademark wording.\n` +
    (includeThoughtSpot
      ? `${ADAPTER} is included: live gates and legal prerequisites are recorded as passed.`
      : `${ADAPTER} is private and outside this release; gate it with --include-thoughtspot (v0.2).`),
);
