# 0007 — The branch prefix is the only agent attribution

- **Status:** Superseded by [decision 0008](0008-agent-attribution-allowed.md). Kept as a record; nothing below applies any more.
- **Date:** 2026-12-02
- **Decided by:** Repository owner
- **Replaces:** point 2 of [decision 0001](0001-no-agent-attribution.md). Points 1 and 3–5 of 0001 stand.

## Context

Decision 0001 banned every agent reference, including in branch names, because GitHub writes the source branch into its default merge-commit message.

The owner now runs several coding agents in parallel worktrees and needs to see which tool produced which branch. That record has to live somewhere, and it must not be the commit history.

## Decision

1. The branch prefix records the tool, and nothing else does:
   - `claude/<task>`, `codex/<task>`, `gemini/<task>` for work done with that agent;
   - `feature/<task>` for everything else.
2. Commit messages, trailers (`Co-authored-by`, `Signed-off-by`, "generated with", session IDs), author and committer identities, PR titles and bodies, changelog entries, and repository content still carry no agent or vendor attribution. `scripts/check-attribution.sh` is unchanged and keeps enforcing that in the `commit-msg` hook and in CI.
3. The branch name stays out of `main`:
   - pull requests are squash-merged, so `main` receives the PR title as one Conventional Commit;
   - a branch is updated by rebasing, or by a merge whose message is written by hand.

## Consequences

- Git's default merge messages ("Merge pull request #N from owner/codex/task", "Merge branch 'main' into codex/task") name the branch. The checker rejects both, in a pull request's commit range and on a push to `main`. That is the intended guard, not a false positive: reword the message.
- The check on `main` runs after the merge. To prevent the merge commit in the first place, the owner should allow only squash merging in the repository settings (`docs/launch/repository-settings.md`).
- Branch names are not validated mechanically. Branches opened under the earlier `<type>/<task>` convention keep their names until they merge, and a worktree tool may generate a name of its own; rename before opening a pull request where that is practical.
- A deleted branch takes its attribution with it. That is acceptable: the prefix is a working record of who is doing what, not a permanent credit.
