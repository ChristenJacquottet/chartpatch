/**
 * Which packages a release covers (decision 0006).
 *
 * v0.1 ships six packages and the registry. `@chartpatch/thoughtspot` is an experimental adapter
 * that stays unpublished: by default it only has to stay out of the release. Passing
 * `--include-thoughtspot` gates the adapter as well (the v0.2 gate), which needs the live
 * acceptance gates A05–A09 and the owner's recorded legal prerequisites.
 */
export const V01_PACKAGES = [
  "@chartpatch/agent",
  "@chartpatch/ai-sdk",
  "@chartpatch/assistant-ui",
  "@chartpatch/core",
  "@chartpatch/mcp",
  "@chartpatch/react",
] as const;

export const ADAPTER = "@chartpatch/thoughtspot";

export interface WorkspacePackage {
  dir: string;
  json: Record<string, unknown>;
}

export interface ScopeInput {
  packages: WorkspacePackage[];
  includeThoughtSpot: boolean;
  /** `pnpm test:live` passed A05–A09 against a documented tenant. */
  liveGatesPassed: boolean;
  /** Text of docs/compatibility.md, which records the owner's publication prerequisites. */
  compatibility: string;
}

export interface Failure {
  check: string;
  message: string;
}

/** Rows of the "Publication prerequisites" table that must be settled before the adapter ships. */
const LEGAL_PREREQUISITES = [
  "Package naming with the ThoughtSpot mark",
  "Written ThoughtSpot clarification",
];
const APPROVED = /^(approved|cleared)$/i;

const DEPENDENCY_FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"];
const nameOf = (p: WorkspacePackage) => String(p.json.name);

/** The status cell of a prerequisite's table row, or null when the row is missing. */
function prerequisiteStatus(compatibility: string, item: string): string | null {
  for (const line of compatibility.split("\n")) {
    const [border, label, status] = line.split("|").map((cell) => cell.trim());
    if (border === "" && label?.startsWith(item)) return status ?? "";
  }
  return null;
}

export function releaseScope(input: ScopeInput): {
  released: WorkspacePackage[];
  failures: Failure[];
} {
  const failures: Failure[] = [];
  const fail = (check: string, message: string) => failures.push({ check, message });
  const isPublic = (p: WorkspacePackage) => p.json.private !== true;
  const adapter = input.packages.find((p) => nameOf(p) === ADAPTER);
  const expected = new Set<string>(V01_PACKAGES);

  for (const name of V01_PACKAGES) {
    const found = input.packages.find((p) => nameOf(p) === name);
    if (!found) fail("scope", `${name} is missing from packages/`);
    else if (!isPublic(found)) fail("scope", `${name} is a v0.1 package and must not be private`);
  }
  for (const p of input.packages.filter(isPublic)) {
    const name = nameOf(p);
    if (expected.has(name)) continue;
    if (name !== ADAPTER) fail("scope", `${name} is public but is not a v0.1 package`);
    else if (!input.includeThoughtSpot)
      fail(
        "scope",
        `${ADAPTER} must stay "private": true for v0.1; its release gate is --include-thoughtspot`,
      );
  }

  // The v0.1 packages must install without anything unpublished.
  const unpublished = new Set(input.packages.filter((p) => !isPublic(p)).map(nameOf));
  for (const p of input.packages.filter((p) => expected.has(nameOf(p)))) {
    for (const field of DEPENDENCY_FIELDS) {
      for (const dep of Object.keys((p.json[field] as Record<string, string> | undefined) ?? {})) {
        if (dep === ADAPTER)
          fail(
            "scope",
            `${nameOf(p)} lists ${ADAPTER} in ${field}; v0.1 packages must install independently of the adapter`,
          );
        else if (unpublished.has(dep))
          fail("scope", `${nameOf(p)} lists private package ${dep} in ${field}`);
      }
    }
  }

  const released = input.packages.filter((p) => expected.has(nameOf(p)) && isPublic(p));
  if (!input.includeThoughtSpot) return { released, failures };

  if (!adapter) fail("scope", `${ADAPTER} is missing from packages/`);
  else {
    released.push(adapter);
    // A private package is skipped by `changeset publish`, so the gate would pass and ship nothing.
    if (!isPublic(adapter))
      fail("scope", `${ADAPTER} is still "private": true; remove it to publish the adapter`);
  }
  if (!input.liveGatesPassed)
    fail(
      "live",
      "A05–A09 have not passed: run `pnpm test:live` against a documented tenant, record it, then set CHARTPATCH_LIVE_GATES_PASSED=1",
    );
  for (const item of LEGAL_PREREQUISITES) {
    const status = prerequisiteStatus(input.compatibility, item);
    if (status === null)
      fail("legal", `docs/compatibility.md has no "${item}" row under publication prerequisites`);
    else if (!APPROVED.test(status))
      fail(
        "legal",
        `docs/compatibility.md records "${item}" as "${status}"; expected Approved or Cleared`,
      );
  }
  return { released, failures };
}
