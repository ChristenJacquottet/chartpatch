# Contributing to Chartpatch

Thanks for stopping by. Whether you are a first-time open-source contributor or working with a coding agent, small focused PRs, docs fixes, bug reports, and ideas are all welcome here. Chartpatch is a volunteer-maintained MIT open-source project — we warmly welcome community contributions, but we cannot offer paid bounties, grants, or commissioned work at this time. The full architecture and agent guide lives in [AGENTS.md](AGENTS.md); this page is the quick version.

If you enjoy working in the repo or your fork of it, and have not starred it yet, [a GitHub star](https://github.com/ChristenJacquottet/chartpatch) helps other people find it. Thank you!

## 4-step PR flow

1. **Pick a task.** Browse open [`good first issue`s](https://github.com/ChristenJacquottet/chartpatch/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) (each names exact files and tests), or start a [GitHub Discussion](https://github.com/ChristenJacquottet/chartpatch/discussions) / [issue](https://github.com/ChristenJacquottet/chartpatch/issues) first if you want to propose a larger change.
2. **Install and verify locally.** All `pnpm` scripts work on Windows, macOS, and Linux — `just` is optional:

```bash
pnpm install      # pnpm only — never npm or yarn
pnpm lint
pnpm typecheck
pnpm test
```

   Start the local docs, gallery, and registry server in fixture mode (no credentials needed) with `pnpm dev` (or `just dev`). If you have `just` installed, `just check` runs `pnpm lint`, `pnpm typecheck`, and `pnpm test` together.
3. **Add a test (and optional changeset).** Add a focused test for each behavior you change. Run `pnpm registry:build` and `pnpm registry:validate` if you edit a block under `registry/`, and `pnpm test:e2e` if you change visible site behavior. Run `pnpm changeset` for user-facing package changes (skip it for docs-only or internal test fixes).
4. **Open a small, focused PR.** Branch as `<type>/<short-task>` (for example `feat/bar-labels` or `docs/supabase-recipe`) and use Conventional Commits. Pull requests are squash-merged.

## Feedback, ideas, and docs

You do not need a PR to help:

- **Questions, feedback, and chart/adapter ideas:** start a thread in [GitHub Discussions](https://github.com/ChristenJacquottet/chartpatch/discussions).
- **Bugs and regressions:** open a [Bug report](https://github.com/ChristenJacquottet/chartpatch/issues/new/choose) with synthetic data.
- **Docs and recipe fixes:** typos, clearer examples, and runnable adapter recipes are always welcome.

## Ground rules

- **Volunteer contributions only.** All contributions are voluntary under the MIT license; we do not pay for issues, PRs, bounties, or commissioned work at this time.
- **Synthetic data only.** Never commit real customer data, credentials, or tenant identifiers.
- **Coding agents are welcome.** Credit them or not, as you like ([decision 0008](docs/decisions/0008-agent-attribution-allowed.md)); you own and verify what you submit.
- **Do not hand-edit generated registry JSON.** Edit source files in `registry/` and rebuild `apps/web/public/r/` with `pnpm registry:build`.
- **Keep boundaries clean.** Ask in an issue or Discussion before adding a runtime dependency or changing a public schema or export.
- **ThoughtSpot boundary.** ThoughtSpot behavior must be backed by a test against a recorded or documented payload. Never copy code from the EULA-licensed ThoughtSpot SDKs (SPEC.md §13.1).

ThoughtSpot and Spotter are trademarks of ThoughtSpot, Inc. Chartpatch is not affiliated with or endorsed by ThoughtSpot, Inc.
