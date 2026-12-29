import {
  buildChartToolResult,
  type ChartToolResult,
  type ChartToolResultSummary,
} from "@chartpatch/agent";
import type { ChartDataset } from "@chartpatch/core";
import { convertToModelMessages, generateText, isStepCount, streamText, type UIMessage } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { describe, expect, it } from "vitest";
import { chartTool, createPrivacyVault } from "../src/index.js";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function enterpriseDataset(overrides: Partial<ChartDataset> = {}): ChartDataset {
  const rows = overrides.rows ?? [
    {
      quarter: "2026-07-01",
      customer: "Kestrel Studio",
      contact_email: "sarah@kestrel.example",
      region: "North",
      revenue: 1335627,
    },
    {
      quarter: "2026-10-01",
      customer: "Kestrel Studio",
      contact_email: "sarah@kestrel.example",
      region: "North",
      revenue: 1010980,
    },
    {
      quarter: "2026-07-01",
      customer: "Northwind Bio",
      contact_email: "ops@northwind.example",
      region: "West",
      revenue: 890000,
    },
    {
      quarter: "2026-10-01",
      customer: "Northwind Bio",
      contact_email: "ops@northwind.example",
      region: "West",
      revenue: 893560,
    },
  ];
  return {
    schemaVersion: "1",
    id: "enterprise-q4",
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
        label: "Contact Email",
        type: "string",
        role: "dimension",
        nullable: false,
      },
      {
        id: "region",
        label: "Region",
        type: "string",
        role: "dimension",
        nullable: false,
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
    completeness: { status: "complete", returnedRows: rows.length, totalRows: rows.length },
    source: { provider: "custom", retrievedAt: "2026-12-28T12:00:00Z" },
    warnings: [],
    ...overrides,
    rows,
  };
}

const CANARIES = [
  "Kestrel Studio",
  "Northwind Bio",
  "sarah@kestrel.example",
  "ops@northwind.example",
  "1335627",
  "1010980",
  "890000",
  "893560",
];

describe("chartTool privacyMode integration", () => {
  it("defaults to strict-zero-row when privacyMode is completely omitted (live and replay)", async () => {
    const ds = enterpriseDataset();
    const vault = createPrivacyVault();
    const defaultTool = chartTool({
      resolveDataset: (id) => (id === ds.id ? ds : null),
    });
    const omittedModeWithVault = chartTool({
      resolveDataset: (id) => (id === ds.id ? ds : null),
      vault,
    });

    let step = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        step += 1;
        if (step === 1) {
          return {
            content: [
              {
                type: "tool-call",
                toolCallId: "default-call-1",
                toolName: "chart",
                input: JSON.stringify({ datasetId: ds.id }),
              },
            ],
            finishReason: { unified: "tool-calls", raw: undefined },
            usage,
            warnings: [],
          };
        }
        return {
          content: [{ type: "text", text: "Chart ready." }],
          finishReason: { unified: "stop", raw: undefined },
          usage,
          warnings: [],
        };
      },
    });

    await generateText({
      model,
      tools: { chart: defaultTool },
      prompt: "Show Q4 revenue.",
      stopWhen: isStepCount(2),
    });
    const livePrompts = JSON.stringify(model.doGenerateCalls.map((c) => c.prompt));
    for (const canary of CANARIES) {
      expect(livePrompts).not.toContain(canary);
    }
    expect(livePrompts).not.toContain("tokenizedData");
    expect(livePrompts).not.toContain("aggregatedData");
    expect(livePrompts).not.toContain("privacyMode");

    const stored = buildChartToolResult(ds, { resultId: "default-1" });
    const uiMessages: UIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "Show Q4 revenue." }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-chart",
            toolCallId: "default-1",
            state: "output-available",
            input: { datasetId: ds.id },
            output: stored,
          } as never,
        ],
      },
    ];

    for (const toolInstance of [defaultTool, omittedModeWithVault]) {
      const replayed = await convertToModelMessages(uiMessages, {
        tools: { chart: toolInstance },
      });
      const text = JSON.stringify(replayed);
      for (const canary of CANARIES) {
        expect(text).not.toContain(canary);
      }
      expect(text).not.toContain("tokenizedData");
      expect(text).not.toContain("aggregatedData");
      expect(text).not.toContain("privacyMode");
    }
    expect(vault.size).toBe(0);
  });

  it("keeps strict-zero-row when explicitly set even if a vault is passed", async () => {
    const ds = enterpriseDataset();
    const vault = createPrivacyVault();
    const t = chartTool({
      resolveDataset: (id) => (id === ds.id ? ds : null),
      privacyMode: "strict-zero-row",
      vault,
    });

    const stored = buildChartToolResult(ds, { resultId: "strict-1" });
    const uiMessages: UIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "Show Q4 revenue." }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-chart",
            toolCallId: "strict-1",
            state: "output-available",
            input: { datasetId: ds.id },
            output: stored,
          } as never,
        ],
      },
    ];

    const replayed = await convertToModelMessages(uiMessages, { tools: { chart: t } });
    const text = JSON.stringify(replayed);
    for (const canary of CANARIES) {
      expect(text).not.toContain(canary);
    }
    expect(text).not.toContain("tokenizedData");
    expect(text).not.toContain("aggregatedData");
    expect(vault.size).toBe(0);
  });

  it("pseudonymized-vault strips real entities and dollars from toModelOutput, enforces replay safety, sanitizes follow-ups, and re-hydrates streams", async () => {
    const ds = enterpriseDataset();
    const vault = createPrivacyVault();
    let seenSummary: ChartToolResultSummary | undefined;

    let step = 0;
    const model = new MockLanguageModelV4({
      doGenerate: async ({ prompt }) => {
        step += 1;
        if (step === 1) {
          return {
            content: [
              {
                type: "tool-call",
                toolCallId: "call-vault-1",
                toolName: "chart",
                input: JSON.stringify({ datasetId: ds.id }),
              },
            ],
            finishReason: { unified: "tool-calls", raw: undefined },
            usage,
            warnings: [],
          };
        }
        const toolMsg = prompt.find((m) => m.role === "tool");
        const part = toolMsg?.content[0];
        if (part?.type === "tool-result" && part.output.type === "json") {
          seenSummary = part.output.value as unknown as ChartToolResultSummary;
        }
        const firstCustomerToken = String(seenSummary?.tokenizedData?.rows[0]?.customer ?? "");
        const delta = (
          seenSummary?.tokenizedData?.rows[1]?.revenue as { deltaPct?: number } | undefined
        )?.deltaPct;
        return {
          content: [
            {
              type: "text",
              text: `${firstCustomerToken} dropped ${delta}% in Q4 while [[E99]] is unknown.`,
            },
          ],
          finishReason: { unified: "stop", raw: undefined },
          usage,
          warnings: [],
        };
      },
    });

    const tool = chartTool({
      resolveDataset: (id) => (id === ds.id ? ds : null),
      privacyMode: "pseudonymized-vault",
      vault,
    });

    const run = await generateText({
      model,
      tools: { chart: tool },
      prompt: "Chart Q4 account revenue and explain why it moved.",
      stopWhen: isStepCount(2),
    });

    // 1. UI receives the complete, exact dataset with real entities and raw dollars.
    const uiOutput = run.steps[0]?.toolResults[0]?.output as ChartToolResult;
    expect(uiOutput.status).toBe("complete");
    if (uiOutput.status === "complete") {
      expect(uiOutput.dataset.rows[0]?.customer).toBe("Kestrel Studio");
      expect(uiOutput.dataset.rows[0]?.revenue).toBe(1335627);
    }

    // 2. Model saw ZERO real entity names, emails, or exact dollar values.
    const modelPrompts = JSON.stringify(model.doGenerateCalls.map((c) => c.prompt));
    for (const canary of CANARIES) {
      expect(modelPrompts).not.toContain(canary);
    }
    expect(seenSummary?.privacyMode).toBe("pseudonymized-vault");
    expect(seenSummary?.tokenizedData?.rows[0]?.customer).toBe("[[E01]]");

    // 3. Re-hydrating model text restores real entity name and fails closed on hallucinated [[E99]].
    expect(vault.rehydrateText(run.text)).toBe(
      "Kestrel Studio dropped -24.31% in Q4 while [redacted entity] is unknown.",
    );

    // 4. Follow-up user prompt sanitization + replay enforcement via convertToModelMessages.
    const sanitizedFollowUp = vault.sanitizeUserPrompt(
      "Why did Kestrel Studio fall faster than Northwind Bio?",
    );
    expect(sanitizedFollowUp).not.toContain("Kestrel Studio");
    expect(sanitizedFollowUp).not.toContain("Northwind Bio");
    expect(sanitizedFollowUp).toContain("[[E01]]");

    const uiMessages: UIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "Chart Q4 account revenue." }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-chart",
            toolCallId: "call-vault-1",
            state: "output-available",
            input: { datasetId: ds.id },
            output: uiOutput,
          } as never,
        ],
      },
      { id: "u2", role: "user", parts: [{ type: "text", text: sanitizedFollowUp }] },
    ];
    const replayed = await convertToModelMessages(uiMessages, { tools: { chart: tool } });
    const replayedText = JSON.stringify(replayed);
    for (const canary of CANARIES) {
      expect(replayedText).not.toContain(canary);
    }
    expect(replayedText).toContain("[[E01]]");

    // 5. End-to-end streamText + vault.createRehydrationStream() with arbitrary chunk splits.
    const streamModel = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: "text-start", id: "t1" },
            { type: "text-delta", id: "t1", delta: "[" },
            { type: "text-delta", id: "t1", delta: "[E" },
            { type: "text-delta", id: "t1", delta: "01" },
            { type: "text-delta", id: "t1", delta: "]]'s drop led Q4 while [[" },
            { type: "text-delta", id: "t1", delta: "E99]] was redacted." },
            { type: "text-end", id: "t1" },
            { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
          ],
        }),
      }),
    });

    const streamed = streamText({
      model: streamModel,
      prompt: sanitizedFollowUp,
    });
    const reader = streamed.textStream.pipeThrough(vault.createRehydrationStream()).getReader();
    let rehydratedStream = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      rehydratedStream += value;
    }
    expect(rehydratedStream).toBe(
      "Kestrel Studio's drop led Q4 while [redacted entity] was redacted.",
    );
  });

  it("auto-creates a deterministic per-tool vault when privacyMode is pseudonymized-vault without an explicit vault", async () => {
    const ds = enterpriseDataset();
    const t = chartTool({
      resolveDataset: (id) => (id === ds.id ? ds : null),
      privacyMode: "pseudonymized-vault",
    });
    const stored = buildChartToolResult(ds, { resultId: "auto-vault-1" });
    const uiMessages: UIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "Chart it." }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-chart",
            toolCallId: "auto-vault-1",
            state: "output-available",
            input: { datasetId: ds.id },
            output: stored,
          } as never,
        ],
      },
    ];

    const first = JSON.stringify(await convertToModelMessages(uiMessages, { tools: { chart: t } }));
    const second = JSON.stringify(
      await convertToModelMessages(uiMessages, { tools: { chart: t } }),
    );
    expect(first).toBe(second);
    expect(first).toContain("[[E01]]");
    for (const canary of CANARIES) {
      expect(first).not.toContain(canary);
    }

    // Custom vault tokenPrefix threads consistently into chartTool's generated description.
    const customVault = createPrivacyVault({ tokenPrefix: "ACCT" });
    const customTool = chartTool({
      resolveDataset: (id) => (id === ds.id ? ds : null),
      privacyMode: "pseudonymized-vault",
      vault: customVault,
    });
    expect(customTool.description).toContain("[[ACCT01]]");
    expect(customTool.description).not.toContain("[[E01]]");
  });

  it("aggregated-only enforces row cap, strips PII columns, and blocks raw grain on live and replay paths", async () => {
    const ds = enterpriseDataset();
    const rawDs = enterpriseDataset({ id: "enterprise-raw", grain: "raw" });
    const t = chartTool({
      resolveDataset: (id) => (id === ds.id ? ds : id === rawDs.id ? rawDs : null),
      privacyMode: "aggregated-only",
      maxRows: 2,
    });

    // 1. Live generation path: aggregated dataset enforces row cap and PII column stripping.
    let liveStep = 0;
    let seenAggSummary: ChartToolResultSummary | undefined;
    const liveModel = new MockLanguageModelV4({
      doGenerate: async ({ prompt }) => {
        liveStep += 1;
        if (liveStep === 1) {
          return {
            content: [
              {
                type: "tool-call",
                toolCallId: "agg-live-1",
                toolName: "chart",
                input: JSON.stringify({ datasetId: ds.id }),
              },
            ],
            finishReason: { unified: "tool-calls", raw: undefined },
            usage,
            warnings: [],
          };
        }
        const toolMsg = prompt.find((m) => m.role === "tool");
        const part = toolMsg?.content[0];
        if (part?.type === "tool-result" && part.output.type === "json") {
          seenAggSummary = part.output.value as unknown as ChartToolResultSummary;
        }
        return {
          content: [{ type: "text", text: "North region revenue summarized." }],
          finishReason: { unified: "stop", raw: undefined },
          usage,
          warnings: [],
        };
      },
    });

    const aggRun = await generateText({
      model: liveModel,
      tools: { chart: t },
      prompt: "Summarize Q4 aggregated revenue.",
      stopWhen: isStepCount(2),
    });

    // UI still receives complete, unstripped dataset.
    const aggUiOutput = aggRun.steps[0]?.toolResults[0]?.output as ChartToolResult;
    expect(aggUiOutput.status).toBe("complete");
    if (aggUiOutput.status === "complete") {
      expect(aggUiOutput.dataset.rows).toHaveLength(4);
      expect(aggUiOutput.dataset.rows[0]?.customer).toBe("Kestrel Studio");
    }

    const liveAggPrompts = JSON.stringify(liveModel.doGenerateCalls.map((c) => c.prompt));
    expect(liveAggPrompts).not.toContain("Kestrel Studio");
    expect(liveAggPrompts).not.toContain("Northwind Bio");
    expect(liveAggPrompts).not.toContain("sarah@kestrel.example");
    expect(liveAggPrompts).not.toContain("ops@northwind.example");
    expect(liveAggPrompts).not.toContain("890000");
    expect(liveAggPrompts).toContain('"privacyMode":"aggregated-only"');
    expect(liveAggPrompts).toContain('"North"');
    expect(liveAggPrompts).toContain("1335627");
    expect(seenAggSummary?.privacyMode).toBe("aggregated-only");
    expect(seenAggSummary?.aggregatedData?.rowsIncluded).toBe(true);
    expect(seenAggSummary?.aggregatedData?.includedRows).toBe(2);
    expect(seenAggSummary?.aggregatedData?.truncated).toBe(true);
    expect(seenAggSummary?.aggregatedData?.strippedFields).toEqual(["customer", "contact_email"]);

    // 2. Live generation path: raw grain dataset refuses row inclusion completely.
    let rawLiveStep = 0;
    const rawLiveModel = new MockLanguageModelV4({
      doGenerate: async () => {
        rawLiveStep += 1;
        if (rawLiveStep === 1) {
          return {
            content: [
              {
                type: "tool-call",
                toolCallId: "raw-live-1",
                toolName: "chart",
                input: JSON.stringify({ datasetId: rawDs.id }),
              },
            ],
            finishReason: { unified: "tool-calls", raw: undefined },
            usage,
            warnings: [],
          };
        }
        return {
          content: [{ type: "text", text: "Raw rows withheld." }],
          finishReason: { unified: "stop", raw: undefined },
          usage,
          warnings: [],
        };
      },
    });

    await generateText({
      model: rawLiveModel,
      tools: { chart: t },
      prompt: "Summarize raw Q4 dataset.",
      stopWhen: isStepCount(2),
    });
    const rawLivePrompts = JSON.stringify(rawLiveModel.doGenerateCalls.map((c) => c.prompt));
    expect(rawLivePrompts).toContain('"raw-grain-blocked"');
    expect(rawLivePrompts).not.toContain("1335627");
    expect(rawLivePrompts).not.toContain("Kestrel Studio");
    expect(rawLivePrompts).not.toContain("sarah@kestrel.example");

    // 3. Replay path: convertToModelMessages enforces the same aggregated-only and raw-grain rules.
    const stored = buildChartToolResult(ds, { resultId: "agg-replay-1" });
    const uiMessages: UIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "Chart it." }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-chart",
            toolCallId: "agg-replay-1",
            state: "output-available",
            input: { datasetId: ds.id },
            output: stored,
          } as never,
        ],
      },
    ];
    const replayed = JSON.stringify(
      await convertToModelMessages(uiMessages, { tools: { chart: t } }),
    );

    // Stripped PII columns & rows beyond cap never appear.
    expect(replayed).not.toContain("Kestrel Studio");
    expect(replayed).not.toContain("Northwind Bio");
    expect(replayed).not.toContain("sarah@kestrel.example");
    expect(replayed).not.toContain("890000");
    // Allowed aggregate dimensions/measures within cap DO appear.
    expect(replayed).toContain('"privacyMode":"aggregated-only"');
    expect(replayed).toContain('"North"');
    expect(replayed).toContain("1335627");

    // Raw grain dataset blocks row inclusion completely on replay.
    const rawResult = buildChartToolResult(rawDs, { resultId: "raw-1" });
    const rawMessages: UIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "Chart raw." }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-chart",
            toolCallId: "raw-1",
            state: "output-available",
            input: { datasetId: rawDs.id },
            output: rawResult,
          } as never,
        ],
      },
    ];
    const rawReplayed = JSON.stringify(
      await convertToModelMessages(rawMessages, { tools: { chart: t } }),
    );
    expect(rawReplayed).toContain('"raw-grain-blocked"');
    expect(rawReplayed).not.toContain("1335627");
  });
});
