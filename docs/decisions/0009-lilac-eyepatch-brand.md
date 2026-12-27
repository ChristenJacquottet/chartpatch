# 0009 — The site wears the Lilac eyepatch brand

- **Status:** Accepted
- **Date:** 2026-12-24
- **Decided by:** Repository owner
- **Changes:** SPEC §16.2, which asked for “a neutral UI palette with one Chartpatch accent”.

## Decision

1. The site uses the eyepatch brand in the Lilac palette, with the face logo, icons that follow one rule, a mascot with six moods, and the terminal face. [docs/brand.md](../brand.md) is the record.
2. The brand covers the whole site in light and dark mode: home, Docs, Gallery, Blocks, Studio, Chat, Dashboard, and Agents. They stay in one app. The home page opens them through an Explore menu, and every page past it shows them as the main navigation.
3. The shipped blocks and `chartpatch-theme` do not change color. Brand tokens live in `apps/web/app/brand.css`, apart from the neutral tokens in `globals.css` that the theme item is built from. `/preview/*` stays neutral. The Lilac tokens also ship as a theme of their own, `chartpatch-lilac`, which nothing depends on (owner request, 2026-12-25).
4. Everything the home page shows is real: charts are registry blocks on fixture data, line-up errors come from `validateChart`, and chat edits run through `useChartEditor`.

## Consequences

- The rest of SPEC §16.2 still applies: charts are the main content, no unsupported claims, and the landing page uses Chartpatch’s own blocks.
- `apps/web` self-hosts three more fonts under the SIL Open Font License 1.1 (see `NOTICE`).
- Install messages printed by the shadcn CLI changed wording. One item was added, `chartpatch-lilac`. No existing item gained or lost files, dependencies, or exports.
- `brainstorm/` keeps the explorations that led here. Nothing imports it.
