import * as z from "zod/mini";

/**
 * Upstream error bodies. The docs show three unrelated shapes and no unified schema
 * (docs/research/thoughtspot-api-notes.md §8), so each is matched separately. Only the `code`
 * is read, and only when it is on the allowlist below. Messages are never forwarded.
 */

/** `/send` error item, e.g. `[{type: "error", message, code: "SESSION_EXPIRED"}]` (DOC-EX). */
const SendErrorItemSchema = z.looseObject({ type: z.literal("error"), code: z.string() });
export const SendErrorBodySchema = z.array(SendErrorItemSchema).check(z.minLength(1));

/** `stop-response` error, `{error_code: "CONVERSATION_NOT_FOUND", message}` (DOC-EX). */
export const StopErrorBodySchema = z.looseObject({ error_code: z.string() });

/**
 * Generic error body. The docs only hint at `root > error > message > debug`; the shape is
 * unclear and unverified against a tenant. Recognized but never read beyond its presence.
 */
export const GenericErrorBodySchema = z.looseObject({ error: z.looseObject({}) });

/** Documented upstream codes that change how an error is reported. */
export const KNOWN_UPSTREAM_CODES = [
  "SESSION_EXPIRED",
  "CONVERSATION_NOT_FOUND",
  "RATE_LIMIT_EXCEEDED",
] as const;
export type KnownUpstreamCode = (typeof KNOWN_UPSTREAM_CODES)[number];

/** Returns an allowlisted upstream code from an error body, or undefined. */
export function classifyErrorBody(body: unknown): KnownUpstreamCode | undefined {
  let code: string | undefined;
  const send = SendErrorBodySchema.safeParse(body);
  if (send.success) code = send.data[0]?.code;
  const stop = StopErrorBodySchema.safeParse(body);
  if (!code && stop.success) code = stop.data.error_code;
  return (KNOWN_UPSTREAM_CODES as readonly string[]).includes(code ?? "")
    ? (code as KnownUpstreamCode)
    : undefined;
}
