import "server-only";
import { type NextRequest, NextResponse } from "next/server";
import { authRequired, isSameOrigin, resolveIdentity } from "@/server/identity";
import { resolveLiveModel } from "../../../../../packages/ai-sdk/examples/model.ts";
import {
  type Intent,
  runTurn,
  type Thread,
  type Turn,
} from "../../../../../packages/ai-sdk/examples/starter.ts";

// A bounded, process-local session for synthetic data. Nothing in the body selects a user,
// a dataset or a history. Replace the session store and fixture identity together in production.
const cookie = "cp_starter";
const lifetime = 15 * 60;
type Session = { thread: Thread; turn: Turn; expires: number; intent: Intent; busy: boolean };
const sessions = new Map<string, Session>();
const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function session(request: NextRequest) {
  const identity = await resolveIdentity(request);
  if (!identity) return null;
  const owner = JSON.stringify([
    identity.tenantKey,
    identity.subjectId,
    identity.authorizationScopeKey,
  ]);
  const key = request.cookies.get(cookie)?.value;
  const saved = key ? sessions.get(key) : undefined;
  const current =
    saved && saved.expires > Date.now() && saved.thread.owner === owner ? saved : undefined;
  return { owner, current };
}

// Real calls are opt-in, at a local development server only, with an owner-supplied access token.
function liveEnabled(request: NextRequest) {
  return (
    process.env.NODE_ENV === "development" &&
    ["localhost", "127.0.0.1"].includes(request.nextUrl.hostname) &&
    process.env.CHARTPATCH_STARTER_LIVE === "1"
  );
}

export async function GET(request: NextRequest) {
  const user = await session(request);
  if (!user) return authRequired();
  return reply({ turn: user.current?.turn, live: liveEnabled(request) });
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return reply({ error: "Access denied." }, 403);
  const user = await session(request);
  if (!user) return authRequired();
  const live = liveEnabled(request);
  if (
    live &&
    (!process.env.CHARTPATCH_STARTER_TOKEN ||
      request.headers.get("x-starter-token") !== process.env.CHARTPATCH_STARTER_TOKEN)
  ) {
    return reply({ error: "Enter the local starter token." }, 403);
  }
  const action = request.nextUrl.searchParams.get("action");
  const { current, owner } = user;
  if (action !== "donut" && action !== "bars" && action !== "repeat" && action !== "retry") {
    return reply({ error: "Choose a starter prompt." }, 400);
  }
  if (current?.busy) return reply({ error: "A turn is already running." }, 409);
  const previous = action === "donut" ? undefined : current;
  if (action !== "donut" && !previous)
    return reply({ error: "Session expired. Start again." }, 409);
  if (previous && previous.thread.messages.length >= 24)
    return reply({ error: "Thread full. Start again." }, 409);
  const intent = action === "retry" ? previous!.intent : action;
  if (current) current.busy = true;
  try {
    const thread: Thread = previous ? structuredClone(previous.thread) : { owner, messages: [] };
    const model = live ? resolveLiveModel(process.env, { scope: "starter" }).model : undefined;
    const turn = await runTurn(thread, owner, intent, model);
    const old = request.cookies.get(cookie)?.value;
    if (current && old) sessions.delete(old);
    for (const [id, value] of sessions) if (value.expires <= Date.now()) sessions.delete(id);
    if (sessions.size >= 100) sessions.delete(sessions.keys().next().value!);
    const key = crypto.randomUUID();
    sessions.set(key, { thread, turn, expires: Date.now() + lifetime * 1000, intent, busy: false });
    const response = reply({ turn, live });
    response.cookies.set(cookie, key, {
      httpOnly: true,
      sameSite: "strict",
      path: "/api/ai-sdk-starter",
      secure: request.nextUrl.protocol === "https:",
      maxAge: lifetime,
    });
    return response;
  } catch {
    return reply({ error: "No answer. Check model settings or retry the turn." }, 502);
  } finally {
    if (current) current.busy = false;
  }
}
