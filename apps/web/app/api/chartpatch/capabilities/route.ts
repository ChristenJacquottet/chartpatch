import { gateway } from "@/server/gateway";
import { PERSONAS, resolveIdentity } from "@/server/identity";

export const dynamic = "force-dynamic";

/**
 * Safe feature flags, plus the demo persona in fixture mode. Never includes the host or any
 * secret, and never reveals who is signed in in live mode.
 */
export async function GET(request: Request) {
  const identity = await resolveIdentity(request);
  const persona = identity?.persona;
  return Response.json(
    {
      ...gateway().capabilities(),
      ...(persona ? { persona, personaLabel: PERSONAS[persona].label } : {}),
      authenticated: identity !== null,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
