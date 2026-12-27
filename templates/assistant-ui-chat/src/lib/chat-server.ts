import "server-only";

import { timingSafeEqual } from "node:crypto";
import {
  buildChartToolResult,
  type ChartToolResult,
  type ChartToolResultSummary,
  type ConversationEvent,
  ConversationEventSchema,
  summarizeChartToolResult,
} from "@chartpatch/agent";
import type { ChartDataset, ChartSpec } from "@chartpatch/core";
import {
  accountAverageOrderDataset,
  monthlyRevenueDataset,
  westMonthlyRevenueDataset,
} from "@/lib/scripted-turns";

/**
 * Server-only analytics chat boundary:
 * 1. Resolve user identity from your server session (never from the request body).
 * 2. Keep rows server-side behind an opaque, owner-scoped `datasetId`.
 * 3. Feed only `summarizeChartToolResult(result)` back to your LLM — never row values.
 * 4. Validate every outbound `ConversationEvent` with monotonic `sequence` and one terminal event.
 */

interface StoredDataset {
  owner: string;
  dataset: ChartDataset;
}

interface StoredConversation {
  owner: string;
  activeRequests: Set<string>;
}

const datasetStore = new Map<string, StoredDataset>();
const conversationStore = new Map<string, StoredConversation>();

export interface AuthenticatedSession {
  userId: string;
}

/**
 * Replace this helper with real server-side auth (Clerk, NextAuth, Supabase, etc.).
 * Never trust a userId or tenantId supplied in the JSON request body.
 */
export function resolveSessionUser(request: Request): AuthenticatedSession | null {
  const configuredToken = process.env.CHARTPATCH_CHAT_API_TOKEN?.trim();
  if (configuredToken) {
    const provided = request.headers.get("x-chartpatch-token") ?? "";
    const a = Buffer.from(provided, "utf8");
    const b = Buffer.from(configuredToken, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return null;
    }
  }
  return { userId: "local-dev-user" };
}

export function createConversation(owner: string): string {
  const conversationId = crypto.randomUUID();
  conversationStore.set(conversationId, { owner, activeRequests: new Set() });
  return conversationId;
}

export function verifyConversationOwner(owner: string, conversationId: string): boolean {
  const conversation = conversationStore.get(conversationId);
  return conversation !== undefined && conversation.owner === owner;
}

export function stopConversationRequest(
  owner: string,
  conversationId: string,
  requestId: string,
): boolean {
  const conversation = conversationStore.get(conversationId);
  if (!conversation || conversation.owner !== owner) return false;
  conversation.activeRequests.delete(requestId);
  return true;
}

function registerOpaqueDataset(owner: string, sourceDataset: ChartDataset): ChartDataset {
  const opaqueId = `ds_${crypto.randomUUID()}`;
  const scopedDataset: ChartDataset = { ...sourceDataset, id: opaqueId };
  datasetStore.set(opaqueId, { owner, dataset: scopedDataset });
  return scopedDataset;
}

export function resolveAuthorizedDataset(owner: string, datasetId: string): ChartDataset | null {
  const entry = datasetStore.get(datasetId);
  if (!entry || entry.owner !== owner) return null;
  return entry.dataset;
}

/**
 * Replay-safety guard: verifies zero dataset row values appear inside the model-facing
 * summary returned by `summarizeChartToolResult`.
 */
export function assertZeroRowsInModelSummary(
  dataset: ChartDataset,
  summary: ChartToolResultSummary,
): void {
  const serialized = JSON.stringify(summary);
  const leaked = dataset.rows
    .flatMap((row) => Object.values(row).map(String))
    .filter((cell) => cell.length > 0 && serialized.includes(cell));
  if (leaked.length > 0) {
    throw new Error(`Row cells leaked into model feedback: ${leaked.join(", ")}`);
  }
}

export interface PlannedServerTurn {
  datasetId: string;
  modelFeedback: ChartToolResultSummary;
  events: ConversationEvent[];
}

export function planServerTurn(owner: string, text: string, requestId: string): PlannedServerTurn {
  const messageId = `msg_${requestId}`;
  const lower = text.toLowerCase();

  let seq = 0;
  const emit = (payload: Record<string, unknown>): ConversationEvent =>
    ConversationEventSchema.parse({
      ...payload,
      schemaVersion: "1",
      requestId,
      messageId,
      sequence: seq++,
    });

  // Replace this branch with your parameterized SQL / warehouse query + LLM tool loop.
  if (lower.includes("donut") && lower.includes("average")) {
    const scoped = registerOpaqueDataset(owner, accountAverageOrderDataset);
    const authorized = resolveAuthorizedDataset(owner, scoped.id);
    if (!authorized) throw new Error("Authorized dataset lookup failed.");

    const result: ChartToolResult = buildChartToolResult(authorized, {
      resultId: `res_${requestId}`,
      spec: {
        schemaVersion: "1",
        id: "aov-donut",
        datasetId: authorized.id,
        title: "Average order value by account",
        type: "donut",
        category: "account",
        value: "average_order",
      },
    });
    const modelFeedback = summarizeChartToolResult(result);
    assertZeroRowsInModelSummary(authorized, modelFeedback);

    const refusalMessage =
      result.status === "error"
        ? (result.error.issues?.[0]?.message ?? result.error.message)
        : "Average order value cannot be drawn as a donut.";

    return {
      datasetId: authorized.id,
      modelFeedback,
      events: [
        emit({ type: "status", status: "querying" }),
        emit({
          type: "text-delta",
          text: "Refused donut request: averages are non-additive (donut-not-additive). Ask for bars or inspect an exact table instead.",
        }),
        emit({
          type: "error",
          code: "CHART_INVALID",
          message: refusalMessage,
          retryable: false,
        }),
      ],
    };
  }

  const isWest = lower.includes("west");
  const baseDataset = isWest ? westMonthlyRevenueDataset : monthlyRevenueDataset;
  const scoped = registerOpaqueDataset(owner, baseDataset);
  const authorized = resolveAuthorizedDataset(owner, scoped.id);
  if (!authorized) throw new Error("Authorized dataset lookup failed.");

  const spec: ChartSpec = {
    schemaVersion: "1",
    id: isWest ? "monthly-revenue-west" : "monthly-revenue",
    datasetId: authorized.id,
    title: isWest ? "Monthly revenue, West region" : "Monthly revenue",
    description: isWest
      ? "Authorized server query for West region. Synthetic sample data."
      : "Authorized server query across all regions. Synthetic sample data.",
    type: "line",
    x: "month",
    measures: ["revenue"],
  };

  const result = buildChartToolResult(authorized, { resultId: `res_${requestId}`, spec });
  const modelFeedback = summarizeChartToolResult(result);
  assertZeroRowsInModelSummary(authorized, modelFeedback);

  if (result.status !== "complete") {
    return {
      datasetId: authorized.id,
      modelFeedback,
      events: [
        emit({
          type: "error",
          code: result.status === "error" ? result.error.code : "MAPPING_REQUIRED",
          message:
            result.status === "error" ? result.error.message : "Field mapping confirmation needed.",
          retryable: false,
        }),
      ],
    };
  }

  return {
    datasetId: authorized.id,
    modelFeedback,
    events: [
      emit({ type: "status", status: "querying" }),
      emit({
        type: "text-delta",
        text: isWest
          ? "Loaded the authorized West region revenue slice from the server route. Rows were stripped via summarizeChartToolResult before model feedback."
          : "Loaded monthly revenue from the server route. Rows stayed server-side behind an opaque datasetId and were stripped from model feedback.",
      }),
      emit({ type: "status", status: "loading-data" }),
      emit({ type: "chart-ready", result }),
      emit({ type: "complete" }),
    ],
  };
}

export function encodeSseResponse(events: readonly ConversationEvent[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}
