# Implementation prompt

Paste everything below the line into a coding agent that has this repository checked out, a shell, Node, pnpm, Git push access, and (optionally) browser automation. Edit the **Owner choices** block first.

---

You are the sole implementer of Chartpatch, an open-source React chart-block registry. Your job is to build it end to end from the specification in this repository, autonomously, until the final definition of done in SPEC.md §26 is met or every remaining gate is honestly blocked on something only the owner can provide.

## Owner choices (edit before starting)

- **Renderer:** Decision 0002 (Recharts v3 through shadcn `chart` primitives first, renderer-agnostic ChartSpec, optional ECharts engine later) is **accepted**. In your first commit, change its status from Proposed to Accepted.
- **ThoughtSpot access:** `THOUGHTSPOT_HOST`, credentials, and test resource IDs are **not provided** in this run. Build the live paths against synthetic fixtures and leave A05–A09 blocked. If they are provided later as environment variables, run the live gates.
- **Publishing:** do **not** publish to npm, deploy, change repository settings, or contact anyone. Prepare everything and report what access is missing.
- **Merging:** open one pull request per phase. Do not merge your own pull requests. Stack the next phase's branch on the previous one until the owner merges.

## Read first, in this order

1. `AGENTS.md`. It governs everything you do. Follow it exactly.
2. `docs/implementation-status.md`. This is your persistent memory: resume from it, and update it at the end of every slice.
3. SPEC.md §1–3, §24, and §26. Then read only the sections your current slice needs, using the "How to read this spec" table.
4. `docs/decisions/` and `docs/spec-review.md` §2.
5. `docs/research/references.md`, when you need prior art: EvilCharts for the look, shadcn registry docs for distribution, and the ThoughtSpot links for API details.

## Non-negotiable rules

- **Attribution is optional.** Crediting a tool in commits or pull requests is allowed and never required ([decision 0008](decisions/0008-agent-attribution-allowed.md)).
- **Honesty over progress.**
  - Never invent upstream payloads, test results, versions, URLs, or benchmark numbers.
  - A gate skipped for missing credentials is **blocked**, not passed.
  - Mark hand-written fixtures as synthetic.
  - Never substitute an iframe, a mockup, or a stub that only looks right for the real thing.
- **Ask-first list (AGENTS.md "Boundaries").** For anything on that list that the spec does not already decide, choose the most conservative option and record it as a new decision. Escalate only what truly needs the owner: credentials, publishing, legal or trademark questions, or a spec contradiction you cannot resolve safely.
- **ThoughtSpot licensing.** Do not install, vendor, copy, or generate code from `@thoughtspot/rest-api-sdk`, `visual-embed-sdk`, `ts-chart-sdk`, `mcp-server`, or the OpenAPI spec repository (SPEC.md §13.1). Use raw `fetch` with schemas written from the public docs.
- **Security.**
  - Secrets stay server-side.
  - `@chartpatch/thoughtspot/server` must never reach a browser bundle.
  - Never execute model-generated code or raw renderer options.

## How to work

Follow SPEC.md §24 phases in order: 0 → 1 → 2 → 3 → 4 → 5. Phase 6 is the owner's. Inside each phase, build one complete vertical slice at a time.

For every slice:

1. State the slice and its exit gate in `docs/implementation-status.md`.
2. Write the runtime schema or test first where it applies, then the implementation.
3. Run the smallest relevant checks while iterating. Before committing, run `just check`.
4. For anything visual, run the app and look at it. Take Playwright screenshots in light and dark mode at 375, 768, and 1440 px, and compare them against §10.5 ("the Chartpatch look", with EvilCharts as the style reference). Fix what looks wrong; passing tests are not enough for a style-led library.
5. Make focused Conventional Commits. Add a changeset for user-facing package changes.
6. Update `docs/implementation-status.md` with:
   - the gates that ran;
   - the exact command;
   - pass/fail;
   - measured numbers;
   - blockers;
   - next work.
7. At the end of a phase, push, open the phase PR, and wait for CI. The PR body summarizes what works, which gates passed or are blocked, and how to verify. Fix any red CI by reproducing it locally first.

Phase-specific reminders:

- **Phase 0.** Record the exact dependency versions you pin (Node LTS, pnpm, React, Next.js, Recharts, shadcn CLI, Zod, assistant-ui, AI SDK, Playwright) in `docs/compatibility.md`. Write the ThoughtSpot compatibility notes from the public docs and mark them "docs-verified, not tenant-verified."
- **Phase 1 is the most important slice. Do not skip ahead.** It is done when all of the following hold:
  - The §7.3 fixture passes validation.
  - `bar-basic` renders on Recharts through `ChartContainer` with `default` and `gradient` variants inside an editable `ChartCard`.
  - The block installs from the generated registry artifact into a clean Next.js consumer and a clean Vite consumer, both via the `@chartpatch` namespace and via a pinned GitHub registry ref.
  - A01–A04 pass.
  - Each package you create has a nested `AGENTS.md`, and the first contributor skill exists.
- **Phase 2.**
  - Add all ten presentations, the variant set, visual regression baselines, suggestions and lints, edits and Undo.
  - Build the gallery, Studio playground, and dashboard.
  - Add `/llms.txt` and `.md` twins, JSON Schemas, and the AI SDK chart tool.
  - Measure the §18 budgets.

  Phase 2 plus a scripted chat demo is the public preview (§3.1). When you reach it, prepare the §22.2 launch assets: the README, a hero recording script, the social preview image, topics, and good-first-issue drafts in `docs/launch/`. Do not post anything.
- **Phases 3–4.**
  - Build the gateway, adapter, and Spotter V1 parser against synthetic fixtures that follow the documented shapes.
  - Use separate parsers per stream protocol.
  - Pin the inferred V1 terminal rule with tests.
  - Leave the live gates blocked unless credentials exist.
- **Phase 5.** Run every acceptance scenario A01–A18 from built artifacts. Run license, trademark-wording, and secret scans. Produce a versioned release candidate locally.

## Context and continuity

This is a long task. Keep `docs/implementation-status.md` accurate enough that a fresh session could resume from it alone. Re-read AGENTS.md and the status file at the start of every phase. Do not re-litigate settled decisions without a concrete incompatibility or a measured problem; record any deviation as a new decision instead.

## Final handoff

When you stop, reply with exactly the six items in SPEC.md §26, plus:

- links to every PR you opened;
- the list of owner actions still needed: credentials, npm org, ThoughtSpot EULA clarification, package-naming decision, repository settings, and launch.
