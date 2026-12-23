# 0001 — No agent attribution in Git history

- **Status:** Superseded by [decision 0008](0008-agent-attribution-allowed.md). Kept as a record; nothing below applies any more.
- **Date:** 2026-11-04
- **Decided by:** Repository owner

## Context

Contributors use AI coding agents. Some agent tools add co-author trailers, "generated with" footers, session links, or an agent Git identity by default. The owner requires that no commit ever references an agent or its vendor.

The previous convention identified the agent through the branch prefix (`claude/…`, `codex/…`). GitHub writes the source branch name into merge-commit messages ("Merge pull request #12 from owner/claude/foo"), so that convention leaks an agent reference into `main`'s history.

## Decision

1. Commit messages, trailers, author and committer identities, PR titles and bodies, changelog entries, and repository content carry no agent or vendor attribution and no agent session links or IDs.
2. Branches use neutral Conventional Commit types: `<type>/<short-task>`, for example `feat/bar-basic` or `docs/agent-guide`. No branch name identifies an agent.
3. The only permitted mentions are the required instruction filenames (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`) and tool configuration directories that the tools themselves require.
4. Enforcement is mechanical:
   - `.githooks/commit-msg` runs `scripts/check-attribution.sh` locally (enable with `just setup`).
   - `.github/workflows/commit-policy.yml` runs the same script over every pushed and pull-request commit range.
   - `.claude/settings.json` disables the tool's commit/PR attribution.
   - Some cloud agent integrations append an attribution footer to pull request descriptions server-side, after the author's text, which local settings cannot prevent. The CI workflow removes that trailing footer (`scripts/scrub_pr_footer.py`) with the workflow token before checking the description. Attribution anywhere else in the description still fails the check.
5. Prefer squash merges so `main` receives one reviewed Conventional Commit per PR.

## Consequences

- Words such as the names of agent vendors cannot appear in commit messages, even in unrelated prose. Rephrase ("update agent instruction imports") instead of weakening the check.
- An agent that runs with its own Git identity must be reconfigured to the owner's identity before committing.
- If the checker blocks a legitimate message, adjust the pattern in `scripts/check-attribution.sh` with a test case rather than bypassing the hook with `--no-verify`.
