# SPEC review — November 4, 2026

A review of SPEC.md v1.0, with the research behind it in [docs/research/references.md](research/references.md). Most recommendations are already applied in SPEC.md v1.1 (see its §28 change log). The open owner decisions are listed first.

## 1. Verdict

v1.0 is an unusually rigorous engineering spec. Its data semantics (nulls, precision, grain, completeness), security boundaries, honest-gate rules, and phase order are better than most shipped libraries. It is a strong foundation for a single agent to build from.

It was weaker on the two things the project needs in order to spread:

1. **Why someone would star and install it.** The category is crowded. The spec did not say what makes Chartpatch different, it had no visual design requirements, and its first public release waited on live ThoughtSpot gates most users will never touch.
2. **How agents find and use it.** Consumer-side agent support (MCP discovery, skills, llms.txt, schemas) was thin. The repository's own instruction layer was a stub.

Research also turned up concrete corrections: ThoughtSpot API details, licensing, and trademark exposure.

## 2. Decisions the owner should make first

| # | Decision | Recommendation | Status in v1.1 |
| --- | --- | --- | --- |
| D1 | Default chart engine | **Recharts v3 through shadcn `chart` primitives; ECharts as an optional v0.2 engine; ChartSpec stays renderer-agnostic.** This matches EvilCharts' default engine, the shadcn ecosystem, copy-and-own editability, keyboard accessibility, and the measured bundle size (119 KB vs 184 KB gzip for bar+line). | Applied; [decision 0002](decisions/0002-renderer-strategy.md) marked *Proposed*. To reject it, restore v1.0 §5.3/§10 from Git. |
| D2 | Launch before live ThoughtSpot gates? | **Yes.** Launch the fixture-only engineering preview publicly as `0.1.0-preview.N` with honest labels. | Applied (§3.1). |
| D3 | Package and example names containing "thoughtspot" | Ask ThoughtSpot or rename before publishing. The trademark guidelines bar marks in product names and handles. Never use "TS" as an abbreviation. | Recorded as a publication gate (§6.1). |
| D4 | ThoughtSpot Development Tools EULA | Get written clarification that an independent MIT REST client is acceptable. Never depend on or generate code from EULA-licensed SDKs or specs. | Applied as a rule and a release gate (§13.1). Owner action needed. |
| D5 | Owner-private strategy in a public spec | v1.0 §1.1 and §22.3 mixed owner strategy into the product spec. | Removed from v1.1. |
| D6 | Branch naming | `<type>/<task>` instead of `claude/…` and `codex/…`, so the name says what changed. | Applied, later relaxed ([decision 0008](decisions/0008-agent-attribution-allowed.md), AGENTS.md). |

## 3. What v1.0 gets right (keep these)

- Separating dataset and spec, so "make it bars" never refetches and "only West" always does (§8.1).
- Refusing to invent numbers: no implicit sums, no guessed currency, a table fallback for ambiguity (§7.1, §9).
- Distinct resource types for saved Answers, Liveboard visualizations, and generated answers. The warning against sending generated answers to the saved-Answer route is correct (§13.2).
- A server-only gateway with per-subject scoping, no shared caching of private data, and no default telemetry (§13.5, §17).
- Fixture and live modes that are always labeled, and blocked gates that are never reported as passed (§16.3, §19.6).
- Starting with the smallest vertical slice and phase exit gates (§24).

## 4. Improvements applied in v1.1

| Gap in v1.0 | Change in v1.1 | Section |
| --- | --- | --- |
| 86 KB with no reading order; agents load all of it | Task-to-section reading table; normative-word convention | Header |
| No differentiation in a crowded category (15+ indexed chart registries) | Positioning: governed data in, validated AI charts out, agent-native distribution | §1.3 |
| ECharts-only: diverges from shadcn/EvilCharts and is harder to own | Recharts default, renderer-agnostic spec, optional ECharts engine | §1.2, §5.3, §10, ADR 0002 |
| Visual direction was generic ("restrained surfaces") | A "Chartpatch look" design system: defaults, variant vocabulary, frosted tooltip, skeletons, sizes, visual review gate | §10.5 |
| ChartSpec could not express the look or ordering | `presentation.variant`, `sort`, `series` color tokens (mirrors `ChartConfig`), `setVariant` and `setSort` edits, published JSON Schemas | §8 |
| `Field.grain` collided with dataset `grain` | Renamed to `timeGrain` | §7 |
| `connectNulls: false` required as a literal | Made optional | §8 |
| Suggestions had no design lints | Draco-style lint codes; `preferredType: "auto"`; upstream chart-type hints used as tie-breakers only | §9.1 |
| Launch waited on live tenant gates | The preview is the launch candidate, with an explicit gate list | §3.1 |
| Only Spotter could produce charts in chat | Provider-neutral chart tool (JSON Schema plus AI SDK adapter); MCP Apps recorded for v0.2 | §3.2, §14.6 |
| Registry distribution was minimal | `@chartpatch` namespace, pinned GitHub registry installs, `docs` notes, shadcn MCP discovery, directory listing, v0 limits | §12.2 |
| Docs had no model-facing formats | `/llms.txt`, `/llms-full.txt`, `.md` twins, schema URLs, Copy prompt, Studio playground | §16.1 |
| No visual regression testing for a style-led library | Screenshot matrix: block × variant × theme × size | §19.2 |
| `justfile` (AGENTS.md) vs pnpm scripts (SPEC) | `just` wraps pnpm; `just check` defined | §5.3, §21.1 |
| Agent experience was one paragraph | Contributor instruction layer and consumer discovery, as separate tables | §23 |
| Launch assets lacked specifics | README order, social preview, topics, good-first-issues, directories, launch window, metrics beyond stars | §22.2–22.3 |

## 5. ThoughtSpot corrections

Checked against developers.thoughtspot.com on November 4, 2026 (current release 26.11.0.cl). No live tenant was available, so these are documentation-level checks.

- All six v1.0 routes exist. v1.1 adds release columns and `stop-response` (26.6.0.cl). The minimum tenant release for the conversation path is **26.5.0.cl**.
- **Two stream protocols.**
  - V1 is the default. Its `data:` frames hold arrays, and **it has no documented end-of-stream event**. Applied literally, v1.0's rule would have marked every answer "interrupted."
  - V2 is Beta from 26.12. It ends every turn with `done`.
  - v1.1 specifies one parser per protocol and an inferred V1 terminal rule pinned by fixtures.
- **Pagination.** `record_size` defaults to **10** and the cap is 100,000 rows. `sampling_ratio < 1` means sampled data, and `available_data_row_count` gives the total.
- **Custom Calendar** changes date values from epoch numbers to objects.
- **Auth.**
  - Tokens last 300 s by default and cannot be refreshed.
  - The trusted-auth secret is admin-equivalent.
  - Object tokens are the least-privilege option.
  - The ABAC `variable_values` call persists attributes on the user, a side effect the spec's "no user mutation" stance must disclose.
- **Rate limits.** From 26.11: about 100 requests/second per IP and 50 per Org. A single-IP gateway shares that budget across all of its users.
- `enable_save_chat: false` keeps Chartpatch conversations out of users' saved history.
- **Use raw `fetch`.** The official TypeScript SDK buffers streams and is EULA-licensed.
- **Trademark wording.** Possessive uses of the mark were removed, and an attribution line was added.

## 6. Agent-friendly repository layer

**Done in this change:**

- `AGENTS.md` rewritten. It is the canonical file:
  - commands first;
  - start-here reading order;
  - boundaries (always / ask first / never);
  - neutral branch names;
  - a "where things live" table.

  It is under the 8 KB budget.
- `CLAUDE.md` and `GEMINI.md` stay `@AGENTS.md` imports. That is the documented, Windows-safe pattern, and every other major agent reads AGENTS.md natively, so no Copilot, Cursor, or Windsurf copies are added.
- Added `docs/implementation-status.md` and `docs/decisions/` (0001, 0002), which AGENTS.md already told agents to read but which did not exist.

**Planned in the spec (Phase 1–5), not created yet because there is no code to describe:**

- nested `AGENTS.md` files per package;
- `.agents/skills/` contributor skills, with `.claude/skills` symlinked;
- the public `skills/chartpatch` consumer skill;
- `context7.json`;
- `llms.txt`.

**Optional, owner's call:**

- Permission allowlists or formatter hooks in `.claude/settings.json`, as tldraw does. These change how agents are permitted to act in this repo, so I left them out.

## 7. Launch plan

The ordered checklist is in SPEC.md §22.2–22.3. The short version:

1. **Make it playable.** The hosted fixture demo (dashboard plus scripted chat) works with no signup.
2. **Make it visible.** Prepare:
   - a 10–15 second hero loop (question → chart → "make it stacked" → copied source);
   - a light/dark thumbnail grid;
   - a dogfooded chart in the README;
   - a 1280×640 social preview;
   - topics;
   - 10+ good-first-issues.
3. **Make it installable by agents.** Get the `@chartpatch` namespace into the shadcn directory with a healthy score, and ship the skill, llms.txt, and Copy prompt.
4. **Launch in one 48-hour window:**
   - an X/Bluesky video thread;
   - Show HN with the playable demo;
   - Reddit, following each subreddit's rules;
   - community cross-posts.

   Never solicit votes.
5. **Measure.** Track installs, forks, outside PRs, and issues, not just stars. Ship small releases steadily.

## 8. Considered and not adopted (yet)

- **A custom Chartpatch MCP server for v0.1.** The shadcn MCP server already covers discovery and installation. Revisit for MCP Apps chart views (v0.2).
- **Shipping both engines per block from day one, as EvilCharts does.** It doubles maintenance and source size. Add ECharts only for families or data sizes Recharts cannot serve.
- **Adopting Vega-Lite or Flint as the spec.** Both are too open-ended for safe model output with ThoughtSpot semantics. Borrow semantic types and lints instead.
- **Tool-specific rule-file copies** (`.cursor/rules`, `copilot-instructions.md`). They are redundant now that every major tool reads AGENTS.md.
- **husky or lefthook.** CI and `just check` run the same gates without a hook.
