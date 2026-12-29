import { type ChartDataset, validateDataset } from "@chartpatch/core";
import { describe, expect, it } from "vitest";
import {
  buildChartToolResult,
  chartSystemPrompt,
  chartToolDescription,
  createPrivacyVault,
  PRIVACY_MODES,
  PrivacyModeSchema,
  summarizeAggregatedDataset,
  summarizeChartToolResult,
} from "../src/index.js";

function makeAccountQuarterDataset(overrides: Partial<ChartDataset> = {}): ChartDataset {
  const rows = overrides.rows ?? [
    {
      quarter: "2026-07-01",
      customer: "Kestrel Studio",
      contact_email: "sarah@kestrel.example",
      revenue: 1335627,
    },
    {
      quarter: "2026-10-01",
      customer: "Kestrel Studio",
      contact_email: "sarah@kestrel.example",
      revenue: 1010980,
    },
    {
      quarter: "2026-07-01",
      customer: "Northwind Bio",
      contact_email: "ops@northwind.example",
      revenue: 890000,
    },
    {
      quarter: "2026-10-01",
      customer: "Northwind Bio",
      contact_email: "ops@northwind.example",
      revenue: 893560,
    },
  ];
  return {
    schemaVersion: "1",
    id: "account-revenue",
    grain: "aggregated",
    fields: [
      {
        id: "quarter",
        label: "Quarter",
        type: "date",
        role: "dimension",
        nullable: false,
        timeGrain: "quarter",
      },
      {
        id: "customer",
        label: "Customer Name",
        type: "string",
        role: "dimension",
        nullable: false,
      },
      {
        id: "contact_email",
        label: "Primary Email",
        type: "string",
        role: "dimension",
        nullable: false,
      },
      {
        id: "revenue",
        label: "Quarterly Revenue",
        type: "number",
        role: "measure",
        nullable: false,
        unit: "currency",
        currency: "USD",
        aggregation: "sum",
      },
    ],
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: {
      provider: "custom",
      resourceLabel: "CANARY_SOURCE_SECRET_777",
      retrievedAt: "2026-12-28T12:00:00Z",
    },
    warnings: [],
    ...overrides,
    rows,
  };
}

async function pipeThroughChunks(
  stream: TransformStream<string, string>,
  chunks: readonly string[],
): Promise<string> {
  const source = new ReadableStream<string>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  const reader = source.pipeThrough(stream).getReader();
  let output = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    output += value;
  }
  return output;
}

describe("PrivacyMode schema & defaults", () => {
  it("validates all three privacy modes and rejects unknown values", () => {
    expect(PRIVACY_MODES).toEqual(["strict-zero-row", "pseudonymized-vault", "aggregated-only"]);
    for (const mode of PRIVACY_MODES) {
      expect(PrivacyModeSchema.safeParse(mode).success).toBe(true);
    }
    expect(PrivacyModeSchema.safeParse("raw-rows").success).toBe(false);
    expect(PrivacyModeSchema.safeParse("").success).toBe(false);
  });

  it("keeps strict-zero-row as the backward-compatible default and fails closed on invalid runtime modes", () => {
    const dataset = makeAccountQuarterDataset();
    const result = buildChartToolResult(dataset, { resultId: "r-default" });
    const defaultSummary = summarizeChartToolResult(result);
    const explicitStrict = summarizeChartToolResult(result, { privacyMode: "strict-zero-row" });
    const unknownMode = summarizeChartToolResult(result, {
      privacyMode: "anything-else" as never,
    });

    expect(defaultSummary).toEqual(explicitStrict);
    expect(defaultSummary).toEqual(unknownMode);
    expect(defaultSummary).not.toHaveProperty("privacyMode");
    expect(defaultSummary).not.toHaveProperty("tokenizedData");
    expect(defaultSummary).not.toHaveProperty("aggregatedData");
    expect(JSON.stringify(defaultSummary)).not.toContain("Kestrel Studio");
    expect(JSON.stringify(defaultSummary)).not.toContain("1335627");

    // Regression: unary overload keeps `results.map(summarizeChartToolResult)` type- and runtime-safe.
    const results = [result, buildChartToolResult({}, { resultId: "r-err" })];
    const mapped = results.map(summarizeChartToolResult);
    expect(mapped).toHaveLength(2);
    expect(mapped[0]).toEqual(defaultSummary);
    expect(mapped[1]?.status).toBe("error");
    expect(mapped[1]).not.toHaveProperty("privacyMode");
  });
});

describe("createPrivacyVault — tokenization, sanitization & leak safety", () => {
  it("deterministically assigns sequential tokens and preserves them across calls", () => {
    const vault = createPrivacyVault();
    expect(vault.tokenPrefix).toBe("E");
    expect(vault.size).toBe(0);

    const t1 = vault.tokenizeValue("Kestrel Studio");
    const t2 = vault.tokenizeValue("Northwind Bio");
    expect(t1).toBe("[[E01]]");
    expect(t2).toBe("[[E02]]");
    expect(vault.tokenizeValue("Kestrel Studio")).toBe("[[E01]]");
    expect(vault.resolveToken("[[E01]]")).toBe("Kestrel Studio");
    expect(vault.resolveToken("[[E99]]")).toBeUndefined();
    expect(vault.hasToken("[[E02]]")).toBe(true);
    expect(vault.hasToken("[[E99]]")).toBe(false);
    expect(vault.size).toBe(2);

    // Scales cleanly past E09 -> E10.
    for (let i = 3; i <= 10; i += 1) {
      expect(vault.tokenizeValue(`Account ${i}`)).toBe(`[[E${String(i).padStart(2, "0")}]]`);
    }

    // Empty / whitespace strings are never registered as entities.
    expect(vault.tokenizeValue("")).toBe("");
    expect(vault.tokenizeValue("   ")).toBe("   ");
    expect(vault.size).toBe(10);
  });

  it("supports custom tokenPrefix and rejects unsafe prefixes or invalid maxRows", () => {
    const vault = createPrivacyVault({ tokenPrefix: "ACCT" });
    expect(vault.tokenizeValue("Kestrel Studio")).toBe("[[ACCT01]]");
    expect(vault.rehydrateText("Account [[ACCT01]] rose.")).toBe("Account Kestrel Studio rose.");

    expect(() => createPrivacyVault({ tokenPrefix: "1BAD" })).toThrow(RangeError);
    expect(() => createPrivacyVault({ tokenPrefix: "[BAD" })).toThrow(RangeError);
    expect(() => createPrivacyVault({ tokenPrefix: "TOOLONGPREFIX" })).toThrow(RangeError);
    expect(() => createPrivacyVault({ maxRows: -1 })).toThrow(RangeError);
    expect(() => createPrivacyVault({ maxRows: Number.NaN })).toThrow(RangeError);
    expect(() => createPrivacyVault({ maxRows: 1.9 })).toThrow(RangeError);
    expect(() => createPrivacyVault({ maxRows: Number.POSITIVE_INFINITY })).toThrow(RangeError);
    expect(() => vault.tokenizeDataset(makeAccountQuarterDataset(), { maxRows: 1.9 })).toThrow(
      RangeError,
    );
    expect(() => summarizeAggregatedDataset(makeAccountQuarterDataset(), { maxRows: 1.9 })).toThrow(
      RangeError,
    );
  });

  it("never leaks vault mappings in JSON.stringify(vault), String(vault), or error messages, and preserves JS replacement special tokens ($&, $1, $$)", async () => {
    const vault = createPrivacyVault();
    const specialEntity = "Acme $& $1 $$ $' Corp";
    const tokSpecial = vault.tokenizeValue(specialEntity);
    vault.tokenizeValue("Kestrel Studio");
    vault.tokenizeValue("sarah@kestrel.example");

    expect(Object.isFrozen(vault)).toBe(true);
    const json = JSON.stringify(vault);
    expect(json).toBe('{"type":"ChartpatchPrivacyVault","tokenPrefix":"E","tokenCount":3}');
    expect(json).not.toContain("Kestrel Studio");
    expect(json).not.toContain("sarah@kestrel.example");
    expect(json).not.toContain(specialEntity);
    expect(json).not.toContain("[[E01]]");
    expect(String(vault)).toBe("[ChartpatchPrivacyVault]");
    expect(Object.prototype.toString.call(vault)).toBe("[object ChartpatchPrivacyVault]");

    // Thrown errors never leak registered entities or vault internals.
    let thrownMessage = "";
    try {
      vault.tokenizeDataset(makeAccountQuarterDataset(), { maxRows: 2.5 });
    } catch (err) {
      thrownMessage = err instanceof Error ? err.message : String(err);
    }
    expect(thrownMessage).toContain("integer");
    expect(thrownMessage).not.toContain("Kestrel Studio");
    expect(thrownMessage).not.toContain("sarah@kestrel.example");

    // Special String.prototype.replace patterns ($&, $1, $$, $') round-trip literally.
    const prompt = `Why did ${specialEntity} drop compared to Kestrel Studio?`;
    const sanitized = vault.sanitizeUserPrompt(prompt);
    expect(sanitized).toBe(`Why did ${tokSpecial} drop compared to [[E02]]?`);
    expect(vault.rehydrateText(`Leader: ${tokSpecial} beats [[E02]].`)).toBe(
      `Leader: ${specialEntity} beats Kestrel Studio.`,
    );
    expect(
      await pipeThroughChunks(vault.createRehydrationStream(), [
        ..."Leader: ",
        "[",
        "[E",
        "01]] beats [[E02]].",
      ]),
    ).toBe(`Leader: ${specialEntity} beats Kestrel Studio.`);

    vault.clear();
    expect(vault.size).toBe(0);
    expect(vault.resolveToken("[[E01]]")).toBeUndefined();
    expect(vault.tokenizeValue("Fresh Entity")).toBe("[[E01]]");
  });

  it("sanitizes inbound user prompts longest-match-first, case-insensitively, and word-boundary safely", () => {
    const vault = createPrivacyVault();
    const tAcme = vault.tokenizeValue("Acme");
    const tAcmeCorp = vault.tokenizeValue("Acme Corp");
    const tAnn = vault.tokenizeValue("Ann");
    const tEmail = vault.tokenizeValue("sarah@kestrel.example");
    const tCpp = vault.tokenizeValue("C++");
    const tE01 = vault.tokenizeValue("E01");

    expect(tAcme).toBe("[[E01]]");
    expect(tAcmeCorp).toBe("[[E02]]");
    expect(tAnn).toBe("[[E03]]");
    expect(tEmail).toBe("[[E04]]");
    expect(tCpp).toBe("[[E05]]");
    expect(tE01).toBe("[[E06]]");

    // Longest-match-first: "Acme Corp" wins over "Acme".
    expect(vault.sanitizeUserPrompt("Why did Acme Corp outperform acme in Q4?")).toBe(
      "Why did [[E02]] outperform [[E01]] in Q4?",
    );

    // Partial word prefix: "Acme Corporation" matches "Acme", not inside "Corporation".
    expect(vault.sanitizeUserPrompt("Compare Acme Corporation with AcmeCorp.")).toBe(
      "Compare [[E01]] Corporation with AcmeCorp.",
    );

    // Word-boundary safety: never corrupts "annual" or "planning", does match possessives.
    expect(vault.sanitizeUserPrompt("Check annual planning for Ann's accounts, Ann.")).toBe(
      "Check annual planning for [[E03]]'s accounts, [[E03]].",
    );

    // Emails, punctuation, non-word endings, and already-tokenized references stay safe.
    expect(
      vault.sanitizeUserPrompt("Email sarah@kestrel.example about C++ vs [[E01]] and E01."),
    ).toBe("Email [[E04]] about [[E05]] vs [[E01]] and [[E06]].");
  });
});

describe("createPrivacyVault — tokenizeDataset & magnitude normalization", () => {
  it("computes index, sharePct, per-entity deltaPct, and rank while leaking ZERO real names or exact dollars", () => {
    const dataset = makeAccountQuarterDataset();
    const vault = createPrivacyVault();
    const summary = vault.tokenizeDataset(dataset);

    expect(summary.privacyMode).toBe("pseudonymized-vault");
    expect(summary.magnitudeNormalization).toBe("relative");
    expect(summary.includedRows).toBe(4);
    expect(summary.totalRows).toBe(4);
    expect(summary.truncated).toBe(false);
    expect(summary.tokenizedFields).toEqual(["customer", "contact_email"]);
    expect(summary.normalizedFields).toEqual(["revenue"]);

    // Planted canary verification: ZERO real names, emails, or exact dollar values.
    const serialized = JSON.stringify(summary);
    for (const canary of [
      "Kestrel Studio",
      "Northwind Bio",
      "sarah@kestrel.example",
      "ops@northwind.example",
      "1335627",
      "1010980",
      "890000",
      "893560",
    ]) {
      expect(serialized).not.toContain(canary);
    }

    // Temporal dates remain intact; entities are deterministically tokenized.
    expect(summary.rows[0]?.quarter).toBe("2026-07-01");
    expect(summary.rows[0]?.customer).toBe("[[E01]]");
    expect(summary.rows[1]?.customer).toBe("[[E01]]");
    expect(summary.rows[2]?.customer).toBe("[[E03]]");
    expect(summary.rows[3]?.customer).toBe("[[E03]]");

    // Verify exact analytical math:
    // total = 1335627 + 1010980 + 890000 + 893560 = 4130167, mean = 1032541.75
    // Kestrel Q3 -> Q4 deltaPct = (1010980 - 1335627) / 1335627 * 100 = -24.31%
    // Northwind Q3 -> Q4 deltaPct = (893560 - 890000) / 890000 * 100 = +0.4%
    expect(summary.rows[0]?.revenue).toEqual({
      index: 129.35,
      sharePct: 32.34,
      deltaPct: null,
      rank: 1,
    });
    expect(summary.rows[1]?.revenue).toEqual({
      index: 97.91,
      sharePct: 24.48,
      deltaPct: -24.31,
      rank: 2,
    });
    expect(summary.rows[2]?.revenue).toEqual({
      index: 86.2,
      sharePct: 21.55,
      deltaPct: null,
      rank: 4,
    });
    expect(summary.rows[3]?.revenue).toEqual({
      index: 86.54,
      sharePct: 21.63,
      deltaPct: 0.4,
      rank: 3,
    });
  });

  it("omits sharePct for non-additive measures, partial datasets, or negative values and handles >15-digit decimals safely", () => {
    const avgPartialDataset: ChartDataset = {
      schemaVersion: "1",
      id: "avg-margin",
      grain: "aggregated",
      fields: [
        { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
        {
          id: "avg_order",
          label: "Avg Order",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "avg",
        },
        {
          id: "net_profit",
          label: "Net Profit",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
        {
          id: "exact_ledger",
          label: "Exact Ledger",
          type: "decimal",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
      ],
      rows: [
        {
          account: "Alpha",
          avg_order: 250,
          net_profit: -100,
          exact_ledger: "123456789012345678.99",
        },
        {
          account: "Beta",
          avg_order: 250,
          net_profit: 300,
          exact_ledger: "987654321098765432.11",
        },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
      source: { provider: "custom", retrievedAt: "2026-12-28T12:00:00Z" },
      warnings: [],
    };

    const vault = createPrivacyVault();
    const summary = vault.tokenizeDataset(avgPartialDataset);
    const serialized = JSON.stringify(summary);

    // >15-digit decimals must never leak raw values when normalized.
    expect(serialized).not.toContain("123456789012345678.99");
    expect(serialized).not.toContain("987654321098765432.11");
    expect(summary.rows[0]?.exact_ledger).toBeNull();

    // Ties get competition rank 1, 1; avg measure omits sharePct.
    expect(summary.rows[0]?.avg_order).toEqual({ index: 100, rank: 1 });
    expect(summary.rows[1]?.avg_order).toEqual({ index: 100, rank: 1 });

    // Negative values preserve sign via meanAbs ((100 + 300) / 2 = 200) and omit sharePct.
    expect(summary.rows[0]?.net_profit).toEqual({ index: -50, rank: 2 });
    expect(summary.rows[1]?.net_profit).toEqual({ index: 150, rank: 1 });

    // Genuinely partial completeness fixture omits sharePct even for complete-looking additive nonnegative sums.
    const trulyPartial: ChartDataset = {
      schemaVersion: "1",
      id: "partial-sales",
      grain: "aggregated",
      fields: [
        { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
        {
          id: "revenue",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows: [
        { account: "Alpha", revenue: 300 },
        { account: "Beta", revenue: 100 },
      ],
      completeness: { status: "partial", returnedRows: 2, totalRows: 10, reason: "limit" },
      source: { provider: "custom", retrievedAt: "2026-12-28T12:00:00Z" },
      warnings: [],
    };
    const partialSummary = createPrivacyVault().tokenizeDataset(trulyPartial);
    expect(partialSummary.rows[0]?.revenue).toEqual({ index: 150, rank: 1 });
    expect(partialSummary.rows[1]?.revenue).toEqual({ index: 50, rank: 2 });
    expect(partialSummary.rows[0]?.revenue).not.toHaveProperty("sharePct");
  });

  it("suppresses dataset-relative metrics (sharePct, index, rank) when a decimal measure has mixed-precision unrepresentable values", () => {
    const mixedPrecision: ChartDataset = {
      schemaVersion: "1",
      id: "mixed-decimals",
      grain: "aggregated",
      fields: [
        { id: "account", label: "Account", type: "string", role: "dimension", nullable: false },
        {
          id: "ledger",
          label: "Ledger",
          type: "decimal",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
      ],
      rows: [
        { account: "Small Corp", ledger: "10" },
        { account: "Whale Corp", ledger: "123456789012345678.99" },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
      source: { provider: "custom", retrievedAt: "2026-12-28T12:00:00Z" },
      warnings: [],
    };

    const summary = createPrivacyVault().tokenizeDataset(mixedPrecision);
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain("123456789012345678.99");
    expect(serialized).not.toContain("Small Corp");
    expect(serialized).not.toContain("Whale Corp");
    // Row 0 ("10") must NOT receive a fake 100% share, index 100, or rank 1!
    expect(summary.rows[0]?.ledger).toEqual({ index: null, rank: null });
    expect(summary.rows[0]?.ledger).not.toHaveProperty("sharePct");
    expect(summary.rows[1]?.ledger).toBeNull();
  });

  it("suppresses relative metrics for subnormal, underflowing, and overflowing decimal/numeric values", () => {
    const expanded3eNeg324 = `0.${"0".repeat(323)}3`;
    const expanded7eNeg324 = `0.${"0".repeat(323)}7`;
    const expandedUnderflowZero = `0.${"0".repeat(325)}1`;

    // Expanded decimal strings representing 3e-324 and 7e-324 are valid ChartDataset decimals,
    // yet both coerce to IEEE-754 subnormal 5e-324 (Number.MIN_VALUE).
    const subnormalDataset: ChartDataset = {
      schemaVersion: "1",
      id: "subnormal-decimals",
      grain: "aggregated",
      fields: [
        { id: "month", label: "Month", type: "date", role: "dimension", nullable: false },
        {
          id: "ledger",
          label: "Ledger",
          type: "decimal",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
      ],
      rows: [
        { month: "2026-01-01", ledger: expanded3eNeg324 },
        { month: "2026-02-01", ledger: expanded7eNeg324 },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
      source: { provider: "custom", retrievedAt: "2026-12-28T12:00:00Z" },
      warnings: [],
    };
    expect(validateDataset(subnormalDataset).ok).toBe(true);

    const subnormalSummary = createPrivacyVault().tokenizeDataset(subnormalDataset);
    expect(JSON.stringify(subnormalSummary)).not.toContain(expanded3eNeg324);
    expect(JSON.stringify(subnormalSummary)).not.toContain(expanded7eNeg324);
    // Must be suppressed (null), NEVER bogus 50%/50% shares, tied rank 1, or 0% growth.
    expect(subnormalSummary.rows[0]?.ledger).toBeNull();
    expect(subnormalSummary.rows[1]?.ledger).toBeNull();

    // Scientific notation strings ("3e-324", "7e-324") are equally suppressed if supplied directly.
    const sciSummary = createPrivacyVault().tokenizeDataset({
      ...subnormalDataset,
      id: "subnormal-sci",
      rows: [
        { month: "2026-01-01", ledger: "3e-324" },
        { month: "2026-02-01", ledger: "7e-324" },
      ],
    });
    expect(sciSummary.rows[0]?.ledger).toBeNull();
    expect(sciSummary.rows[1]?.ledger).toBeNull();

    // Mixed normal + subnormal or underflow-to-zero decimals suppress all relative metrics and deltas.
    const mixedSubnormal: ChartDataset = {
      ...subnormalDataset,
      id: "mixed-subnormal",
      rows: [
        { month: "2026-01-01", ledger: "10" },
        { month: "2026-02-01", ledger: "20" },
        { month: "2026-03-01", ledger: expanded3eNeg324 },
        { month: "2026-04-01", ledger: expandedUnderflowZero },
      ],
      completeness: { status: "complete", returnedRows: 4, totalRows: 4 },
    };
    expect(validateDataset(mixedSubnormal).ok).toBe(true);

    const mixedSummary = createPrivacyVault().tokenizeDataset(mixedSubnormal);
    expect(mixedSummary.rows[0]?.ledger).toEqual({ index: null, rank: null, deltaPct: null });
    expect(mixedSummary.rows[0]?.ledger).not.toHaveProperty("sharePct");
    expect(mixedSummary.rows[1]?.ledger).toEqual({ index: null, rank: null, deltaPct: null });
    expect(mixedSummary.rows[1]?.ledger).not.toHaveProperty("sharePct");
    expect(mixedSummary.rows[2]?.ledger).toBeNull();
    expect(mixedSummary.rows[3]?.ledger).toBeNull();

    // Overflowing sums and period deltas (non-finite intermediates) are suppressed rather than producing 0/Infinity/NaN.
    const overflowDataset: ChartDataset = {
      schemaVersion: "1",
      id: "overflow-numbers",
      grain: "aggregated",
      fields: [
        { id: "month", label: "Month", type: "date", role: "dimension", nullable: false },
        {
          id: "sum_overflow",
          label: "Sum Overflow",
          type: "number",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
        {
          id: "delta_overflow",
          label: "Delta Overflow",
          type: "number",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
      ],
      rows: [
        { month: "2026-01-01", sum_overflow: 1e308, delta_overflow: -1e308 },
        { month: "2026-02-01", sum_overflow: 1e308, delta_overflow: 1e308 },
      ],
      completeness: { status: "complete", returnedRows: 2, totalRows: 2 },
      source: { provider: "custom", retrievedAt: "2026-12-28T12:00:00Z" },
      warnings: [],
    };
    const overflowSummary = createPrivacyVault().tokenizeDataset(overflowDataset);
    expect(overflowSummary.rows[0]?.sum_overflow).toEqual({
      index: null,
      deltaPct: null,
      rank: 1,
    });
    expect(overflowSummary.rows[0]?.sum_overflow).not.toHaveProperty("sharePct");
    expect(overflowSummary.rows[1]?.sum_overflow).toEqual({
      index: null,
      deltaPct: 0,
      rank: 1,
    });
    expect(overflowSummary.rows[1]?.sum_overflow).not.toHaveProperty("sharePct");
    expect(overflowSummary.rows[1]?.delta_overflow).toEqual({
      index: null,
      deltaPct: null,
      rank: 1,
    });
  });

  it("suppresses order-dependent period deltas on duplicate temporal buckets and groups consistently across unknown-role categorical fields", () => {
    const makeDupRows = (rows: ChartDataset["rows"]): ChartDataset => ({
      schemaVersion: "1",
      id: "dup-temporal",
      grain: "aggregated",
      fields: [
        { id: "month", label: "Month", type: "date", role: "dimension", nullable: false },
        {
          id: "revenue",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
      ],
      rows,
      completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
      source: { provider: "custom", retrievedAt: "2026-12-28T12:00:00Z" },
      warnings: [],
    });

    const orderA = createPrivacyVault().tokenizeDataset(
      makeDupRows([
        { month: "2026-01-01", revenue: 100 },
        { month: "2026-01-01", revenue: 200 },
        { month: "2026-02-01", revenue: 300 },
      ]),
    );
    const orderB = createPrivacyVault().tokenizeDataset(
      makeDupRows([
        { month: "2026-01-01", revenue: 200 },
        { month: "2026-01-01", revenue: 100 },
        { month: "2026-02-01", revenue: 300 },
      ]),
    );

    // Feb growth is suppressed (null) in both row orders instead of yielding +50% vs +200%.
    expect(
      (orderA.rows[0]?.revenue as { deltaPct?: number | null } | undefined)?.deltaPct,
    ).toBeNull();
    expect(
      (orderA.rows[1]?.revenue as { deltaPct?: number | null } | undefined)?.deltaPct,
    ).toBeNull();
    expect(
      (orderA.rows[2]?.revenue as { deltaPct?: number | null } | undefined)?.deltaPct,
    ).toBeNull();
    expect(
      (orderB.rows[0]?.revenue as { deltaPct?: number | null } | undefined)?.deltaPct,
    ).toBeNull();
    expect(
      (orderB.rows[1]?.revenue as { deltaPct?: number | null } | undefined)?.deltaPct,
    ).toBeNull();
    expect(
      (orderB.rows[2]?.revenue as { deltaPct?: number | null } | undefined)?.deltaPct,
    ).toBeNull();

    // Mixed explicit dimension (`region`) + unknown-role string field (`product`) must group by BOTH.
    const mixedRoleDataset: ChartDataset = {
      schemaVersion: "1",
      id: "region-product",
      grain: "aggregated",
      fields: [
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
        { id: "product", label: "Product", type: "string", role: "unknown", nullable: false },
        { id: "month", label: "Month", type: "date", role: "dimension", nullable: false },
        {
          id: "revenue",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
      ],
      rows: [
        { region: "North", product: "A", month: "2026-01-01", revenue: 100 },
        { region: "North", product: "B", month: "2026-02-01", revenue: 200 },
        { region: "North", product: "A", month: "2026-02-01", revenue: 150 },
      ],
      completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
      source: { provider: "custom", retrievedAt: "2026-12-28T12:00:00Z" },
      warnings: [],
    };
    const grouped = createPrivacyVault().tokenizeDataset(mixedRoleDataset);
    // Product B in Feb has no prior Jan row -> deltaPct is null (not +100% compared to Product A!).
    expect(
      (grouped.rows[0]?.revenue as { deltaPct?: number | null } | undefined)?.deltaPct,
    ).toBeNull();
    expect(
      (grouped.rows[1]?.revenue as { deltaPct?: number | null } | undefined)?.deltaPct,
    ).toBeNull();
    // Product A in Feb compares strictly to Product A in Jan: (150 - 100) / 100 = +50%.
    expect((grouped.rows[2]?.revenue as { deltaPct?: number | null } | undefined)?.deltaPct).toBe(
      50,
    );
  });

  it("enforces maxRows cap, respects normalizeMagnitudes: false, sensitiveFields, and preserveFields", () => {
    const rows = Array.from({ length: 65 }, (_, i) => ({
      customer_id: 10000 + i,
      customer: `Customer_${i + 1}`,
      tier: i % 2 === 0 ? "Enterprise" : "SMB",
      dob: `1990-01-${String((i % 28) + 1).padStart(2, "0")}`,
      revenue: 50000 + i * 1000,
    }));
    const dataset: ChartDataset = {
      schemaVersion: "1",
      id: "many-customers",
      grain: "aggregated",
      fields: [
        {
          id: "customer_id",
          label: "Customer ID",
          type: "number",
          role: "dimension",
          nullable: false,
        },
        { id: "customer", label: "Customer", type: "string", role: "dimension", nullable: false },
        { id: "tier", label: "Tier", type: "string", role: "dimension", nullable: false },
        { id: "dob", label: "Date of Birth", type: "date", role: "dimension", nullable: false },
        {
          id: "revenue",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows,
      completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
      source: { provider: "custom", retrievedAt: "2026-12-28T12:00:00Z" },
      warnings: [],
    };

    // Default maxRows caps at 50 and never leaks rows 51..65.
    const defaultVault = createPrivacyVault();
    const capped = defaultVault.tokenizeDataset(dataset);
    expect(capped.includedRows).toBe(50);
    expect(capped.totalRows).toBe(65);
    expect(capped.truncated).toBe(true);
    // Numeric dimension customer_id & strict PII date dob are tokenized.
    expect(capped.tokenizedFields).toEqual(["customer_id", "customer", "tier", "dob"]);
    expect(JSON.stringify(capped)).not.toContain("Customer_51");
    expect(JSON.stringify(capped)).not.toContain("1990-01-01");

    // Explicit maxRows, preserveFields, sensitiveFields (overrides preserveFields), normalizeMagnitudes: false.
    const customVault = createPrivacyVault({
      maxRows: 3,
      normalizeMagnitudes: false,
      preserveFields: ["tier", "customer"],
      sensitiveFields: ["customer"],
    });
    const custom = customVault.tokenizeDataset(dataset);
    expect(custom.includedRows).toBe(3);
    expect(custom.magnitudeNormalization).toBe("none");
    expect(custom.rows[0]?.tier).toBe("Enterprise");
    expect(custom.rows[0]?.customer).toMatch(/^\[\[E\d+\]\]$/);
    expect(custom.rows[0]?.revenue).toBe(50000);
  });
});

describe("createPrivacyVault — streaming & synchronous re-hydrator", () => {
  it("re-hydrates cleanly across 1-char chunks, every 2-way split, and deterministic pseudo-random chunk splits", async () => {
    const vault = createPrivacyVault();
    vault.tokenizeValue("Kestrel Studio"); // [[E01]]
    vault.tokenizeValue("Northwind Bio"); // [[E02]]

    const input =
      "[[E01]]'s Q4 revenue dropped 24.31%, while [[E02]], remained flat (+0.4%). Adjacent: [[E01]][[E02]].";
    const expected =
      "Kestrel Studio's Q4 revenue dropped 24.31%, while Northwind Bio, remained flat (+0.4%). Adjacent: Kestrel StudioNorthwind Bio.";

    expect(vault.rehydrateText(input)).toBe(expected);

    // 1-character-at-a-time streaming.
    const oneChar = await pipeThroughChunks(vault.createRehydrationStream(), [...input]);
    expect(oneChar).toBe(expected);

    // Every single 2-chunk split point across the entire string.
    for (let split = 0; split <= input.length; split += 1) {
      const result = await pipeThroughChunks(vault.createRehydrationStream(), [
        input.slice(0, split),
        input.slice(split),
      ]);
      expect(result).toBe(expected);
    }

    // 30 deterministic pseudo-random chunkings.
    let seed = 1337;
    const nextInt = (max: number) => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed % max) + 1;
    };
    for (let trial = 0; trial < 30; trial += 1) {
      const chunks: string[] = [];
      let pos = 0;
      while (pos < input.length) {
        const size = nextInt(5);
        chunks.push(input.slice(pos, pos + size));
        pos += size;
      }
      expect(await pipeThroughChunks(vault.createRehydrationStream(), chunks)).toBe(expected);
    }
  });

  it("handles false-start brackets, restarted delimiters, overlong digit runs, and dangling stream tails", async () => {
    const vault = createPrivacyVault();
    vault.tokenizeValue("Kestrel Studio"); // [[E01]]
    vault.tokenizeValue("Northwind Bio"); // [[E02]]

    const cases: [string, string][] = [
      ["[not a token] stays verbatim", "[not a token] stays verbatim"],
      ["[[foo bar stays verbatim", "[[foo bar stays verbatim"],
      ["[[E]] has zero digits", "[[E]] has zero digits"],
      ["[[E01]x single close bracket", "[[E01]x single close bracket"],
      ["[[[E01]] extra leading bracket", "[Kestrel Studio extra leading bracket"],
      ["[[[[E01]] two extra brackets", "[[Kestrel Studio two extra brackets"],
      ["[[E0[[E01]] restarted prefix", "[[E0Kestrel Studio restarted prefix"],
      ["[[E01][[E02]] single close then token", "[[E01]Northwind Bio single close then token"],
      ["[[E1234567]] exceeds 6 digits", "[[E1234567]] exceeds 6 digits"],
      ["Dangling tail [[E01", "Dangling tail [[E01"],
      ["Dangling bracket [", "Dangling bracket ["],
      ["Dangling close [[E01]", "Dangling close [[E01]"],
    ];

    for (const [raw, expected] of cases) {
      expect(vault.rehydrateText(raw), raw).toBe(expected);
      expect(await pipeThroughChunks(vault.createRehydrationStream(), [...raw]), raw).toBe(
        expected,
      );
    }
  });

  it("fails closed on hallucinated/unknown tokens across placeholder, strip, and keep policies", async () => {
    const vault = createPrivacyVault();
    vault.tokenizeValue("Kestrel Studio"); // [[E01]]

    const text = "[[E01]] led while [[E99]] and [[E42]] lagged.";
    expect(vault.rehydrateText(text)).toBe(
      "Kestrel Studio led while [redacted entity] and [redacted entity] lagged.",
    );
    expect(
      await pipeThroughChunks(
        vault.createRehydrationStream({
          onUnknownToken: "placeholder",
          unknownTokenPlaceholder: "[unknown account]",
        }),
        ["[", "[E", "01", "]]", " led while [", "[E9", "9]] and [[E42]] lagged."],
      ),
    ).toBe("Kestrel Studio led while [unknown account] and [unknown account] lagged.");

    expect(vault.rehydrateText(text, { onUnknownToken: "strip" })).toBe(
      "Kestrel Studio led while  and  lagged.",
    );
    expect(vault.rehydrateText(text, { onUnknownToken: "keep" })).toBe(
      "Kestrel Studio led while [[E99]] and [[E42]] lagged.",
    );

    // Even an empty vault fails closed on hallucinated tokens without crashing.
    const emptyVault = createPrivacyVault();
    expect(emptyVault.rehydrateText("Hallucinated [[E01]]")).toBe("Hallucinated [redacted entity]");
  });
});

describe("summarizeChartToolResult — canary leak proof & aggregated-only guards", () => {
  it("blocks every planted name, email, dollar amount, label, and source canary in pseudonymized-vault mode", () => {
    const dataset = makeAccountQuarterDataset({
      warnings: [
        {
          code: "mixed-column-types",
          message: "CANARY_WARN_PROSE_888",
          fieldId: "revenue",
        },
      ],
    });
    const result = buildChartToolResult(dataset, { resultId: "vault-canary-1" });
    expect(result.status).toBe("complete");

    const vault = createPrivacyVault();
    const summary = summarizeChartToolResult(result, {
      privacyMode: "pseudonymized-vault",
      vault,
    });

    expect(summary.privacyMode).toBe("pseudonymized-vault");
    expect(summary.tokenizedData?.rows).toHaveLength(4);
    expect(summary.tokenizedData?.magnitudeNormalization).toBe("relative");

    const serialized = JSON.stringify(summary);
    for (const canary of [
      "Kestrel Studio",
      "Northwind Bio",
      "sarah@kestrel.example",
      "ops@northwind.example",
      "1335627",
      "1010980",
      "890000",
      "893560",
      "Customer Name",
      "Primary Email",
      "CANARY_SOURCE_SECRET_777",
      "CANARY_WARN_PROSE_888",
    ]) {
      expect(serialized).not.toContain(canary);
    }

    // Tokens can be re-hydrated back to exact real entities on the server.
    const modelNarrative = "[[E01]] fell 24.31% while [[E03]] rose 0.4%.";
    expect(vault.rehydrateText(modelNarrative)).toBe(
      "Kestrel Studio fell 24.31% while Northwind Bio rose 0.4%.",
    );
  });

  it("enforces PII column stripping, inline email/SSN redaction, row cap, and raw-grain refusal in aggregated-only mode", () => {
    const dataset: ChartDataset = {
      schemaVersion: "1",
      id: "regional-agg",
      grain: "aggregated",
      fields: [
        { id: "region", label: "Region", type: "string", role: "dimension", nullable: false },
        { id: "email", label: "Email", type: "string", role: "dimension", nullable: false },
        { id: "phone", label: "Phone", type: "string", role: "dimension", nullable: false },
        { id: "ssn", label: "SSN", type: "string", role: "dimension", nullable: false },
        { id: "col_x", label: "Customer Name", type: "string", role: "dimension", nullable: false },
        { id: "notes", label: "Segment Notes", type: "string", role: "dimension", nullable: false },
        {
          id: "customer_count",
          label: "Customer Count",
          type: "number",
          role: "measure",
          nullable: false,
          aggregation: "count",
        },
        {
          id: "emails_sent",
          label: "Emails Sent",
          type: "number",
          role: "measure",
          nullable: false,
          aggregation: "sum",
        },
        {
          id: "revenue",
          label: "Revenue",
          type: "number",
          role: "measure",
          nullable: false,
          unit: "currency",
          currency: "USD",
          aggregation: "sum",
        },
      ],
      rows: [
        {
          region: "North",
          email: "sarah@kestrel.example",
          phone: "555-0100",
          ssn: "123-45-6789",
          col_x: "Kestrel Studio",
          notes: "Escalated by leak@corp.example (123-45-6789)",
          customer_count: 12,
          emails_sent: 4200,
          revenue: 500000,
        },
        {
          region: "South",
          email: "ops@northwind.example",
          phone: "555-0199",
          ssn: "987-65-4321",
          col_x: "Northwind Bio",
          notes: "Standard tier",
          customer_count: 8,
          emails_sent: 2900,
          revenue: 320000,
        },
        {
          region: "West",
          email: "west@acme.example",
          phone: "555-0142",
          ssn: "111-22-3333",
          col_x: "Acme Corp",
          notes: "Growth tier",
          customer_count: 15,
          emails_sent: 5100,
          revenue: 610000,
        },
      ],
      completeness: { status: "complete", returnedRows: 3, totalRows: 3 },
      source: { provider: "custom", retrievedAt: "2026-12-28T12:00:00Z" },
      warnings: [],
    };

    const result = buildChartToolResult(dataset, { resultId: "agg-1" });
    const summary = summarizeChartToolResult(result, {
      privacyMode: "aggregated-only",
      maxRows: 2,
    });

    expect(summary.privacyMode).toBe("aggregated-only");
    expect(summary.aggregatedData?.rowsIncluded).toBe(true);
    expect(summary.aggregatedData?.includedRows).toBe(2);
    expect(summary.aggregatedData?.totalRows).toBe(3);
    expect(summary.aggregatedData?.truncated).toBe(true);
    expect(summary.aggregatedData?.strippedFields).toEqual(["email", "phone", "ssn", "col_x"]);

    const serialized = JSON.stringify(summary);
    for (const secret of [
      "sarah@kestrel.example",
      "ops@northwind.example",
      "leak@corp.example",
      "555-0100",
      "123-45-6789",
      "Kestrel Studio",
      "West",
      "610000",
    ]) {
      expect(serialized).not.toContain(secret);
    }

    // Retained non-PII dimensions & numeric aggregate measures (including `emails_sent` and `customer_count`) are present.
    expect(summary.aggregatedData?.rows[0]).toEqual({
      region: "North",
      notes: "Escalated by [redacted] ([redacted])",
      customer_count: 12,
      emails_sent: 4200,
      revenue: 500000,
    });

    // Raw grain datasets are refused by default in aggregated-only mode.
    const rawDataset: ChartDataset = { ...dataset, grain: "raw" };
    const blocked = summarizeAggregatedDataset(rawDataset);
    expect(blocked.rowsIncluded).toBe(false);
    expect(blocked.refusalReason).toBe("raw-grain-blocked");
    expect(blocked.rows).toEqual([]);
    expect(blocked.includedRows).toBe(0);

    // Explicit opt-in allowRawGrain still enforces PII column stripping and row cap.
    const optedIn = summarizeAggregatedDataset(rawDataset, { allowRawGrain: true, maxRows: 1 });
    expect(optedIn.rowsIncluded).toBe(true);
    expect(optedIn.rows).toHaveLength(1);
    expect(optedIn.strippedFields).toEqual(["email", "phone", "ssn", "col_x"]);
  });
});

describe("chartSystemPrompt & chartToolDescription privacy modes", () => {
  it("instructs verbatim token preservation and relative analytics in pseudonymized-vault mode", () => {
    const prompt = chartSystemPrompt({ privacyMode: "pseudonymized-vault" });
    expect(prompt).toContain("[[E01]]");
    expect(prompt).toMatch(/preserve every vault token verbatim/i);
    expect(prompt).toMatch(/never alter/i);
    expect(prompt).toMatch(/relative shares, deltas, indices, and ranks/i);

    const customPrefixPrompt = chartSystemPrompt({
      toolName: "analyze",
      privacyMode: "pseudonymized-vault",
      tokenPrefix: "ACCT",
    });
    expect(customPrefixPrompt).toContain("`analyze` tool");
    expect(customPrefixPrompt).toContain("[[ACCT01]]");

    const aggPrompt = chartSystemPrompt({ privacyMode: "aggregated-only" });
    expect(aggPrompt).toMatch(/PII-stripped aggregated summary rows/i);

    const vaultDesc = chartToolDescription({ privacyMode: "pseudonymized-vault" });
    expect(vaultDesc).toContain("[[E01]]");
    expect(vaultDesc).toMatch(/Never supply, invent, or copy data rows/);

    const customVaultDesc = chartToolDescription({
      privacyMode: "pseudonymized-vault",
      tokenPrefix: "ACCT",
    });
    expect(customVaultDesc).toContain("[[ACCT01]]");
    expect(customVaultDesc).not.toContain("[[E01]]");
    expect(() =>
      chartToolDescription({ privacyMode: "pseudonymized-vault", tokenPrefix: "1BAD" }),
    ).toThrow(RangeError);
    expect(() =>
      chartSystemPrompt({ privacyMode: "pseudonymized-vault", tokenPrefix: "[BAD" }),
    ).toThrow(RangeError);

    const aggDesc = chartToolDescription({ privacyMode: "aggregated-only" });
    expect(aggDesc).toMatch(/PII-stripped aggregated summary rows/i);
    expect(aggDesc).toMatch(/Never supply, invent, or copy data rows/);

    // Regression: zero-arg overload preserves assignability to `(datasetId: string) => string`
    // and runtime guard falls back safely on non-object arguments.
    const defaultDesc = chartToolDescription();
    const describeTool: (datasetId: string) => string = chartToolDescription;
    expect(describeTool("ds_123")).toBe(defaultDesc);
    expect(describeTool("ds_123")).toContain("You see field metadata only.");
    expect(chartToolDescription(null as never)).toBe(defaultDesc);
    expect(chartToolDescription([] as never)).toBe(defaultDesc);
  });
});
