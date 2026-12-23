import { conversations } from "@/server/conversations";
import { authRequired, isSameOrigin, resolveIdentity } from "@/server/identity";

/** Stop the active generation. Local work stops at once; upstream stop only when supported. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request))
    return Response.json({ error: { code: "ACCESS_DENIED" } }, { status: 403 });
  const identity = await resolveIdentity(request);
  if (!identity) return authRequired();
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { requestId?: unknown } | null;
  if (typeof body?.requestId !== "string")
    return Response.json({ error: { code: "DATA_INVALID" } }, { status: 422 });
  const result = await conversations().stop(identity, id, body.requestId);
  return Response.json(result.body, {
    status: result.status,
    headers: { "cache-control": "private, no-store" },
  });
}
