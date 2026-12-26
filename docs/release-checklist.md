# Release checklist

Release order (SPEC.md §21.4): choose versions → build, test, and pack → publish packages → publish immutable registry assets → deploy matching docs → run the deployed install smoke test → update the current registry alias → write release notes.

Publishing and deploying need owner-controlled access. An implementing agent prepares everything up to "publish" and reports what is missing.

**Scope ([decision 0006](decisions/0006-v0.1-without-the-thoughtspot-adapter.md)).** v0.1 is `@chartpatch/core`, `@chartpatch/react`, `@chartpatch/agent`, `@chartpatch/ai-sdk`, `@chartpatch/assistant-ui`, and the 21 registry items. `@chartpatch/thoughtspot` is a private, experimental v0.2 adapter. Its live gates and legal prerequisites are in "v0.2: the ThoughtSpot adapter" below and do not block v0.1.

## Before tagging

- [ ] `just check` passes (lint, types, unit tests).
- [ ] `pnpm build && pnpm registry:build && pnpm registry:validate` pass.
- [ ] `pnpm --filter @chartpatch/web test:e2e` and `test:visual` pass; any baseline changes were reviewed as images.
- [ ] `pnpm test:consumer --mode namespace` and `--mode url` pass from packed artifacts (Next.js and Vite).
- [ ] `pnpm measure` budgets pass; `docs/performance.md` updated with the run.
- [ ] Scope, license, notice, EULA, secret, and trademark-wording scans pass (`pnpm release:check`; positive controls are documented in `docs/implementation-status.md`). It reports five packages and 21 registry items, with `@chartpatch/thoughtspot` private and outside the release.
- [ ] The production build was checked for one origin: `CHARTPATCH_REGISTRY_ORIGIN=<production origin> pnpm release:check` after a production `pnpm build:site` (docs/deployment.md).
- [ ] `docs/compatibility.md` lists the exact tested versions.
- [ ] The release notes list A05–A09 as **blocked** and the ThoughtSpot adapter as experimental and unpublished.
- [ ] `pnpm release:manifest` on a clean worktree writes `.release/<version>/manifest.json` (commit, tarball and registry hashes); a clean rebuild of the same commit reproduces the hashes (A18).
- [ ] Changesets: the owner chose the version. Pre mode `preview` produces `0.1.0-preview.N`; `pnpm changeset pre exit` before `pnpm changeset version` produces `0.1.0`. Neither depends on the ThoughtSpot live gates any more.

## Owner gates (publication)

- [x] npm organization `@chartpatch` claimed; the five packages were published at `0.1.0-preview.1` on 2026-12-24.
- [ ] A release token configured as a CI secret, for later releases.
- [ ] Registry origin and docs domain confirmed. The Vercel production build resolves it from `VERCEL_PROJECT_PRODUCTION_URL`; set `CHARTPATCH_REGISTRY_ORIGIN` and `CHARTPATCH_SITE_URL` only to override it.

## v0.2: the ThoughtSpot adapter

Run `pnpm release:check:thoughtspot` (`--include-thoughtspot`). It passes only when all of these hold:

- [ ] `pnpm test:live` ran with credentials against the documented tenant and A05–A09 passed; `CHARTPATCH_LIVE_GATES_PASSED=1` is set for the check, and `docs/compatibility.md` lists the tenant release.
- [ ] Package naming decision for `@chartpatch/thoughtspot` and `examples/next-thoughtspot` recorded in `docs/compatibility.md` (SPEC.md §6.1).
- [ ] Written ThoughtSpot clarification that an independent MIT REST client is acceptable, recorded in `docs/compatibility.md` (SPEC.md §13.1).
- [ ] `"private": true` removed from `packages/thoughtspot/package.json`.

## Tag and publish

`0.1.0-preview.1` is already versioned, so the first release skips `pnpm changeset version`. Run from a clean `main`.

1. Publish with **pnpm, not npm**. `npm publish` leaves the internal `workspace:` ranges in the manifests, and the packages then cannot be installed. pnpm skips the private packages.

   ```bash
   pnpm install --frozen-lockfile && pnpm build
   pnpm -r --filter "./packages/*" publish --access public --tag preview
   ```

2. Tag the same commit and push the tag. The root `registry.json` pins its registry dependencies to `v<version>`.
3. Make the repository public and enable private vulnerability reporting.
4. Run the README install command in a new shadcn/ui project against the deployed site.
5. For later releases, run `pnpm changeset version`, review the changelogs for accuracy, and commit `chore: release v<version>` before step 1.
6. Rollback: point the docs and alias back to the previous immutable release. Never overwrite a published npm version.
