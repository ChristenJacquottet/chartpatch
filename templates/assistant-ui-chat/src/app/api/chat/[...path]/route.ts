import "server-only";

import { NextResponse } from "next/server";
import {
  createConversation,
  encodeSseResponse,
  planServerTurn,
  resolveSessionUser,
  stopConversationRequest,
  verifyConversationOwner,
} from "@/lib/chat-server";

export const dynamic = "force-dynamic";

/**
 * Implements the three routes used by `createHttpTransport({ baseUrl: "/api/chat" })`:
 * - POST /api/chat/conversations
 * - POST /api/chat/conversations/:id/messages
 * - POST /api/chat/conversations/:id/stop
 */
export async function POST(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const session = resolveSessionUser(request);
  if (!session) {
    return NextResponse.json(
      { code: "AUTH_REQUIRED", message: "Authentication required." },
      { status: 401 },
    );
  }

  const { path: segments } = await context.params;

  if (segments.length === 1 && segments[0] === "conversations") {
    const conversationId = createConversation(session.userId);
    return NextResponse.json({ conversationId });
  }

  if (segments.length === 3 && segments[0] === "conversations") {
    const conversationId = segments[1] ?? "";
    const action = segments[2] ?? "";

    if (!verifyConversationOwner(session.userId, conversationId)) {
      return NextResponse.json(
        { code: "RESOURCE_NOT_FOUND", message: "Conversation not found." },
        { status: 404 },
      );
    }

    let body: { text?: unknown; requestId?: unknown };
    try {
      body = (await request.json()) as { text?: unknown; requestId?: unknown };
    } catch {
      return NextResponse.json(
        { code: "DATA_INVALID", message: "Request body must be valid JSON." },
        { status: 400 },
      );
    }

    const requestId =
      typeof body.requestId === "string" && body.requestId.trim() !== ""
        ? body.requestId.trim()
        : crypto.randomUUID();

    if (action === "stop") {
      stopConversationRequest(session.userId, conversationId, requestId);
      return NextResponse.json({ stopped: true });
    }

    if (action === "messages") {
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text) {
        return NextResponse.json(
          { code: "DATA_INVALID", message: "Field `text` is required." },
          { status: 400 },
        );
      }
      const planned = planServerTurn(session.userId, text, requestId);
      return encodeSseResponse(planned.events);
    }
  }

  return NextResponse.json(
    { code: "RESOURCE_NOT_FOUND", message: "Unknown chat transport route." },
    { status: 404 },
  );
}
