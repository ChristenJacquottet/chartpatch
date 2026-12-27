import { createGateway, type wrapLanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";

export type Model = Parameters<typeof wrapLanguageModel>[0]["model"];
type ModelV4 = Extract<Model, { specificationVersion: "v4" }>;
type CallOptions = Parameters<ModelV4["doGenerate"]>[0];
type GenerateResult = Awaited<ReturnType<ModelV4["doGenerate"]>>;
type PromptMessage = CallOptions["prompt"][number];
type FunctionTool = Extract<NonNullable<CallOptions["tools"]>[number], { type: "function" }>;

export type ProviderId = "scripted" | "openai" | "anthropic" | "gemini" | "gateway";

export interface ProviderConfig {
  provider: ProviderId;
  model: string;
  live: boolean;
  apiKey?: string;
  baseUrl?: string;
}

const DEFAULT_MODELS: Record<Exclude<ProviderId, "scripted">, string> = {
  openai: "gpt-4.1-mini",
  anthropic: "claude-sonnet-4-20250514",
  gemini: "gemini-2.5-flash",
  gateway: "openai/gpt-4.1-mini",
};

const EMPTY_USAGE: GenerateResult["usage"] = {
  inputTokens: {
    total: undefined,
    noCache: undefined,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: undefined, text: undefined, reasoning: undefined },
};

const SECRET_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9._~+/-]{8,}/gi,
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bAIza[0-9A-Za-z_-]{16,}\b/g,
  /(api[_-]?key|authorization|x-api-key|x-goog-api-key)\s*[:=]\s*[^\s,;]+/gi,
];

/** Strip credentials and upstream bodies before logging or returning an error. */
export function redactProviderError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "Provider request failed.");
  let safe = raw;
  for (const pattern of SECRET_PATTERNS) {
    safe = safe.replace(pattern, "[REDACTED]");
  }
  return safe.length > 240 ? `${safe.slice(0, 240)}...` : safe;
}

/** Resolve active provider settings from environment variables. Defaults to offline scripted mode. */
export function resolveProviderConfig(
  env: Record<string, string | undefined> = process.env,
): ProviderConfig {
  const raw = (env.CHARTPATCH_PROVIDER ?? "scripted").trim().toLowerCase();
  const provider: ProviderId =
    raw === "openai" || raw === "anthropic" || raw === "gemini" || raw === "gateway"
      ? raw
      : "scripted";

  if (provider === "scripted") {
    return { provider: "scripted", model: "scripted-offline", live: false };
  }

  const model = env.CHARTPATCH_MODEL?.trim() || DEFAULT_MODELS[provider];
  const baseUrl = provider === "openai" ? env.OPENAI_BASE_URL?.trim() || undefined : undefined;
  const apiKey =
    provider === "openai"
      ? env.OPENAI_API_KEY?.trim()
      : provider === "anthropic"
        ? env.ANTHROPIC_API_KEY?.trim()
        : provider === "gemini"
          ? env.GEMINI_API_KEY?.trim()
          : env.AI_GATEWAY_API_KEY?.trim();

  return { provider, model, live: true, apiKey, baseUrl };
}

/** Scripted mock model used by offline mode and tests. Only model decisions are scripted. */
export function scriptedModel(next: () => { name: string; input: unknown }, offset = 0): Model {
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
        usage: EMPTY_USAGE,
        warnings: [],
      };
    },
  });
}

/** Build an AI SDK v7 LanguageModelV4 for the configured live provider with zero extra SDK deps. */
export function createLiveModel(config: ProviderConfig): Model {
  if (!config.live || config.provider === "scripted") {
    throw new Error("Live model requested while CHARTPATCH_PROVIDER is scripted.");
  }

  if (config.provider === "gateway") {
    if (!config.apiKey)
      throw new Error("Set AI_GATEWAY_API_KEY to use CHARTPATCH_PROVIDER=gateway.");
    return createGateway({ apiKey: config.apiKey })(config.model);
  }

  if (config.provider === "openai") {
    const baseUrl = (config.baseUrl ?? "https://api.openai.com/v1").replace(/\/+$/, "");
    const loopback = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(baseUrl);
    const apiKey = config.apiKey || (loopback ? "ollama" : "");
    if (!apiKey) {
      throw new Error("Set OPENAI_API_KEY (or point OPENAI_BASE_URL to local Ollama).");
    }
    return createOpenAICompatibleModel(config.model, apiKey, baseUrl);
  }

  if (config.provider === "anthropic") {
    if (!config.apiKey) {
      throw new Error("Set ANTHROPIC_API_KEY to use CHARTPATCH_PROVIDER=anthropic.");
    }
    return createAnthropicModel(config.model, config.apiKey);
  }

  if (!config.apiKey) {
    throw new Error("Set GEMINI_API_KEY to use CHARTPATCH_PROVIDER=gemini.");
  }
  return createGeminiModel(config.model, config.apiKey);
}

function functionTools(tools: CallOptions["tools"]): FunctionTool[] {
  return (tools ?? []).filter((entry): entry is FunctionTool => entry.type === "function");
}

function serializeToolOutput(output: unknown): string {
  if (output && typeof output === "object" && "value" in output) {
    const val = (output as { value: unknown }).value;
    return typeof val === "string" ? val : JSON.stringify(val);
  }
  return typeof output === "string" ? output : JSON.stringify(output ?? null);
}

function collectText(parts: readonly { type: string; text?: string }[]): string {
  return parts
    .filter((part): part is { type: "text"; text: string } => part.type === "text" && !!part.text)
    .map((part) => part.text)
    .join("\n");
}

async function fetchJson(
  url: string,
  init: RequestInit,
  providerLabel: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(`${providerLabel} returned HTTP ${response.status}.`);
  }
  return (await response.json()) as Record<string, unknown>;
}

function makeAdapter(
  provider: string,
  modelId: string,
  doGenerate: (options: CallOptions) => Promise<GenerateResult>,
): Model {
  return {
    specificationVersion: "v4",
    provider,
    modelId,
    supportedUrls: {},
    doGenerate,
    doStream: async () => {
      throw new Error("Streaming is not used by this starter.");
    },
  };
}

function createOpenAICompatibleModel(modelId: string, apiKey: string, baseUrl: string): Model {
  return makeAdapter("openai-compatible", modelId, async (options) => {
    const messages = options.prompt.flatMap<Record<string, unknown>>((msg: PromptMessage) => {
      if (msg.role === "system") {
        return [{ role: "system", content: msg.content }];
      }
      if (msg.role === "user") {
        return [{ role: "user", content: collectText(msg.content) }];
      }
      if (msg.role === "assistant") {
        const text = collectText(msg.content);
        const toolCalls = msg.content
          .filter((part) => part.type === "tool-call")
          .map((part) => ({
            id: part.toolCallId,
            type: "function",
            function: {
              name: part.toolName,
              arguments: typeof part.input === "string" ? part.input : JSON.stringify(part.input),
            },
          }));
        return [
          {
            role: "assistant",
            content: text || null,
            ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
          },
        ];
      }
      return msg.content
        .filter((part) => part.type === "tool-result")
        .map((part) => ({
          role: "tool",
          tool_call_id: part.toolCallId,
          content: serializeToolOutput(part.output),
        }));
    });

    const tools = functionTools(options.tools).map((entry) => ({
      type: "function",
      function: {
        name: entry.name,
        description: entry.description,
        parameters: entry.inputSchema,
      },
    }));

    const toolChoice =
      options.toolChoice?.type === "tool"
        ? { type: "function", function: { name: options.toolChoice.toolName } }
        : options.toolChoice?.type === "required"
          ? "required"
          : options.toolChoice?.type === "none"
            ? "none"
            : "auto";

    const payload = await fetchJson(
      `${baseUrl}/chat/completions`,
      {
        method: "POST",
        signal: options.abortSignal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: modelId,
          messages,
          ...(tools.length > 0 ? { tools, tool_choice: toolChoice } : {}),
        }),
      },
      "OpenAI-compatible provider",
    );

    const choices = Array.isArray(payload.choices) ? payload.choices : [];
    const first = (choices[0] ?? {}) as {
      message?: {
        content?: string | null;
        tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
      };
      finish_reason?: string;
    };

    const content: GenerateResult["content"] = [];
    if (first.message?.content) {
      content.push({ type: "text", text: first.message.content });
    }
    for (const call of first.message?.tool_calls ?? []) {
      if (!call.function?.name) continue;
      content.push({
        type: "tool-call",
        toolCallId: call.id ?? crypto.randomUUID(),
        toolName: call.function.name,
        input: call.function.arguments ?? "{}",
      });
    }

    const hasToolCalls = content.some((part) => part.type === "tool-call");
    return {
      content,
      finishReason: {
        unified: hasToolCalls ? "tool-calls" : "stop",
        raw: first.finish_reason,
      },
      usage: EMPTY_USAGE,
      warnings: [],
    };
  });
}

function createAnthropicModel(modelId: string, apiKey: string): Model {
  return makeAdapter("anthropic", modelId, async (options) => {
    const systemParts: string[] = [];
    const messages: Array<{ role: "user" | "assistant"; content: unknown[] }> = [];

    for (const msg of options.prompt) {
      if (msg.role === "system") {
        systemParts.push(msg.content);
      } else if (msg.role === "user") {
        messages.push({
          role: "user",
          content: [{ type: "text", text: collectText(msg.content) }],
        });
      } else if (msg.role === "assistant") {
        const blocks: unknown[] = [];
        for (const part of msg.content) {
          if (part.type === "text" && part.text) {
            blocks.push({ type: "text", text: part.text });
          } else if (part.type === "tool-call") {
            const parsedInput =
              typeof part.input === "string" ? JSON.parse(part.input) : part.input;
            blocks.push({
              type: "tool_use",
              id: part.toolCallId,
              name: part.toolName,
              input: parsedInput ?? {},
            });
          }
        }
        messages.push({ role: "assistant", content: blocks });
      } else {
        const blocks = msg.content
          .filter((part) => part.type === "tool-result")
          .map((part) => ({
            type: "tool_result",
            tool_use_id: part.toolCallId,
            content: serializeToolOutput(part.output),
          }));
        messages.push({ role: "user", content: blocks });
      }
    }

    const tools = functionTools(options.tools).map((entry) => ({
      name: entry.name,
      description: entry.description ?? "",
      input_schema: entry.inputSchema,
    }));

    const toolChoice =
      options.toolChoice?.type === "tool"
        ? { type: "tool", name: options.toolChoice.toolName }
        : options.toolChoice?.type === "required"
          ? { type: "any" }
          : { type: "auto" };

    const payload = await fetchJson(
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        signal: options.abortSignal,
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: modelId,
          max_tokens: 2048,
          ...(systemParts.length > 0 ? { system: systemParts.join("\n") } : {}),
          messages,
          ...(tools.length > 0 ? { tools, tool_choice: toolChoice } : {}),
        }),
      },
      "Anthropic provider",
    );

    const blocks = Array.isArray(payload.content) ? payload.content : [];
    const content: GenerateResult["content"] = [];
    for (const block of blocks as Array<{
      type?: string;
      id?: string;
      name?: string;
      input?: unknown;
      text?: string;
    }>) {
      if (block.type === "text" && block.text) {
        content.push({ type: "text", text: block.text });
      } else if (block.type === "tool_use" && block.name) {
        content.push({
          type: "tool-call",
          toolCallId: block.id ?? crypto.randomUUID(),
          toolName: block.name,
          input: JSON.stringify(block.input ?? {}),
        });
      }
    }

    const hasToolCalls = content.some((part) => part.type === "tool-call");
    return {
      content,
      finishReason: {
        unified: hasToolCalls ? "tool-calls" : "stop",
        raw: typeof payload.stop_reason === "string" ? payload.stop_reason : undefined,
      },
      usage: EMPTY_USAGE,
      warnings: [],
    };
  });
}

function sanitizeGeminiSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeGeminiSchema);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === "$schema" || key === "additionalProperties" || key === "const") continue;
    out[key] = sanitizeGeminiSchema(entry);
  }
  return out;
}

function createGeminiModel(modelId: string, apiKey: string): Model {
  return makeAdapter("gemini", modelId, async (options) => {
    const systemParts: string[] = [];
    const contents: Array<{ role: "user" | "model"; parts: unknown[] }> = [];

    for (const msg of options.prompt) {
      if (msg.role === "system") {
        systemParts.push(msg.content);
      } else if (msg.role === "user") {
        contents.push({ role: "user", parts: [{ text: collectText(msg.content) }] });
      } else if (msg.role === "assistant") {
        const parts: unknown[] = [];
        for (const part of msg.content) {
          if (part.type === "text" && part.text) {
            parts.push({ text: part.text });
          } else if (part.type === "tool-call") {
            const args = typeof part.input === "string" ? JSON.parse(part.input) : part.input;
            parts.push({ functionCall: { name: part.toolName, args: args ?? {} } });
          }
        }
        contents.push({ role: "model", parts });
      } else {
        const parts = msg.content
          .filter((part) => part.type === "tool-result")
          .map((part) => ({
            functionResponse: {
              name: part.toolName,
              response: { result: JSON.parse(serializeToolOutput(part.output)) },
            },
          }));
        contents.push({ role: "user", parts });
      }
    }

    const declarations = functionTools(options.tools).map((entry) => ({
      name: entry.name,
      description: entry.description ?? "",
      parameters: sanitizeGeminiSchema(entry.inputSchema),
    }));

    const functionCallingConfig =
      options.toolChoice?.type === "tool"
        ? { mode: "ANY", allowedFunctionNames: [options.toolChoice.toolName] }
        : options.toolChoice?.type === "required"
          ? { mode: "ANY" }
          : options.toolChoice?.type === "none"
            ? { mode: "NONE" }
            : { mode: "AUTO" };

    const encodedModel = encodeURIComponent(modelId);
    const payload = await fetchJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:generateContent`,
      {
        method: "POST",
        signal: options.abortSignal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          ...(systemParts.length > 0
            ? { systemInstruction: { parts: [{ text: systemParts.join("\n") }] } }
            : {}),
          contents,
          ...(declarations.length > 0
            ? {
                tools: [{ functionDeclarations: declarations }],
                toolConfig: { functionCallingConfig },
              }
            : {}),
        }),
      },
      "Gemini provider",
    );

    const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
    const first = (candidates[0] ?? {}) as {
      content?: {
        parts?: Array<{
          text?: string;
          functionCall?: { name?: string; args?: unknown };
        }>;
      };
      finishReason?: string;
    };

    const content: GenerateResult["content"] = [];
    for (const part of first.content?.parts ?? []) {
      if (part.text) {
        content.push({ type: "text", text: part.text });
      } else if (part.functionCall?.name) {
        content.push({
          type: "tool-call",
          toolCallId: crypto.randomUUID(),
          toolName: part.functionCall.name,
          input: JSON.stringify(part.functionCall.args ?? {}),
        });
      }
    }

    const hasToolCalls = content.some((part) => part.type === "tool-call");
    return {
      content,
      finishReason: {
        unified: hasToolCalls ? "tool-calls" : "stop",
        raw: first.finishReason,
      },
      usage: EMPTY_USAGE,
      warnings: [],
    };
  });
}
