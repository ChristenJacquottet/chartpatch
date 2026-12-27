# Chartpatch — Product and Implementation Specification

**Project:** `chartpatch`  
**Document version:** 1.1  
**Prepared:** November 3, 2026 · **Revised:** November 4, 2026 (see [change log](#28-change-log))  
**Status:** Implementation specification; no implementation or live integration is implied  
**Primary deliverable:** An open-source React visualization toolkit and component registry with first-class ThoughtSpot® integration

## How to read this spec

This document is long by design. Agents and contributors should read only the sections their task needs, plus §1–3 once.

| Task | Read |
| --- | --- |
| Orientation, first session | §1–3, §24, [docs/implementation-status.md](docs/implementation-status.md) |
| Data contracts, validation, normalization | §7, §8, §9, §19.1 |
| Rendering, chart blocks, visual design | §8, §10, §11, §16.2, [decision 0002](docs/decisions/0002-renderer-strategy.md) |
| Registry and distribution | §6, §12, §19.5 |
| ThoughtSpot adapter and gateway | §13, §15, §17, §19.3 |
| Conversations and AI chat | §14, §19.4 |
| Agent experience (AGENTS.md, llms.txt, skills) | §23 |
| Docs site and launch | §16, §22 |
| Release | §18, §20, §21 |

Words such as **must**, **never**, and **do not** are requirements. Explanatory prose and examples are guidance. Research behind this revision is in [docs/research/references.md](docs/research/references.md); the review that produced it is in [docs/spec-review.md](docs/spec-review.md).

## 1. Product definition

Chartpatch turns analytical data into customizable React charts, dashboard blocks, and conversational analytics interfaces. Developers can install usable blocks, own their presentation code, and connect ThoughtSpot data without rendering the chart inside a ThoughtSpot iframe.

The first integration is ThoughtSpot. The product's distinguishing work is the bridge between ThoughtSpot responses and a polished, editable application interface: authentication examples, normalization, semantic field mapping, chart selection, loading and error states, interactions, and chart rendering inside chat.

Chartpatch is not merely a large chart example gallery. A developer should be able to connect an authorized data source, render an appropriate chart, restyle its surrounding interface, and reuse the same result in a dashboard or assistant conversation.

**Repository name:** `chartpatch`  
**Display name:** Chartpatch  
**Proposed npm scope:** `@chartpatch`  
**Proposed repository description:** Beautiful, open-source React chart blocks for dashboards and AI conversations. Built on shadcn/ui and Recharts, with typed data contracts and a ThoughtSpot-compatible data adapter.

The name is a settled product decision for this specification. GitHub organization, npm scope, domains, and trademark availability have not been established. On November 4, 2026 the unscoped npm name `chartpatch` and the `@chartpatch/*` package names returned 404 (unpublished); that is not a reservation. Use workspace package names immediately; claim the npm organization and verify public namespace ownership before publishing. No specific domain is assumed.

### 1.1 Strategic intent

- Make Chartpatch useful enough that developers actually adopt it, first in ThoughtSpot-backed applications and then in any React app that renders analytical results or AI answers.
- Build visible open-source credibility through excellent documentation, examples, reliability, and community support.
- Make technical collaboration with the ThoughtSpot developer ecosystem easy, through accurate compatibility claims and a clean integration example.
- Keep the useful core free and open source. Do not add a paywall, license server, paid tier, or billing system to the initial product.

Public positioning focuses on developer value. Personal financial or career objectives are owner-private and belong outside this public repository.

### 1.2 Product decisions and decision authority

| Decision | Implementation consequence |
| --- | --- |
| Open source and adoption first | Publicly reusable source, permissive licensing target, strong examples |
| ThoughtSpot is the flagship integration | Ship one excellent adapter before adding other BI providers |
| shadcn-style ready-made blocks | A source registry is a first-class distribution mechanism |
| Full React presentation control | No iframe for Chartpatch chart rendering; editable composition |
| Charts inside conversations | Reuse chart results in assistant-ui message/tool components and provider-neutral chat tools |
| shadcn/ui charts on Recharts | Recharts v3 through the shadcn `chart` primitive is the default engine; ECharts is an optional later engine ([decision 0002](docs/decisions/0002-renderer-strategy.md)) |
| Distinctive visual style | A closed vocabulary of visual variants, informed by EvilCharts, that looks good in screenshots by default (§10.5) |
| Automatic mapping | Metadata-aware suggestions with explicit overrides and safe fallbacks |
| Agent-friendly development | Versioned schemas, AGENTS.md, llms.txt, skills, and registry discoverability (§23) |
| Independent identity | Chartpatch branding; accurately describe ThoughtSpot compatibility within the trademark guidelines (§22.1) |

The package boundaries, exact chart inventory, schemas, infrastructure, budgets, tests, and milestones below are engineering decisions that make the product executable.

### 1.3 Positioning and differentiation

The "beautiful shadcn chart registry" category is crowded: the shadcn registry index listed more than 15 chart registries on November 4, 2026, including EvilCharts, Bklit, Chartory, and AntV GPT-Vis. Visual polish is necessary but not sufficient. Chartpatch is distinct because it combines three things no listed registry combines:

1. **Governed data in.** Typed, validated datasets that preserve units, grain, completeness, and provenance, with a server-side ThoughtSpot adapter that keeps each user's permissions.
2. **Validated AI charts out.** A compact, schema-checked ChartSpec that an assistant can propose and a user can edit, and that cannot invent numbers. It renders inline in chat.
3. **Agent-native distribution.** Every block installs with one shadcn command, is discoverable through the shadcn MCP server, and is documented for coding agents through AGENTS.md, llms.txt, and an installable skill.

The README, launch demo, and landing page lead with that combination: question → governed answer → native chart in chat → "make it stacked" → copied source in the editor.

Use this precedence: subsequent owner instructions, this specification, recorded architecture decisions, then implementation convenience. If an upstream API makes a requirement impossible, document the specific incompatibility and implement the safe supported subset; do not silently invent an API or change the product promise.

## 2. Users, jobs, and success criteria

### 2.1 Primary users

1. **Application developer:** Builds a customer portal or internal product with ThoughtSpot as the analytical backend and wants presentation control.
2. **Solutions engineer or technical architect:** Needs a convincing, reusable example that can be adapted quickly to a customer's design system and data.
3. **AI application developer:** Wants governed analytical results to appear as interactive charts in an existing conversation UI.
4. **Coding agent:** Needs predictable installation steps, typed data contracts, and examples that compile in a normal React application.

### 2.2 Product acceptance targets

Targets below are goals to measure, not existing results or adoption claims.

| Goal | Initial target | How to measure |
| --- | --- | --- |
| First chart from fixtures | Under 5 minutes after prerequisites are installed | Fresh-project installation walkthrough |
| First saved ThoughtSpot Answer | Under 30 minutes after valid access and IDs are supplied | Maintainer or pilot walkthrough; exclude tenant provisioning time |
| Source ownership | Installed chart card can be restyled without forking a package | Edit title, toolbar, legend placement, and layout in consumer project |
| Core integrity | Same result renders in gallery, dashboard, and chat | Integration tests using one canonical dataset/spec |
| Usability | Main flows usable at 375, 768, and 1440 CSS pixels | Browser tests and visual review |
| Adoption | First 3 independent integrations and 5 useful feedback conversations | Voluntary issue/discussion feedback |

Do not require tracking inside installed components. Downloads and stars may be reported as secondary signals; working integrations and reduced implementation time matter more.

## 3. Scope and release boundaries

### 3.1 Engineering preview

> **Changed by [decision 0006](docs/decisions/0006-v0.1-without-the-thoughtspot-adapter.md) (2026-12-02):** v0.1 ships five packages and the registry without the ThoughtSpot adapter, which becomes an experimental v0.2 package. The version is no longer tied to the live gates. Read §3.1 and §3.2 with that record.

A complete fixture-driven flow proves the architecture before credentials are available. It includes the registry, gallery, dashboard, and a clearly labeled scripted chat demo. This may ship as an engineering preview. It must not be described as a verified live ThoughtSpot release.

The engineering preview is the **public launch candidate**. Adoption does not have to wait for live tenant gates, because most of the audience will first try Chartpatch without ThoughtSpot access. The preview is launch-ready when:

- A01–A04, A10, A12, and A14–A17 pass;
- the hosted demo works with no signup or credentials;
- the README carries the launch assets in §22.2; and
- every ThoughtSpot statement says "fixture-only, live validation pending" until A05–A09 pass.

Version it `0.1.0-preview.N`, never `0.1.0`.

### 3.2 v0.1 public MVP

Required:

- Typed dataset and chart contracts with runtime validation.
- React rendering on Recharts through shadcn chart primitives, theme integration, visual variants, accessible data alternatives, and deterministic chart suggestions.
- Ten chart/data presentations and three reusable product blocks defined in Section 11.
- A working shadcn-compatible registry with fresh-project installation tests.
- ThoughtSpot saved Answer and individual Liveboard visualization data retrieval.
- A server-side ThoughtSpot integration example with user-scoped authorization.
- Spotter conversation adapter, streamed status/text, generated-answer retrieval, and inline charts on at least one explicitly documented supported tenant configuration.
- assistant-ui reference conversation; no separate LLM API key needed for the ThoughtSpot path.
- A provider-neutral chart tool definition (§14.6): the ChartToolResult JSON Schema plus a thin Vercel AI SDK `tool()` adapter. Any model-driven chat can then render validated Chartpatch charts over application-supplied data.
- Fixture mode that works without ThoughtSpot or an external model.
- A docs/gallery site, a reference dashboard, an agent guide, a tested release process, and a compatibility matrix.

The public MVP is complete only after the live acceptance gates pass. If credentials are unavailable, finish the independent work and record the blocked gates honestly.

### 3.3 v0.2 and v1 candidates

- More chart families: waterfall, heatmap, funnel, treemap, box plot, and Sankey, each with its own data semantics and tests.
- Richer server-side filtering, drill actions, and cross-filter coordination.
- Additional chart layouts and industry examples driven by adoption.
- An optional ECharts engine package for dense data, families Recharts lacks, and server-side SVG previews ([decision 0002](docs/decisions/0002-renderer-strategy.md)).
- Additional model-provider bridges beyond the v0.1 AI SDK adapter, producing the same validated ChartSpec.
- An MCP Apps server that returns a ChartToolResult plus a sandboxed `ui://` chart view, so charts render inside third-party chat hosts (§14.6).
- A Spotter V2 (`spotter_experience_version: "V2"`) stream parser once the protocol leaves Beta and a tenant is available (§14.4).
- Framework recipes beyond the initial React + Next.js/Vite coverage.
- A small Chartpatch CLI only if the existing shadcn CLI leaves a demonstrated gap.
- A Chartpatch-specific MCP server only if the shadcn MCP server, llms.txt, and the agent skill are insufficient.
- A separate feasibility study for rendering Chartpatch components inside ThoughtSpot custom visualization surfaces.

### 3.4 Explicit non-goals for v0.1

- A replacement for the ThoughtSpot semantic layer, query engine, Spotter AI analyst, or native ThoughtSpot dashboard authoring.
- A universal multi-provider BI abstraction, SQL builder, ETL system, or warehouse connector suite.
- Replicating every ThoughtSpot chart behavior, drill path, export, or Liveboard layout.
- Saving new Answers, publishing Liveboards, changing models, managing tenant users, or configuring external Spotter tools.
- A drag-and-drop dashboard SaaS, durable chat service, organization management product, or paid hosting platform.
- Executing model-generated JavaScript, JSX, HTML, SQL, or raw renderer options (Recharts props or ECharts option objects).
- Hundreds of charts before a few coherent workflows work well.
- A hidden embedded ThoughtSpot UI to make an allegedly iframe-free example work.

ThoughtSpot may create conversation state as part of its normal conversation API. That does not authorize Chartpatch to publish or share analytics objects. Document the upstream side effect in the integration guide.

## 4. Primary user journeys

### 4.1 Install and own a chart

1. Open a gallery example and inspect its live chart, data, code, and installation command.
2. Install the example through the shadcn CLI or use the documented package API.
3. Render the supplied fixture immediately.
4. Replace the dataset with application data or a server-provided ThoughtSpot result.
5. Edit the copied React source to match the host application.

Success: no Chartpatch account, external service, or API token is required for local fixture rendering.

### 4.2 Build a native dashboard from ThoughtSpot data

1. Configure a server-only ThoughtSpot host and authenticated user-to-ThoughtSpot identity resolver.
2. Register permitted saved Answer or Liveboard visualization resources.
3. Retrieve data through the application gateway.
4. Normalize metadata and rows into ChartDataset.
5. Suggest an appropriate ChartSpec or supply an explicit mapping.
6. Render chart cards with source, freshness, data table, and error/empty states.
7. Apply supported filters through the gateway; rerender only after an authorized result arrives.

Success: no ThoughtSpot secrets appear in the browser, and two users retain their distinct upstream permissions.

### 4.3 Ask a question and get an editable chart in chat

1. Ask “Show monthly revenue for the last 12 months.”
2. Start or reuse an authorized Spotter conversation on an allowed model.
3. Stream short progress labels and final answer text into assistant-ui.
4. Resolve a final generated-answer reference into data, normalize it, and choose a chart.
5. Show the chart inline with chart/table toggle and source information.
6. “Show as bars” modifies only presentation. “Only the West region” performs a new governed query when that operation is supported.

Success: UI changes reuse the same result; data changes go back through the authorized backend. Missing data never becomes an invented chart.

### 4.4 Use a coding agent

An agent can discover the supported components, install one, read a short integration recipe, and compile a consumer example. It gets explicit server/client boundaries and schema references. It does not have to reconstruct an undocumented transport or scrape the gallery.

## 5. Architecture

### 5.1 Layers

| Layer | Responsibility | Must not do |
| --- | --- | --- |
| Core | Dataset/spec schemas, validation, normalization helpers, suggestions, safe chart edits | Import React, a chart engine, or network clients |
| React renderer | Map validated specs to series data, formatting, `ChartConfig` colors, accessible descriptions, and table alternatives; Recharts-based `ChartRenderer` | Fetch ThoughtSpot directly or hold secrets |
| Source registry | Editable chart cards, controls, dashboard and chat compositions | Duplicate the core compiler or silently update copied files |
| ThoughtSpot adapter | Authenticated requests, upstream validation, result normalization, conversation events | Assume every tenant has the same capabilities |
| Agent contracts | Portable chart-tool result and event schemas | Require one LLM vendor or execute model-written code |
| Application gateway | User identity, authorization, resource allowlists, cancellation, limits | Trust a browser-supplied user, host, or raw upstream URL |
| Reference applications | Demonstrate complete flows and serve docs/registry | Become a mandatory hosted dependency for consumers |

### 5.2 Data flow

```mermaid
flowchart TD
  A["Host application session"] --> B["Application gateway"]
  B --> C["ThoughtSpot adapter"]
  C --> D["Authorized ThoughtSpot APIs"]
  D --> E["Normalize and validate"]
  E --> F["Dataset and ChartSpec"]
  F --> G["React chart blocks"]
  F --> H["assistant-ui chart message"]
  I["Local fixtures"] --> E
```

The graph represents logical boundaries, not separate microservices. The reference application can run its gateway and pages in one Node deployment.

### 5.3 Chosen stack

| Concern | Decision |
| --- | --- |
| Language | TypeScript with strict mode and explicit public exports |
| Repository | pnpm workspaces; Turborepo for build/test orchestration |
| Frontend | React; Next.js App Router for docs/demo; Vite for a framework-neutral consumer fixture |
| UI | Tailwind CSS, shadcn/ui patterns and components, Lucide icons |
| Plotting | Recharts v3 through the shadcn `chart` primitive (`ChartContainer`, `ChartConfig`, `ChartTooltip`, `ChartLegend`); optional ECharts engine in v0.2 with `echarts/core` modular imports only ([decision 0002](docs/decisions/0002-renderer-strategy.md)) |
| Motion | CSS transitions and Recharts animation; `motion` only where a variant requires it; always honor `prefers-reduced-motion` |
| Validation | Zod schemas, exported JSON Schema where appropriate |
| Chat | assistant-ui integration isolated in its own package/example |
| Networking | Fetch, AbortController, validated response parsing, standards-compliant SSE parser |
| Server | Node runtime; no edge-only dependencies required |
| Tests | Vitest, React Testing Library, Playwright, axe checks, MSW or equivalent transport fixtures |
| Distribution | npm packages plus a public shadcn-compatible source registry |
| Releases | Changesets, generated changelog, CI package/install checks |
| Documentation | Repository Markdown plus MDX pages in the docs application; Fumadocs (or equivalent) for generated `/llms.txt`, `/llms-full.txt`, and per-page `.md` twins |
| Developer commands | A root `justfile` wraps the pnpm scripts in §21.1 (`just check` = format, lint, types, focused tests) |

At implementation start, select current compatible stable versions, pin them in the lockfile, and record the exact tested matrix. Do not put unverified version numbers in marketing copy. Use a currently supported Node LTS and pin it in the repo and CI.

Do not introduce a database, Redis, durable job runner, vector database, or extra agent harness for v0.1. Add such infrastructure only after a requirement demands it.

## 6. Repository organization

```text
chartpatch/
  SPEC.md
  README.md
  LICENSE
  NOTICE
  CONTRIBUTING.md
  SECURITY.md
  CODE_OF_CONDUCT.md
  AGENTS.md                       # Canonical agent instructions (≤ 8 KB)
  CLAUDE.md                       # `@AGENTS.md` import only
  GEMINI.md                       # `@AGENTS.md` import only
  justfile
  context7.json
  package.json
  pnpm-workspace.yaml
  pnpm-lock.yaml
  turbo.json
  tsconfig.base.json
  .env.example
  .changeset/
  .agents/skills/                 # Contributor skills (canonical); .claude/skills symlinks here
  .github/workflows/
    ci.yml
    release.yml
  skills/chartpatch/SKILL.md      # Public consumer skill: install and use Chartpatch blocks
  apps/
    web/
      app/
        page.tsx
        docs/
        charts/
        blocks/
        playground/
        examples/dashboard/
        examples/chat/
        api/chartpatch/
      components/
      content/
      server/
        identity.ts
        resources.ts
        gateway.ts
        session-store.ts
      public/r/                    # Generated registry artifacts
  packages/
    core/src/
      schemas/
      normalize/
      inference/
      edits/
      formatting/
      errors.ts
      index.ts
    react/src/
      renderer/
      compiler/
      themes/
      hooks/
      index.ts
    thoughtspot/src/
      server/
      transport/
      upstream-schemas/
      normalize/
      conversations/
      types.ts
    agent/src/
      schemas/
      events/
      tools/
      index.ts
    assistant-ui/src/
      chart-tool-ui.tsx
      event-adapter.ts
      index.ts
    ai-sdk/src/                    # Provider-neutral chart tool adapter (§14.6)
      chart-tool.ts
      index.ts
  registry/
    registry.json
    chartpatch/
      chart-card/
      chart-toolbar/
      chart-data-table/
      field-mapping/
      bar-basic/
      bar-grouped/
      bar-stacked/
      line-time-series/
      area-time-series/
      donut-share/
      scatter-correlation/
      kpi-single/
      kpi-trend/
      data-table/
      analytics-overview/
      answer-card/
      analytics-chat/
  examples/
    vite-basic/
    next-thoughtspot/
  fixtures/
    datasets/
    thoughtspot/
    conversations/
    expected/
  tests/
    contracts/
    e2e/
    registry-install/
    security/
    performance/
  scripts/
    build-registry.ts
    validate-registry.ts
    smoke-consumer.ts
  docs/
    architecture/
    decisions/
    compatibility.md
    thoughtspot-integration.md
    agent-guide.md
    performance.md
    release-checklist.md
    implementation-status.md
    research/references.md
    spec-review.md
```

Each package and `registry/` gets a nested `AGENTS.md` (≤ 5 KB) with package-local commands, export rules, and boundaries. Keep the root plus nested files under 32 KiB in total; some agents stop reading past that budget.

Directories may be consolidated where it reduces boilerplate, but preserve the package responsibilities and public import boundaries.

### 6.1 Packages and exports

| Package | Public surface |
| --- | --- |
| `@chartpatch/core` | Schemas/types, `validateChart`, `suggestCharts`, `applyChartEdit`, formatting helpers |
| `@chartpatch/react` | `ChartRenderer`, renderer event types, themes; documented family subpaths |
| `@chartpatch/thoughtspot` | Shared types only at root; privileged functions under `/server` |
| `@chartpatch/agent` | Tool-result schema, chart edit schema, conversation event schema |
| `@chartpatch/assistant-ui` | Chart result renderer and event adapter; optional peer dependencies |
| `@chartpatch/ai-sdk` | `chartTool()` for the Vercel AI SDK returning a validated ChartToolResult; optional peer dependency on `ai` |

**Naming caution.** The ThoughtSpot trademark guidelines say product names, domains, and handles must not incorporate ThoughtSpot marks. Before publishing, decide whether `@chartpatch/thoughtspot` and `examples/next-thoughtspot` are acceptable descriptive compatibility names or must be renamed (for example `@chartpatch/ts-adapter` is **not** acceptable because "TS" abbreviates the mark). Keep the workspace name until that decision is recorded; it is a publication gate, not a Phase 1 blocker.

The ThoughtSpot server entry must fail a browser-import boundary check and be marked server-only in the Next.js integration. Public browser code may import type-only/shared schemas that contain no credentials or privileged client initialization.

Use ESM and emitted type declarations. Do not add CommonJS until a concrete consumer needs it. React, React DOM, and the chart engine must not be bundled multiple times; document peer ranges and validate the packed tarballs. Keep assistant-ui out of the base chart bundle.

## 7. Canonical data contract

These are Chartpatch contracts, not representations of an undocumented ThoughtSpot response. Implement runtime schemas first and derive TypeScript types from them to prevent drift.

```ts
type Scalar = string | number | boolean | null;
type FieldType = "string" | "number" | "decimal" | "boolean" | "date" | "datetime";
type SemanticRole = "dimension" | "measure" | "unknown";

interface Field {
  id: string;                         // Stable, unique key; not a display label
  label: string;
  type: FieldType;
  role: SemanticRole;
  nullable: boolean;
  unit?: "currency" | "percent" | "count" | "duration" | "number";
  currency?: string;                   // Explicit ISO currency, never guessed
  percentScale?: "fraction" | "whole";
  timeZone?: string;                   // IANA zone for datetime interpretation
  timeGrain?: "day" | "week" | "month" | "quarter" | "year";  // Temporal bucket; distinct from dataset `grain`
  aggregation?: "sum" | "avg" | "count" | "min" | "max" | "none" | "unknown";
  originalColumnId?: string;
}

interface DataWarning {
  code: string;
  message: string;                     // Safe, user-readable explanation
  fieldId?: string;
}

interface ChartDataset {
  schemaVersion: "1";
  id: string;                         // Opaque, scoped result identifier
  fields: Field[];
  rows: Record<string, Scalar>[];
  grain: "raw" | "aggregated" | "unknown";   // Aggregation level of the rows
  primaryKey?: string[];
  completeness: {
    status: "complete" | "partial" | "unknown";
    returnedRows: number;
    totalRows?: number;
    reason?: "limit" | "pagination" | "sampling" | "upstream";
  };
  source: {
    provider: "fixture" | "thoughtspot" | "custom";
    resourceLabel?: string;
    resourceRef?: string;              // Opaque reference; no raw response dump
    retrievedAt: string;              // ISO instant; retrieval, not warehouse refresh
    dataAsOf?: string;                 // Only when explicitly known upstream
    modelLabel?: string;
  };
  warnings: DataWarning[];
}
```

### 7.1 Validation and normalization rules

- Field IDs are unique and must match row keys. Reject unsafe property keys such as `__proto__`, `prototype`, and `constructor`; construct records safely.
- Preserve stable upstream column identifiers when available. If none exist, use deterministic positional IDs such as `c0`, `c1`, plus original labels; duplicate labels are valid and must remain distinguishable.
- `null`, zero, false, and empty string are distinct. Never fill missing numeric values with zero silently.
- Only finite JSON numbers are allowed. Reject NaN and infinity. Retain exact large integers and decimal values as strings under `decimal` when JS numbers would lose precision.
- Charts may plot decimal values only after a documented conversion policy deems them safe. Otherwise show an exact-value table and a precision warning. Do not silently round account balances or identifiers.
- Numeric-looking identifiers are dimensions if metadata says so. Do not turn a postal code into a measure.
- Parse `date` as calendar dates, without implicit UTC conversion. Require an explicit timezone or an ISO offset for ambiguous datetime input.
- Display localized numbers and dates through an explicit locale; the default demo is `en-US` with USD fixtures and a documented timezone. The toolkit must not assume all consumers use USD.
- Preserve upstream aggregation and units. A percentage is not automatically additive. Currency cannot be inferred from the word “Revenue.”
- Totals and subtotal rows must be separated or explicitly identified before plotting. Do not plot a total beside its constituent categories as another category.
- Distinguish “no rows,” “one row containing null,” and “request failed.”
- Populate `returnedRows` from validated rows. Assert `totalRows >= returnedRows` when total is known.
- If pagination is unfinished, the result is partial. If an API export does not establish completeness, keep it unknown.
- Upstream payloads remain server-side. Only normalized, authorized data crosses the application boundary.

### 7.2 Initial size limits

Reference defaults, configurable server-side:

| Limit | Default | Behavior on overflow |
| --- | --- | --- |
| Upstream response/export | 5 MiB decompressed | Stop parsing and return `RESULT_TOO_LARGE` |
| Fields | 100 | Reject with actionable message |
| Normalized rows | 5,000 | Stop at limit with partial status when safe, otherwise reject |
| Line/scatter rendered points | 5,000 | Require a smaller query or a future explicit sampling feature |
| Visible bar categories | 30 | Scroll/restrict with an explicit message; no invisible truncation |
| Default table page | 50 rows | Client pagination over already authorized rows |
| Series per plot | 12 | Ask for a narrower mapping |

Do not implement a worker or automatic downsampling solely to support unbounded data. Bounded, honest results are sufficient for v0.1.

### 7.3 Minimal executable fixture contract

Use this small synthetic result as the first vertical-slice fixture. The following object must pass the eventual ChartDataset runtime schema unchanged:

```json
{
  "schemaVersion": "1",
  "id": "fixture-revenue-by-region",
  "fields": [
    {
      "id": "region",
      "label": "Region",
      "type": "string",
      "role": "dimension",
      "nullable": false
    },
    {
      "id": "revenue",
      "label": "Revenue",
      "type": "number",
      "role": "measure",
      "nullable": false,
      "unit": "currency",
      "currency": "USD",
      "aggregation": "sum"
    }
  ],
  "rows": [
    { "region": "East", "revenue": 125000 },
    { "region": "West", "revenue": 98000 },
    { "region": "Central", "revenue": 112000 }
  ],
  "grain": "aggregated",
  "primaryKey": ["region"],
  "completeness": {
    "status": "complete",
    "returnedRows": 3,
    "totalRows": 3
  },
  "source": {
    "provider": "fixture",
    "resourceLabel": "Sample regional revenue",
    "resourceRef": "fixture-revenue-by-region",
    "retrievedAt": "2026-10-31T12:00:00Z"
  },
  "warnings": []
}
```

Its matching chart spec is:

```json
{
  "schemaVersion": "1",
  "id": "revenue-by-region-bar",
  "datasetId": "fixture-revenue-by-region",
  "title": "Revenue by region",
  "description": "Synthetic regional revenue in US dollars.",
  "type": "bar",
  "category": "region",
  "measures": ["revenue"],
  "orientation": "horizontal",
  "stacking": "none",
  "presentation": {
    "palette": "default",
    "legend": "hide",
    "height": 320,
    "showGrid": true,
    "showLabels": false
  }
}
```

Assertions: three bars appear; values remain 125000, 98000, and 112000; labels format as USD; the table preserves those exact numbers; a palette edit does not change any row; an attempt to plot a nonexistent `profit` field fails without discarding the valid previous chart.

Use a deterministic synthetic retail dataset for larger examples: 12 months, three regions, and three sales channels. Publish the fixture generator's seed and business definitions. Derive fixture dashboard results from that dataset so totals across cards/charts reconcile. A separate scalar fixture may supply an explicitly aggregated KPI; do not have the renderer compute an unspecified aggregate.

## 8. Chart specification and edits

ChartSpec is a small JSON visualization contract. It is not a Recharts prop bag or an ECharts option object. It contains field references and presentation settings; it contains no row values, executable callbacks, URLs, or network instructions.

```ts
interface SpecBase {
  schemaVersion: "1";
  id: string;
  datasetId: string;
  title: string;
  description?: string;
  presentation?: {
    palette?: "default" | "categorical" | "sequential" | "diverging";
    variant?: Variant;                 // Closed visual vocabulary; see §10.5
    legend?: "auto" | "show" | "hide";
    height?: number;                   // Validate within 160–800 CSS px
    showGrid?: boolean;
    showLabels?: boolean;
    sort?: { by: "category" | "value"; direction: "asc" | "desc" };  // Presentation-only reorder
    series?: Record<string, {          // Keyed by field ID or series value; mirrors shadcn ChartConfig
      label?: string;                  // Display override; escaped text
      color?: `chart-${1|2|3|4|5|6|7|8|9|10|11|12}`;  // Theme token only, never a raw CSS value
    }>;
  };
}

type Variant =
  | "default"        // Solid fills, solid strokes
  | "gradient"       // Vertical fade fill (bar, area, donut)
  | "dotted"         // Dot-pattern fill (bar, area)
  | "hatched"        // Diagonal-line pattern fill (bar, area)
  | "dashed"         // Dashed strokes (line, area)
  | "glow";          // Soft glow on strokes and marks (line, area, bar); disabled under forced-colors

type ChartSpec = SpecBase & (
  | {
      type: "bar";
      category: string;
      measures: string[];
      series?: string;
      orientation: "vertical" | "horizontal";
      stacking: "none" | "normal";
    }
  | {
      type: "line" | "area";
      x: string;
      measures: string[];
      series?: string;
      connectNulls?: false;            // Optional; v0.1 never connects nulls
    }
  | { type: "donut"; category: string; value: string }
  | { type: "scatter"; x: string; y: string; color?: string; label?: string }
  | {
      type: "kpi";
      value: string;
      trend?: { x: string; value: string };
    }
  | { type: "table"; columns: string[] }
);

type ChartEdit =
  | { op: "setTitle"; value: string }
  | { op: "setLegend"; value: "auto" | "show" | "hide" }
  | { op: "setPalette"; value: "default" | "categorical" | "sequential" | "diverging" }
  | { op: "setVariant"; value: Variant }
  | { op: "setSort"; value: { by: "category" | "value"; direction: "asc" | "desc" } | null }
  | { op: "replaceSpec"; value: ChartSpec };
```

Additional constraints:

- All fields referenced by a spec must exist in its dataset and have compatible types.
- `measures` has at least one entry. With `series`, require exactly one measure in v0.1 to avoid ambiguous compound series expansion.
- Bars and areas use a zero baseline. Do not add a dual axis in v0.1.
- Normal stacking requires compatible units and nonnegative values in v0.1. Do not stack ratios or percentages without an explicit future semantic mode.
- A donut requires a complete result, positive total, nonnegative values, and at most eight categories. Zero-valued slices are omitted with an accessible explanation. Unknown/partial denominators must fall back to bars or a table.
- A plain KPI requires one row. A trend KPI requires ordered temporal rows and an explicit value rule: display the latest non-null point, label it as latest, and never sum the trend implicitly.
- v0.1 KPI delta calculations are excluded. They can be added when comparison periods and percentage-point semantics are explicit.
- Duplicate `(category/x, series)` keys cannot be silently summed. Reject the mapping or use a table unless the query already provides the intended grain.
- A legend or color palette never changes measure semantics. Field labels are escaped text.
- The schema rejects unknown keys for untrusted specs. Version mismatch produces a migration/unsupported error, not best-effort execution.
- A variant that a chart type does not support (for example `dashed` on a donut) is a validation error with the list of supported variants, not a silent fallback.
- Sorting reorders already authorized rows for display. It never changes which rows are included and is not a data filter. Temporal axes ignore `sort` and stay in time order.
- Publish the JSON Schema for ChartSpec, ChartEdit, and ChartToolResult at stable versioned URLs (for example `/schema/v1/chart-spec.json`) so models and tools can validate without importing the package.

### 8.1 Meaning of a chart edit

An edit updates an existing validated chart presentation. `applyChartEdit(dataset, currentSpec, edit)` validates the complete new spec before committing it. Failure leaves the previous chart intact and returns structured validation issues.

Changing a title, legend, palette, or compatible chart type requires no query. Changing filters, aggregation, data sources, or date ranges requires a new dataset from the backend. A chart-type switch is implemented as a full validated replacement spec, avoiding inconsistent partial field patches.

Retain up to 10 presentation revisions in memory for Undo. Revision histories contain specs, not a second copy of private datasets. Reset them when the dataset or authenticated session changes.

## 9. Automatic field mapping and chart suggestions

Implement a deterministic engine before adding model-assisted chart selection. It must return explanations and ranked candidates, not an opaque “AI knows best” choice.

```ts
interface ChartSuggestion {
  spec: ChartSpec;
  score: number;                       // Ranking heuristic, not a probability
  reasons: string[];
  warnings: string[];
  requiresConfirmation: boolean;
}

declare function suggestCharts(
  dataset: ChartDataset,
  options?: { preferredType?: ChartSpec["type"] | "auto"; maxSuggestions?: number }
): ChartSuggestion[];
```

### 9.1 Rules and precedence

| Data shape | Preferred result | Important condition |
| --- | --- | --- |
| One row, one reliable measure | KPI | No implicit summation |
| Temporal dimension + measure | Line | Valid time ordering and unique grain |
| Category + measure | Bar | Zero baseline; preserve units |
| Temporal + measure + small category | Multi-series line | Series count and grain within limits |
| Category + measure + small category | Grouped bar | Same constraints |
| Two numerical measures | Scatter candidate | Confirm if roles are ambiguous |
| Complete positive categorical composition | Donut alternative | Bar remains the default; no guessed denominator |
| Multiple units, uncertain fields, or unsupported shape | Table and field mapper | Explain the uncertainty |
| Empty data | Empty state | No “zero revenue” inference |

Precedence: explicit application mapping, validated metadata, explicit user selection, then conservative heuristics. Column names alone are weak evidence. An upstream chart-type hint (for example a Spotter answer's `visualization.chart_type`) is a tie-breaking signal that the explanation must cite; it never overrides the rules above.

Run a small set of design lints on every suggestion and every externally supplied spec, inspired by Draco's visualization rules, implemented as plain TypeScript checks with stable codes. Examples: donut with more than seven positive slices, a non-zero bar baseline, a stacked percentage, more than 12 series, a line over unordered categories, a dual-unit mapping. A lint failure produces a warning or `requiresConfirmation`, not an exception, unless §8 already makes it invalid.

Callers may request `preferredType: "auto"`, which is equivalent to omitting it. A model can therefore leave the chart type open (as CompassQL wildcards do) and let `suggestCharts` choose with reasons.

For stable behavior, rank by a documented score table and use chart type and field IDs as deterministic tie-breakers. Tests must demonstrate that the same dataset and options produce the same ordered suggestions.

The mapping UI lets developers/users choose fields and compatible chart types. Disable invalid combinations with a reason. Keep current assignments visible; never silently remap a field after a schema change.

### 9.2 CSV-specific caution

CSV exports may preserve values and headers without complete measure roles, units, timezone, or aggregation metadata. Parse them as strings first. Attach known model metadata or an application-provided field map when unambiguous. Conservative type inference must be documented and must preserve formatted values it cannot interpret safely.

For the initial live chat example, provide a model-specific field mapping in server configuration for the demonstration dataset. Test the actual exported headers. A general, unknown model may require the field mapper or table fallback; do not promise universal automatic mapping from arbitrary CSV.

## 10. React rendering

### 10.1 Primary API

```tsx
import { ChartRenderer } from "@chartpatch/react";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";

export function RevenueChart(props: {
  dataset: ChartDataset;
  spec: ChartSpec;
}) {
  return (
    <ChartRenderer
      dataset={props.dataset}
      spec={props.spec}
      theme="system"
      onSelect={(selection) => console.log(selection.fieldId)}
    />
  );
}
```

The example is a target Chartpatch API to implement, not an already published package. Production consumers should route selection callbacks to application state rather than logging data.

`ChartRenderer` accepts dataset, spec, theme, className, aria label/description, and typed selection/error callbacks. It renders only a validated compatible spec. It is the convenience path; the registry blocks are the primary path.

Two layers keep copy-and-own editing honest ([decision 0002](docs/decisions/0002-renderer-strategy.md)):

- **`@chartpatch/react` (package, tested, versioned):** `useChartModel(dataset, spec)` returns everything a block needs:
  - validated series data
  - a `ChartConfig` keyed by series
  - axis and tooltip formatters
  - the accessible title and description
  - the table rows
  - structured issues

  It contains no layout or styling.
- **Registry blocks (copied source, owned by the consumer):** readable Recharts JSX composed with the shadcn `ChartContainer`, `ChartTooltip`, and `ChartLegend` primitives. Blocks call `useChartModel` and must not re-derive validation, formatting, or color assignment. The editable `ChartCard` provides the title, toolbar, loading/error states, provenance, and the data alternative around the plot.

### 10.2 Lifecycle and performance

- Chart components render in a client boundary. Imports must not access `window` or `document` during server evaluation.
- Render a stable-sized shell during SSR: `ChartContainer` always has an explicit height, `min-h-*`, or `aspect-*`, so there is no layout shift and no zero-size render. Full server-rendered SVG is optional future work in the ECharts engine, not a v0.1 requirement.
- SVG is the only v0.1 renderer. Every plotted point is a DOM node, so the §7.2 point limits are hard limits. Denser data waits for the optional canvas engine.
- Family entry points (`@chartpatch/react/bar`, `/line`, …) let a consumer avoid unused families. Do not import the full Recharts barrel in a way that defeats tree shaking. Measure it (§18).
- Memoize the chart model on dataset ID, spec revision, and theme. Update predictably and remove stale series when mappings change.
- Respect reduced-motion settings. Default transitions are restrained, under 250 ms. Disable them for large updates and for streaming inserts after the first reveal.
- A theme change must not remount charts or reset unrelated application filters. Colors switch through CSS variables, not re-render.
- Tooltips render escaped React text. Never inject labels as HTML.
- If the optional ECharts engine ships, it adds its own rules: modular `echarts/core` imports only, a small internal wrapper, ResizeObserver with zero-size guarding, disposal on unmount, and a CSS-token bridge for canvas colors.

### 10.3 Interactions

Emit normalized selections such as `{fieldId, value, seriesFieldId?, seriesValue?}`. A chart click is an application event, not permission to issue an upstream request. The host decides whether and how to apply it.

Default interactions: hover tooltip, legend visibility toggles, table toggle, explicit type switch, and reset presentation. Data zoom (brush) and drill are opt-in later features. Maintain a stable color mapping for category values across redraws within the same chart/session.

### 10.4 Theme and accessibility

- Use the host shadcn theme tokens: `--chart-1` … `--chart-12` for data, and `--color-<key>` per series through `ChartConfig`, exactly as the shadcn `chart` primitive does. Ship a Chartpatch theme as an optional `registry:theme` item, not as a requirement.
- Provide light/dark palettes and accessible foreground/background contrast. Validate every shipped palette with a contrast check in CI.
- Do not communicate series or status only by color. Use labels, and the `dashed`/`dotted`/`hatched` variants as non-color encodings where series count allows.
- Every chart has a title, a concise deterministic description, and a keyboard-reachable table view. The table takes the plot’s exact height and scrolls inside it, so switching views never moves the page.
- Keep the Recharts `accessibilityLayer` enabled; it is on by default in v3. Blocks must not disable it.
- Controls have accessible names, visible focus, and predictable tab order. Legend controls must be keyboard-operable.
- A chart card can be understood without operating individual SVG marks. Do not claim full plot accessibility based only on the renderer's ARIA support.
- Loading updates use restrained live-region announcements. Streaming status must not announce each token.
- Long labels wrap in tables and truncate with accessible full text in constrained chart UI.
- Honor `forced-colors`: glow and gradient variants degrade to solid strokes and fills.

### 10.5 Visual design system ("the Chartpatch look")

Screenshots are the product's first impression, so the default look is a requirement, not decoration. The style reference is EvilCharts ([references §1](docs/research/references.md#evilcharts--the-primary-style-reference)). Chartpatch borrows its vocabulary, not its code or assets.

- **Defaults that screenshot well.** Use:
  - horizontal grid lines only, at low contrast;
  - no axis lines, and tick labels in the muted foreground;
  - tabular numerals;
  - 8 px corner radius on bars (4 px when dense);
  - a 2 px line stroke with no point markers until hover;
  - area gradients fading to transparent;
  - one accent series at full strength, with others at reduced emphasis when one is focused.
- **Variants.** The closed `Variant` set in §8 is implemented per block. A block declares the variants it supports in its registry `meta`. The gallery shows each supported variant as its own `ex-<block>-<variant>` example item.
- **Tooltip.** A single shadcn-styled tooltip component with two styles, `default` and `frosted` (backdrop blur over the card surface). It shows the series color indicator, the escaped label, and the formatted value with its unit.
- **Loading.** Every block renders a `ChartSkeleton` shaped like its chart (bars, line, or donut) with a restrained shimmer. It appears while data loads and while a chat answer streams. Shimmer stops under reduced motion.
- **Reveal.** At most one entrance animation per chart: bars grow from the baseline, lines draw left to right. Do not animate on every data update.
- **Card chrome.** `ChartCard` uses the host `Card`. It shows the title, an optional one-line description, the toolbar on the right, and a footer with the source and retrieved-at label. KPI cards use large tabular numerals and a sparkline with no axes.
- **Sizes.** Blocks support `sm` (chat bubble, ~280 px tall), `md` (dashboard card, default), and `lg` (detail page) without separate components.
- **Review gate.** Visual regression screenshots (§19.2) cover every block × light/dark × `sm`/`md`. Changes to the look are reviewed visually, not just in code.

## 11. Component and block inventory

### 11.1 Required presentations

| Registry item | Scope | Fixture requirement |
| --- | --- | --- |
| `bar-basic` | Horizontal/vertical categorical comparison | Revenue by region |
| `bar-grouped` | Comparable series by category | Revenue by channel and region |
| `bar-stacked` | Nonnegative additive components | Order volume by channel/month |
| `line-time-series` | One or several temporal series | Monthly revenue |
| `area-time-series` | Single measure, zero baseline | Monthly order volume |
| `donut-share` | Complete small categorical composition | Orders by channel |
| `scatter-correlation` | Two numeric axes | Account size versus order value |
| `kpi-single` | One validated scalar | Total orders for explicit period |
| `kpi-trend` | Latest value with a sparkline | Latest monthly active customers |
| `data-table` | Exact values, formatting, pagination | All fixture families |

These are ten useful presentations, not ten fundamentally different chart engines. Support common states and correct semantics before increasing the count. Visual breadth comes from variants (§10.5) over the same semantics. Ten presentations with three to six variants each give a gallery of 40+ installable examples without new data semantics.

### 11.2 Reusable primitives

`ChartCard`, `ChartToolbar`, `ChartDataTable`, `ChartEmptyState`, `ChartErrorState`, `ChartSkeleton`, `ChartSource`, `ChartTypePicker`, and `FieldMappingPanel`.

`ChartSkeleton` follows §10.5. Cards support controlled loading/error/data states. An error must preserve a prior successful result only if it is visibly labeled stale; do not imply a failed refresh succeeded.

### 11.3 Product blocks

1. **Analytics overview:** Three KPI cards, a revenue line, a regional bar, and a data table. Filters operate over registered queries; fixtures simulate the same behavior deterministically.
2. **Answer card:** Narrative text, chart/table switch, safe presentation controls, source, retrieved-at label, and a code example for developers.
3. **Analytics chat:** assistant-ui thread with starter prompts, streaming status, final narrative, inline Answer cards, stop/retry, and clear fixture/live mode.

Developer-only code/data inspection belongs in the gallery/playground. End-user examples should not show request JSON, tokens, endpoint details, or internal validation traces by default.

## 12. Distribution: source registry plus packages

### 12.1 Ownership model

Copied registry files own the visible React composition. Packages own the tested schemas, normalization, transport, and plot compiler. A developer can edit card layout, controls, typography, and UI without forking package internals.

State this clearly: source ownership applies to installed blocks; they may depend on versioned Chartpatch packages and Recharts. Do not claim that installation copies the entire engine into the application.

The registry source is the canonical source for its blocks. The docs application renders those same files through workspace aliases. Never maintain a second manually copied version for screenshots or examples.

### 12.2 Registry requirements

- Generate a catalog and per-item JSON using the current documented shadcn schema.
- Include all files, component dependencies, npm dependencies, and necessary CSS/theme instructions.
- Make dependencies explicit and avoid monorepo-only imports in generated files.
- Support a configurable registry origin, using localhost during development and the actual deployed origin after publication.
- Test installation into clean Next.js and Vite projects using packed local package artifacts before npm publication.
- An existing consumer file must not be overwritten silently. Use the upstream CLI's conflict behavior and document updates.
- No install-time network calls except fetching declared dependencies/registry files. No telemetry, postinstall secret collection, or account registration.
- Publish as the `@chartpatch` namespace: `components.json` → `"registries": { "@chartpatch": "<origin>/r/{name}.json" }`. Then `npx shadcn@latest add @chartpatch/bar-basic` works, and the shadcn MCP server can search and install Chartpatch items for agents with no Chartpatch-specific server.
- Keep a root `registry.json` that is valid as a GitHub registry, so `owner/repo/bar-basic#v0.1.0` installs a pinned version with no hosted server. `registryDependencies` do not inherit the ref, so pin each one explicitly.
- Use `registry:block` for multi-file blocks, `cssVars` for chart tokens, and the item `docs` field for short post-install notes (for example, "ThoughtSpot blocks need a server gateway; see /docs/thoughtspot"). List every CSS or `@/` import in `registryDependencies`, or the install leaves an unresolvable import.
- When the registry is flat, open, and passes `shadcn registry validate`, submit it to the shadcn registry directory and keep its health score at "healthy." Directory listing is a launch asset (§22.2).
- Offer "Open in v0" only for items it supports: v0 rejects namespaced items, `cssVars`, `css`, and `envVars`, so it applies to the plain fixture variants only.

Local development command, after the docs/registry server is running on port 3000:

```bash
pnpm dlx shadcn@latest add http://localhost:3000/r/bar-basic.json
```

During CI, substitute the pinned, tested shadcn CLI version. Public docs may show a current install command only after it has passed the consumer smoke test. Do not invent a production URL.

### 12.3 Version policy

Maintain a coordinated release train initially. A registry release records compatible package versions. Serve immutable versioned registry artifacts plus a documented current alias. Publish immutable artifacts before changing the alias.

Breaking schema, prop, or installed-file changes require release notes and migration instructions. Copied files never auto-update at runtime. Preserve previous published registry versions.

## 13. ThoughtSpot integration

### 13.1 Supported integration model

The v0.1 reference uses REST APIs through an application server. ThoughtSpot performs authentication/authorization and analytics; Chartpatch normalizes the authorized result and renders it.

The Visual Embed SDK may be documented as a separate alternative or coexist with Chartpatch elsewhere in a host app, but it is not a hidden dependency of the primary iframe-free flow. Custom charts running inside ThoughtSpot are a different integration surface and are deferred.

**Use raw `fetch` with hand-written, fixture-tested schemas. Do not depend on `@thoughtspot/rest-api-sdk`.** There are three reasons:

1. Its streaming method buffers the whole response, so it cannot stream SSE.
2. Its models lag the documented API; for example, `spotter_experience_version` is missing.
3. It installs global polyfills.

More importantly, the official SDKs, the OpenAPI spec repository, `visual-embed-sdk`, `ts-chart-sdk`, and `mcp-server` are distributed under the ThoughtSpot Development Tools EULA, not an open-source license. The EULA restricts derivative works and products that convert ThoughtSpot formats for non-ThoughtSpot visualization software.

Chartpatch must not bundle, vendor, fork, copy, or generate code from those artifacts. Write schemas from the public documentation and sanitized captured payloads only. The MIT-licensed `thoughtspot/developer-examples` repository may be consulted and cited.

Before public release, the owner obtains written clarification from ThoughtSpot that an independent MIT client of the public REST API is acceptable, and records it in `docs/compatibility.md`. This is a release gate, not legal advice.

The flow is server-to-server, so it needs no ThoughtSpot CORS or CSP allowlisting. Do not add the docs or demo origin to the tenant CORS list. Every upstream request sends a descriptive `User-Agent` header, which the REST API requires.

### 13.2 Verified API families and a critical distinction

Official documentation, and the OpenAPI-generated SDK sources read for reference only, identify these routes; both were checked on November 4, 2026. Their full request/response schemas and feature availability must still be verified against the target tenant release before the live release gate. The official sources disagree on some version numbers, so record the release the tenant reports at runtime.

| Purpose | Official route | Available from | Chartpatch use |
| --- | --- | --- | --- |
| Saved Answer data | `POST /api/rest/2.0/metadata/answer/data` | 9.0.0.cl, GA | A registered, saved Answer |
| Liveboard data | `POST /api/rest/2.0/metadata/liveboard/data` | 9.0.0.cl, GA | Select an authorized visualization via `visualization_identifiers` |
| Search data | `POST /api/rest/2.0/searchdata` | 9.0.0.cl, GA | Optional future explicit search support |
| Start agent conversation | `POST /api/rest/2.0/ai/agent/conversation/create` | 26.2.0.cl Beta; GA 26.5.0.cl (the reference page says 10.13.0.cl) | Bind to a configured data context |
| Stream conversation | `POST /api/rest/2.0/ai/agent/conversation/{conversation_identifier}/send/stream` | 26.5.0.cl, GA | Receive incremental events |
| Stop generation | `POST /api/rest/2.0/ai/agent/conversation/{conversation_identifier}/stop-response` | 26.6.0.cl | Stop button (returns 204 even when idle) |
| Generated Answer export | `POST /api/rest/2.0/report/answer` | 9.0.0.cl; Spotter XLSX/PDF GA 26.9.0.cl | Retrieve generated-answer values as CSV |

**Minimum supported tenant release for the conversation path: 26.5.0.cl; 26.6.0.cl for upstream stop.** The agent conversation APIs are cloud-only. Older `/ai/conversation/*` and `/ai/agent/converse/sse` routes are deprecated or Beta and must not be used. Spotter requires the `CAN_USE_SPOTTER` privilege and must be enabled on the tenant. CSV export requires `CAN_DOWNLOAD_DETAILED_DATA` under RBAC (`DATADOWNLOADING` otherwise). The capability probe reports each prerequisite separately.

Create conversations with `conversation_settings.enable_save_chat: false` so Chartpatch conversations stay out of the user's saved chat history unless the application opts in. Rate limits apply from 26.11.0.cl:

- about 100 requests/second per client IP across the cluster, and
- 50 requests/second per Org on Orgs-enabled tenants.

A gateway with one egress IP shares that budget across all of its users. Pagination and CSV export calls count toward it.

Sources: [ThoughtSpot REST reference](https://developers.thoughtspot.com/docs/rest-apiv2-reference), [REST changelog](https://developers.thoughtspot.com/docs/rest-v2-changelog), [data and report APIs](https://developers.thoughtspot.com/docs/fetch-data-and-report-apis), [conversation APIs](https://developers.thoughtspot.com/docs/spotter-agent-conversation-apis), [streaming APIs](https://developers.thoughtspot.com/docs/spotter-agent-streaming-apis), and [generated-answer export](https://developers.thoughtspot.com/docs/process-conversation-output).

**Do not send a temporary Spotter-generated answer to the saved Answer endpoint.** The documented generated-answer path uses the `session_id` and `gen_no` from an answer event. Its CSV request maps them to `session_identifier` and `generation_number`, with `file_format: "CSV"`. Do not reconstruct a search query from generated tokens as a substitute.

The adapter must maintain distinct resource types for saved answers, Liveboard visualizations, and generated answers. Confirm exact field semantics using official docs and authorized sample responses; documentation may show a release newer than the deployed tenant.

### 13.3 Server API contract

```ts
type ThoughtSpotResource =
  | { kind: "saved-answer"; answerId: string }
  | { kind: "liveboard-viz"; liveboardId: string; visualizationId: string }
  | {
      kind: "generated-answer";
      conversationId: string;
      sessionId: string;
      generationNumber: number;
    };

interface AuthContext {
  subjectId: string;
  tenantKey: string;
  authorizationScopeKey: string;       // Server-derived, never accepted from browser
}

interface ThoughtSpotAdapterOptions {
  host: string;                       // Trusted server configuration
  getToken(context: AuthContext): Promise<{
    token: string;
    expiresAt: number;
  }>;
  fetch?: typeof fetch;               // Injection for tests/runtime portability
  requestTimeoutMs?: number;
  maxResponseBytes?: number;
}

interface ThoughtSpotCapabilities {
  tenantRelease?: string;              // As reported by the tenant, not assumed from docs
  savedAnswerData: boolean;
  liveboardVisualizationData: boolean;
  conversationStreaming: boolean;
  spotterProtocol: "v1-array" | "v2-object" | "unavailable";
  generatedAnswerCsv: boolean;         // Includes the download-privilege check
  serverFilters: boolean;
  stopGeneration: boolean;
}
```

Implement `fetchResource`, `startConversation`, `streamConversation`, and `resolveGeneratedAnswer` behind validated adapter functions. Exact signatures may add typed options, but must preserve resource distinctions and auth context.

`fetchResource` returns ChartDataset plus capability/warning information where relevant. `resolveGeneratedAnswer` accepts only a reference belonging to the active authorized conversation. Browser requests use application-owned opaque IDs; the gateway resolves them to these internal types.

### 13.4 Upstream schema validation

- Record the supported tenant release and endpoint family in `docs/compatibility.md`.
- Store small sanitized payload fixtures for every supported response shape, including errors and empty results. Mark hand-authored fixtures as synthetic; never describe them as captured evidence.
- Validate raw responses before normalization. An unknown shape produces `UPSTREAM_SCHEMA_UNSUPPORTED` with safe diagnostic metadata.
- Keep original IDs, timestamps, units, row limits, and grain when available. Never rely on array index alone when an upstream column identifier exists.
- Treat a Liveboard response as a collection of visualizations. Select the requested visualization explicitly; do not flatten unrelated datasets together.
- Pagination may differ between routes. Implement only the documented pagination for each route. Stop on repeated cursors/pages and respect byte/row limits.
- The data routes page with `record_offset` and `record_size`. **The default `record_size` is 10**, so always send it explicitly. Never send `-1`. The upstream cap is 100,000 rows; Chartpatch's own limits (§7.2) are lower.
- Responses carry `contents[]` with `column_names`, `data_rows`, `returned_data_row_count`, `available_data_row_count`, and `sampling_ratio`. Use `available_data_row_count` for `totalRows`. Treat `sampling_ratio < 1` as `completeness.reason: "sampling"` and mark the result partial.
- Pin one `data_format` (`COMPACT`, the default) and capture fixtures for it.
- When Custom Calendar is enabled, date values change from epoch numbers to objects. Validators must accept both documented shapes and normalize them explicitly.
- Retrieve all pages needed to establish completeness or mark the result partial. Never assert completeness just because one HTTP request succeeded.

### 13.5 Authentication and authorization

- Consumer applications supply their own identity system. Chartpatch does not impose an identity provider.
- The reference gateway maps an authenticated application session to a permitted ThoughtSpot user and tenant on the server.
- Support a token provider callback as the primary adapter API; provide one documented trusted-auth recipe appropriate to the tested tenant.
- Token facts that shape the recipe:
  - The default token validity is 300 seconds, and there is no refresh token, so the provider re-mints tokens.
  - The trusted-auth secret key is equivalent to an admin login for token requests.
  - `/auth/token/object` grants read-only access to a single object. It is the least-privilege choice for saved-Answer and Liveboard reads; whether it covers export and Spotter routes is unverified.
  - The current ABAC recipe uses `variable_values` through `/auth/token/custom`. That call **persists attributes on the user object**, an upstream side effect the integration guide must disclose. Keep just-in-time user creation (`auto_create`) off.
  - Multi-Org tenants may need an Org selector.
- Any secret used to mint user tokens remains server-side. Never accept a requested ThoughtSpot username directly from the browser.
- A static development bearer token is allowed only in local development with explicit configuration. It is not a production multi-user auth model.
- Avoid using an administrator/service identity to serve all users' private data. A synthetic-data public demo may use a narrowly scoped demo identity only for its allowlisted demo resources.
- Refresh an expired token once under the same authenticated identity; do not retry by escalating privileges or changing users.
- Do not automatically provision users or alter their group membership as part of the quickstart.
- A token refresh, cache entry, or generated-answer reference must be scoped to the authenticated subject and tenant.

See the [official authentication introduction](https://developers.thoughtspot.com/docs/rest-apiv2-getstarted) for supported token mechanisms. Select privileges appropriate to the operations instead of assuming the broadest token is always required.

### 13.6 Filters and selection

Define an application-level filter schema with allowed field IDs, operators, typed values, and limits. Compile it only to documented supported upstream filter parameters. Do not concatenate raw user/model input into a ThoughtSpot search expression.

For v0.1, demonstrate one supported categorical filter and one date-range flow on the test tenant. If a particular data route cannot apply them, report that capability and use a supported query/conversation flow. Never fetch an overbroad private result and use browser filtering as an authorization substitute.

Client sorting, legend selection, and chart presentation operate only on already authorized results and must be labeled separately from server-side data filtering.

### 13.7 Generated-answer CSV path

1. Receive a final, non-hidden answer reference from the active conversation.
2. Bind its identifiers to that subject, tenant, and conversation on the server.
3. Request CSV using the supported report endpoint and the same authorized identity: `session_identifier`, `generation_number`, `file_format: "CSV"`, and `Accept: application/octet-stream`. The response has no file extension. CSV values may be locale-formatted (`regional_settings`); record the formatting seen in captured fixtures.
4. Enforce decompressed byte and row limits before materializing a large payload.
5. Parse with a maintained CSV parser supporting quoted commas, quotes, embedded newlines, BOM, and CRLF. Do not split on commas/newlines manually.
6. Map duplicate/empty headers to stable field IDs; retain human labels separately.
7. Apply trusted metadata/mapping. Preserve ambiguous values and choose table fallback when necessary.
8. Return a validated dataset and suggestions. Do not infer numerical results from the answer's prose or chart image.

This path may require an extra request after answer generation. Display “Loading chart data” rather than pretending text streaming is already streaming plot points.

## 14. Conversational analytics and agent contracts

### 14.1 Separate two agent experiences

**Development-time agents** install and customize components using docs, schemas, and registry tools. **Runtime analytics agents** produce governed answers or chart suggestions for an end user. These are separate integrations and must not share privileged tooling implicitly.

The initial runtime uses Spotter for analytics and assistant-ui for presentation. A second LLM or agent harness is unnecessary for this path. Keep model-provider-specific additions optional.

### 14.2 Portable chart tool result

```ts
interface ChartToolResult {
  schemaVersion: "1";
  resultId: string;
  status: "complete" | "needs-mapping" | "error";
  dataset?: ChartDataset;
  spec?: ChartSpec;
  suggestions?: ChartSuggestion[];
  error?: {
    code: string;
    message: string;
    retryable: boolean;
  };
}
```

Implement this as a discriminated runtime schema: complete requires dataset and spec, needs-mapping requires dataset and suggestions, and error requires error while excluding dataset/spec. Do not allow impossible mixed states merely because the explanatory interface uses optional fields.

For an externally supplied chart spec, the application supplies/authorizes the dataset. A model never supplies authoritative numeric rows. Send metadata and approved summaries to an optional model only through an explicit application data policy; do not add default third-party model calls.

### 14.3 Internal event protocol

Each event has `schemaVersion`, `requestId`, `messageId`, monotonically increasing `sequence`, and a discriminated payload:

| Event | Payload | UI behavior |
| --- | --- | --- |
| `status` | One of `connecting`, `querying`, `loading-data`, `rendering` | Update a short progress label |
| `text-delta` | Output text fragment | Append visible answer text |
| `chart-ready` | Complete validated ChartToolResult | Insert/update one Answer card |
| `mapping-required` | Validated needs-mapping result | Offer table and field mapping |
| `error` | Safe code, message, retryable, request ID | Preserve useful content and show failure |
| `cancelled` | User/request cancellation status | Mark stopped; no success completion |
| `complete` | Final response status | End loading state |

A single response may contain multiple final chart results. Use stable result IDs to update cards without duplication. Normalize terminal states so exactly one completion/error/cancel event terminates a request.

### 14.4 Streaming implementation

- Parse SSE incrementally across arbitrary byte/chunk boundaries. Support UTF-8 splits, comments, CRLF, multiline data, and a trailing buffered event.
- Map only documented final/output events to visible analytical results. Intermediate thinking or hidden answers must not be presented as final charts.
- Show concise status categories rather than raw reasoning traces, backend instructions, tool arguments, or secret-bearing metadata.
- Some upstream text chunks share a message ID and must be appended. Do not deduplicate solely by upstream ID; distinguish chunk identity from message grouping using the documented transport behavior.
- Deduplicate completed answer cards by conversation/session/generation identity. Do not replay a failed POST stream automatically and create duplicate conversations or queries.
- A transport disconnect without a verified terminal condition is an interrupted/error state, not a completed answer. The terminal condition depends on the protocol (see below).
- Stop aborts browser/gateway work and calls `stop-response` when the capability probe reports it (26.6.0.cl+). A 204 means "stop requested". Keep reading until the stream ends, then emit `cancelled`. Otherwise explain that local streaming stopped and upstream work may continue.

**Two Spotter stream protocols.** The protocol is chosen per conversation by `spotter_experience_version`. A conversation stays bound to the version that created it, and a mismatch returns not-found. Implement one parser per protocol behind the same Chartpatch event contract (§14.3). Never write one parser that guesses.

| | V1 (default; implement in v0.1) | V2 (Beta from 26.12.0.cl; v0.2 candidate) |
| --- | --- | --- |
| Framing | Each `data:` line is a JSON **array** that can hold several events | Each `data:` line is one JSON object keyed by event kind; `:` keep-alive comments |
| Event kinds | `ack`, `conv_title`, `notification`, `text-chunk`, `text`, `answer`, `error` | `event`, `tool_call`, `progress`, `tool_result`, `error`, `done` |
| Hidden or intermediate output | `answer.metadata.is_hidden`; `metadata.type: "thinking"` chunks | `parts[].thought` |
| Answer reference | `answer.metadata.session_id`, `gen_no` | `tool_result.answer.session_id`, `gen_no` |
| Terminal condition | **No documented end event.** Treat a clean end of stream after `FINAL_RESPONSE_NOTIFICATION` with no `error` as complete. Label the rule *inferred* and pin it with captured fixtures | `done` always comes last. `done` is not success: check for a preceding `error` frame |

- In V2, `tool_result.text` contains a *sample* of rows. Never chart it. Use the export path (§13.7) and `table_data.total_rows` for completeness.
- Map V2 `error_bucket` (`RETRY`, `REFRESH`, `NEW_CHAT`, `SUPPORT`) to `retryable` and a recovery action.
- An HTTP 409 "session busy" means a turn is already active. Surface it as the one-active-generation rule, not as a generic failure.
- Ignore unknown keys and unknown event kinds, but count them in debug diagnostics. Upstream documents that event shapes may gain fields.
- `sage_query` may be shown as an "Interpreted as …" disclosure line. It is display text, not a query to re-execute.
- The example keeps one active generation per conversation. New submissions either wait or explicitly stop the previous generation.
- If upstream asks for approval to use an external tool, stop that path as unsupported in v0.1; do not automatically approve it.

The official [streaming documentation](https://developers.thoughtspot.com/docs/spotter-agent-streaming-apis) describes distinct event classes and output boundaries. Pin behavior to tested fixtures; do not infer that every answer event contains usable rows.

### 14.5 assistant-ui integration

Use the current documented assistant-ui external runtime/tool-rendering APIs compatible with the pinned version. Map Chartpatch events/results to its message/tool state in one adapter module; do not scatter library-specific message shapes through core or ThoughtSpot transport.

Provide a compiled example of a chart result component, loading state, error state, and presentation edit. The [assistant-ui tools documentation](https://www.assistant-ui.com/docs/tools) is the reference for supported tool UI integration. Avoid copying deprecated APIs from old snippets without checking the pinned version.

Chat history stays in memory for the initial reference app. Page refresh may reset it and must say so. Do not store private transcripts in localStorage by default. Upstream conversation retention is governed by the customer's ThoughtSpot configuration, not this UI's in-memory state.

While a chart result is pending, the inline Answer card shows its `ChartSkeleton` (§10.5) and status label. The plot appears once, after `chart-ready`, with one reveal animation. Do not animate partial points as if rows were streaming, because they are not.

### 14.6 Provider-neutral chart tool

Many adopters will never run Spotter. They want their own model to answer "chart this" over data their application already holds. Ship a small, explicit bridge for them:

- **JSON Schema first.** `@chartpatch/agent` exports JSON Schemas for the tool input `{ datasetId, spec?, preferredType? }` and the output `ChartToolResult`. They are generated from the Zod schemas and served at stable versioned URLs. The model sees field metadata and approved summaries only, never authoritative rows (§14.2).
- **Vercel AI SDK adapter.** `@chartpatch/ai-sdk` exports `chartTool({ resolveDataset })`. It returns an AI SDK `tool()` whose `execute`:
  1. resolves the dataset on the server through the application callback;
  2. validates or suggests a spec;
  3. runs the §9 lints;
  4. returns a ChartToolResult.

  Validation issues go back to the model as structured errors so it can repair the spec. Do not retry silently. The client renders the tool part's input, output, and error states with the same Answer card used for Spotter results.
- **Generated model instructions.** Generate the tool description and a short system-prompt snippet from the schema: allowed types, variants, and lint rules. Docs and prompts then cannot drift from validation.
- **Out of scope for v0.1, recorded for v0.2:**
  - an MCP Apps server returning ChartToolResult plus a sandboxed `ui://` chart view for third-party chat hosts;
  - catalog entries for declarative generative-UI formats such as json-render and A2UI.

  Neither may send data to a third-party rendering service by default.

## 15. Application gateway and errors

These are proposed Chartpatch reference-app routes, not ThoughtSpot API routes.

| Route | Input | Output |
| --- | --- | --- |
| `GET /api/chartpatch/capabilities` | Authenticated session or public fixture mode | Safe feature flags; no host secrets |
| `POST /api/chartpatch/query` | Registered resource key plus allowed filters | Dataset and suggestions |
| `POST /api/chartpatch/conversations` | Registered model key | Opaque application conversation ID |
| `POST /api/chartpatch/conversations/:id/messages` | Text and client request ID | Stream of Chartpatch events |
| `POST /api/chartpatch/conversations/:id/stop` | Active request ID | Stop status |

The server owns mappings to actual tenant/model/resource/conversation IDs. Authorize every request; possession of an opaque ID is not sufficient authorization. Scope generated-answer lookups the same way.

### 15.1 State storage contract

Define an injectable `SessionStore` for owned conversation mappings, active request tracking, and result references. Use a bounded in-memory implementation in a single-process Node demo, with a 30-minute idle TTL and a maximum of 100 demo sessions.

Do not deploy this in-memory mode across multiple serverless instances and expect conversation continuity. Multi-instance production consumers must supply a shared store or a properly designed encrypted client-state mechanism and document its revocation/ownership behavior. Shared-store implementation is outside v0.1.

### 15.2 Error taxonomy

Required codes: `CONFIG_MISSING`, `AUTH_REQUIRED`, `ACCESS_DENIED`, `CAPABILITY_UNAVAILABLE`, `RESOURCE_NOT_FOUND`, `UPSTREAM_RATE_LIMITED`, `UPSTREAM_TIMEOUT`, `UPSTREAM_SCHEMA_UNSUPPORTED`, `RESULT_TOO_LARGE`, `DATA_INVALID`, `MAPPING_REQUIRED`, `CHART_INVALID`, `STREAM_INTERRUPTED`, `CANCELLED`, and `INTERNAL_ERROR`.

User-facing errors include a short description, recovery action if available, retryability, and correlation ID. Server diagnostics may include sanitized endpoint category and status, but never token values, raw private data, full prompts, or full upstream bodies.

Map authorization errors to HTTP 401/403, missing resources to 404, invalid input to 400/422, limits to 413/429, and upstream failures to appropriate gateway errors. After a stream has started, send a typed terminal error event instead of pretending an HTTP status can still change.

### 15.3 Timeouts, retries, and cancellation

- Default data timeout: 30 seconds. Conversation idle timeout: 60 seconds; maximum generation: 180 seconds, configurable for the tested host.
- Abort outstanding fetches when the client disconnects or cancels.
- Retry only operations known to be semantically read-only, up to two times with bounded jitter, honoring Retry-After within the request budget.
- Do not blindly retry conversation creation, message submission, or other stateful POSTs. Reconcile explicitly if an upstream idempotency mechanism is documented.
- Respect the same auth context on every retry.

## 16. Docs site, gallery, and reference UX

### 16.1 Routes

| Route | Required content |
| --- | --- |
| `/` | Clear product explanation, working visual, Get started, Browse charts, GitHub link |
| `/docs` | Installation, concepts, data contracts, theming, accessibility, troubleshooting |
| `/charts` | Searchable/filterable presentation gallery |
| `/charts/[slug]` | Preview with variant switcher, code, data, install command, mapping rules, states; actions: Copy install, Copy prompt for AI, Copy page as Markdown |
| `/blocks` | Dashboard, Answer card, and chat compositions |
| `/playground` | "Studio": fixture selector, mapping panel, type/variant/theme controls, spec/code inspection, and export as an install command or a ChartSpec |
| `/examples/dashboard` | Complete responsive analytics overview |
| `/examples/chat` | Complete fixture/live conversation experience |
| `/docs/thoughtspot` | Server setup, auth boundary, verified capabilities, real-data guide |
| `/docs/agents` | Agent quickstart, shadcn MCP setup with the `@chartpatch` namespace, the installable skill, schema links, patterns, common errors |
| `/llms.txt`, `/llms-full.txt` | Generated from the docs source per [llmstxt.org](https://llmstxt.org/): H1, summary, linked `.md` pages |
| `<any docs page>.md` | Markdown twin of every docs page, also advertised with `rel="alternate" type="text/markdown"` |
| `/schema/v1/*.json` | Published JSON Schemas (§8, §14.6) |

The playground edits validated configuration and displays code; it is not an arbitrary JavaScript execution sandbox. Do not add Monaco or a browser bundler for v0.1 unless a demonstrated need justifies it.

### 16.2 Visual direction

- A focused developer-tool aesthetic: generous spacing, strong typography, restrained surfaces, and charts as the main visual content.
- The site wears the Lilac eyepatch brand in [docs/brand.md](docs/brand.md) ([decision 0009](docs/decisions/0009-lilac-eyepatch-brand.md)); shipped blocks and block previews stay neutral, with distinguishable data palettes. Avoid copying ThoughtSpot product chrome or logos.
- Showcase believable synthetic data, legible axes, consistent formatting, and purposeful interactions.
- Desktop gallery uses navigation + content + optional controls. Mobile collapses navigation/controls cleanly and keeps the plot legible.
- Do not fill the landing page with unsupported claims such as “the first,” “official,” “100% accurate,” or invented customer logos.
- Use consistent spelling: Chartpatch in prose, `chartpatch` in repository/CLI identifiers.
- Dogfood: the landing page and README feature charts rendered by Chartpatch itself (for example, a registry-install or star-history chart from a synthetic or public dataset).
- Every page ships a 1280×640 Open Graph image generated from the same block that page shows.

### 16.3 State completeness

Every live data example demonstrates loading, success, empty, access denied, unsupported mapping, truncated/unknown completeness, stale previous result, and recoverable failure. Fixture toggles may expose these in the playground; do not require a real failure to inspect them.

Fixture mode always displays “Sample data” or “Scripted demo.” It never calls ThoughtSpot, even if server credentials happen to be present. Live mode must be explicitly configured and its mode shown accurately.

## 17. Security, privacy, and caching

### 17.1 Data and code boundaries

- No tokens, trusted-auth secrets, raw credentials, or private datasets in the registry, generated bundles, screenshots, fixtures, or Git history.
- Server host is configured and allowlisted. Reject arbitrary client URLs, cross-host redirects, and private-network targets supplied by user input. Do not build a generic authenticated proxy.
- Authorize resource/model/conversation access on every request. Validate request sizes, types, and allowed identifiers before upstream calls.
- Treat titles, field names, answer text, and labels as untrusted display data. Escape text and sanitize any supported Markdown links. Disable raw HTML in assistant messages by default.
- Reject arbitrary functions and HTML in ChartSpec. Never use eval or new Function to render an agent result.
- Apply same-origin controls and CSRF protection to cookie-authenticated mutations/message submissions. Use secure HttpOnly session cookies in deployed private mode.
- Rate-limit live demo queries and concurrent generations. Rate limits are per user/session and include a global upstream-cost ceiling.
- Export only already authorized data. CSV downloads neutralize spreadsheet-formula prefixes for user-facing spreadsheet-safe mode and document that this changes exported cell representation; exact machine-readable JSON remains available where authorized.
- Internal CSV parsing preserves input values as data; formula-neutralization applies to downloads, not analytical computation.

### 17.2 Caching policy

Public docs, registry JSON, code, and synthetic fixtures can use CDN caching. Private analytics and chat responses use `Cache-Control: private, no-store` in v0.1 and must not enter shared CDN caches.

Do not add Cloudflare caching of private ThoughtSpot responses as a default optimization. The largest early gains should come from lazy-loaded charts, a small shell, efficient normalization, and avoiding duplicate application requests.

Optional future server result caches must include tenant, subject, authorization scope/version, resource, filters, locale/timezone, and query version in the key; use short TTLs and permission invalidation. Never key solely by query text or Answer ID.

### 17.3 Observability

Expose optional callbacks for request duration, normalization duration, render duration, chart type, error code, and row-count bucket. No network telemetry is enabled in packages by default.

The demo server logs correlation IDs and coarse timings. Avoid prompts, row values, user emails, and sensitive object names in logs. A debugging mode that exposes raw payloads must remain local, explicit, and excluded from published examples.

## 18. Performance and compatibility budgets

These are proposed acceptance budgets, not benchmark claims. Establish a baseline and record browser, machine/runner, production build, dataset, and measurement method.

| Area | Initial budget |
| --- | --- |
| Core package | No React or chart-engine dependency; under 60 KiB gzip including its non-shared runtime validation dependency |
| Chartpatch React wrapper | Under 40 KiB gzip excluding React, Recharts, and core |
| Representative chart route | Under 300 KiB gzip incremental JS for one bar/line renderer, excluding host framework/runtime |
| First chart render | p95 under 300 ms after data and code are available, on declared desktop benchmark |
| Normalize 5,000 rows × 10 fields | p95 under 100 ms on declared benchmark |
| Cleanup | No retained chart instances/observers after repeated mount/unmount test |
| Install reliability | Next.js and Vite consumer builds succeed from generated registry artifacts |

If a chosen dependency exceeds a budget, report the measured cause and revise the design or obtain an explicit documented budget decision. Do not hide dependencies from bundle accounting.

Separate network/query latency from Chartpatch rendering time. Do not promise sub-second responses when upstream queries take longer.

Support the current stable desktop Chrome, Firefox, and Safari plus a mobile Safari/Chromium smoke check at release. Publish exact tested versions. Additional React versions are supported only when present in the CI matrix.

## 19. Test plan

### 19.1 Core and normalization tests

- Schema acceptance/rejection, unknown versions, duplicate IDs, invalid row keys, null/zero/false, missing columns, and nonfinite numbers.
- Decimal and large integer preservation, explicit percentage scales, currencies, timezones, and month/date ordering.
- Aggregated inputs remain aggregated; duplicate category/series keys do not get summed silently.
- Totals/subtotals, partial data, unknown completeness, and missing metadata behave correctly.
- Chart suggestion ordering and explanation are stable and metadata takes precedence over names.
- Invalid edit leaves the previous spec unchanged; Undo restores presentation only.
- CSV fixtures cover quoted delimiters/newlines, duplicate headers, BOM, locale-formatted values, malformed input, and byte/row limits.

### 19.2 Renderer and component tests

- Mount, update, resize, zero-size containers, theme changes, and unmount do not leak instances or listeners.
- Changing from multiple to fewer series removes stale plot data.
- All required presentations render expected values and accessible alternatives.
- Invalid specs show a controlled error/table fallback, not a blank crashed page.
- Keyboard operation, focus, reduced motion, light/dark mode, long labels, small screens, and data table pagination work.
- React server imports succeed without DOM globals and no hydration mismatch appears in the reference app.
- Visual regression: Playwright screenshots of every block × supported variant × light/dark × `sm`/`md` size, diffed in CI with a reviewed baseline. Fixture data and fonts are pinned so diffs are deterministic.
- Design lints (§9.1) and palette contrast checks run as unit tests.

### 19.3 Adapter and gateway tests

- Saved Answer, Liveboard visualization, and generated Answer use different normalized resource paths.
- Valid payloads normalize to known expected datasets; unfamiliar response shapes fail clearly.
- Two subjects and two tenants cannot read each other's resources, conversations, cached tokens, or generated results.
- Browser-supplied user/tenant/host overrides are rejected or ignored according to the contract.
- Pagination limits and repeated-page detection work.
- 401 refresh happens at most once under the same identity; 403 never escalates.
- Timeouts, bounded retries, 429 Retry-After, cancellation, and byte limits work.
- Browser bundle inspection finds no server module, bearer token, trusted-auth variable, or private fixture.

### 19.4 Conversation tests

- SSE transport split at every relevant byte boundary reconstructs valid events.
- Same-ID text chunks append; completed chart results deduplicate correctly.
- Intermediate/hidden answers do not render as final results.
- Multiple final answers yield multiple cards in stable order.
- Connection loss is distinguishable from completion; Stop leaves a stopped message.
- Presentation edits preserve data; data-scope changes invoke the governed backend.
- Permission/approval-required and unsupported capabilities fail visibly without executing an external action.

### 19.5 Distribution tests

Build packages, pack tarballs, build registry JSON, install the basic chart and chat block into clean consumer projects, typecheck, production-build, and open them in Playwright. Assert generated source contains no unresolved workspace imports or hardcoded unpublished origin.

Consumer tests run from built artifacts, not workspace source aliases, so packaging errors cannot hide behind monorepo resolution.

### 19.6 Live integration evidence

Run opt-in tests only against an authorized non-production tenant or approved synthetic-data tenant. Record date, tenant release, API route family, test scenario, and pass/fail without storing credentials or private data.

Fixture tests do not satisfy live integration gates. A test skipped because credentials are missing remains blocked, not passed.

## 20. Required acceptance scenarios

| ID | Scenario | Pass condition |
| --- | --- | --- |
| A01 | Fresh fixture install | Clean project shows a styled chart with no credentials |
| A02 | Source ownership | Developer edits copied layout; build still passes |
| A03 | Metadata mapping | Temporal/category/measure fixture maps predictably with explanations |
| A04 | Ambiguous mapping | Table/mapper appears; no arbitrary analytical assertion |
| A05 | Saved Answer | Live authorized data matches trusted reference values |
| A06 | Liveboard visualization | Exactly the requested visualization is selected |
| A07 | User isolation | Unauthorized user cannot obtain another user's result |
| A08 | Live Spotter chart | Final generated Answer resolves to values and an inline native chart |
| A09 | Conversational follow-up | Same authorized context handles a follow-up without losing ownership |
| A10 | Presentation edit | Bar/line or palette change does not trigger a data request |
| A11 | Cancellation/failure | Stop, rate limit, and disconnect produce truthful states |
| A12 | Semantic integrity | Nulls, dates, percentages, precision, and partial data pass contract tests |
| A13 | No chart iframe | Browser DOM/network inspection confirms native Chartpatch chart rendering |
| A14 | Consumer portability | Next.js and Vite production builds work from registry artifacts |
| A15 | Accessibility | Main actions keyboard-operable; table alternative available; automated checks pass |
| A16 | Responsive design | Main flows work at 375, 768, 1440 px without unintended horizontal overflow |
| A17 | Secret isolation | Production client artifacts and registry contain no privileged material |
| A18 | Repeatable release | Versioned packages/registry/docs correspond to the same tested source state |

All A01–A18 are release gates for the full v0.1 promise. An engineering preview may explicitly list A05–A09 as pending live validation; it cannot claim the full release is complete.

## 21. Deployment and operations

### 21.1 Local development

The implementation must expose these root commands:

```bash
pnpm install
pnpm dev
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm test:consumer
pnpm build
pnpm registry:build
pnpm registry:validate
pnpm test:live
```

`pnpm dev` defaults to fixture mode. `test:live` requires explicit configuration and clearly reports unavailable credentials. `pnpm build` must not need private services or tokens.

The root `justfile` wraps these scripts so humans and agents share one entry point. `just check` runs formatting, lint, types, and focused tests. Agents should prefer `just` recipes and the smallest relevant package-level script while iterating.

### 21.2 Environment variables

These are Chartpatch-owned example names, not a claim that ThoughtSpot defines these variables.

| Variable | Purpose | Visibility |
| --- | --- | --- |
| `CHARTPATCH_MODE` | `fixture` or `thoughtspot` | Server; expose only resolved mode via safe config |
| `CHARTPATCH_REGISTRY_ORIGIN` | Actual registry origin used in generated install URLs | Public build configuration |
| `CHARTPATCH_SITE_URL` | Actual docs origin | Public build configuration |
| `THOUGHTSPOT_HOST` | Allowed tenant host | Server |
| `THOUGHTSPOT_TRUSTED_AUTH_SECRET` | Optional selected trusted-auth recipe secret | Server secret |
| `THOUGHTSPOT_DEV_TOKEN` | Optional local-only development token | Server secret; reject in production mode |
| `CHARTPATCH_SESSION_SECRET` | Example app session signing/encryption key if needed | Server secret |

Resource IDs and field maps belong in a typed server config or validated config file. Do not attempt to represent every mapping as an environment variable. Include placeholders only in `.env.example` and clearly separate optional auth recipes.

### 21.3 Initial hosting model

- **Public documentation/registry:** Static assets can use a CDN. The docs app may be hosted on any compatible platform; no specific provider is required by the packages.
- **Public interactive demo:** Fixture mode by default. This avoids a shared credential requirement and unpredictable analytical request costs.
- **Live reference:** A private or approved synthetic-data deployment on a single Node process/container for the in-memory store implementation. A VPS/Coolify or compatible Node host is suitable.
- **Consumer production apps:** Integrate packages and gateway into their own runtime, identity, and state storage.

Do not force an edge runtime for the first release. If choosing serverless for live mode, implement a compatible shared session store and verify streaming/timeouts before claiming support.

Provide a minimal production Dockerfile for the live Node reference and a health endpoint that checks process/config readiness without revealing credentials or querying private data. Respect proxy buffering/streaming configuration and cancellation.

### 21.4 CI and release

Pull requests run lint, typecheck, unit/contracts, package builds, registry schema checks, consumer smoke tests, and relevant browser tests. Live tests use a protected manual workflow with configured test credentials and sanitized artifacts.

Release order: choose versions → build/test/pack → publish packages → publish immutable registry assets → deploy matching docs → run deployed install smoke test → update current registry alias → create release notes.

Do not publish to npm, change repository visibility, or deploy a public live tenant integration merely because code exists. Publication needs the owner's intended account/namespace and an explicitly configured release workflow. The implementation agent can prepare all artifacts and report any missing release access.

Keep prior package/registry releases usable. A rollback points docs/current aliases back to an existing immutable release; it does not overwrite an npm version or silently mutate installed source.

## 22. Open-source operations and ecosystem strategy

### 22.1 Licensing and independence

Target MIT for original Chartpatch code. Before publication, review dependency and copied-source licenses and include required attribution/notices. Keep Recharts (MIT) and, when the optional engine ships, Apache ECharts (Apache-2.0) attribution consistent with their licensing requirements. Do not incorporate incompatible proprietary examples or third-party branding.

Describe the project as independently maintained and compatible with ThoughtSpot. Do not imply ThoughtSpot endorsement, ownership, affiliation, certification, or acquisition. Compatibility claims must correspond to the tested matrix.

Follow the [ThoughtSpot trademark guidelines](https://www.thoughtspot.com/legal/trademarks):

- Use word marks only, never logos.
- Mark the first prominent use with ®.
- Use marks as adjectives ("ThoughtSpot data", "Spotter conversation"), never in plural or possessive form.
- Never abbreviate a mark (no "TS").
- Use "compatible with" or "for use with" only for integrations that actually pass their gates.
- Include the attribution line in the README footer and docs footer: "ThoughtSpot, the ThoughtSpot logo, Spotter, and other ThoughtSpot marks are trademarks or registered trademarks of ThoughtSpot, Inc. in the United States and other countries. Chartpatch is not affiliated with or endorsed by ThoughtSpot, Inc."

Also resolve the package-naming question in §6.1 and the EULA clarification in §13.1 before publishing.

This is a release checklist item, not a legal clearance opinion.

### 22.2 Launch assets

- README in this order:
  1. light/dark logo and a one-line value proposition naming the §1.3 combination;
  2. a nav row (Docs · Gallery · Studio · Agents);
  3. at most five badges;
  4. a 10–15 second hero loop under 1 MB (question → answer → chart → "make it stacked" → copied source);
  5. two install lines (`npx shadcn@latest add @chartpatch/bar-basic` and the agent skill or MCP command);
  6. a light/dark thumbnail grid of blocks linking to the gallery;
  7. a short honest comparison with shadcn charts, Tremor, and EvilCharts on data contracts, AI chat, ThoughtSpot, and agent support;
  8. supported capabilities and limitations;
  9. the trademark footer.
- A complete dashboard → conversation → chart customization demonstration using synthetic data, playable with no signup.
- Three installable blocks with realistic screenshots and exact code, plus the variant gallery (§10.5).
- Repository settings: a 1280×640 social preview image under 1 MB; up to 20 topics (for example `react`, `charts`, `shadcn`, `shadcn-registry`, `recharts`, `data-visualization`, `dashboard`, `ai-chat`, `assistant-ui`, `generative-ui`, `thoughtspot`, `typescript`, `agents-md`, `mcp`); the homepage URL; Discussions enabled.
- Ten or more scoped `good first issue` items (for example "add the `hatched` variant to `bar-stacked`") before launch day.
- Directory submissions once the gates allow: the shadcn registry directory, awesome-shadcn-ui, and the 21st.dev chart directory.
- A “Connect ThoughtSpot” guide that does not hide authentication or mapping work.
- A concise integration comparison: embedded ThoughtSpot UI versus custom Chartpatch rendering, explaining responsibilities accurately.
- Contribution guide, issue templates, feature requests, compatibility bug report template, and release notes.

Do not invent testimonials, adoption counts, sponsorships, or performance results. A screenshot is not evidence that a live integration works.

### 22.3 Adoption

Prioritize maintainability, pilot integrations, technical feedback, and useful examples. Reach the ThoughtSpot developer community (developer Discord and community forum) with a concrete demonstrable integration when the owner is ready to do outreach.

Launch is a concentrated 48-hour window once the preview gates (§3.1) pass, run by the owner:

- an X/Bluesky thread with the hero video;
- a Show HN post with a plain title and the playable demo, with no vote solicitation, per HN rules;
- relevant subreddits, following their self-promotion rules;
- cross-posts from the shadcn, assistant-ui, and ThoughtSpot developer communities where they are willing.

Measure forks, outside pull requests, issues, and registry installs alongside stars; stars alone are a weak signal. Ship small, steady releases after launch, with release notes and a short clip for visible changes.

Any sponsorship, consulting, or commercial collaboration is owner-private strategy and does not belong in this public specification. None of it may introduce a paid runtime into v0.1.

The implementation agent must not contact people, submit partnership claims, register paid services, or change ownership on the owner's behalf without a separate request.

## 23. Agent-readable developer experience

Two audiences need agent support, and their files are separate (§14.1):

- **Contributor agents** build Chartpatch in this repository.
- **Consumer agents** install and use Chartpatch in someone else's application.

### 23.1 Contributor agents: instruction layer

| File | Content | Read by |
| --- | --- | --- |
| `AGENTS.md` (root, ≤ 8 KB) | Purpose, commands first, start-here reading order, boundaries (always / ask first / never), validation by change type, Git and attribution policy, where things live | Codex, Cursor, Copilot, Gemini/Antigravity, Devin/Windsurf, Cline, Zed, and other AGENTS.md readers |
| `CLAUDE.md`, `GEMINI.md` | `@AGENTS.md` import only. Prefer the import to symlinks; symlinks break on Windows clones | Tools that prefer their own filename |
| Nested `AGENTS.md` per package and `registry/` (≤ 5 KB each) | Package-local commands, export rules, server/client boundary, registry item rules | Nearest-file semantics in every reader |
| `.agents/skills/<name>/SKILL.md` (canonical), with `.claude/skills` symlinked to it | Contributor workflows such as `add-registry-item`, `add-variant`, `capture-fixture`, `changeset`, and `release-check`. Mark them internal | Agents that support the Agent Skills format |

Rules for the instruction layer:

- Do not copy AGENTS.md content into tool-specific rule files (`.cursor/rules`, `.github/copilot-instructions.md`, `.windsurf/`). Every one of those tools now reads AGENTS.md. Add a tool-native file only for a glob-scoped rule that AGENTS.md cannot express.
- Keep the root plus nested files under 32 KiB in total.
- When a check enforces a rule, AGENTS.md points to the check instead of restating it.

`AGENTS.md` must explain:

- How to install dependencies and run the fixture application.
- Package ownership and server/client import boundaries.
- Where canonical registry source and generated output live.
- How to add a chart: schema/validation, model hook, fixture, registry item, variants, docs, tests.
- How to add an upstream payload shape without weakening validation globally.
- How to run the smallest relevant checks plus mandatory release gates.
- Why generated-answer export differs from saved Answer data.
- Rules for fixture sanitization, auth scope, and no raw agent code execution.
- Agent attribution in Git is allowed and optional (decision 0008).

### 23.2 Consumer agents: discovery and usage

- **Registry discovery.** Use the `@chartpatch` namespace through the shadcn CLI and the shadcn MCP server (`shadcn mcp init --client <tool>`). No Chartpatch MCP server is needed for discovery or installation.
- **Installable skill.** `skills/chartpatch/SKILL.md` is a public consumer skill, installable with the open skills tooling. It:
  - detects `components.json` and adds the `@chartpatch` namespace;
  - installs blocks;
  - explains the dataset contract and server/client boundary;
  - lists common errors.

  It mirrors the documented recipes in `docs/agent-guide.md` and is tested by installing a block in the consumer smoke test.
- **Docs for models.** Provide:
  - `/llms.txt` and `/llms-full.txt`;
  - `.md` twins of every docs page;
  - "Copy page as Markdown" and "Copy prompt for AI" actions (the prompt holds the install command, the dataset contract, and a minimal example);
  - published JSON Schemas (§8, §14.6);
  - a `context7.json` that limits indexing to the docs folders.
- **Install-time notes.** Every registry item has a `description` and a short `docs` note that the CLI prints on install.

The agent guide includes concise recipes for "render my dataset," "connect a saved Answer," "render a Spotter result," "add Chartpatch to assistant-ui," and "let my model chart my data (AI SDK)." Code snippets are compiled or extracted from tested examples.

Use the existing shadcn registry ecosystem for component discovery first. Do not build a new MCP server or fork ThoughtSpot developer tooling solely for branding. Add a Chartpatch-specific tool only when it offers a capability the registry, docs, and skill cannot supply. The MCP Apps chart view in §3.3 is such a capability.

## 24. Implementation phases

Each phase ends with a runnable or reviewable result. Update `docs/implementation-status.md` with completed gates, measured results, explicit blockers, and next work. Do not mark a phase complete because files or placeholders exist.

### 24.1 Instructions to the implementing agent

Read this specification, inspect any existing repository and its instructions, and preserve unrelated work. If the repository is empty, scaffold it in place using the structure above. If it already has an implementation, identify the gaps before replacing working code.

Begin with the smallest end-to-end slice: the fixture in Section 7.3, one bar renderer, one editable ChartCard, one registry item, and a clean consumer install. Then complete the phases in dependency order. Do not spend the initial implementation building a large marketing site while the data and distribution contracts remain unproven.

Resolve routine implementation choices autonomously and record meaningful deviations in an architecture decision. Continue all independent work when live credentials or publication access are missing. Never invent environment values, upstream payloads, test results, package availability, or deployed URLs to make a milestone appear complete.

### Phase 0 — Resolve external contracts

- [ ] Record current supported dependency versions and runtime matrix.
- [ ] Verify ThoughtSpot tenant availability, version, model permissions, saved Answer, Liveboard visualization, and Spotter capability.
- [ ] Verify generated-answer export and collect a sanitized sample or a clearly synthetic fixture if access is absent.
- [ ] Record exact upstream request/response schemas and auth recipe in compatibility notes.
- [ ] Define application-level demo resources and metadata mapping.
- [ ] Record package/public namespace availability as a publication prerequisite.

Exit: a short compatibility report distinguishes verified, fixture-only, and unsupported paths. Missing live access must not block independent local implementation.

### Phase 1 — Foundation and one complete vertical slice

- [ ] Scaffold workspace, strict TypeScript, `justfile` recipes wrapping the §21.1 scripts, CI, and fixture-only app.
- [ ] Implement dataset/spec validation and errors.
- [ ] Implement `useChartModel` for categorical bars and a Recharts `bar-basic` block on the shadcn `chart` primitives, with the `default` and `gradient` variants.
- [ ] Implement a ChartCard with skeleton, empty, error, table, source, and theme states.
- [ ] Build and install `bar-basic` from the actual registry artifact into a clean consumer, both via the `@chartpatch` namespace and via a pinned GitHub registry ref.
- [ ] Add nested `AGENTS.md` files for each package created, and the first contributor skill (`add-registry-item`).

Exit: A01–A04 pass for the first chart and the package/registry boundary is proven.

### Phase 2 — Reusable visualization system

- [ ] Implement all ten presentations, required primitives, and the §10.5 variant set with visual regression baselines.
- [ ] Add deterministic suggestions, explicit mapping, presentation edits, and Undo.
- [ ] Add responsive/light/dark/accessibility states and numeric/date integrity tests.
- [ ] Build gallery, detail pages, Studio playground, and dashboard block from canonical source, with `/llms.txt` and `.md` twins.
- [ ] Ship `@chartpatch/agent` JSON Schemas and the `@chartpatch/ai-sdk` chart tool with a fixture-backed example (§14.6).
- [ ] Measure bundle/render/normalization budgets.

Exit: the fixture product is useful without any live service, and A10/A12/A14–A16 pass. Together with a scripted chat demo and the §22.2 launch assets, this is the public preview launch point (§3.1).

### Phase 3 — Live ThoughtSpot data

- [ ] Implement server token callback, typed resources, configured host, and capability checks.
- [ ] Implement saved Answer and selected Liveboard visualization normalization.
- [ ] Add user-scoped gateway, filter allowlists, limits, cancellation, and safe errors.
- [ ] Verify separate-user/tenant isolation and secret-free browser bundles.
- [ ] Run live data comparison checks and document the tested tenant/version.

Exit: A05–A07 and A17 pass with real authorized evidence. Otherwise label the integration fixture-only and keep the live gate open.

### Phase 4 — Conversation-to-chart flow

- [ ] Implement conversation ownership and SSE normalization for the Spotter V1 protocol, with the inferred terminal rule pinned by captured fixtures (§14.4).
- [ ] Implement final generated-answer export and CSV/metadata mapping.
- [ ] Add assistant-ui adapter, inline Answer cards, stop/retry, and multi-answer handling.
- [ ] Distinguish presentation edits from governed data queries.
- [ ] Add fully labeled scripted fixture chat and test failure/cancellation cases.
- [ ] Verify a real Spotter conversation and follow-up on the supported tenant.

Exit: A08–A11 pass and native chart rendering satisfies A13.

### Phase 5 — Release quality

- [ ] Complete installable blocks, docs, agent guide, consumer skill, API references, and migration policy.
- [ ] Run all acceptance scenarios from built artifacts.
- [ ] Review licenses, notices, secret scanning, independence and trademark wording, package naming (§6.1), and the ThoughtSpot EULA clarification (§13.1).
- [ ] Generate a versioned release candidate with matching packages/registry/docs.
- [ ] Prepare public launch assets and an honest capability matrix.
- [ ] Publish/deploy only through configured owner-controlled release access.

Exit: A01–A18 pass; any remaining limitation appears explicitly in release notes and the compatibility matrix.

### Phase 6 — Adoption-led improvement

- [ ] Observe several independent developers installing and adapting the toolkit.
- [ ] Fix the highest-friction setup and mapping issues before adding chart count.
- [ ] Add examples and chart types requested by actual users.
- [ ] Evaluate official collaboration and optional paid services without restricting the open core.
- [ ] Reassess CLI, MCP, additional BI adapters, and in-ThoughtSpot rendering only with evidence of demand.

## 25. Risks and implementation decisions

| Risk | Required response |
| --- | --- |
| Upstream API behavior varies by release | Pin compatibility and validate actual shapes; capability-gate features |
| Generated answers expose values without rich metadata | Use trusted field maps, conservative inference, and table fallback |
| Product becomes a generic chart gallery | Keep ThoughtSpot data and chat workflows as release gates |
| Automatic mapping creates misleading charts | Preserve grain/units, expose reasons, require confirmation for uncertainty |
| Copy-and-own blocks drift from packages | Publish matched registry releases and test real consumer installs |
| Chart engine increases bundle size | Recharts by default (measured 119 KB gzip for bar+line); modular ECharts only in its optional package; measured budgets |
| Private data leaks through shared infrastructure | Server-scoped authorization, no shared data caching, no default telemetry |
| Hosted demo becomes costly | Fixture public demo; explicit live limits and narrowly scoped synthetic resources |
| ThoughtSpot EULA or trademark terms conflict with an MIT adapter or its name | No dependency on or code from EULA artifacts; written clarification and naming decision before publication (§6.1, §13.1, §22.1) |
| Spotter V1 stream has no documented terminal event; V2 is Beta | One parser per protocol, inferred terminal rule pinned by fixtures, V2 deferred until GA or tenant access |
| Crowded chart-registry category limits adoption | Lead with the §1.3 combination, ship the preview without waiting for live gates, measure installs and outside contributions |
| Shared egress IP hits upstream rate limits | Per-user and global gateway limits, Retry-After handling, count pagination and export calls |
| Too much infrastructure delays usefulness | Single Node reference, no database/CLI/MCP service initially |
| Strategic recognition does not happen | Optimize for real integrations and independent usefulness |

Record architecture decisions for dataset/spec separation, source-versus-package ownership, REST server boundary, generated-answer CSV support, and assistant-ui isolation. Decision 0002 (renderer strategy) already exists in `docs/decisions/`. Do not reopen settled choices without a concrete incompatibility or measured problem.

## 26. Final definition of done

An implementation is done when a new developer can install a Chartpatch block, render meaningful data, customize its React interface, connect an authorized ThoughtSpot result, and render a real Spotter-generated result in chat using the documented workflow.

The repository must build without credentials; fixture mode must be useful and honestly labeled; live claims must have live evidence. The same semantic data/spec contracts must power the gallery, dashboard, and conversation. Private data and credentials must remain inside the intended authorization boundaries.

The final agent handoff must state:

1. What works, with commands and example routes.
2. Which acceptance scenarios passed and which are blocked.
3. Exact dependency and ThoughtSpot versions/configurations tested.
4. Measured performance and known limitations.
5. Whether artifacts are local, published, or deployed, with actual locations only.
6. Any owner-supplied access needed to finish remaining live/publication gates.

Do not substitute a styled mockup, an iframe, fabricated chart data, or a plausible-looking adapter stub for the completed product.

## 27. External references and verification notes

References inspected on November 3, 2026. These establish upstream capabilities and documentation entry points; they do not prove compatibility with every tenant or certify the proposed Chartpatch implementation.

| Reference | Why it matters |
| --- | --- |
| [ThoughtSpot REST API v2 reference](https://developers.thoughtspot.com/docs/rest-apiv2-reference) | Saved Answer, Liveboard, search, and other operation families |
| [ThoughtSpot REST setup](https://developers.thoughtspot.com/docs/rest-apiv2-getstarted) | Token-based authentication and API playground |
| [Spotter conversation APIs](https://developers.thoughtspot.com/docs/spotter-agent-conversation-apis) | Conversation creation, context, queries, and stopping |
| [Spotter streaming APIs](https://developers.thoughtspot.com/docs/spotter-agent-streaming-apis) | Incremental event parsing and final-answer references |
| [Generated-answer export](https://developers.thoughtspot.com/docs/process-conversation-output) | Retrieving generated results by session and generation |
| [ThoughtSpot custom charts guide](https://developers.thoughtspot.com/guides/creating-custom-charts-with-tse-and-d3) | Prior art for custom rendering outside an embedded chart UI; examples may use older APIs |
| [ThoughtSpot Charts SDK](https://github.com/thoughtspot/ts-chart-sdk) | Separate in-ThoughtSpot custom chart surface; deferred scope |
| [shadcn registry introduction](https://ui.shadcn.com/docs/registry) | Source distribution mechanism |
| [shadcn registry item schema](https://ui.shadcn.com/docs/registry/registry-item-json) | Item files, npm dependencies, and registry dependencies |
| [ECharts modular imports](https://echarts.apache.org/handbook/en/basics/import/) | Selective chart/component/renderer registration |
| [ECharts server rendering](https://github.com/apache/echarts-handbook/blob/master/contents/en/how-to/cross-platform/server.md) | Optional future SSR path, distinct from the initial client renderer |
| [assistant-ui tools](https://www.assistant-ui.com/docs/tools) | Current tool UI integration entry point |
| [shadcn chart component](https://ui.shadcn.com/docs/components/chart) | `ChartContainer`/`ChartConfig` primitives on Recharts v3 |
| [shadcn registry namespaces](https://ui.shadcn.com/docs/registry/namespace) and [GitHub registries](https://ui.shadcn.com/docs/registry/github) | `@chartpatch` namespace and pinned `owner/repo/item#ref` installs |
| [shadcn MCP server](https://ui.shadcn.com/docs/mcp) | Agent discovery and installation of registry items |
| [Recharts 3.0 migration guide](https://github.com/recharts/recharts/wiki/3.0-migration-guide) | v3 API, `accessibilityLayer` default |
| [EvilCharts](https://evilcharts.com) | Visual style reference (§10.5) |
| [ThoughtSpot REST changelog](https://developers.thoughtspot.com/docs/rest-v2-changelog) | Release-specific API changes and rate limits |
| [ThoughtSpot data and report APIs](https://developers.thoughtspot.com/docs/fetch-data-and-report-apis) | Pagination, row caps, runtime filters |
| [ThoughtSpot trademark guidelines](https://www.thoughtspot.com/legal/trademarks) | Naming and attribution rules |
| [AGENTS.md](https://agents.md/) and [llms.txt](https://llmstxt.org/) | Agent instruction and model-readable docs conventions |
| [Vercel AI SDK generative UI](https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces) | Tool-part rendering for the §14.6 chart tool |
| [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) | Future chart views inside third-party chat hosts |

The full annotated list of prior art (chart registries, renderers, generative-UI projects, agent conventions, and launch references) is in [docs/research/references.md](docs/research/references.md).

Some documentation pages surfaced different “latest” release selectors during research. Reconcile them with the actual tenant rather than assuming a page label establishes availability.

## 28. Change log

### 1.1 — November 4, 2026

- Added a task-to-section reading guide and a positioning section (§1.3); removed owner-private strategy from the public spec.
- Changed the default engine to Recharts v3 through the shadcn `chart` primitive, kept ChartSpec renderer-agnostic, and moved ECharts to an optional v0.2 engine ([decision 0002](docs/decisions/0002-renderer-strategy.md), proposed).
- Added the visual design system and variant vocabulary (§10.5), `presentation.variant`, `sort`, and `series` tokens, `setVariant` and `setSort` edits, design lints, and `preferredType: "auto"`.
- Renamed `Field.grain` to `timeGrain` to avoid colliding with dataset `grain`.
- Made the engineering preview the public launch candidate (§3.1) and added the provider-neutral chart tool (§14.6).
- Corrected ThoughtSpot details against the November 4, 2026 documentation:
  - release columns and minimum tenant releases;
  - `stop-response`;
  - `record_size` default and `sampling_ratio`;
  - Custom Calendar dates;
  - token facts and ABAC side effects;
  - rate limits;
  - `enable_save_chat`;
  - the V1/V2 stream protocols and their terminal conditions.
- Added ThoughtSpot EULA, trademark, and package-naming release gates, and removed possessive uses of the mark.
- Expanded the registry (namespace, GitHub registry, MCP discovery, directory listing), docs (llms.txt, `.md` twins, Studio), launch assets, and agent experience (§23).
- Added visual regression tests, and `justfile` commands.
