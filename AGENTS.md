# Chartpatch contributor guide

Chartpatch is an open-source React chart-block registry: typed data contracts, shadcn-style copy-and-own chart blocks, and native charts for dashboards and AI conversations. v0.1 is six packages (`@chartpatch/core`, `@chartpatch/react`, `@chartpatch/agent`, `@chartpatch/ai-sdk`, `@chartpatch/assistant-ui`, and `@chartpatch/mcp`) and the registry; the ThoughtSpot adapter is an experimental, unpublished v0.2 package ([decision 0006](docs/decisions/0006-v0.1-without-the-thoughtspot-adapter.md)). This file is the canonical instruction file for every coding agent; `CLAUDE.md` and `GEMINI.md` only import it. Keep it under 8 KB and put package-specific rules in a nested `AGENTS.md` next to the code.

## Start here

1. Read [docs/implementation-status.md](docs/implementation-status.md) — the current phase, passed gates, and blockers.
2. Read the parts of [SPEC.md](SPEC.md) your task touches (its "How to read this spec" table maps tasks to sections) and the relevant records in [docs/decisions/](docs/decisions/).
3. Follow the spec's phase order (§24). Build one complete vertical slice at a time and verify it before expanding scope.

**External contributors (humans and coding agents):** pick an open [`good first issue`](https://github.com/ChristenJacquottet/chartpatch/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) or open a [Discussion](https://github.com/ChristenJacquottet/chartpatch/discussions) before larger changes.
Verify every change with `pnpm lint`, `pnpm typecheck`, and `pnpm test` (or `just check` when `just` is installed) before opening a PR.
See [CONTRIBUTING.md](CONTRIBUTING.md) for the short 4-step PR flow.

## Commands

```bash
pnpm install      # pnpm only — never npm or yarn
just dev          # reference app + registry on http://localhost:3000 (fixture mode)
just check        # lint, types, unit tests — before every commit
just test-e2e     # Playwright against a production build of apps/web
just registry     # build and validate the registry JSON
just test-consumer   # install blocks into clean Next.js and Vite apps from packed artifacts (slow)
```

Each recipe wraps the pnpm script named in SPEC.md §21.1. Prefer the smallest relevant package check while iterating (`pnpm --filter @chartpatch/core test`), then run `just check`. Run broader suites when the change warrants them and follow the spec's release and live acceptance gates.

## Design and verification

- Keep the core small and compose focused modules, following [Pi's philosophy](https://github.com/earendil-works/pi/tree/main/packages/coding-agent#philosophy). Name modules by what they do and give each a clear owner for its data and behavior.
- Use explicit data flow and narrow interfaces. Extract abstractions for real shared behavior or external boundaries. Keep rendering, data access, and provider integrations separate as specified.
- Validate at boundaries with the runtime schemas; derive TypeScript types from them. Never weaken a schema globally to accept one upstream payload.
- Keep fixture and live modes distinct. Record which gates actually ran and passed in `docs/implementation-status.md`, with the command used. A gate skipped for missing credentials is **blocked**, not passed.
- Never invent upstream payloads, environment values, test results, package availability, or deployed URLs. Mark hand-written fixtures as synthetic.
- Record meaningful deviations from the spec as a new decision in `docs/decisions/NNNN-short-title.md`.

## Boundaries

- **Always:** keep secrets server-side; keep `@chartpatch/thoughtspot/server` out of browser bundles; escape untrusted labels; add a test for each behavior you change.
- **Ask the owner first:** adding a runtime dependency, changing a public schema or export, changing the registry item layout, anything that publishes, deploys, or contacts people.
- **Never:** execute model-generated code or raw renderer options; commit credentials or private data; hand-edit generated registry output (`apps/web/public/r/`); copy, vendor, or generate code from ThoughtSpot EULA-licensed SDKs (see SPEC.md §13.1).

## Git and changelog

Chartpatch is built with coding agents; the spec, tests, and release bar are owned by Christen Jacquottet. Crediting a tool in a commit, trailer, or pull request is welcome and never required ([decision 0008](docs/decisions/0008-agent-attribution-allowed.md)).

- Name branches `<type>/<short-task>`, e.g. `feat/bar-basic` or `docs/agent-guide`. A tool prefix such as `codex/` is fine too.
- Squash-merge pull requests, so `main` gets one reviewed Conventional Commit per change.
- Review the staged diff and the commit messages before pushing.
- Make focused Conventional Commits and keep user-facing changelog entries current through the spec's Changesets workflow.
- After a confirmed merge, sync the default branch, prune stale refs, and safely remove merged task branches. Preserve active worktrees and unmerged work.

## Where things live

| Path | Owns |
| --- | --- |
| `SPEC.md` | Product and implementation specification |
| `docs/implementation-status.md` | Current phase, gate evidence, blockers |
| `docs/decisions/` | Architecture decision records |
| `docs/brand.md` | Logo, colors, fonts, icon rule, mascot, voice, terminal look |
| `docs/compatibility.md` | Pinned versions, tested matrix, ThoughtSpot notes |
| `packages/core` | Schemas, validation, edits, suggestions, formatting (no React) |
| `packages/react` | `useChartModel`: series, colors, formatters, a11y text, table |
| `registry/` | Canonical block source and manifest; built to `apps/web/public/r/` (generated) |
| `apps/web` | Reference app: previews, gallery, docs, served registry |
| `fixtures/` | Synthetic datasets and specs |
| `scripts/`, `justfile` | Registry build, consumer smoke test, release checks |

Each package and `registry/` has a nested `AGENTS.md` with local rules. Contributor skills live in `.agents/skills/`.
