import { conversations } from "@/server/conversations";
import { authRequired, isSameOrigin, resolveIdentity } from "@/server/identity";

const noStore = { "cache-control": "private, no-store" };

/** Create an application conversation. The response holds an opaque id only. */
export async function POST(request: Request) {
  if (!isSameOrigin(request))
    return Response.json({ error: { code: "ACCESS_DENIED" } }, { status: 403, headers: noStore });
  const identity = await resolveIdentity(request);
  if (!identity) return authRequired();
  const body = (await request.json().catch(() => ({}))) as { model?: unknown };
  const model = typeof body.model === "string" ? body.model : undefined;
  const result = await conversations().create(identity, model);
  return Response.json(result.body, { status: result.status, headers: noStore });
}
