# Contributing to Chartpatch

Thanks for helping. The full contributor guide, for people and coding agents alike, is [AGENTS.md](AGENTS.md); this page is the short version.

## Set up

```bash
pnpm install      # pnpm only
just dev          # http://localhost:3000, fixture mode, no credentials needed
```

## Before you open a pull request

- `just check` passes (lint, types, unit tests).
- Run `just test-e2e` if you changed anything visible, and `just registry` if you changed a block.
- Add a test for each behavior you change.
- Keep the PR to one focused change and add a changeset (`pnpm changeset`) for anything user-facing.
- Use Conventional Commits and name the branch `<type>/<short-task>`. Pull requests are squash-merged.
- Coding agents are welcome here. Credit them or not, as you like; you own what you submit.

## Ground rules

- Fixture data is synthetic. Never commit real customer data, credentials, or tenant identifiers.
- ThoughtSpot behavior must be backed by a test against a recorded or documented payload. Do not copy code from the EULA-licensed ThoughtSpot SDKs (SPEC.md §13.1).
- Never hand-edit `apps/web/public/r/`; it is generated.
- Ask in an issue before adding a runtime dependency or changing a public schema or export.

## Good first issues

Issues labeled `good first issue` are scoped to one block or module and name the tests to add.

ThoughtSpot and Spotter are trademarks of ThoughtSpot, Inc. Chartpatch is not affiliated with or endorsed by ThoughtSpot, Inc.
