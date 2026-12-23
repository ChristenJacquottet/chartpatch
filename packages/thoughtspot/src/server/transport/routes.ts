import type { EndpointCategory } from "../../types.js";

/** The REST v2 base path. Every request is `${host}${API_BASE}${route.path}`. */
export const API_BASE = "/api/rest/2.0";

export interface RouteDefinition {
  category: EndpointCategory;
  method: "GET" | "POST";
  /** Fixed template. `{conversationId}` is the only placeholder. */
  path: string;
  /** Semantically read-only: the only routes that may be retried on 429 or transient 5xx. */
  readOnly: boolean;
  accept: string;
}

/**
 * Fixed route table (docs/research/thoughtspot-api-notes.md). Callers pick a route by name;
 * they can never supply a URL or path.
 */
export const ROUTES = {
  "answer-data": {
    category: "answer-data",
    method: "POST",
    path: "/metadata/answer/data",
    readOnly: true,
    accept: "application/json",
  },
  "liveboard-data": {
    category: "liveboard-data",
    method: "POST",
    path: "/metadata/liveboard/data",
    readOnly: true,
    accept: "application/json",
  },
  // A report export reads data; it has no documented side effect.
  "report-answer": {
    category: "report-answer",
    method: "POST",
    path: "/report/answer",
    readOnly: true,
    accept: "application/octet-stream",
  },
  system: {
    category: "system",
    method: "GET",
    path: "/system",
    readOnly: true,
    accept: "application/json",
  },
  "conversation-create": {
    category: "conversation-create",
    method: "POST",
    path: "/ai/agent/conversation/create",
    readOnly: false,
    accept: "application/json",
  },
  // The docs' curl example for send/stream sends `Accept: application/json`; the response
  // Content-Type is not documented. Unverified against a tenant.
  "conversation-stream": {
    category: "conversation-stream",
    method: "POST",
    path: "/ai/agent/conversation/{conversationId}/send/stream",
    readOnly: false,
    accept: "application/json",
  },
  "conversation-stop": {
    category: "conversation-stop",
    method: "POST",
    path: "/ai/agent/conversation/{conversationId}/stop-response",
    readOnly: false,
    accept: "application/json",
  },
} as const satisfies Record<string, RouteDefinition>;

export type RouteName = keyof typeof ROUTES;

/**
 * Conversation identifiers are short opaque strings in the docs (`h2I_pTGaRQof`,
 * `-XIi04l5rrof`). Anything else is rejected before a URL is built.
 */
export const CONVERSATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function buildPath(route: RouteDefinition, params: { conversationId?: string }): string {
  if (!route.path.includes("{conversationId}")) return `${API_BASE}${route.path}`;
  const id = params.conversationId;
  if (id === undefined || !CONVERSATION_ID_PATTERN.test(id)) {
    throw new TypeError("A valid conversation identifier is required.");
  }
  return `${API_BASE}${route.path.replace("{conversationId}", encodeURIComponent(id))}`;
}
