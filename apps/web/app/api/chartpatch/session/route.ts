import { COOKIE, isSameOrigin, PERSONAS, sessionCookieValue } from "@/server/identity";

/**
 * Switch the synthetic demo persona (fixture mode only). This is a demonstration of
 * server-side isolation, not an authentication system; live deployments plug in their own.
 */
export async function POST(request: Request) {
  if (process.env.CHARTPATCH_MODE === "thoughtspot") return new Response(null, { status: 404 });
  if (!isSameOrigin(request))
    return Response.json({ error: { code: "ACCESS_DENIED" } }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { persona?: unknown } | null;
  const persona = body?.persona;
  if (typeof persona !== "string" || !Object.hasOwn(PERSONAS, persona)) {
    return Response.json({ error: { code: "DATA_INVALID" } }, { status: 422 });
  }
  const secure =
    process.env.NODE_ENV === "production" && new URL(request.url).protocol === "https:"
      ? "; Secure"
      : "";
  return new Response(null, {
    status: 204,
    headers: {
      "set-cookie": `${COOKIE}=${sessionCookieValue(persona as keyof typeof PERSONAS)}; Path=/; HttpOnly; SameSite=Lax${secure}`,
      "cache-control": "no-store",
    },
  });
}
