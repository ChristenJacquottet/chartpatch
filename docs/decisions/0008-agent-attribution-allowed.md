# 0008 — Agent attribution is allowed

- **Status:** Accepted
- **Date:** 2026-12-23
- **Decided by:** Repository owner
- **Replaces:** [decision 0001](0001-no-agent-attribution.md) and [decision 0007](0007-branch-prefix-attribution.md).

## Decision

Chartpatch is built with coding agents; the spec, tests, and release bar are owned by Christen Jacquottet.

1. Commits, trailers, pull requests, and changelogs may credit a coding agent. Nothing requires it, and nothing rejects or removes it.
2. The `commit-policy` workflow, the `commit-msg` hook, `scripts/check-attribution.sh`, `scripts/scrub_pr_footer.py`, and the tool setting that turned attribution off are deleted.
3. Branches use `<type>/<short-task>`. A tool prefix is allowed and carries no meaning.

## Consequences

- Changes are judged by the same gates whoever or whatever wrote them: lint, types, tests, the registry build, and the release checks.
- Commits made under the earlier rule carry no tool credit. Their history is not rewritten.
