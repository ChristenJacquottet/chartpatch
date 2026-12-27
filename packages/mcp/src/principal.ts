import { LIMITS } from "@chartpatch/core";
import type { McpPrincipal } from "./types.js";

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isValidPrincipalPart(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= LIMITS.idMaxLength &&
    value === value.trim() &&
    !hasControlChars(value)
  );
}

/**
 * Validate an `McpPrincipal` with byte-exact identity parts (never silently trimming whitespace).
 * Every component (`tenantId`, `subjectId`, `scope`) must be a non-empty bounded string with no
 * leading/trailing whitespace and no control characters (`\u0000`-`\u001F`, `\u007F`).
 */
export function normalizePrincipal(input: unknown): McpPrincipal | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return null;
  }
  const candidate = input as Record<string, unknown>;
  const { tenantId, subjectId, scope } = candidate;
  if (
    !isValidPrincipalPart(tenantId) ||
    !isValidPrincipalPart(subjectId) ||
    !isValidPrincipalPart(scope)
  ) {
    return null;
  }
  return {
    tenantId,
    subjectId,
    scope,
  };
}

/** Type guard verifying that a value is a valid `McpPrincipal`. */
export function isValidPrincipal(input: unknown): input is McpPrincipal {
  return normalizePrincipal(input) !== null;
}

/** Validate a principal or throw a `TypeError` (used for fail-fast configuration checks). */
export function assertValidPrincipal(input: unknown, label = "principal"): McpPrincipal {
  const normalized = normalizePrincipal(input);
  if (!normalized) {
    throw new TypeError(
      `Invalid ${label}: tenantId, subjectId, and scope must be non-empty strings without leading/trailing whitespace or control characters.`,
    );
  }
  return normalized;
}

/**
 * Unambiguous, collision-free composite partition key for a validated principal.
 * Serialized as a JSON tuple so delimiters (e.g. `:` or `\0`) can never cause cross-part collisions.
 */
export function toPrincipalKey(principal: McpPrincipal): string {
  const p = assertValidPrincipal(principal);
  return JSON.stringify([p.tenantId, p.subjectId, p.scope ?? null]);
}

/** Exact equality check between two principals. */
export function principalsEqual(a: McpPrincipal, b: McpPrincipal): boolean {
  return a.tenantId === b.tenantId && a.subjectId === b.subjectId && a.scope === b.scope;
}
