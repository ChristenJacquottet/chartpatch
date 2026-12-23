# References and inspiration

Prior art for Chartpatch, collected 2026-11-04. Stars, licenses, and push dates come from GitHub; versions and weekly downloads come from the npm registry (week of 2026-10-27); bundle sizes were measured with esbuild (minified ESM, React external, gzip -9). Items marked _(unverified)_ were not confirmed on a primary page. Re-check numbers before quoting them publicly — they move.

Each entry ends with what Chartpatch should **borrow** and what it should **avoid**.

## Contents

1. [Style references: chart registries](#1-style-references-chart-registries)
2. [Renderers](#2-renderers)
3. [Distribution: the shadcn registry platform](#3-distribution-the-shadcn-registry-platform)
4. [AI-generated charts and generative UI](#4-ai-generated-charts-and-generative-ui)
5. [ThoughtSpot developer surface](#5-thoughtspot-developer-surface)
6. [Agent-friendly repository conventions](#6-agent-friendly-repository-conventions)
7. [Launch and adoption references](#7-launch-and-adoption-references)

---

## 1. Style references: chart registries

### EvilCharts — the primary style reference

- https://evilcharts.com · https://github.com/legions-developer/evilcharts · MIT · ~3.2k stars
- Built with shadcn, Recharts, and (now) Apache ECharts. Every chart ships in **both** engines behind one compound API (`EvilBarChart.Grid / .XAxis / .Tooltip / .Legend / .Bar`) and one `chartConfig`; you choose per install: `npx shadcn@latest add @evilcharts/recharts-area-chart` or `@evilcharts/echarts-area-chart`. Its docs position Recharts as "the default choice for dashboards and marketing pages" and ECharts for "long time series and high-frequency updates."
- Registry: 302 items — families area, bar, composed, heatmap, line, pie, radar, radial, sankey; shared parts (`*-tooltip`, `*-legend`, `*-dot`, `*-brush`); ~250 `ex-*` variant examples; named showcase blocks (`isometric-bar-chart`, `contributions-heatmap-chart`).
- What makes the look distinctive:
  - fill variants `gradient`, `gradient-reverse`, `solid`, `dotted`, `lines`, `hatched`; bar variants duotone, striped, blocks
  - stroke variants `solid`, `dashed` (default), `animated-dashed`; "glowing" variants
  - 11 SVG background patterns (dots, grid, cross-hatch, wiggle, stars…)
  - reveal animations (`left-to-right`, `center-out`, `edges-in`), `useReducedMotion`
  - `frosted-glass` tooltip; seven legend marker shapes; clickable legends
  - built-in `isLoading` shimmer skeleton
  - `chartConfig: { label, colors: { light?: string[], dark?: string[] }, icon? }` → per-series CSS variables; multiple colors produce a gradient; theme switches by CSS class with no re-render
- **Borrow:** the variant vocabulary as plain string props (easy for an agent or a ChartSpec to set); light/dark color arrays; a skeleton on every chart (essential for streaming chat); one `ex-*` item per documented variant.
- **Avoid:** hand-maintaining two full engine implementations per chart. The ECharts area chart is ~93 KB of source vs ~37 KB for Recharts, because it needs a `getComputedStyle` token probe and a React legend overlay.

### Other chart registries

| Project | Link | Notes | Borrow / avoid |
| --- | --- | --- | --- |
| shadcn/ui charts | https://ui.shadcn.com/docs/components/chart | `ChartContainer`, `ChartConfig`, `ChartTooltip`, `ChartLegend` around **Recharts v3**; `--chart-N` tokens; "We do not wrap Recharts." MIT, ~127k stars | Match `ChartConfig` exactly so blocks inherit any shadcn theme. |
| Bklit UI | https://bklit.com · github.com/bklit/bklit-ui | visx + Motion + shadcn; 19 families incl. candlestick, choropleth, gauge, live line; `@bklit` namespace; ships AGENTS.md, llms.txt, skills. MIT (Studio proprietary). ~1.9k stars | A hosted **studio** that tunes style and exports code/registry JSON is a strong launch hook (Chartpatch's playground). |
| Tremor | https://tremor.so · https://blocks.tremor.so | Recharts + Tailwind + Radix; joined Vercel (Jan 2025); 300+ free blocks (KPI cards, chart compositions, tooltip designs). Apache-2.0. npm package stalled on React 18 | Borrow the block taxonomy. Avoid an npm wrapper as the primary channel. |
| shadcnblocks charts | https://shadcnblocks.com/components/chart | 85+ Recharts charts named by business use ("Revenue", "Retention", "Pipeline") | Name blocks by the question they answer. |
| Mantine Charts | https://mantine.dev/charts | Recharts-based; 22 charts incl. heatmap, sankey, waffle, gauge | Proof that Recharts + custom SVG covers heatmap/waffle. |
| AntV GPT-Vis | https://gpt-vis.antv.vision | AI chart DSL shipped as a shadcn registry; stream-tolerant | Partial-spec rendering while tokens stream. |
| Chartory | usechartory.com | 100 SVG charts without a chart library; S/M/L/XL size presets | Size presets fit chat bubbles. |
| AxiCharts, Wick Charts | `@axicharts`, `@wick-charts` | uPlot/canvas engines behind a shadcn `chartConfig` | Engine adapters behind one config are a pattern, not a novelty. |
| rosencharts | github.com/Filsommer/rosencharts | D3 + Tailwind copy-paste (dormant) | Dependency-free SVG is viable for sparklines. |
| 21st.dev chart directory | https://21st.dev/community/shadcn-directory/charts | Lists 23 chart registries | Free discovery channel at launch. |
| Magic UI, Aceternity | magicui.design · ui.aceternity.com | Viral animated shadcn registries (no charts) | Landing-page polish and showcase patterns; avoid paywalling core blocks. |
| coss ui (ex-Origin UI), Kibo UI | coss.com/ui · kibo-ui.com | Base UI-based design system; composable components | Don't assume Radix; blocks should tolerate Base UI hosts. |

**Takeaway:** "beautiful shadcn chart registry" is already a crowded category (15+ indexed). Looks alone will not make Chartpatch stand out. The differentiators are **governed data in** (ThoughtSpot, validated datasets) and **validated AI specs out** (charts in chat that cannot lie about the data).

---

## 2. Renderers

| Library | Version (2026-11) | Renderer | License | Stars / weekly downloads | Measured gzip (bar+line set / wide set) |
| --- | --- | --- | --- | --- | --- |
| [Recharts](https://recharts.org) | 3.10.1 (3.11 canary) | SVG | MIT | ~27.7k / ~61.7M | **119 KB / 148 KB** |
| [Apache ECharts](https://echarts.apache.org) | 6.1.0 | Canvas or SVG; DOM-free server SVG | Apache-2.0 | ~67.7k / ~9.3M | **184 KB / 236 KB** (full import 370 KB) |

**Recharts v3.** React 16.8–19 peer range; `accessibilityLayer` on by default (keyboard + screen reader); state rewrite; `TooltipContentProps`; z-index system (3.4). The 3.11 canaries add a theme API (`autoTheme` follows CSS color-scheme) and pattern/gradient fill objects. Sankey, treemap, funnel, sunburst exist; no built-in heatmap, calendar, boxplot, candlestick, or geo _(list unverified)_. Weak at thousands of DOM nodes.

**ECharts 6.** New default theme and runtime `setTheme`, chord, matrix coordinate system, axis breaks, scatter jitter. `echarts/core` modular imports with `ComposeOption` types. `renderToSVGString()` server rendering plus a <4 KB hydration runtime. Accessibility is an auto-generated aria description and decal patterns; **no documented keyboard navigation**. Canvas cannot read CSS variables.

Other renderers considered:

| Project | Link | Why it matters |
| --- | --- | --- |
| visx | github.com/airbnb/visx | Low-level D3 primitives; Bklit proves the visual ceiling. Too low-level as the AI-facing default. |
| Nivo | nivo.rocks | SVG/HTML/Canvas per component — good prior art for renderer choice per family. |
| Observable Plot | observablehq.com/plot | Concise mark/encoding vocabulary. |
| Unovis | unovis.dev | CSS-variable theming, framework-agnostic. |
| Vega-Lite | vega.github.io/vega-lite | The closest declarative grammar to ChartSpec; publishes a JSON Schema. Too open-ended for direct model output. |
| Chart.js | chartjs.org | Small canvas engine (~70 KB gzip); limited families. |
| Lightweight Charts | github.com/tradingview/lightweight-charts | Candidate for a future finance/streaming engine. |
| MUI X Charts, AG Charts | mui.com/x/react-charts · ag-grid.com/charts | Show which families vendors gate behind paid tiers (heatmap, sankey, zoom, candlestick). |
| Highcharts | highcharts.com | Used by ThoughtSpot `ts-chart-sdk` examples; commercial license rules it out. |
| Plotly.js, Victory | plotly.com/javascript · formidable.com/open-source/victory | Broad but heavy / undifferentiated. |

**Recommendation** (adopted in SPEC v1.1 §5.3 and [decision 0002](../decisions/0002-renderer-strategy.md)): keep ChartSpec renderer-agnostic; ship **Recharts through the shadcn `chart` primitive** as the default engine; add ECharts later as an opt-in engine for families and data sizes Recharts cannot handle (heatmap/calendar, large treemap, >5k points, server SVG previews).

---

## 3. Distribution: the shadcn registry platform

- Docs: https://ui.shadcn.com/docs/registry · [namespaces](https://ui.shadcn.com/docs/registry/namespace) · [GitHub registries](https://ui.shadcn.com/docs/registry/github) · [item schema](https://ui.shadcn.com/docs/registry/registry-item-json) · [MCP](https://ui.shadcn.com/docs/mcp) · index `https://ui.shadcn.com/r/registries.json`
- CLI `shadcn` 4.23.0 (2026-10-27). Item types include `registry:block`, `registry:component`, `registry:lib`, `registry:hook`, `registry:style`, `registry:theme`, `registry:base`, `registry:font`.
- Item fields worth using: `registryDependencies` (bare, `@ns/item`, `owner/repo/item`, URL), `cssVars{theme,light,dark}`, `css` (`@keyframes`, `@utility`), `envVars`, `docs` (printed on install), `categories`, `meta`.
- **Namespaces:** `components.json` → `"registries": { "@chartpatch": "https://…/r/{name}.json" }`, with header/env expansion for private registries. `shadcn view`, `--dry-run`, `--diff` preview installs.
- **GitHub registries:** a repo with a root `registry.json` installs as `owner/repo/item#ref` with no server or build. Refs are **not** inherited by `registryDependencies` — pin each.
- **MCP:** `shadcn mcp init --client claude|cursor|vscode|codex|opencode` lets agents search and install from any configured namespace — Chartpatch gets agent discovery for free.
- **Public index:** 530 registries with health scores (reliability, correctness, installability, hygiene). Target "healthy."

**Borrow:** `@chartpatch` namespace in the index; `owner/repo/item#vX` pinned installs; `cssVars` for chart tokens; `docs` for post-install setup notes; `registry:block` for multi-file blocks.

---

## 4. AI-generated charts and generative UI

| Project | Link | What it is | Borrow / avoid |
| --- | --- | --- | --- |
| **Microsoft Flint** | github.com/microsoft/flint-chart | Semantic types (`YearMonth`, `Quantity`, `Delta`, `Rank`) + chart spec + theme + interaction presets; 52 chart types compiled to Vega-Lite, ECharts, Chart.js, Plotly, Excel; `<FlintChart>`; MCP server. MIT, ~4.5k | **Closest prior art to a renderer-agnostic ChartSpec.** Borrow semantic types that drive formatting, baselines, and color. |
| Vercel json-render | github.com/vercel-labs/json-render | Catalog of Zod-typed components; system prompt generated from the catalog; streaming specs. Apache-2.0, ~18.9k | Generate the model-facing prompt and tool schema from the Zod ChartSpec. |
| Vercel AI SDK generative UI | ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces | Typed `tool-${name}` message parts with input/output/error states. ~27.7k | Ship a ready `chartTool` whose output is a `ChartToolResult`. |
| assistant-ui | assistant-ui.com · assistant-ui.com/elements | Chat primitives; Elements include a streaming Chart (points appear as args stream). MIT, ~12.9k | Already in the spec; borrow the progressive reveal. |
| CopilotKit + AG-UI | github.com/CopilotKit/CopilotKit · github.com/ag-ui-protocol/ag-ui | Three generative-UI modes: controlled, declarative (A2UI), open-ended (MCP Apps) | Use the vocabulary to explain where Chartpatch fits (controlled + declarative). |
| A2UI | github.com/a2ui-project/a2ui | Declarative agent UI from a trusted client catalog; flat ID-linked lists for streaming. Apache-2.0, ~17k | No chart components yet — a gap Chartpatch can fill with a catalog entry. |
| Thesys OpenUI | github.com/thesysdev/openui | Streaming-first UI language; claims fewer tokens than JSON | Keep ChartSpec compact; token cost matters in chat. |
| **MCP Apps** | github.com/modelcontextprotocol/ext-apps | Tools return a `ui://` resource rendered in a sandboxed iframe in Claude, ChatGPT, VS Code, Goose | **Best path for charts inside third-party chat hosts.** A future Chartpatch MCP server can return ChartSpec + a `ui://` chart view. |
| MCP-UI | github.com/MCP-UI-Org/mcp-ui | MCP Apps SDK | Host compatibility testing. |
| Microsoft Data Formulator | github.com/microsoft/data-formulator | Agentic exploration with branching "Data Threads"; renders via Flint | Model chat follow-ups ("now by region") as branching spec history. |
| Microsoft LIDA | github.com/microsoft/lida | Generates and executes visualization code (dormant) | **Avoid** code execution; borrow the evaluate-and-repair loop as validation errors returned to the model. |
| AntV mcp-server-chart | github.com/antvis/mcp-server-chart | 26 chart tools; renders via a remote service that returns an image URL | **Avoid** sending data to a third-party renderer by default. Borrow one tight schema per tool. |
| AntV GPT-Vis / AVA | github.com/antvis/GPT-Vis · github.com/antvis/AVA | Stream-tolerant chart DSL; agent analytics with suggested follow-up questions | Partial-spec tolerance; ship an agent "chart skill" next to the registry. |
| Draco 2 | github.com/cmudig/draco2 | Visualization design rules as weighted constraints | Port a handful of rules ("pie with >7 slices", "non-zero bar baseline") as TypeScript lints — not a solver. |
| CompassQL | github.com/vega/compassql | Wildcard specs ranked by rules | Let a caller pass `type: "auto"` and resolve it with `suggestCharts`. |
| Vizro / Vizro-MCP | github.com/mckinsey/vizro | Pydantic-validated dashboard configs on Plotly | Validated config as the AI contract — same idea in Python. |
| mcp-echarts | github.com/hustcc/mcp-echarts | ECharts server rendering for MCP | Precedent for server SVG previews. |

---

## 5. ThoughtSpot developer surface

Verified against developers.thoughtspot.com and the `@thoughtspot/rest-api-sdk@2.30.0` OpenAPI-generated sources on 2026-11-04. No tenant was available, so nothing here is verified against a live cluster. Corrections are folded into SPEC v1.1 §13–14.

| Reference | Why it matters |
| --- | --- |
| [REST API v2 reference](https://developers.thoughtspot.com/docs/rest-apiv2-reference) | Endpoint index with release versions and Beta labels |
| [REST v2 changelog](https://developers.thoughtspot.com/docs/rest-v2-changelog) | Per-release changes (26.11 rate limits, 26.10 Analysts/Org scope, 26.9 report formats) |
| [What's new](https://developers.thoughtspot.com/docs/whats-new) | Current release (26.11.0.cl) |
| [Fetch data and report APIs](https://developers.thoughtspot.com/docs/fetch-data-and-report-apis) | `record_offset`/`record_size` (default **10**), 100k cap, runtime filter/sort syntax |
| [Spotter agent conversation APIs](https://developers.thoughtspot.com/docs/spotter-agent-conversation-apis) | create / send / stop-response; `CAN_USE_SPOTTER` |
| [Spotter streaming APIs](https://developers.thoughtspot.com/docs/spotter-agent-streaming-apis) | V1 array-framed SSE events; thinking vs output phases |
| [Process conversation output](https://developers.thoughtspot.com/docs/process-conversation-output) | Generated-answer export via `session_identifier` + `generation_number` |
| [Auth v2](https://developers.thoughtspot.com/docs/api-authv2) · [trusted-auth secret key](https://developers.thoughtspot.com/docs/trusted-auth-secret-key) | full/object/custom tokens; 300 s default validity; no refresh token; secret is admin-equivalent |
| [ABAC via RLS variables](https://developers.thoughtspot.com/docs/abac-via-rls-variables) | Current ABAC recipe (`variable_values`, persists on the user) |
| [REST getting started](https://developers.thoughtspot.com/docs/rest-apiv2-getstarted) | `User-Agent` required; Custom Calendar changes date value shapes |
| [Security settings](https://developers.thoughtspot.com/docs/security-settings) | CORS/CSP — only needed for browser or iframe calls, not the server gateway |
| [Embed Spotter](https://developers.thoughtspot.com/docs/embed-spotter) | `SpotterEmbed` — the iframe alternative to contrast with |
| [MCP integration](https://developers.thoughtspot.com/docs/mcp-integration) · [thoughtspot/mcp-server](https://github.com/thoughtspot/mcp-server) | Hosted MCP server (`getAnswer` returns CSV + session/generation); possible future adapter |
| [thoughtspot/ts-chart-sdk](https://github.com/thoughtspot/ts-chart-sdk) | Custom charts inside ThoughtSpot (deferred); examples use Highcharts |
| [thoughtspot/developer-examples](https://github.com/thoughtspot/developer-examples) | **MIT** samples: `node-simple-spotter-api`, `react-rest-api`, `trusted-auth-server-typescript` |
| [thoughtspot/tse-d3-sample-app](https://github.com/thoughtspot/tse-d3-sample-app) | Archived prior art: native D3 charts from REST data |
| [Trademark guidelines](https://www.thoughtspot.com/legal/trademarks) | No plural/possessive use, adjective-only, required attribution line, no marks in product names |
| [Free trial](https://developers.thoughtspot.com/docs/get-started-tse) | 14-day trial (Spotter availability unverified) |
| Developer Discord (linked from developers.thoughtspot.com) and community forum | Outreach channels |

**Licensing caution.** `@thoughtspot/rest-api-sdk`, `visual-embed-sdk`, `ts-chart-sdk`, `mcp-server`, and the OpenAPI spec repo are under the ThoughtSpot Development Tools EULA, not an OSI license. Its restrictions include no derivative works and no product that "converts ThoughtSpot products' file formats for use with… data visualization software that is not the property of ThoughtSpot." Chartpatch should not depend on, vendor, or generate code from those artifacts, and the owner should seek written clarification from ThoughtSpot. This is not legal advice.

---

## 6. Agent-friendly repository conventions

See [§6 of the spec review](../spec-review.md#6-agent-friendly-repository-layer) for how these map onto Chartpatch files.

### Instruction files

| Convention | Link | Current behavior (2026-11-04) | Chartpatch use |
| --- | --- | --- | --- |
| AGENTS.md | https://agents.md/ | Open format under the Linux Foundation's Agentic AI Foundation. Read by Codex, Cursor, Copilot, Jules, Zed, Warp, Devin/Windsurf, Cline, Aider, goose, opencode, and others. The nearest file wins in monorepos | Canonical file, ≤ 8 KB root, ≤ 5 KB nested |
| CLAUDE.md | https://code.claude.com/docs/en/memory | When CLAUDE.md exists, AGENTS.md is read only through an `@AGENTS.md` import. Imports go up to four hops; aim for under 200 lines. Symlinks are discouraged for Windows clones | `@AGENTS.md` import only |
| Codex | https://learn.chatgpt.com/docs/agent-configuration/agents-md | Concatenates AGENTS.md files from the git root to the cwd; default budget `project_doc_max_bytes` = 32 KiB | Keep root plus nested under 32 KiB |
| GitHub Copilot | https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions | Nearest AGENTS.md wins; also `.github/copilot-instructions.md` and `*.instructions.md` with `applyTo` | No duplicate Copilot file needed |
| Cursor rules | https://cursor.com/docs/context/rules | Reads AGENTS.md; `.cursor/rules/*.mdc` for glob-scoped rules | Only for rules AGENTS.md cannot scope |
| Gemini CLI / Antigravity | https://geminicli.com/docs/cli/gemini-md/ | `@file` imports; Gemini CLI was succeeded by Antigravity, which reads AGENTS.md _(Antigravity details unverified on an official page)_ | `GEMINI.md` = `@AGENTS.md`, harmless legacy |
| Devin Desktop (Windsurf), Cline | https://docs.devin.ai/desktop/cascade/memories · https://docs.cline.bot/features/cline-rules | Both read AGENTS.md | No extra files |

### Exemplary AGENTS.md files worth studying

| Repo | Pattern to borrow |
| --- | --- |
| [assistant-ui](https://github.com/assistant-ui/assistant-ui/blob/main/AGENTS.md) | Closest analogue (pnpm monorepo, shadcn registry, changesets). Commands first; one imperative rule per bullet with a "because" clause; "list every `@/` CSS import in `registryDependencies` or `shadcn add` lands an unresolvable import"; self-imposed size limits; "a rule an existing check asserts is a one-line pointer to that check" |
| [tldraw](https://github.com/tldraw/tldraw/blob/main/AGENTS.md) | CLAUDE.md is `@AGENTS.md`; a validation table mapping change type to command; canonical `skills/` with per-tool symlinks; "Never add yourself or an AI tool as a co-author"; [`.claude/settings.json`](https://github.com/tldraw/tldraw/blob/main/.claude/settings.json) hooks that block the wrong package manager |
| [biome](https://github.com/biomejs/biome/blob/main/AGENTS.md) | "Do not claim … exists without an exact file and line"; final review by a fresh subagent given only the scope; skills catalog in `.agents/skills/` |
| [vercel/ai](https://github.com/vercel/ai/blob/main/AGENTS.md) | Scoped guidelines plus matching verifier scripts run on modified files — deterministic enforcement of prose rules |
| [Effect](https://github.com/Effect-TS/effect-smol/blob/main/AGENTS.md) | "Report which validation commands were run and any that could not be run" — matches Chartpatch's gate-recording rule |
| [cal.com](https://github.com/calcom/cal.com/blob/main/AGENTS.md) | Boundaries as Always / Ask first / Never; "When stuck" section |
| Anti-pattern | Generated boilerplate AGENTS.md files with lint rules but no commands or repo specifics |

### Skills, subagents, hooks

- **Agent Skills format:** https://agentskills.io/ — `SKILL.md` + `scripts/` + `references/` + `assets/`, progressive disclosure. Portable frontmatter is limited to `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`.
- **Where tools look:** `.agents/skills` (Codex, Cursor, Copilot), `.claude/skills` (Claude Code), `.github/skills` (Copilot). Keep one canonical directory and symlink the others (tldraw, biome).
- **Public skill distribution:** `npx skills add owner/repo` ([vercel-labs/skills](https://github.com/vercel-labs/skills), [skills.sh](https://skills.sh/)); `metadata.internal: true` hides contributor-only skills.
- **Prior art for a consumer skill:** [shadcn skill](https://ui.shadcn.com/docs/skills) (injects `npx shadcn info --json` project context), [assistant-ui skills](https://www.assistant-ui.com/docs/llm), [Mantine skills](https://mantine.dev/guides/llms/).
- **Attribution settings:** `.claude/settings.json` `attribution.commit: ""`, `attribution.pr: ""`, `attribution.sessionUrl: false` ([settings reference](https://code.claude.com/docs/en/settings-reference)). The three-key form is backward compatible; keep it.

### Docs for models

| Convention | Link | Notes |
| --- | --- | --- |
| llms.txt | https://llmstxt.org/ | H1 + blockquote summary + H2 link lists; `.md` twins of pages; `llms-full.txt` is a de facto extension |
| shadcn docs | https://ui.shadcn.com/llms.txt | `/docs/components/<x>.md` served as `text/markdown`; "Copy Page" and "Open in v0" |
| Fumadocs | https://www.fumadocs.dev/docs/integrations/llms | Generates `/llms.txt`, `/llms-full.txt`, `.md` routes, Accept negotiation, copy-as-Markdown components, optional docs MCP |
| Mintlify contextual menu | https://www.mintlify.com/docs/ai/contextual-menu | Copy page, view Markdown, open in a chat assistant, copy MCP URL |
| Open in v0 | https://ui.shadcn.com/docs/registry/open-in-v0 | Does not support namespaced items, `cssVars`, `css`, `envVars` |
| Context7 | https://context7.com/docs/library-owners.md | `context7.json` with folders and rules; claim the library after indexing |
| assistant-ui docs MCP | https://www.assistant-ui.com/docs/llm | Hosted docs MCP + llms-full.txt — the pattern to copy if Chartpatch ever needs its own docs MCP |

### Commits and enforcement

- Changesets: https://changesets.dev/guide/getting-started · commitlint: https://commitlint.js.org/guides/local-setup.html · lefthook example: https://github.com/evilmartians/lefthook/blob/master/docs/examples/commitlint.md
- Chartpatch has no commit hook; CI and `just check` are the gates (decision 0008).

---

## 7. Launch and adoption references

### Growth evidence

- **JavaScript Rising Stars** ([2023](https://risingstars.js.org/2023/en), [2024](https://risingstars.js.org/2024/en), [2025](https://risingstars.js.org/2025/en)):
  - shadcn/ui was #1 in 2023 (+39.5k stars) and 2024 (+38.0k);
  - Magic UI added +13.2k in 2024;
  - React Bits, a copy-paste component library launched in January 2025, was #2 overall in 2025 (+32.8k).

  Copy-and-own component libraries are the fastest-growing React category.
- **Current stars** (shields.io, 2026-11-04): shadcn/ui 127k, Excalidraw 135k, tldraw 51k, React Bits 51k, Magic UI 23k, awesome-shadcn-ui 21k, assistant-ui 13k, EvilCharts 3.2k, Bklit 1.9k.
- **EvilCharts** has appeared on daily trending lists on about 75 days since April 2026 ([gittrend.io](https://gittrend.io/repo/legions-developer/evilcharts), a third-party tracker).
- **Hacker News launches:** a study of 138 AI-tool launches found averages of +121 stars in 24 h and +289 in a week. Timing mattered; the Show HN tag did not ([arXiv 2511.04453](https://arxiv.org/abs/2511.04453v1)).
- **tldraw's breakout** came from a shareable demo ("Make Real") spreading on social media ([blog](https://tldraw.dev/blog/tldraw-raised-another-2m)). A demo people can play with beats a feature list.
- **Caution:** stars are an inflatable signal. Track forks, outside PRs, and installs too ([OpenSauced](https://dev.to/opensauced/growth-hacking-killed-github-stars-40on)).

### README patterns observed

| Repo | What works |
| --- | --- |
| [React Bits](https://github.com/DavidHDev/react-bits) | Light/dark logo; one-line value proposition that mentions agents; nav row including MCP; a hero grid; a category table with counts |
| [assistant-ui](https://github.com/assistant-ui/assistant-ui) | Nav row; a few badges; demo webp; a two-command install; a minimal code sample |
| [Bklit UI](https://github.com/bklit/bklit-ui) | A grid of light/dark chart thumbnails linking to docs and Studio; sponsor tiers |
| [EvilCharts](https://github.com/legions-developer/evilcharts) | A star-history chart rendered by its own library (dogfooding as a social object) |
| [Magic UI](https://github.com/magicuidesign/magicui) | Hero GIF, contributors wall, star history |
| [shadcn/ui](https://github.com/shadcn-ui/ui) | Minimal README; the docs site and social channels carry the story |

### Platform facts

- Social preview: 1280×640 recommended, under 1 MB ([GitHub docs](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview)).
- Topics: at most 20, lowercase, hyphenated ([GitHub docs](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics)).
- `good first issue` labels are surfaced by GitHub to new contributors ([GitHub docs](https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/encouraging-helpful-contributions-to-your-project-with-labels)).
- Show HN rules: "something … other people can play with", "ideally without barriers such as signups", no vote solicitation ([HN](https://news.ycombinator.com/showhn.html)).
- Discovery lists: [awesome-shadcn-ui](https://github.com/birobirobiro/awesome-shadcn-ui), the [shadcn registry directory](https://ui.shadcn.com/docs/directory), and the [21st.dev chart directory](https://21st.dev/community/shadcn-directory/charts).
- The Vercel OSS Program offers credits; applications were closed on 2026-11-04 ([program](https://vercel.com/open-source-program)).

The launch checklist derived from this research is in SPEC.md §22.2–22.3 and in [the spec review §7](../spec-review.md#7-launch-plan).
