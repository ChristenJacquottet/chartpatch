import type { ChartDataset } from "@chartpatch/core";
import {
  convertToModelMessages,
  generateText,
  InvalidToolInputError,
  NoSuchToolError,
  ToolChoiceViolationError,
  type ToolSet,
  type UIMessage,
  wrapLanguageModel,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { Model } from "./providers.ts";

export {
  anthropicModel,
  type FetchLike,
  gatewayModel,
  geminiModel,
  type LanguageModelV4,
  type Model,
  openaiModel,
  PROVIDERS,
  type ProviderAdapterOptions,
  type ProviderName,
  type ResolvedLiveModel,
  type ResolveLiveModelOverrides,
  redactSecrets,
  resolveLiveModel,
} from "./providers.ts";

export type Trace = { tool: string; prompt: unknown; tools: unknown; choice: unknown }[];
export class RowExposure extends Error {}

// Only model decisions are scripted. Both modes use the same AI SDK and actual tool implementations.
export function scriptedModel(next: () => { name: string; input: unknown }, offset = 0) {
  let step = offset;
  return new MockLanguageModelV4({
    doGenerate: async () => {
      const { name, input } = next();
      return {
        content: [
          {
            type: "tool-call",
            toolCallId: `call-${++step}`,
            toolName: name,
            input: JSON.stringify(input),
          },
        ],
        finishReason: { unified: "tool-calls", raw: undefined },
        usage: {
          inputTokens: {
            total: undefined,
            noCache: undefined,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: undefined, text: undefined, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
}

// Synthetic datasets use long, distinctive strings and numbers so substring checks are meaningful.
export function leakedCells(dataset: ChartDataset, messages: unknown) {
  const text = JSON.stringify(messages);
  return dataset.rows
    .flatMap((row) => Object.values(row).map(String))
    .filter((cell) => text.includes(cell));
}

export function question(text: string): UIMessage {
  return { role: "user", id: crypto.randomUUID(), parts: [{ type: "text", text }] };
}

// One model decision per step. Only server-owned UI messages may be replayed.
export async function invoke(
  model: Model,
  tools: ToolSet,
  uiMessages: UIMessage[],
  toolName: "query" | "chart",
  system: string,
  trace: Trace,
  dataset?: ChartDataset,
) {
  const messages = await convertToModelMessages(uiMessages, { tools });
  const run = await generateText({
    model: wrapLanguageModel({
      model,
      middleware: {
        wrapGenerate: async ({ params, doGenerate }) => {
          const request = {
            tool: toolName,
            prompt: params.prompt,
            tools: params.tools,
            choice: params.toolChoice,
          };
          trace.push(request);
          if (dataset && leakedCells(dataset, request).length)
            throw new RowExposure("Synthetic row reached the model boundary.");
          const response = await doGenerate();
          const calls = response.content.filter((c) => c.type === "tool-call");
          if (calls.length > 1 || calls.some((c) => c.toolName !== toolName)) {
            throw new Error("Expected one call to the selected tool.");
          }
          return response;
        },
      },
    }),
    tools,
    messages,
    system,
    toolChoice: { type: "tool", toolName },
    activeTools: [toolName],
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(30_000),
  }).catch((error: unknown) => {
    if (
      ToolChoiceViolationError.isInstance(error) ||
      InvalidToolInputError.isInstance(error) ||
      NoSuchToolError.isInstance(error)
    ) {
      return undefined;
    }
    throw error;
  });
  const result = run?.toolResults[0];
  if (!result) return undefined;
  const { toolCallId, input, output } = result;
  uiMessages.push({
    role: "assistant",
    id: toolCallId,
    parts: [{ type: `tool-${toolName}`, toolCallId, state: "output-available", input, output }],
  });
  return { input, output };
}
