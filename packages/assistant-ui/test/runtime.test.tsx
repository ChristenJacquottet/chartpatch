import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { toChartToolPartView } from "../src/chart-tool-ui.js";
import { CHART_TOOL_NAME, readMessageMeta, toThreadMessage } from "../src/convert-message.js";
import type { AssistantChatMessage } from "../src/event-adapter.js";
import { createScriptedTransport } from "../src/scripted-transport.js";
import { useChartpatchRuntime } from "../src/use-chartpatch-runtime.js";
import { chartResult } from "./helpers.js";

function ids() {
  let n = 0;
  return () => `id-${++n}`;
}

const answers = (messages: readonly { role: string }[]) =>
  messages.filter((m): m is AssistantChatMessage => m.role === "assistant");

function setup() {
  const transport = createScriptedTransport({
    delayMs: 1,
    turns: [
      {
        match: "revenue",
        steps: [
          { event: { type: "status", status: "loading-data" } },
          { event: { type: "text-delta", text: "Revenue rose." } },
          { event: { type: "chart-ready", result: chartResult("rev") } },
          { event: { type: "complete" } },
        ],
      },
      {
        // Deliberately long step delays so stop/supersede tests never lose a wall-clock race
        // under parallel CI CPU contention; AbortSignal wakes sleep() immediately on cancel.
        match: "slow",
        steps: [
          { event: { type: "status", status: "loading-data" }, delayMs: 5_000 },
          { event: { type: "text-delta", text: "Revenue rose." }, delayMs: 5_000 },
          { event: { type: "chart-ready", result: chartResult("rev") }, delayMs: 5_000 },
          { event: { type: "complete" }, delayMs: 5_000 },
        ],
      },
      {
        match: "drop",
        steps: [{ event: { type: "text-delta", text: "Partial" } }],
      },
    ],
  });
  const createId = ids();
  const hook = renderHook(() =>
    useChartpatchRuntime({
      transport,
      mode: "fixture",
      createId,
      resolvePresentationEdit: (text, latest) =>
        /bars/i.test(text)
          ? {
              note: "Showing it as bars.",
              edit: {
                op: "replaceSpec",
                value: {
                  schemaVersion: "1",
                  id: latest.spec.id,
                  datasetId: latest.dataset.id,
                  title: latest.spec.title,
                  type: "bar",
                  category: "month",
                  measures: ["revenue"],
                  orientation: "vertical",
                  stacking: "none",
                },
              },
            }
          : null,
    }),
  );
  return { transport, hook };
}

describe("useChartpatchRuntime", () => {
  it("streams a request to completion", async () => {
    const { hook } = setup();
    expect(hook.result.current.mode).toBe("fixture");
    await act(() => hook.result.current.send("revenue"));
    const [a] = answers(hook.result.current.state.messages);
    expect(a).toMatchObject({ text: "Revenue rose.", terminal: { type: "complete" } });
    expect(a?.results.map((r) => r.resultId)).toEqual(["rev"]);
    expect(hook.result.current.isRunning).toBe(false);
  });

  it("answers a presentation follow-up locally without a request", async () => {
    const { hook } = setup();
    await act(() => hook.result.current.send("revenue"));
    await act(() => hook.result.current.send("Show it as bars"));
    const all = answers(hook.result.current.state.messages);
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({ local: true, text: "Showing it as bars." });
    const chart = all[0]?.results[0]?.result;
    expect(chart?.status === "complete" && chart.spec.type).toBe("bar");
  });

  it("Stop marks the answer stopped and calls transport.stop", async () => {
    const { hook, transport } = setup();
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = hook.result.current.send("slow");
    });
    await waitFor(() => expect(hook.result.current.isRunning).toBe(true));
    await act(() => hook.result.current.stop());
    await act(() => pending);
    const [a] = answers(hook.result.current.state.messages);
    expect(a?.terminal).toEqual({ type: "cancelled", reason: "user" });
    expect(transport.stopped).toEqual(["id-1"]);
    expect(hook.result.current.canRetry).toBe(true);
  });

  it("a new submit while running stops the previous request first", async () => {
    const { hook, transport } = setup();
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = hook.result.current.send("slow");
    });
    await waitFor(() => expect(hook.result.current.isRunning).toBe(true));
    await act(() => hook.result.current.send("revenue"));
    await act(() => first);
    const all = answers(hook.result.current.state.messages);
    expect(all.map((m) => m.terminal?.type)).toEqual(["cancelled", "complete"]);
    expect(transport.stopped).toEqual(["id-1"]);
  });

  it("a dropped stream is interrupted, and Retry resends as a new request", async () => {
    const { hook } = setup();
    await act(() => hook.result.current.send("drop"));
    expect(answers(hook.result.current.state.messages)[0]?.terminal).toMatchObject({
      code: "STREAM_INTERRUPTED",
    });
    expect(hook.result.current.canRetry).toBe(true);
    await act(() => hook.result.current.retry());
    const all = answers(hook.result.current.state.messages);
    expect(all.map((m) => [m.requestId, m.prompt])).toEqual([
      ["id-1", "drop"],
      ["id-2", "drop"],
    ]);
  });
});

describe("toThreadMessage and tool parts", () => {
  it("maps text, charts, and the pending chart to assistant-ui parts", () => {
    const message: AssistantChatMessage = {
      role: "assistant",
      id: "a1",
      requestId: "r1",
      prompt: "q",
      status: "rendering",
      text: "Hello",
      results: [{ resultId: "x", result: chartResult("x"), revision: 2 }],
      pendingChart: true,
      terminal: null,
      lastSequence: 3,
    };
    const like = toThreadMessage(message);
    expect(like.status).toEqual({ type: "running" });
    const content = like.content as readonly { type: string; toolName?: string }[];
    expect(content.map((p) => p.type)).toEqual(["text", "tool-call", "tool-call"]);
    expect(content[1]?.toolName).toBe(CHART_TOOL_NAME);
    expect(readMessageMeta(like.metadata?.custom)).toMatchObject({ status: "rendering" });
  });

  it("classifies tool parts as input, output, or error and validates results", () => {
    const base = { toolCallId: "t", args: { resultId: "t", revision: 1 } };
    expect(toChartToolPartView({ ...base, result: undefined }).state).toBe("input");
    const ok = toChartToolPartView({ ...base, result: chartResult("t") });
    expect(ok).toMatchObject({ state: "output", revision: 1 });
    const bad = toChartToolPartView({ ...base, result: { status: "complete", rows: [] } });
    expect(bad).toMatchObject({ state: "error", error: { code: "DATA_INVALID" } });
    const failed = toChartToolPartView({
      ...base,
      result: {
        schemaVersion: "1",
        resultId: "t",
        status: "error",
        error: { code: "CHART_INVALID", message: "Bad spec.", retryable: false },
      },
    });
    expect(failed).toMatchObject({ state: "error", error: { code: "CHART_INVALID" } });
  });
});
