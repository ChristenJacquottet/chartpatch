import { gateway } from "@/server/gateway";

export const dynamic = "force-dynamic";

/** Process and configuration readiness. Never queries private data or reveals the host or secrets. */
export function GET() {
  const { mode, configured } = gateway().capabilities();
  return Response.json(
    { status: configured ? "ok" : "misconfigured", mode },
    { status: configured ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
