import { generateText, tool } from "ai";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  anthropicModel,
  type FetchLike,
  gatewayModel,
  geminiModel,
  openaiModel,
  redactSecrets,
  resolveLiveModel,
} from "../examples/providers.ts";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const sampleTool = tool({
  description: "Propose a chart spec.",
  inputSchema: z.object({ datasetId: z.string(), title: z.string() }),
  execute: async (input) => ({ ok: true, ...input }),
});

describe("provider adapters (zero-dependency LanguageModelV4)", () => {
  it("calls OpenAI Chat Completions with forced tool_choice and parses tool calls", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const mockFetch: FetchLike = async (input, init = {}) => {
      calls.push({ url: String(input), init });
      return jsonResponse({
        id: "chatcmpl-test",
        model: "gpt-4o-mini",
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call_openai_1",
                  type: "function",
                  function: {
                    name: "chart",
                    arguments: JSON.stringify({ datasetId: "sales", title: "Revenue" }),
                  },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 120, completion_tokens: 34 },
      });
    };

    const model = openaiModel("gpt-4o-mini", { apiKey: "sk-test-openai-secret", fetch: mockFetch });
    const result = await generateText({
      model,
      system: "Always call the chart tool.",
      prompt: "Chart revenue by region.",
      tools: { chart: sampleTool },
      toolChoice: { type: "tool", toolName: "chart" },
      maxRetries: 0,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.openai.com/v1/chat/completions");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer sk-test-openai-secret");
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body.model).toBe("gpt-4o-mini");
    expect(body.tool_choice).toEqual({ type: "function", function: { name: "chart" } });
    expect(body.tools).toHaveLength(1);
    expect(body.tools[0].function.name).toBe("chart");
    expect(result.toolResults[0]?.output).toEqual({
      ok: true,
      datasetId: "sales",
      title: "Revenue",
    });
    expect(result.usage.inputTokens).toBe(120);
    expect(result.usage.outputTokens).toBe(34);
  });

  it("supports custom OPENAI_BASE_URL for OpenRouter, Ollama, and keyless local endpoints", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const mockFetch: FetchLike = async (input, init = {}) => {
      calls.push({ url: String(input), init });
      return jsonResponse({
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              tool_calls: [
                {
                  id: "call_local_1",
                  type: "function",
                  function: { name: "chart", arguments: '{"datasetId":"sales","title":"Local"}' },
                },
              ],
            },
          },
        ],
      });
    };

    const resolved = resolveLiveModel(
      {
        OPENAI_BASE_URL: "http://localhost:11434/v1/",
        CHARTPATCH_MODEL: "qwen2.5:14b",
      },
      { fetch: mockFetch },
    );
    expect(resolved.provider).toBe("openai");
    expect(resolved.label).toBe("openai/qwen2.5:14b");

    const run = await generateText({
      model: resolved.model,
      prompt: "Show sales.",
      tools: { chart: sampleTool },
      toolChoice: { type: "tool", toolName: "chart" },
      maxRetries: 0,
    });
    expect(calls[0]!.url).toBe("http://localhost:11434/v1/chat/completions");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.authorization).toBeUndefined();
    expect(run.toolResults[0]?.output).toMatchObject({ datasetId: "sales", title: "Local" });
  });

  it("calls Anthropic Messages API with forced tool_choice and parses tool_use blocks", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const mockFetch: FetchLike = async (input, init = {}) => {
      calls.push({ url: String(input), init });
      return jsonResponse({
        id: "msg_test",
        model: "claude-sonnet-4-20250514",
        stop_reason: "tool_use",
        content: [
          {
            type: "tool_use",
            id: "toolu_1",
            name: "chart",
            input: { datasetId: "sales", title: "Anthropic revenue" },
          },
        ],
        usage: { input_tokens: 210, output_tokens: 48, cache_read_input_tokens: 15 },
      });
    };

    const model = anthropicModel("claude-sonnet-4-20250514", {
      apiKey: "sk-ant-secret-key-9999",
      fetch: mockFetch,
    });
    const result = await generateText({
      model,
      system: "Use chart tool.",
      prompt: "Chart sales.",
      tools: { chart: sampleTool },
      toolChoice: { type: "tool", toolName: "chart" },
      maxRetries: 0,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.anthropic.com/v1/messages");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-ant-secret-key-9999");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body.system).toBe("Use chart tool.");
    expect(body.tool_choice).toEqual({ type: "tool", name: "chart" });
    expect(body.tools[0].name).toBe("chart");
    expect(body.tools[0].input_schema).toBeDefined();
    expect(result.toolResults[0]?.output).toEqual({
      ok: true,
      datasetId: "sales",
      title: "Anthropic revenue",
    });
  });

  it("calls Gemini generateContent with functionCallingConfig ANY and parses functionCall", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const mockFetch: FetchLike = async (input, init = {}) => {
      calls.push({ url: String(input), init });
      return jsonResponse({
        responseId: "resp-gem-1",
        modelVersion: "gemini-2.5-flash",
        candidates: [
          {
            finishReason: "STOP",
            content: {
              role: "model",
              parts: [
                {
                  functionCall: {
                    name: "chart",
                    args: { datasetId: "sales", title: "Gemini revenue" },
                  },
                },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 150, candidatesTokenCount: 29 },
      });
    };

    const resolved = resolveLiveModel(
      {
        GOOGLE_GENERATIVE_AI_API_KEY: "AIzaSyFakeGeminiSecret123456",
        CHARTPATCH_MODEL: "gemini-2.5-flash",
      },
      { fetch: mockFetch },
    );
    expect(resolved.provider).toBe("gemini");

    const result = await generateText({
      model: resolved.model,
      system: "Use chart tool.",
      prompt: "Chart sales.",
      tools: { chart: sampleTool },
      toolChoice: { type: "tool", toolName: "chart" },
      maxRetries: 0,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    );
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe("AIzaSyFakeGeminiSecret123456");
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body.systemInstruction).toEqual({ parts: [{ text: "Use chart tool." }] });
    expect(body.toolConfig).toEqual({
      functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["chart"] },
    });
    expect(body.tools[0].functionDeclarations[0].name).toBe("chart");
    expect(body.tools[0].functionDeclarations[0].parametersJsonSchema.$schema).toBeUndefined();
    expect(result.toolResults[0]?.output).toEqual({
      ok: true,
      datasetId: "sales",
      title: "Gemini revenue",
    });
  });

  it("supports Vercel AI Gateway for backward compatibility", () => {
    const direct = gatewayModel("openai/gpt-4o-mini", "gw-secret-token");
    expect(direct).toBeDefined();

    const resolved = resolveLiveModel({
      AI_GATEWAY_API_KEY: "gw-secret-token",
      CHARTPATCH_BENCHMARK_MODEL: "anthropic/claude-sonnet-4",
    });
    expect(resolved.provider).toBe("gateway");
    expect(resolved.modelId).toBe("anthropic/claude-sonnet-4");
    expect(resolved.label).toBe("anthropic/claude-sonnet-4");
  });

  it("redacts API keys, auth headers, and URL query keys on HTTP and network errors", async () => {
    const leakedSecret = "AIzaSyVerySecretGeminiKey987654";
    const failingFetch: FetchLike = async () =>
      new Response(
        `Request failed for https://generativelanguage.googleapis.com/v1beta/models/x?key=${leakedSecret} with Authorization: Bearer sk-live-1234567890 and x-api-key: ant-secret-42`,
        { status: 401 },
      );

    const model = geminiModel("gemini-2.5-flash", { apiKey: leakedSecret, fetch: failingFetch });
    let caught: Error | undefined;
    try {
      await model.doGenerate({
        prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
      });
    } catch (error) {
      caught = error as Error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught!.message).toContain("HTTP 401");
    expect(caught!.message).not.toContain(leakedSecret);
    expect(caught!.message).not.toContain("sk-live-1234567890");
    expect(caught!.message).not.toContain("ant-secret-42");
    expect(caught!.message).toContain("[REDACTED]");

    const sanitized = redactSecrets(
      "GET https://example.test/v1?key=abc12345&token=tok987654 Authorization: Bearer supersecrettoken x-goog-api-key: gkey-9999",
      ["abc12345"],
    );
    expect(sanitized).not.toContain("abc12345");
    expect(sanitized).not.toContain("tok987654");
    expect(sanitized).not.toContain("supersecrettoken");
    expect(sanitized).not.toContain("gkey-9999");
  });

  it("propagates abortSignal and short-circuits already-aborted requests", async () => {
    const fetchSpy = vi.fn<FetchLike>(async (_url, init) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return jsonResponse({ choices: [{ finish_reason: "stop", message: { content: "ok" } }] });
    });

    const model = openaiModel("gpt-4o-mini", { apiKey: "sk-test-abort-key", fetch: fetchSpy });

    const preAborted = new AbortController();
    preAborted.abort(new DOMException("Cancelled with sk-test-abort-key", "AbortError"));
    await expect(
      model.doGenerate({
        prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
        abortSignal: preAborted.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchSpy).not.toHaveBeenCalled();

    const active = new AbortController();
    await model.doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
      abortSignal: active.signal,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("resolves providers cleanly and rejects missing, unsupported, or ambiguous configs", () => {
    expect(() => resolveLiveModel({})).toThrow(/No live provider configured/i);
    expect(() =>
      resolveLiveModel({
        OPENAI_API_KEY: "sk-1",
        ANTHROPIC_API_KEY: "sk-ant-1",
        CHARTPATCH_MODEL: "gpt-4o",
      }),
    ).toThrow(/Multiple provider credentials/i);
    expect(() =>
      resolveLiveModel({
        CHARTPATCH_PROVIDER: "unknown-vendor",
        CHARTPATCH_MODEL: "x",
      }),
    ).toThrow(/Unsupported provider/i);
    expect(() => resolveLiveModel({ OPENAI_API_KEY: "sk-1" })).toThrow(/model ID/i);

    const scoped = resolveLiveModel(
      {
        OPENAI_API_KEY: "sk-openai-1",
        ANTHROPIC_API_KEY: "sk-ant-1",
        CHARTPATCH_PROVIDER: "openai",
        CHARTPATCH_BENCHMARK_PROVIDER: "anthropic",
        CHARTPATCH_STARTER_PROVIDER: "openai",
        CHARTPATCH_BENCHMARK_MODEL: "claude-sonnet-4-20250514",
        CHARTPATCH_STARTER_MODEL: "gpt-4o-mini",
      },
      { scope: "benchmark" },
    );
    expect(scoped.provider).toBe("anthropic");
    expect(scoped.modelId).toBe("claude-sonnet-4-20250514");

    const starterScoped = resolveLiveModel(
      {
        OPENAI_API_KEY: "sk-openai-1",
        ANTHROPIC_API_KEY: "sk-ant-1",
        CHARTPATCH_BENCHMARK_PROVIDER: "anthropic",
        CHARTPATCH_STARTER_PROVIDER: "openai",
        CHARTPATCH_STARTER_MODEL: "gpt-4o-mini",
      },
      { scope: "starter" },
    );
    expect(starterScoped.provider).toBe("openai");
    expect(starterScoped.modelId).toBe("gpt-4o-mini");
  });
});
