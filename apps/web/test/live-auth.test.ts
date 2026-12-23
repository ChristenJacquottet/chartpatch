// @vitest-environment node
/**
 * Live-mode authentication at the route boundary (SPEC.md §13.5, §15.2). Without an identity from
 * the live resolver, every protected route answers 401 AUTH_REQUIRED before any token is minted
 * or any upstream call is made, whatever persona cookie the request carries.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { AuthContext } from "@chartpatch/thoughtspot";
import { createThoughtSpotAdapter } from "@chartpatch/thoughtspot/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createConversationService } from "../server/conversations";
import { createGateway } from "../server/gateway";
import { COOKIE, sessionCookieValue } from "../server/identity";
import { parseLiveConfig } from "../server/live-config";

const state = vi.hoisted(() => ({
  identity: null as AuthContext | null,
  gateway: null as unknown,
  conversations: null as unknown,
}));
vi.mock("../server/live-identity", () => ({ resolveLiveIdentity: () => state.identity }));
vi.mock("../server/gateway", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/gateway")>()),
  gateway: () => state.gateway,
}));
vi.mock("../server/conversations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/conversations")>()),
  conversations: () => state.conversations,
}));

const config = parseLiveConfig({
  host: "https://tenant.example.invalid",
  subjects: { "analyst-all": { username: "synthetic.all" } },
  resources: [
    {
      key: "revenue-by-region",
      resource: { kind: "saved-answer", answerId: "00000000-0000-4000-8000-000000000001" },
      fieldMap: {
        columns: [
          { column: "Region", id: "region", type: "string", role: "dimension" },
          { column: "Total Revenue", id: "revenue", type: "number", role: "measure" },
        ],
        grain: "aggregated",
      },
      tenants: ["tenant-a"],
      scopes: ["retail:all"],
    },
  ],
});
const fetchImpl = vi.fn(
  async () =>
    new Response(
      readFileSync(
        path.resolve(
          import.meta.dirname,
          "../../../fixtures/thoughtspot/data/answer-revenue-by-region.json",
        ),
        "utf8",
      ),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
);
const getToken = vi.fn(async (ctx: AuthContext) => ({
  token: `synthetic-token-${ctx.subjectId}`,
  expiresAt: Date.now() + 60_000,
}));

/** Every adapter call the conversation routes could make. None may run without an identity. */
const conversationAdapter = {
  startConversation: vi.fn(async () => ({ conversationId: "synthetic-conversation-1" })),
  streamConversation: vi.fn(async () => ({
    diagnostics: {},
    async *[Symbol.asyncIterator]() {},
  })),
  stopGeneration: vi.fn(async () => ({ status: "stop-requested" as const })),
  resolveGeneratedAnswer: vi.fn(),
};
const OWNER: AuthContext = {
  subjectId: "analyst-all",
  tenantKey: "tenant-a",
  authorizationScopeKey: "retail:all",
};

const ORIGIN = "http://localhost:3000";
const COOKIES = {
  none: undefined,
  forged: `${COOKIE}=analyst-all.${"x".repeat(43)}`,
  // A correctly signed persona cookie, as a fixture-mode deployment would have issued.
  "signed persona": `${COOKIE}=${sessionCookieValue("analyst-all")}`,
};

export function liveRequest(url: string, cookie: string | undefined, body?: unknown) {
  return new Request(`${ORIGIN}${url}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      origin: ORIGIN,
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

beforeAll(() => {
  vi.stubEnv("CHARTPATCH_MODE", "thoughtspot");
  state.gateway = createGateway({
    mode: "thoughtspot",
    live: {
      config,
      adapter: createThoughtSpotAdapter({
        host: config.host,
        fetch: fetchImpl as unknown as typeof fetch,
        getToken,
      }),
    },
  });
  state.conversations = createConversationService({
    mode: "thoughtspot",
    live: {
      adapter: conversationAdapter as never,
      models: {
        retail: {
          dataSourceIds: ["synthetic-model"],
          tenants: ["tenant-a"],
          scopes: ["retail:all"],
        },
      },
      stopSupported: true,
    },
  });
});
afterAll(() => vi.unstubAllEnvs());
beforeEach(() => {
  state.identity = null;
  fetchImpl.mockClear();
  getToken.mockClear();
  for (const fn of Object.values(conversationAdapter)) fn.mockClear();
});

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const adapterCalls = () =>
  Object.values(conversationAdapter).reduce((n, fn) => n + fn.mock.calls.length, 0);

/** A real conversation owned by OWNER, so the anonymous requests below target a live id. */
async function ownedConversation(): Promise<string> {
  const created = (await (
    state.conversations as ReturnType<typeof createConversationService>
  ).create(OWNER, "retail")) as { status: number; body: { conversationId: string } };
  expect(created.status).toBe(201);
  for (const fn of Object.values(conversationAdapter)) fn.mockClear();
  return created.body.conversationId;
}

describe("live mode without an authenticated identity", () => {
  for (const [label, cookie] of Object.entries(COOKIES)) {
    it(`refuses the query route (${label} cookie) before any token or upstream call`, async () => {
      const { POST } = await import("../app/api/chartpatch/query/route");
      const res = await POST(
        liveRequest("/api/chartpatch/query", cookie, { resource: "revenue-by-region" }),
      );
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("AUTH_REQUIRED");
      expect(getToken).not.toHaveBeenCalled();
      expect(fetchImpl).not.toHaveBeenCalled();
    });
  }

  for (const [label, cookie] of Object.entries(COOKIES)) {
    it(`refuses conversation create, messages, and stop (${label} cookie) with no adapter call`, async () => {
      const id = await ownedConversation();
      const create = await import("../app/api/chartpatch/conversations/route");
      const messages = await import("../app/api/chartpatch/conversations/[id]/messages/route");
      const stop = await import("../app/api/chartpatch/conversations/[id]/stop/route");
      const responses = [
        await create.POST(
          liveRequest("/api/chartpatch/conversations", cookie, { model: "retail" }),
        ),
        await messages.POST(
          liveRequest(`/api/chartpatch/conversations/${id}/messages`, cookie, {
            text: "Show monthly revenue",
            requestId: "request-1",
          }),
          params(id),
        ),
        await stop.POST(
          liveRequest(`/api/chartpatch/conversations/${id}/stop`, cookie, {
            requestId: "request-1",
          }),
          params(id),
        ),
      ];
      for (const res of responses) {
        expect(res.status).toBe(401);
        expect((await res.json()).error.code).toBe("AUTH_REQUIRED");
      }
      expect(adapterCalls()).toBe(0);
      expect(getToken).not.toHaveBeenCalled();
    });
  }

  it("capabilities reports safe flags only, with no persona", async () => {
    const { GET } = await import("../app/api/chartpatch/capabilities/route");
    const body = await (
      await GET(liveRequest("/api/chartpatch/capabilities", COOKIES["signed persona"]))
    ).json();
    expect(body.authenticated).toBe(false);
    expect(body.persona).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain("tenant.example.invalid");
  });

  it("refuses to issue persona cookies", async () => {
    const { POST } = await import("../app/api/chartpatch/session/route");
    const res = await POST(
      liveRequest("/api/chartpatch/session", undefined, { persona: "analyst-all" }),
    );
    expect(res.status).toBe(404);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});

describe("live mode with an identity from the configured resolver (positive control)", () => {
  it("authorizes and calls upstream as that subject", async () => {
    state.identity = {
      subjectId: "analyst-all",
      tenantKey: "tenant-a",
      authorizationScopeKey: "retail:all",
    };
    const { POST } = await import("../app/api/chartpatch/query/route");
    const res = await POST(
      liveRequest("/api/chartpatch/query", undefined, { resource: "revenue-by-region" }),
    );
    expect(res.status).toBe(200);
    expect(getToken).toHaveBeenCalledWith(expect.objectContaining({ subjectId: "analyst-all" }));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("creates a conversation for the resolved subject", async () => {
    state.identity = OWNER;
    const { POST } = await import("../app/api/chartpatch/conversations/route");
    const res = await POST(
      liveRequest("/api/chartpatch/conversations", undefined, { model: "retail" }),
    );
    expect(res.status).toBe(201);
    expect(conversationAdapter.startConversation).toHaveBeenCalledWith(
      expect.objectContaining({ subjectId: "analyst-all" }),
      expect.anything(),
    );
  });
});
