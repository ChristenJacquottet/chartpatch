import { describe, expect, it } from "vitest";
import {
  type AssistantChatMessage,
  applyEvent,
  applyLocalEdit,
  type ChatState,
  cancelRequest,
  failRequest,
  finishStream,
  initialChatState,
  isRunning,
  latestCompleteResult,
  startRequest,
} from "../src/event-adapter.js";
import { chartResult, ev } from "./helpers.js";

const R = "req-1";

function run(events: unknown[], requestId = R): ChatState {
  return events.reduce<ChatState>(
    (s, e) => applyEvent(s, e),
    startRequest(initialChatState, { requestId, text: "Show monthly revenue" }),
  );
}

function answer(state: ChatState, requestId = R): AssistantChatMessage {
  const m = state.messages.find((x) => x.role === "assistant" && x.requestId === requestId);
  if (m?.role !== "assistant") throw new Error("no assistant message");
  return m;
}

describe("startRequest", () => {
  it("appends the user message and one running assistant message", () => {
    const s = startRequest(initialChatState, { requestId: R, text: "Hi" });
    expect(s.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(answer(s)).toMatchObject({ prompt: "Hi", terminal: null, text: "", results: [] });
    expect(isRunning(s)).toBe(true);
  });
});

describe("applyEvent", () => {
  it("tracks status, appends text, and completes", () => {
    const s = run([
      ev(R, 0, { type: "status", status: "connecting" }),
      ev(R, 1, { type: "status", status: "querying" }),
      ev(R, 2, { type: "text-delta", text: "Revenue rose " }),
      ev(R, 3, { type: "text-delta", text: "in October." }),
    ]);
    expect(answer(s).status).toBe("querying");
    expect(answer(s).text).toBe("Revenue rose in October.");
    const done = applyEvent(s, ev(R, 4, { type: "complete" }));
    expect(answer(done).terminal).toEqual({ type: "complete" });
    expect(answer(done).status).toBeNull();
    expect(isRunning(done)).toBe(false);
  });

  it("shows a pending chart from loading-data until chart-ready", () => {
    const s = run([ev(R, 0, { type: "status", status: "loading-data" })]);
    expect(answer(s).pendingChart).toBe(true);
    const ready = applyEvent(s, ev(R, 1, { type: "chart-ready", result: chartResult("a") }));
    expect(answer(ready).pendingChart).toBe(false);
    expect(answer(ready).results).toHaveLength(1);
  });

  it("keeps multiple charts in arrival order", () => {
    const s = run([
      ev(R, 0, { type: "chart-ready", result: chartResult("b") }),
      ev(R, 1, { type: "chart-ready", result: chartResult("a") }),
      ev(R, 2, { type: "chart-ready", result: chartResult("c") }),
      ev(R, 3, { type: "complete" }),
    ]);
    expect(answer(s).results.map((r) => r.resultId)).toEqual(["b", "a", "c"]);
  });

  it("updates a repeated chart-ready in place without duplicating it", () => {
    const s = run([
      ev(R, 0, { type: "chart-ready", result: chartResult("a", "First") }),
      ev(R, 1, { type: "chart-ready", result: chartResult("b") }),
      ev(R, 2, { type: "chart-ready", result: chartResult("a", "Updated") }),
    ]);
    const results = answer(s).results;
    expect(results.map((r) => r.resultId)).toEqual(["a", "b"]);
    expect(results[0]?.revision).toBe(1);
    expect(results[0]?.result.status === "complete" && results[0].result.spec.title).toBe(
      "Updated",
    );
  });

  it("records mapping-required results", () => {
    const complete = chartResult("m");
    const s = run([
      ev(R, 0, {
        type: "mapping-required",
        result: {
          schemaVersion: "1",
          resultId: "m",
          status: "needs-mapping",
          dataset: complete.dataset,
          suggestions: [
            {
              spec: complete.spec,
              score: 1,
              reasons: [],
              warnings: [],
              requiresConfirmation: true,
            },
          ],
        },
      }),
    ]);
    expect(answer(s).results[0]?.result.status).toBe("needs-mapping");
  });

  it("keeps text when an error ends the request", () => {
    const s = run([
      ev(R, 0, { type: "text-delta", text: "Partial answer" }),
      ev(R, 1, {
        type: "error",
        code: "UPSTREAM_TIMEOUT",
        message: "The data source took too long to respond.",
        retryable: true,
      }),
    ]);
    expect(answer(s).text).toBe("Partial answer");
    expect(answer(s).terminal).toEqual({
      type: "error",
      code: "UPSTREAM_TIMEOUT",
      message: "The data source took too long to respond.",
      retryable: true,
    });
  });

  it("marks cancel as stopped with no success completion", () => {
    const s = run([
      ev(R, 0, { type: "text-delta", text: "Working" }),
      ev(R, 1, { type: "cancelled", reason: "user" }),
      ev(R, 2, { type: "complete" }),
    ]);
    expect(answer(s).terminal).toEqual({ type: "cancelled", reason: "user" });
  });

  it("accepts exactly one terminal state and ignores later events", () => {
    const s = run([
      ev(R, 0, { type: "complete" }),
      ev(R, 1, { type: "error", code: "INTERNAL_ERROR", message: "x", retryable: true }),
      ev(R, 2, { type: "text-delta", text: "late" }),
      ev(R, 3, { type: "chart-ready", result: chartResult("late") }),
    ]);
    expect(answer(s)).toMatchObject({ terminal: { type: "complete" }, text: "", results: [] });
  });

  it("drops out-of-order and duplicate sequences", () => {
    const s = run([
      ev(R, 0, { type: "text-delta", text: "a" }),
      ev(R, 2, { type: "text-delta", text: "c" }),
      ev(R, 1, { type: "text-delta", text: "b" }),
      ev(R, 2, { type: "text-delta", text: "c" }),
    ]);
    expect(answer(s).text).toBe("ac");
    expect(answer(s).lastSequence).toBe(2);
  });

  it("ignores unknown, invalid, and foreign events and returns the same state", () => {
    const s = run([]);
    for (const bad of [
      { ...ev(R, 0, { type: "complete" }), type: "thinking" },
      { ...ev(R, 0, { type: "complete" }), extra: true },
      "not an event",
      null,
      ev("other-request", 0, { type: "complete" }),
    ]) {
      expect(applyEvent(s, bad)).toBe(s);
    }
  });
});

describe("stream endings", () => {
  it("maps a stream that ends without a terminal event to STREAM_INTERRUPTED", () => {
    const s = finishStream(run([ev(R, 0, { type: "text-delta", text: "Half" })]), R);
    expect(answer(s).text).toBe("Half");
    expect(answer(s).terminal).toMatchObject({
      type: "error",
      code: "STREAM_INTERRUPTED",
      retryable: true,
    });
  });

  it("keeps an existing terminal state when the stream ends", () => {
    const done = run([ev(R, 0, { type: "complete" })]);
    expect(finishStream(done, R)).toBe(done);
  });

  it("cancelRequest and failRequest end only running requests", () => {
    const s = cancelRequest(run([]), R);
    expect(answer(s).terminal).toEqual({ type: "cancelled", reason: "user" });
    expect(failRequest(s, R, "INTERNAL_ERROR")).toBe(s);
    const failed = failRequest(run([]), R, "ACCESS_DENIED");
    expect(answer(failed).terminal).toMatchObject({ code: "ACCESS_DENIED", retryable: false });
  });
});

describe("applyLocalEdit", () => {
  const withChart = () =>
    run([
      ev(R, 0, { type: "chart-ready", result: chartResult("a") }),
      ev(R, 1, { type: "complete" }),
    ]);

  it("replaces the chart spec in place, keeps rows, and appends a local note", () => {
    const s = withChart();
    const latest = latestCompleteResult(s);
    if (!latest) throw new Error("no chart");
    const bar = {
      schemaVersion: "1" as const,
      id: latest.spec.id,
      datasetId: latest.dataset.id,
      title: latest.spec.title,
      type: "bar" as const,
      category: "month",
      measures: ["revenue"],
      orientation: "vertical" as const,
      stacking: "none" as const,
    };
    const out = applyLocalEdit(s, {
      id: "edit-1",
      text: "Show it as bars",
      resultId: "a",
      edit: { op: "replaceSpec", value: bar },
      note: "Showing it as bars.",
    });
    expect(out.ok).toBe(true);
    const edited = latestCompleteResult(out.state);
    expect(edited?.spec.type).toBe("bar");
    expect(edited?.dataset).toBe(latest.dataset);
    expect(answer(out.state).results[0]?.revision).toBe(1);
    expect(out.state.messages.slice(-2)).toMatchObject([
      { role: "user", text: "Show it as bars" },
      {
        role: "assistant",
        local: true,
        text: "Showing it as bars.",
        terminal: { type: "complete" },
      },
    ]);
  });

  it("rejects a data-scope change and leaves the state unchanged", () => {
    const s = withChart();
    const latest = latestCompleteResult(s);
    if (!latest) throw new Error("no chart");
    const out = applyLocalEdit(s, {
      id: "edit-2",
      text: "x",
      resultId: "a",
      edit: { op: "replaceSpec", value: { ...latest.spec, datasetId: "other" } },
      note: "",
    });
    expect(out.ok).toBe(false);
    expect(out.state).toBe(s);
  });

  it("local notes do not receive transport events", () => {
    const s = withChart();
    const out = applyLocalEdit(s, {
      id: "edit-3",
      text: "x",
      resultId: "a",
      edit: { op: "setTitle", value: "Renamed" },
      note: "Renamed.",
    });
    expect(applyEvent(out.state, ev("edit-3", 0, { type: "text-delta", text: "!" }))).toBe(
      out.state,
    );
  });
});
