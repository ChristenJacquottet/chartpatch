# 0003 — Registry source layout and distribution tests

- **Status:** Accepted
- **Date:** 2026-11-04
- **Decided by:** Implementing agent under the owner's run instructions (conservative choice; no public effect)

## Context

SPEC.md §6 places block source in `registry/chartpatch/<item>/`, a root `registry.json` usable as a GitHub registry, and generated JSON in `apps/web/public/r/`. Three practical problems appeared in Phase 1:

1. Files outside `apps/web` cannot resolve npm packages under pnpm's strict `node_modules` layout.
2. The docs app must render the same files consumers install, while consumer imports use the consumer's aliases.
3. Before npm publication, `shadcn add` runs `pnpm add @chartpatch/react@<version>`, which ignores pnpm `overrides` and fails with 404 against npmjs.org.

## Decision

1. `registry/` is a **private workspace package** (`@chartpatch/registry-source`). Its `package.json` lists the npm packages blocks may import, with versions.
2. Each item installs to `components/chartpatch/<item>/<file>.tsx` (explicit `target`; the CLI maps it under `src/` for Vite). Blocks import:
   - shadcn primitives as `@/components/ui/<name>`;
   - other items as `@/components/chartpatch/<item>/<file>`;
   - `cn` from `@/lib/utils`.

   The web app aliases `@/components/chartpatch/*` to `../../registry/chartpatch/*`, so it renders the canonical files.
3. `registry/items.ts` is the manifest. `scripts/build-registry.ts` derives each item's `dependencies` and `registryDependencies` from its imports, then writes:
   - `apps/web/public/r/*.json` through the pinned shadcn CLI. Internal dependencies use `${CHARTPATCH_REGISTRY_ORIGIN}/r/<item>.json`, which works for URL and `@chartpatch` namespace installs. This output is generated and ignored by Git.
   - The root `registry.json` (committed). Internal dependencies are pinned to `<owner>/<repo>/<item>#<ref>`, with the ref defaulting to `v<version>`, because registry dependencies do not inherit the installing ref.
4. The consumer test publishes packed tarballs to a **throwaway local Verdaccio registry on localhost**, scoped to `@chartpatch` through the consumer's `.npmrc`. This exercises the real `shadcn add` → `pnpm add pkg@version` path from built artifacts. Nothing is published publicly.
5. Clean consumers come from the pinned CLI's own scaffolds (`shadcn init -t next|vite`), not hand-made projects.

## Consequences

- The root `registry.json` names the release tag. Installing from GitHub works only after that tag exists. To verify the GitHub path before a release, a verification commit pins dependencies to an earlier pushed commit SHA (see the implementation status for the run).
- Adding an npm import to a block requires adding it to `registry/package.json`. The build fails otherwise, which keeps the declared dependencies honest.
