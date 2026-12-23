import { gateway } from "@/server/gateway";
import { authRequired, resolveIdentity } from "@/server/identity";

/** Governed query gateway. Private results: never cached by shared caches. */
export async function POST(request: Request) {
  const correlationId = crypto.randomUUID();
  const identity = await resolveIdentity(request);
  // No identity, no upstream call: nothing is authorized, no token is minted.
  if (!identity) return authRequired(correlationId);
  const result = await gateway().query(request, identity, correlationId);
  return Response.json(result.body, {
    status: result.status,
    headers: { "cache-control": "private, no-store", "x-correlation-id": correlationId },
  });
}
