import "server-only";

import { NextResponse } from "next/server";
import {
  createConversation,
  encodeSseResponse,
  planServerTurn,
  resolveSessionUser,
} from "@/lib/chat-server";

export const dynamic = "force-dynamic";

/**
 * Pluggable server-only analytics chat recipe.
 *
 * - Auth boundary: `resolveSessionUser(request)` validates the caller server-side.
 * - Opaque `datasetId`: rows stay on the server; only `summarizeChartToolResult(result)`
 *   (field metadata, row count, spec, warnings — zero row cells) is returned for model replay.
 * - Streaming protocol: returns `text/event-stream` ConversationEvents by default, or JSON
 *   when `Accept: application/json` is sent.
 * - For `createHttpTransport({ baseUrl: "/api/chat" })`, see `[...path]/route.ts` which serves
 *   `/conversations`, `/conversations/:id/messages`, and `/conversations/:id/stop`.
 */
export async function GET() {
  return NextResponse.json({
    protocol: "chartpatch-conversation-v1",
    transportRoutes: [
      "POST /api/chat/conversations",
      "POST /api/chat/conversations/:id/messages",
      "POST /api/chat/conversations/:id/stop",
    ],
    replaySafety: "summarizeChartToolResult strips all row cells before model history replay.",
  });
}

export async function POST(request: Request) {
  const session = resolveSessionUser(request);
  if (!session) {
    return NextResponse.json(
      { code: "AUTH_REQUIRED", message: "Sign in or provide x-chartpatch-token." },
      { status: 401 },
    );
  }

  let body: { text?: unknown; requestId?: unknown; conversationId?: unknown };
  try {
    body = (await request.json()) as {
      text?: unknown;
      requestId?: unknown;
      conversationId?: unknown;
    };
  } catch {
    return NextResponse.json(
      { code: "DATA_INVALID", message: "Request body must be valid JSON." },
      { status: 400 },
    );
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) {
    return NextResponse.json(
      { code: "DATA_INVALID", message: "Field `text` is required." },
      { status: 400 },
    );
  }

  const requestId =
    typeof body.requestId === "string" && body.requestId.trim() !== ""
      ? body.requestId.trim()
      : crypto.randomUUID();
  const conversationId =
    typeof body.conversationId === "string" && body.conversationId.trim() !== ""
      ? body.conversationId.trim()
      : createConversation(session.userId);

  const planned = planServerTurn(session.userId, text, requestId);

  if (request.headers.get("accept")?.includes("application/json")) {
    return NextResponse.json({
      conversationId,
      datasetId: planned.datasetId,
      modelFeedback: planned.modelFeedback,
      events: planned.events,
    });
  }

  return encodeSseResponse(planned.events);
}
