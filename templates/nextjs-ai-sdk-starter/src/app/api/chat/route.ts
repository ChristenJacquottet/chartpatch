import "server-only";
import { timingSafeEqual } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { createLiveModel, redactProviderError, resolveProviderConfig } from "@/lib/providers";
import { type Intent, runTurn, type Thread, type Turn } from "@/lib/starter";

const SESSION_COOKIE = "cp_starter_sid";
const SESSION_TTL_SECONDS = 15 * 60;
const MAX_SESSIONS = 100;
const MAX_MESSAGES = 24;

interface AuthenticatedUser {
  tenantId: string;
  userId: string;
  scope: string;
}

interface SessionRecord {
  thread: Thread;
  turn: Turn;
  expiresAt: number;
  intent: Intent;
  busy: boolean;
}

// Process-local session store for the starter's synthetic dataset.
// Replace with Redis / Postgres keyed by your verified user identity before deploying to production.
const sessions = new Map<string, SessionRecord>();

function jsonReply(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === request.nextUrl.origin;
  const referer = request.headers.get("referer");
  if (!referer) return false;
  try {
    return new URL(referer).origin === request.nextUrl.origin;
  } catch {
    return false;
  }
}

function safeTokenEquals(provided: string | null, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Resolve the authenticated application user on the server.
 *
 * TODO(production): Replace this placeholder with your real identity provider:
 * - Clerk:    `const { userId, orgId } = await auth();`
 * - NextAuth: `const session = await getServerSession(authOptions);`
 * - Supabase: `const { data: { user } } = await supabase.auth.getUser();`
 *
 * Never read userId or tenantId from the request body or query string.
 */
async function resolveUser(request: NextRequest): Promise<AuthenticatedUser | null> {
  const isLocalHost = ["localhost", "127.0.0.1"].includes(request.nextUrl.hostname);
  if (process.env.NODE_ENV !== "production" && isLocalHost) {
    return {
      tenantId: "local-dev",
      userId: "starter-analyst",
      scope: "orders:read",
    };
  }
  return null;
}

async function resolveSession(request: NextRequest) {
  const user = await resolveUser(request);
  if (!user) return null;

  const owner = JSON.stringify([user.tenantId, user.userId, user.scope]);
  const sessionId = request.cookies.get(SESSION_COOKIE)?.value;
  const saved = sessionId ? sessions.get(sessionId) : undefined;
  const current =
    saved && saved.expiresAt > Date.now() && saved.thread.owner === owner ? saved : undefined;

  return { owner, current };
}

function clientProviderInfo() {
  const config = resolveProviderConfig();
  return {
    provider: config.provider,
    model: config.model,
    live: config.live,
    tokenRequired: config.live,
  };
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await resolveSession(request);
  if (!session) {
    return jsonReply(
      { error: "Authentication required. Wire resolveUser() in src/app/api/chat/route.ts." },
      401,
    );
  }
  return jsonReply({
    turn: session.current?.turn,
    ...clientProviderInfo(),
  });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return jsonReply({ error: "Cross-origin requests are not allowed." }, 403);
  }

  const session = await resolveSession(request);
  if (!session) {
    return jsonReply(
      { error: "Authentication required. Wire resolveUser() in src/app/api/chat/route.ts." },
      401,
    );
  }

  const providerConfig = resolveProviderConfig();
  if (providerConfig.live) {
    const expectedToken = process.env.CHARTPATCH_STARTER_TOKEN?.trim();
    const providedToken = request.headers.get("x-starter-token");
    if (!expectedToken || !safeTokenEquals(providedToken, expectedToken)) {
      return jsonReply(
        { error: "Enter CHARTPATCH_STARTER_TOKEN before sending live provider requests." },
        403,
      );
    }
  }

  const action = request.nextUrl.searchParams.get("action");
  if (action !== "donut" && action !== "bars" && action !== "repeat" && action !== "retry") {
    return jsonReply({ error: "Choose a valid starter prompt." }, 400);
  }

  const { current, owner } = session;
  if (current?.busy) {
    return jsonReply({ error: "A turn is already running for this session." }, 409);
  }

  const previous = action === "donut" ? undefined : current;
  if (action !== "donut" && !previous) {
    return jsonReply({ error: "Session expired. Start again." }, 409);
  }
  if (previous && previous.thread.messages.length >= MAX_MESSAGES) {
    return jsonReply({ error: "Thread full. Start again." }, 409);
  }

  const intent: Intent = action === "retry" ? previous!.intent : action;
  if (current) current.busy = true;

  try {
    const thread: Thread = previous ? structuredClone(previous.thread) : { owner, messages: [] };
    const model = providerConfig.live ? createLiveModel(providerConfig) : undefined;
    const turn = await runTurn(thread, owner, intent, model);

    const oldId = request.cookies.get(SESSION_COOKIE)?.value;
    if (current && oldId) sessions.delete(oldId);
    for (const [id, entry] of sessions) {
      if (entry.expiresAt <= Date.now()) sessions.delete(id);
    }
    if (sessions.size >= MAX_SESSIONS) {
      const oldestKey = sessions.keys().next().value;
      if (oldestKey) sessions.delete(oldestKey);
    }

    const nextId = crypto.randomUUID();
    sessions.set(nextId, {
      thread,
      turn,
      expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000,
      intent,
      busy: false,
    });

    const response = jsonReply({ turn, ...clientProviderInfo() });
    response.cookies.set(SESSION_COOKIE, nextId, {
      httpOnly: true,
      sameSite: "strict",
      path: "/api/chat",
      secure: request.nextUrl.protocol === "https:",
      maxAge: SESSION_TTL_SECONDS,
    });
    return response;
  } catch (error) {
    console.error("[chartpatch-starter] turn failed:", redactProviderError(error));
    return jsonReply({ error: "No answer. Check provider configuration or retry the turn." }, 502);
  } finally {
    if (current) current.busy = false;
  }
}
