import assert from "node:assert/strict";
import test from "node:test";
import {
  ADAPTER,
  releaseScope,
  type ScopeInput,
  V01_PACKAGES,
  type WorkspacePackage,
} from "./release-scope.ts";

const pkg = (name: string, extra: Record<string, unknown> = {}): WorkspacePackage => ({
  dir: `packages/${name.split("/")[1]}`,
  json: { name, version: "0.1.0-preview.1", ...extra },
});

const PENDING = [
  "| Package naming with the ThoughtSpot mark (`@chartpatch/thoughtspot`) | Undecided (SPEC.md §6.1). |",
  "| Written ThoughtSpot clarification that an independent MIT REST client is acceptable | Not obtained (SPEC.md §13.1). Release gate. |",
].join("\n");
const SETTLED = [
  "| Package naming with the ThoughtSpot mark (`@chartpatch/thoughtspot`) | Approved |",
  "| Written ThoughtSpot clarification that an independent MIT REST client is acceptable | Cleared |",
].join("\n");

function input(overrides: Partial<ScopeInput> = {}): ScopeInput {
  return {
    packages: [...V01_PACKAGES.map((name) => pkg(name)), pkg(ADAPTER, { private: true })],
    includeThoughtSpot: false,
    liveGatesPassed: false,
    compatibility: PENDING,
    ...overrides,
  };
}
/** The workspace once the owner has made the adapter publishable for v0.2. */
const withPublicAdapter = [...V01_PACKAGES.map((name) => pkg(name)), pkg(ADAPTER)];
const names = (packages: WorkspacePackage[]) => packages.map((p) => p.json.name);
const checks = (result: ReturnType<typeof releaseScope>) => result.failures.map((f) => f.check);

test("v0.1 releases the six packages with no live or legal gate", () => {
  const result = releaseScope(input());
  assert.deepEqual(result.failures, []);
  assert.equal(result.released.length, 6);
  assert.deepEqual(names(result.released), [...V01_PACKAGES]);
});

test("v0.1 fails when the adapter is publishable", () => {
  const result = releaseScope(input({ packages: withPublicAdapter }));
  assert.deepEqual(checks(result), ["scope"]);
  assert.match(result.failures[0]?.message ?? "", /must stay "private": true/);
  assert.deepEqual(names(result.released), [...V01_PACKAGES]);
});

test("v0.1 fails when a released package depends on the adapter", () => {
  for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
    const packages = input().packages.map((p) =>
      p.json.name === "@chartpatch/ai-sdk"
        ? pkg("@chartpatch/ai-sdk", { [field]: { [ADAPTER]: "workspace:*" } })
        : p,
    );
    const result = releaseScope(input({ packages }));
    assert.deepEqual(checks(result), ["scope"], field);
    assert.match(result.failures[0]?.message ?? "", /@chartpatch\/ai-sdk lists @chartpatch\/thou/);
  }
});

test("v0.1 fails on a missing, private, or unexpected package", () => {
  const withoutCore = input().packages.filter((p) => p.json.name !== "@chartpatch/core");
  assert.match(
    releaseScope(input({ packages: withoutCore })).failures[0]?.message ?? "",
    /@chartpatch\/core is missing/,
  );
  const privateCore = input().packages.map((p) =>
    p.json.name === "@chartpatch/core" ? pkg("@chartpatch/core", { private: true }) : p,
  );
  assert.match(
    releaseScope(input({ packages: privateCore })).failures[0]?.message ?? "",
    /@chartpatch\/core is a v0\.1 package and must not be private/,
  );
  const extra = [...input().packages, pkg("@chartpatch/extra")];
  assert.match(
    releaseScope(input({ packages: extra })).failures[0]?.message ?? "",
    /@chartpatch\/extra is public but is not a v0\.1 package/,
  );
});

test("--include-thoughtspot blocks on the live gates and the recorded legal prerequisites", () => {
  const result = releaseScope(input({ packages: withPublicAdapter, includeThoughtSpot: true }));
  assert.deepEqual(checks(result), ["live", "legal", "legal"]);
  assert.match(result.failures[0]?.message ?? "", /A05–A09 have not passed/);
  assert.match(result.failures[1]?.message ?? "", /"Undecided \(SPEC\.md §6\.1\)\."/);
  assert.match(result.failures[2]?.message ?? "", /"Not obtained/);
  assert.deepEqual(names(result.released), [...V01_PACKAGES, ADAPTER]);
});

test("--include-thoughtspot blocks when a legal prerequisite row is missing", () => {
  const result = releaseScope(
    input({
      packages: withPublicAdapter,
      includeThoughtSpot: true,
      liveGatesPassed: true,
      compatibility: "",
    }),
  );
  assert.deepEqual(checks(result), ["legal", "legal"]);
});

test("--include-thoughtspot blocks while the adapter is still private", () => {
  const result = releaseScope(
    input({ includeThoughtSpot: true, liveGatesPassed: true, compatibility: SETTLED }),
  );
  assert.deepEqual(checks(result), ["scope"]);
  assert.match(result.failures[0]?.message ?? "", /still "private": true/);
});

for (const status of ["", "Declined", "Awaiting written approval", "Approved pending review"]) {
  test(`--include-thoughtspot rejects legal status ${JSON.stringify(status)}`, () => {
    const result = releaseScope(
      input({
        packages: withPublicAdapter,
        includeThoughtSpot: true,
        liveGatesPassed: true,
        compatibility: SETTLED.replaceAll(/Approved|Cleared/g, status),
      }),
    );
    assert.deepEqual(checks(result), ["legal", "legal"]);
  });
}

test("including a publishable adapter still requires independent v0.1 packages", () => {
  const packages = withPublicAdapter.map((p) =>
    p.json.name === "@chartpatch/core"
      ? pkg("@chartpatch/core", { dependencies: { [ADAPTER]: "*" } })
      : p,
  );
  const result = releaseScope(
    input({ packages, includeThoughtSpot: true, liveGatesPassed: true, compatibility: SETTLED }),
  );
  assert.deepEqual(checks(result), ["scope"]);
  assert.match(result.failures[0]!.message, /independently of the adapter/);
});

test("--include-thoughtspot passes once the adapter is public and every gate is recorded", () => {
  const result = releaseScope(
    input({
      packages: withPublicAdapter,
      includeThoughtSpot: true,
      liveGatesPassed: true,
      compatibility: SETTLED,
    }),
  );
  assert.deepEqual(result.failures, []);
  assert.deepEqual(names(result.released), [...V01_PACKAGES, ADAPTER]);
});
