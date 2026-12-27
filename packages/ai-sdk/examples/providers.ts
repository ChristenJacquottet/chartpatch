import { createGateway, type wrapLanguageModel } from "ai";

export type Model = Parameters<typeof wrapLanguageModel>[0]["model"];
export type LanguageModelV4 = ReturnType<typeof wrapLanguageModel>;

type CallOptions = Parameters<LanguageModelV4["doGenerate"]>[0];
type GenerateResult = Awaited<ReturnType<LanguageModelV4["doGenerate"]>>;
type PromptMessage = CallOptions["prompt"][number];
type FunctionTool = Extract<NonNullable<CallOptions["tools"]>[number], { type: "function" }>;
type ToolChoice = NonNullable<CallOptions["toolChoice"]>;
type ToolResultOutput = Extract<
  Extract<PromptMessage, { role: "tool" }>["content"][number],
  { type: "tool-result" }
>["output"];
type ContentPart = GenerateResult["content"][number];
type FinishReason = GenerateResult["finishReason"];
type Usage = GenerateResult["usage"];

export const PROVIDERS = ["openai", "anthropic", "gemini", "gateway"] as const;
export type ProviderName = (typeof PROVIDERS)[number];
export type FetchLike = typeof fetch;

export interface ProviderAdapterOptions {
  apiKey?: string;
  baseUrl?: string;
  fetch?: FetchLike;
}

export interface ResolveLiveModelOverrides {
  provider?: string;
  modelId?: string;
  apiKey?: string;
  baseUrl?: string;
  fetch?: FetchLike;
  scope?: "benchmark" | "starter";
}

export interface ResolvedLiveModel {
  provider: ProviderName;
  modelId: string;
  label: string;
  model: Model;
}

const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_ANTHROPIC_BASE_URL = "https://api.anthropic.com/v1";
const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function emptyUsage(inputTotal?: number, outputTotal?: number): Usage {
  return {
    inputTokens: {
      total: inputTotal,
      noCache: undefined,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: outputTotal,
      text: undefined,
      reasoning: undefined,
    },
  };
}

/** Redact API keys, auth headers, and URL query key parameters from error messages. */
export function redactSecrets(text: string, secrets: readonly (string | undefined)[] = []): string {
  let out = text;
  for (const secret of secrets) {
    const trimmed = secret?.trim();
    if (!trimmed || trimmed.length < 4) continue;
    out = out.split(trimmed).join("[REDACTED]");
    const encoded = encodeURIComponent(trimmed);
    if (encoded !== trimmed) out = out.split(encoded).join("[REDACTED]");
  }
  out = out.replace(/([?&](?:key|api_key|apikey|token|access_token)=)[^&\s"'#]+/gi, "$1[REDACTED]");
  out = out.replace(/(authorization\s*[:=]\s*bearer\s+)\S+/gi, "$1[REDACTED]");
  out = out.replace(/\b(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[REDACTED]");
  out = out.replace(/((?:x-api-key|x-goog-api-key|api-key)\s*[:=]\s*)\S+/gi, "$1[REDACTED]");
  out = out.replace(/\b(?:sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,})\b/g, "[REDACTED]");
  return out;
}

function functionToolsOf(options: CallOptions): FunctionTool[] {
  return (options.tools ?? []).filter((t): t is FunctionTool => t.type === "function");
}

function serializeToolOutput(output: ToolResultOutput): string {
  switch (output.type) {
    case "text":
    case "error-text":
      return output.value;
    case "json":
    case "error-json":
      return JSON.stringify(output.value);
    case "execution-denied":
      return output.reason ?? "Tool execution denied.";
    case "content":
      return output.value
        .map((part) => (part.type === "text" ? part.text : JSON.stringify(part)))
        .join("\n");
  }
}

function isErrorToolOutput(output: ToolResultOutput): boolean {
  return (
    output.type === "error-text" ||
    output.type === "error-json" ||
    output.type === "execution-denied"
  );
}

function parseJsonObject(input: unknown): Record<string, unknown> {
  if (typeof input === "string") {
    try {
      const parsed: unknown = JSON.parse(input);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return { value: parsed };
    } catch {
      return {};
    }
  }
  if (input && typeof input === "object" && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return {};
}

function textFromParts(parts: readonly { type: string; text?: string }[]): string {
  return parts
    .filter(
      (p): p is { type: "text"; text: string } => p.type === "text" && typeof p.text === "string",
    )
    .map((p) => p.text)
    .join("\n");
}

function abortError(signal: AbortSignal, secrets: readonly (string | undefined)[]): Error {
  const reason = signal.reason;
  const name =
    reason instanceof Error && (reason.name === "AbortError" || reason.name === "TimeoutError")
      ? reason.name
      : "AbortError";
  const rawMessage = reason instanceof Error ? reason.message : "The operation was aborted.";
  const err = new Error(redactSecrets(rawMessage, secrets));
  err.name = name;
  return err;
}

async function postJson(
  provider: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  options: {
    fetchImpl?: FetchLike;
    abortSignal?: AbortSignal;
    secrets?: readonly (string | undefined)[];
  },
): Promise<Record<string, unknown>> {
  const secrets = options.secrets ?? [];
  if (options.abortSignal?.aborted) {
    throw abortError(options.abortSignal, secrets);
  }
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      ...(options.abortSignal ? { signal: options.abortSignal } : {}),
    });
  } catch (error: unknown) {
    if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) {
      const safe = new Error(redactSecrets(error.message, secrets));
      safe.name = error.name;
      throw safe;
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`${provider} request failed: ${redactSecrets(detail, secrets)}`);
  }

  if (!response.ok) {
    let raw = "";
    try {
      raw = await response.text();
    } catch {
      raw = "";
    }
    const cleaned = redactSecrets(raw.replace(/\s+/g, " ").trim(), secrets).slice(0, 240);
    const suffix = cleaned ? `: ${cleaned}` : "";
    throw new Error(`${provider} API error (HTTP ${response.status})${suffix}`);
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new Error(`${provider} API returned invalid JSON.`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${provider} API returned an unexpected payload.`);
  }
  return parsed as Record<string, unknown>;
}

function unimplementedStream(): Promise<never> {
  return Promise.reject(new Error("Streaming is not implemented by this example adapter."));
}

// --- OpenAI & OpenAI-compatible (OpenRouter, Ollama, Groq, Together, LM Studio) ---

function mapOpenAIToolChoice(choice: ToolChoice | undefined) {
  if (!choice) return undefined;
  switch (choice.type) {
    case "tool":
      return { type: "function", function: { name: choice.toolName } };
    case "required":
      return "required";
    case "none":
      return "none";
    case "auto":
      return "auto";
  }
}

function mapOpenAIPrompt(prompt: CallOptions["prompt"]) {
  const messages: Record<string, unknown>[] = [];
  for (const msg of prompt) {
    if (msg.role === "system") {
      messages.push({ role: "system", content: msg.content });
    } else if (msg.role === "user") {
      messages.push({ role: "user", content: textFromParts(msg.content) });
    } else if (msg.role === "assistant") {
      const text = textFromParts(msg.content);
      const toolCalls = msg.content
        .filter((p) => p.type === "tool-call")
        .map((p) => ({
          id: p.toolCallId,
          type: "function",
          function: {
            name: p.toolName,
            arguments: typeof p.input === "string" ? p.input : JSON.stringify(p.input ?? {}),
          },
        }));
      messages.push({
        role: "assistant",
        content: text || (toolCalls.length ? null : ""),
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      });
    } else if (msg.role === "tool") {
      for (const part of msg.content) {
        if (part.type !== "tool-result") continue;
        messages.push({
          role: "tool",
          tool_call_id: part.toolCallId,
          content: serializeToolOutput(part.output),
        });
      }
    }
  }
  return messages;
}

function mapOpenAIFinishReason(raw: string | undefined, hasToolCalls: boolean): FinishReason {
  if (hasToolCalls || raw === "tool_calls" || raw === "function_call") {
    return { unified: "tool-calls", raw };
  }
  if (raw === "stop") return { unified: "stop", raw };
  if (raw === "length") return { unified: "length", raw };
  if (raw === "content_filter") return { unified: "content-filter", raw };
  return { unified: "other", raw };
}

export function openaiModel(
  modelId: string,
  options: ProviderAdapterOptions = {},
): LanguageModelV4 {
  const id = modelId.trim();
  if (!id) throw new Error("OpenAI model ID is required.");
  const baseUrl = normalizeBaseUrl(options.baseUrl?.trim() || DEFAULT_OPENAI_BASE_URL);
  const apiKey = options.apiKey?.trim();
  if (!apiKey && baseUrl === DEFAULT_OPENAI_BASE_URL) {
    throw new Error(
      "OpenAI provider requires OPENAI_API_KEY (or set OPENAI_BASE_URL for a keyless local endpoint).",
    );
  }
  const endpoint = `${baseUrl}/chat/completions`;

  return {
    specificationVersion: "v4",
    provider: "openai",
    modelId: id,
    supportedUrls: {},
    doStream: unimplementedStream,
    async doGenerate(call): Promise<GenerateResult> {
      const fnTools = functionToolsOf(call);
      const body: Record<string, unknown> = {
        model: id,
        messages: mapOpenAIPrompt(call.prompt),
      };
      if (fnTools.length) {
        body.tools = fnTools.map((t) => ({
          type: "function",
          function: {
            name: t.name,
            ...(t.description ? { description: t.description } : {}),
            parameters: t.inputSchema,
          },
        }));
        const toolChoice = mapOpenAIToolChoice(call.toolChoice);
        if (toolChoice !== undefined) body.tool_choice = toolChoice;
      }
      if (call.temperature !== undefined) body.temperature = call.temperature;
      if (call.maxOutputTokens !== undefined) body.max_tokens = call.maxOutputTokens;
      if (call.topP !== undefined) body.top_p = call.topP;
      if (call.seed !== undefined) body.seed = call.seed;
      if (call.stopSequences?.length) body.stop = call.stopSequences;

      const headers: Record<string, string> = { "content-type": "application/json" };
      if (apiKey) headers.authorization = `Bearer ${apiKey}`;

      const data = await postJson("openai", endpoint, headers, body, {
        fetchImpl: options.fetch,
        abortSignal: call.abortSignal,
        secrets: [apiKey],
      });

      const choices = Array.isArray(data.choices) ? data.choices : [];
      const first = (choices[0] ?? {}) as Record<string, unknown>;
      const message = (first.message ?? {}) as Record<string, unknown>;
      const content: ContentPart[] = [];

      if (typeof message.content === "string" && message.content.length > 0) {
        content.push({ type: "text", text: message.content });
      }
      if (Array.isArray(message.tool_calls)) {
        message.tool_calls.forEach((rawCall, index) => {
          if (!rawCall || typeof rawCall !== "object") return;
          const tc = rawCall as Record<string, unknown>;
          const fn = (tc.function ?? {}) as Record<string, unknown>;
          if (typeof fn.name !== "string" || !fn.name) return;
          const input =
            typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments ?? {});
          content.push({
            type: "tool-call",
            toolCallId: typeof tc.id === "string" && tc.id ? tc.id : `openai-call-${index + 1}`,
            toolName: fn.name,
            input,
          });
        });
      }

      const hasToolCalls = content.some((c) => c.type === "tool-call");
      const rawFinish = typeof first.finish_reason === "string" ? first.finish_reason : undefined;
      const usageObj = (data.usage ?? {}) as Record<string, unknown>;
      const inputTokens =
        typeof usageObj.prompt_tokens === "number" ? usageObj.prompt_tokens : undefined;
      const outputTokens =
        typeof usageObj.completion_tokens === "number" ? usageObj.completion_tokens : undefined;

      return {
        content,
        finishReason: mapOpenAIFinishReason(rawFinish, hasToolCalls),
        usage: emptyUsage(inputTokens, outputTokens),
        warnings: [],
        response: {
          ...(typeof data.id === "string" ? { id: data.id } : {}),
          ...(typeof data.model === "string" ? { modelId: data.model } : { modelId: id }),
        },
      };
    },
  };
}

// --- Anthropic Messages API ---

function mapAnthropicToolChoice(choice: ToolChoice | undefined) {
  if (!choice) return undefined;
  switch (choice.type) {
    case "tool":
      return { type: "tool", name: choice.toolName };
    case "required":
      return { type: "any" };
    case "none":
      return { type: "none" };
    case "auto":
      return { type: "auto" };
  }
}

function mapAnthropicPrompt(prompt: CallOptions["prompt"]) {
  const systemParts: string[] = [];
  const messages: { role: "user" | "assistant"; content: Record<string, unknown>[] }[] = [];

  const pushMessage = (role: "user" | "assistant", blocks: Record<string, unknown>[]) => {
    if (!blocks.length) return;
    const prev = messages.at(-1);
    if (prev && prev.role === role) {
      prev.content.push(...blocks);
    } else {
      messages.push({ role, content: [...blocks] });
    }
  };

  for (const msg of prompt) {
    if (msg.role === "system") {
      if (msg.content.trim()) systemParts.push(msg.content);
    } else if (msg.role === "user") {
      const blocks = msg.content
        .filter((p) => p.type === "text" && p.text.length > 0)
        .map((p) => ({ type: "text", text: (p as { text: string }).text }));
      pushMessage("user", blocks);
    } else if (msg.role === "assistant") {
      const blocks: Record<string, unknown>[] = [];
      for (const part of msg.content) {
        if (part.type === "text" && part.text.length > 0) {
          blocks.push({ type: "text", text: part.text });
        } else if (part.type === "tool-call") {
          blocks.push({
            type: "tool_use",
            id: part.toolCallId,
            name: part.toolName,
            input: parseJsonObject(part.input),
          });
        }
      }
      pushMessage("assistant", blocks);
    } else if (msg.role === "tool") {
      const blocks: Record<string, unknown>[] = [];
      for (const part of msg.content) {
        if (part.type !== "tool-result") continue;
        blocks.push({
          type: "tool_result",
          tool_use_id: part.toolCallId,
          content: serializeToolOutput(part.output),
          ...(isErrorToolOutput(part.output) ? { is_error: true } : {}),
        });
      }
      pushMessage("user", blocks);
    }
  }

  return {
    system: systemParts.length ? systemParts.join("\n\n") : undefined,
    messages,
  };
}

function mapAnthropicFinishReason(raw: string | undefined, hasToolCalls: boolean): FinishReason {
  if (hasToolCalls || raw === "tool_use") return { unified: "tool-calls", raw };
  if (raw === "end_turn" || raw === "stop_sequence") return { unified: "stop", raw };
  if (raw === "max_tokens") return { unified: "length", raw };
  return { unified: "other", raw };
}

export function anthropicModel(
  modelId: string,
  options: ProviderAdapterOptions = {},
): LanguageModelV4 {
  const id = modelId.trim();
  if (!id) throw new Error("Anthropic model ID is required.");
  const apiKey = options.apiKey?.trim();
  if (!apiKey) throw new Error("Anthropic provider requires ANTHROPIC_API_KEY.");
  const baseUrl = normalizeBaseUrl(options.baseUrl?.trim() || DEFAULT_ANTHROPIC_BASE_URL);
  const endpoint = `${baseUrl}/messages`;

  return {
    specificationVersion: "v4",
    provider: "anthropic",
    modelId: id,
    supportedUrls: {},
    doStream: unimplementedStream,
    async doGenerate(call): Promise<GenerateResult> {
      const { system, messages } = mapAnthropicPrompt(call.prompt);
      const fnTools = functionToolsOf(call);
      const body: Record<string, unknown> = {
        model: id,
        max_tokens: call.maxOutputTokens ?? 4096,
        messages,
      };
      if (system) body.system = system;
      if (fnTools.length) {
        body.tools = fnTools.map((t) => ({
          name: t.name,
          ...(t.description ? { description: t.description } : {}),
          input_schema: t.inputSchema,
        }));
        const toolChoice = mapAnthropicToolChoice(call.toolChoice);
        if (toolChoice !== undefined) body.tool_choice = toolChoice;
      }
      if (call.temperature !== undefined) body.temperature = call.temperature;
      if (call.topP !== undefined) body.top_p = call.topP;
      if (call.topK !== undefined) body.top_k = call.topK;
      if (call.stopSequences?.length) body.stop_sequences = call.stopSequences;

      const data = await postJson(
        "anthropic",
        endpoint,
        {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body,
        {
          fetchImpl: options.fetch,
          abortSignal: call.abortSignal,
          secrets: [apiKey],
        },
      );

      const blocks = Array.isArray(data.content) ? data.content : [];
      const content: ContentPart[] = [];
      blocks.forEach((rawBlock, index) => {
        if (!rawBlock || typeof rawBlock !== "object") return;
        const block = rawBlock as Record<string, unknown>;
        if (block.type === "text" && typeof block.text === "string" && block.text.length > 0) {
          content.push({ type: "text", text: block.text });
        } else if (block.type === "tool_use" && typeof block.name === "string" && block.name) {
          content.push({
            type: "tool-call",
            toolCallId:
              typeof block.id === "string" && block.id ? block.id : `anthropic-call-${index + 1}`,
            toolName: block.name,
            input: JSON.stringify(block.input ?? {}),
          });
        }
      });

      const hasToolCalls = content.some((c) => c.type === "tool-call");
      const rawFinish = typeof data.stop_reason === "string" ? data.stop_reason : undefined;
      const usageObj = (data.usage ?? {}) as Record<string, unknown>;
      const usage = emptyUsage(
        typeof usageObj.input_tokens === "number" ? usageObj.input_tokens : undefined,
        typeof usageObj.output_tokens === "number" ? usageObj.output_tokens : undefined,
      );
      if (typeof usageObj.cache_read_input_tokens === "number") {
        usage.inputTokens.cacheRead = usageObj.cache_read_input_tokens;
      }
      if (typeof usageObj.cache_creation_input_tokens === "number") {
        usage.inputTokens.cacheWrite = usageObj.cache_creation_input_tokens;
      }

      return {
        content,
        finishReason: mapAnthropicFinishReason(rawFinish, hasToolCalls),
        usage,
        warnings: [],
        response: {
          ...(typeof data.id === "string" ? { id: data.id } : {}),
          ...(typeof data.model === "string" ? { modelId: data.model } : { modelId: id }),
        },
      };
    },
  };
}

// --- Google Gemini generateContent API ---

function stripSchemaMeta(schema: unknown): unknown {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map(stripSchemaMeta);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (key === "$schema") continue;
    out[key] = stripSchemaMeta(value);
  }
  return out;
}

function toGeminiFunctionResponse(output: ToolResultOutput): Record<string, unknown> {
  if (output.type === "json" || output.type === "error-json") {
    if (output.value && typeof output.value === "object" && !Array.isArray(output.value)) {
      return output.value as Record<string, unknown>;
    }
    return { result: output.value };
  }
  return { result: serializeToolOutput(output) };
}

function mapGeminiToolConfig(choice: ToolChoice | undefined, toolNames: string[]) {
  if (!choice) return undefined;
  switch (choice.type) {
    case "tool":
      return {
        functionCallingConfig: {
          mode: "ANY",
          allowedFunctionNames: [choice.toolName],
        },
      };
    case "required":
      return {
        functionCallingConfig: {
          mode: "ANY",
          ...(toolNames.length ? { allowedFunctionNames: toolNames } : {}),
        },
      };
    case "none":
      return { functionCallingConfig: { mode: "NONE" } };
    case "auto":
      return { functionCallingConfig: { mode: "AUTO" } };
  }
}

function mapGeminiPrompt(prompt: CallOptions["prompt"]) {
  const systemParts: string[] = [];
  const contents: { role: "user" | "model"; parts: Record<string, unknown>[] }[] = [];

  const pushContent = (role: "user" | "model", parts: Record<string, unknown>[]) => {
    if (!parts.length) return;
    const prev = contents.at(-1);
    if (prev && prev.role === role) {
      prev.parts.push(...parts);
    } else {
      contents.push({ role, parts: [...parts] });
    }
  };

  for (const msg of prompt) {
    if (msg.role === "system") {
      if (msg.content.trim()) systemParts.push(msg.content);
    } else if (msg.role === "user") {
      const parts = msg.content
        .filter((p) => p.type === "text" && p.text.length > 0)
        .map((p) => ({ text: (p as { text: string }).text }));
      pushContent("user", parts);
    } else if (msg.role === "assistant") {
      const parts: Record<string, unknown>[] = [];
      for (const part of msg.content) {
        if (part.type === "text" && part.text.length > 0) {
          parts.push({ text: part.text });
        } else if (part.type === "tool-call") {
          parts.push({
            functionCall: {
              name: part.toolName,
              args: parseJsonObject(part.input),
            },
          });
        }
      }
      pushContent("model", parts);
    } else if (msg.role === "tool") {
      const parts: Record<string, unknown>[] = [];
      for (const part of msg.content) {
        if (part.type !== "tool-result") continue;
        parts.push({
          functionResponse: {
            name: part.toolName,
            response: toGeminiFunctionResponse(part.output),
          },
        });
      }
      pushContent("user", parts);
    }
  }

  return {
    systemInstruction: systemParts.length
      ? { parts: [{ text: systemParts.join("\n\n") }] }
      : undefined,
    contents,
  };
}

function mapGeminiFinishReason(raw: string | undefined, hasToolCalls: boolean): FinishReason {
  if (hasToolCalls) return { unified: "tool-calls", raw };
  if (raw === "STOP") return { unified: "stop", raw };
  if (raw === "MAX_TOKENS") return { unified: "length", raw };
  if (
    raw === "SAFETY" ||
    raw === "RECITATION" ||
    raw === "BLOCKLIST" ||
    raw === "PROHIBITED_CONTENT"
  ) {
    return { unified: "content-filter", raw };
  }
  return { unified: "other", raw };
}

export function geminiModel(
  modelId: string,
  options: ProviderAdapterOptions = {},
): LanguageModelV4 {
  const id = modelId.trim();
  if (!id) throw new Error("Gemini model ID is required.");
  const apiKey = options.apiKey?.trim();
  if (!apiKey) {
    throw new Error("Gemini provider requires GEMINI_API_KEY or GOOGLE_GENERATIVE_AI_API_KEY.");
  }
  const baseUrl = normalizeBaseUrl(options.baseUrl?.trim() || DEFAULT_GEMINI_BASE_URL);
  const endpoint = `${baseUrl}/models/${encodeURIComponent(id)}:generateContent`;

  return {
    specificationVersion: "v4",
    provider: "gemini",
    modelId: id,
    supportedUrls: {},
    doStream: unimplementedStream,
    async doGenerate(call): Promise<GenerateResult> {
      const { systemInstruction, contents } = mapGeminiPrompt(call.prompt);
      const fnTools = functionToolsOf(call);
      const body: Record<string, unknown> = { contents };
      if (systemInstruction) body.systemInstruction = systemInstruction;
      if (fnTools.length) {
        body.tools = [
          {
            functionDeclarations: fnTools.map((t) => ({
              name: t.name,
              ...(t.description ? { description: t.description } : {}),
              parametersJsonSchema: stripSchemaMeta(t.inputSchema),
            })),
          },
        ];
        const toolConfig = mapGeminiToolConfig(
          call.toolChoice,
          fnTools.map((t) => t.name),
        );
        if (toolConfig) body.toolConfig = toolConfig;
      }

      const generationConfig: Record<string, unknown> = {};
      if (call.temperature !== undefined) generationConfig.temperature = call.temperature;
      if (call.maxOutputTokens !== undefined)
        generationConfig.maxOutputTokens = call.maxOutputTokens;
      if (call.topP !== undefined) generationConfig.topP = call.topP;
      if (call.topK !== undefined) generationConfig.topK = call.topK;
      if (call.stopSequences?.length) generationConfig.stopSequences = call.stopSequences;
      if (call.seed !== undefined) generationConfig.seed = call.seed;
      if (Object.keys(generationConfig).length) body.generationConfig = generationConfig;

      const data = await postJson(
        "gemini",
        endpoint,
        {
          "content-type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body,
        {
          fetchImpl: options.fetch,
          abortSignal: call.abortSignal,
          secrets: [apiKey],
        },
      );

      const candidates = Array.isArray(data.candidates) ? data.candidates : [];
      const first = (candidates[0] ?? {}) as Record<string, unknown>;
      const rawContent = (first.content ?? {}) as Record<string, unknown>;
      const parts = Array.isArray(rawContent.parts) ? rawContent.parts : [];
      const content: ContentPart[] = [];

      parts.forEach((rawPart, index) => {
        if (!rawPart || typeof rawPart !== "object") return;
        const part = rawPart as Record<string, unknown>;
        if (typeof part.text === "string" && part.text.length > 0 && part.thought !== true) {
          content.push({ type: "text", text: part.text });
        }
        if (part.functionCall && typeof part.functionCall === "object") {
          const fc = part.functionCall as Record<string, unknown>;
          if (typeof fc.name === "string" && fc.name) {
            content.push({
              type: "tool-call",
              toolCallId: typeof fc.id === "string" && fc.id ? fc.id : `gemini-call-${index + 1}`,
              toolName: fc.name,
              input: JSON.stringify(fc.args ?? {}),
            });
          }
        }
      });

      const hasToolCalls = content.some((c) => c.type === "tool-call");
      const rawFinish = typeof first.finishReason === "string" ? first.finishReason : undefined;
      const usageMeta = (data.usageMetadata ?? {}) as Record<string, unknown>;
      const usage = emptyUsage(
        typeof usageMeta.promptTokenCount === "number" ? usageMeta.promptTokenCount : undefined,
        typeof usageMeta.candidatesTokenCount === "number"
          ? usageMeta.candidatesTokenCount
          : undefined,
      );
      if (typeof usageMeta.cachedContentTokenCount === "number") {
        usage.inputTokens.cacheRead = usageMeta.cachedContentTokenCount;
      }
      if (typeof usageMeta.thoughtsTokenCount === "number") {
        usage.outputTokens.reasoning = usageMeta.thoughtsTokenCount;
      }

      return {
        content,
        finishReason: mapGeminiFinishReason(rawFinish, hasToolCalls),
        usage,
        warnings: [],
        response: {
          ...(typeof data.responseId === "string" ? { id: data.responseId } : {}),
          ...(typeof data.modelVersion === "string"
            ? { modelId: data.modelVersion }
            : { modelId: id }),
        },
      };
    },
  };
}

// --- Vercel AI Gateway (backward compatible) ---

export function gatewayModel(id: string | undefined, key: string | undefined): Model {
  if (!id?.trim() || !key?.trim()) {
    throw new Error("Live mode requires a model ID and gateway API key.");
  }
  return createGateway({ apiKey: key.trim() })(id.trim());
}

// --- Provider resolution ---

function isProviderName(value: string): value is ProviderName {
  return (PROVIDERS as readonly string[]).includes(value);
}

function firstNonEmpty(...values: (string | undefined)[]): string | undefined {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

export function resolveLiveModel(
  env: Record<string, string | undefined>,
  overrides: ResolveLiveModelOverrides = {},
): ResolvedLiveModel {
  const scope = overrides.scope;
  const rawProvider =
    scope === "benchmark"
      ? firstNonEmpty(
          overrides.provider,
          env.CHARTPATCH_BENCHMARK_PROVIDER,
          env.CHARTPATCH_PROVIDER,
        )
      : scope === "starter"
        ? firstNonEmpty(
            overrides.provider,
            env.CHARTPATCH_STARTER_PROVIDER,
            env.CHARTPATCH_PROVIDER,
          )
        : firstNonEmpty(
            overrides.provider,
            env.CHARTPATCH_PROVIDER,
            env.CHARTPATCH_BENCHMARK_PROVIDER,
            env.CHARTPATCH_STARTER_PROVIDER,
          );

  let provider: ProviderName;
  if (rawProvider) {
    const normalized = rawProvider.toLowerCase();
    if (!isProviderName(normalized)) {
      throw new Error(
        `Unsupported provider "${rawProvider}". Use one of: ${PROVIDERS.join(", ")}.`,
      );
    }
    provider = normalized;
  } else {
    const detected: ProviderName[] = [];
    if (env.OPENAI_API_KEY?.trim() || env.OPENAI_BASE_URL?.trim()) detected.push("openai");
    if (env.ANTHROPIC_API_KEY?.trim()) detected.push("anthropic");
    if (env.GEMINI_API_KEY?.trim() || env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()) {
      detected.push("gemini");
    }
    if (env.AI_GATEWAY_API_KEY?.trim()) detected.push("gateway");

    if (detected.length === 0) {
      throw new Error(
        "No live provider configured. Set CHARTPATCH_PROVIDER or one provider API key (OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY, or AI_GATEWAY_API_KEY).",
      );
    }
    if (detected.length > 1) {
      throw new Error(
        `Multiple provider credentials are set (${detected.join(", ")}). Set CHARTPATCH_PROVIDER (or pass --provider) to choose one.`,
      );
    }
    provider = detected[0]!;
  }

  const modelId =
    scope === "benchmark"
      ? firstNonEmpty(overrides.modelId, env.CHARTPATCH_BENCHMARK_MODEL, env.CHARTPATCH_MODEL)
      : scope === "starter"
        ? firstNonEmpty(overrides.modelId, env.CHARTPATCH_STARTER_MODEL, env.CHARTPATCH_MODEL)
        : firstNonEmpty(
            overrides.modelId,
            env.CHARTPATCH_MODEL,
            env.CHARTPATCH_BENCHMARK_MODEL,
            env.CHARTPATCH_STARTER_MODEL,
          );

  if (!modelId) {
    throw new Error(
      "Live mode requires a model ID (set CHARTPATCH_MODEL, CHARTPATCH_BENCHMARK_MODEL, or CHARTPATCH_STARTER_MODEL).",
    );
  }

  let model: Model;
  switch (provider) {
    case "openai":
      model = openaiModel(modelId, {
        apiKey: firstNonEmpty(overrides.apiKey, env.OPENAI_API_KEY),
        baseUrl: firstNonEmpty(overrides.baseUrl, env.OPENAI_BASE_URL),
        fetch: overrides.fetch,
      });
      break;
    case "anthropic":
      model = anthropicModel(modelId, {
        apiKey: firstNonEmpty(overrides.apiKey, env.ANTHROPIC_API_KEY),
        baseUrl: firstNonEmpty(overrides.baseUrl, env.ANTHROPIC_BASE_URL),
        fetch: overrides.fetch,
      });
      break;
    case "gemini":
      model = geminiModel(modelId, {
        apiKey: firstNonEmpty(
          overrides.apiKey,
          env.GEMINI_API_KEY,
          env.GOOGLE_GENERATIVE_AI_API_KEY,
        ),
        baseUrl: firstNonEmpty(overrides.baseUrl, env.GEMINI_BASE_URL),
        fetch: overrides.fetch,
      });
      break;
    case "gateway":
      model = gatewayModel(modelId, firstNonEmpty(overrides.apiKey, env.AI_GATEWAY_API_KEY));
      break;
  }

  const label = provider === "gateway" ? modelId : `${provider}/${modelId}`;
  return { provider, modelId, label, model };
}
