import "server-only";
import { createHash } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import type { StarterState, TurnRecord } from "@/app/examples/ai-sdk-starter/wire";
import { authRequired, isSameOrigin, resolveIdentity } from "@/server/identity";
import { RowExposure, resolveLiveModel } from "../../../../../packages/ai-sdk/examples/model.ts";
import {
  type Ask,
  type Intent,
  prompts,
  runTurn,
  type Thread,
} from "../../../../../packages/ai-sdk/examples/starter.ts";

// A bounded, process-local session for synthetic data. Nothing in the body selects a user,
// a dataset or a history. Replace the session store and fixture identity together in production.
const cookie = "cp_starter";
const lifetime = 15 * 60;
// A full thread starts over. The finished turns stay on screen, up to this many.
const maxMessages = 24;
const maxTurns = 12;
const maxQuestion = 500;
type Session = { thread: Thread; turns: TurnRecord[]; ask: Ask; expires: number; busy: boolean };
const sessions = new Map<string, Session>();
const isIntent = (value: string | null): value is Intent =>
  value !== null && Object.hasOwn(prompts, value);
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

function state(
  owner: string,
  live: boolean,
  turns: TurnRecord[] = [],
  sessionNotice?: string,
): StarterState {
  const viewer = createHash("sha256").update(owner).digest("base64url").slice(0, 16);
  return { turn: turns.at(-1), turns, live, viewer, sessionNotice };
}

export async function GET(request: NextRequest) {
  const user = await session(request);
  if (!user) return authRequired();
  const lost = !user.current && request.cookies.has(cookie);
  return reply(
    state(
      user.owner,
      liveEnabled(request),
      user.current?.turns,
      lost ? "The server no longer has the earlier session. This is a fresh start." : undefined,
    ),
  );
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return reply({ error: "Access denied." }, 403);
  const user = await session(request);
  if (!user) return authRequired();
  const live = liveEnabled(request);
  const params = request.nextUrl.searchParams;
  const action = params.get("action");
  const { current, owner } = user;
  const old = request.cookies.get(cookie)?.value;
  if (current?.busy) return reply({ error: "A turn is already running." }, 409);

  if (action === "reset") {
    if (current && old) sessions.delete(old);
    const response = reply(state(owner, live));
    response.cookies.set(cookie, "", { path: "/api/ai-sdk-starter", maxAge: 0 });
    return response;
  }

  if (
    live &&
    (!process.env.CHARTPATCH_STARTER_TOKEN ||
      request.headers.get("x-starter-token") !== process.env.CHARTPATCH_STARTER_TOKEN)
  ) {
    return reply({ error: "Enter the local starter token." }, 403);
  }

  let ask: Ask;
  if (isIntent(action)) ask = action;
  else if (action === "retry") ask = current?.ask ?? "donut";
  else if (action === "ask" && live) {
    const question = (await request.text()).trim();
    if (!question || question.length > maxQuestion)
      return reply({ error: `Ask a question of up to ${maxQuestion} characters.` }, 400);
    ask = { question };
  } else return reply({ error: "Choose a starter prompt." }, 400);
  // Reading the body gave other requests a chance to start a turn.
  if (current?.busy) return reply({ error: "A turn is already running." }, 409);

  // A follow-up may reach a process that never saw the session. Start a new one and say so.
  const full = current !== undefined && current.thread.messages.length >= maxMessages;
  const lost = !current && (old !== undefined || params.has("continues"));
  const sessionNotice = full
    ? "The earlier thread was full, so this turn starts a new one."
    : lost
      ? "The server no longer has the earlier session, so this turn starts a new one."
      : undefined;
  if (current) current.busy = true;
  try {
    const thread: Thread =
      current && !full ? structuredClone(current.thread) : { owner, messages: [] };
    const model = live ? resolveLiveModel(process.env, { scope: "starter" }).model : undefined;
    const turn: TurnRecord = {
      ...(await runTurn(thread, owner, ask, model)),
      id: crypto.randomUUID(),
      intent: typeof ask === "string" ? ask : "ask",
      sessionNotice,
    };
    const turns = [...(current?.turns ?? []), turn].slice(-maxTurns);
    if (current && old) sessions.delete(old);
    for (const [id, value] of sessions) if (value.expires <= Date.now()) sessions.delete(id);
    if (sessions.size >= 100) sessions.delete(sessions.keys().next().value!);
    const key = crypto.randomUUID();
    sessions.set(key, { thread, turns, ask, expires: Date.now() + lifetime * 1000, busy: false });
    const response = reply(state(owner, live, turns, sessionNotice));
    response.cookies.set(cookie, key, {
      httpOnly: true,
      sameSite: "strict",
      path: "/api/ai-sdk-starter",
      secure: request.nextUrl.protocol === "https:",
      maxAge: lifetime,
    });
    return response;
  } catch (error) {
    if (error instanceof RowExposure)
      return reply({ error: "Stopped. A model request contained a row value." }, 502);
    return reply({ error: "No answer. Check model settings or retry the turn." }, 502);
  } finally {
    if (current) current.busy = false;
  }
}
