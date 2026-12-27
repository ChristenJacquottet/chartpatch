import { gateway } from "@/server/gateway";

export const dynamic = "force-dynamic";

function resolveBuildSha(): string | null {
  return (
    process.env.VERCEL_GIT_COMMIT_SHA?.trim() || process.env.CHARTPATCH_BUILD_SHA?.trim() || null
  );
}

/** Process and configuration readiness. Never queries private data or reveals the host or secrets. */
export function GET() {
  const { mode, configured } = gateway().capabilities();
  return Response.json(
    { status: configured ? "ok" : "misconfigured", mode, buildSha: resolveBuildSha() },
    { status: configured ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
