import { conversations } from "@/server/conversations";
import { authRequired, isSameOrigin, resolveIdentity } from "@/server/identity";

const noStore = { "cache-control": "private, no-store" };
const MAX_TEXT = 2000;

/** Send one question; the response is a stream of Chartpatch conversation events (SSE). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request))
    return Response.json({ error: { code: "ACCESS_DENIED" } }, { status: 403, headers: noStore });
  const identity = await resolveIdentity(request);
  if (!identity) return authRequired();
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as {
    text?: unknown;
    requestId?: unknown;
  } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const requestId =
    typeof body?.requestId === "string" && /^[\w-]{1,100}$/.test(body.requestId)
      ? body.requestId
      : null;
  if (!text || text.length > MAX_TEXT || !requestId) {
    return Response.json(
      { error: { code: "DATA_INVALID", message: "Send text and a request id." } },
      { status: 422, headers: noStore },
    );
  }
  const result = conversations().send(identity, id, text, requestId, request.signal);
  if ("stream" in result) {
    return new Response(result.stream, {
      headers: {
        ...noStore,
        "content-type": "text/event-stream; charset=utf-8",
        "x-accel-buffering": "no",
      },
    });
  }
  return Response.json(result.body, { status: result.status, headers: noStore });
}
