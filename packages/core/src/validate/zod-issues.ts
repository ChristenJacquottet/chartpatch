import type { Issue } from "../errors.js";

/** Structural view of a Zod (classic or mini) error, so core depends only on `zod/mini`. */
interface ZodLikeIssue {
  code: string;
  message: string;
  path: readonly PropertyKey[];
  /** `unrecognized_keys`: the keys the schema does not know. */
  keys?: readonly string[];
  /** `invalid_value`: the accepted literals. */
  values?: readonly unknown[];
  /** `invalid_type`: the expected type. */
  expected?: string;
  /** `invalid_union` on a discriminated union: the accepted discriminator values. */
  options?: readonly unknown[];
}
interface ZodLikeError {
  issues: readonly ZodLikeIssue[];
}

export function fromZodError(error: ZodLikeError, prefix: (string | number)[] = []): Issue[] {
  return error.issues.map((zi) => ({
    code: zi.code === "unrecognized_keys" ? "unknown-key" : "schema",
    message: describe(zi),
    severity: "error" as const,
    path: [...prefix, ...zi.path.map((p) => (typeof p === "symbol" ? String(p) : p))],
  }));
}

/**
 * Say what the schema expected, so a model or a developer can repair the input from the issue
 * alone. `zod/mini` bundles no locale: its built-in checks report a bare "Invalid input" unless
 * something else in the process loads classic Zod, so the text is built here instead. It names
 * keys and accepted values only; the rejected value is never repeated.
 */
function describe(zi: ZodLikeIssue): string {
  if (zi.keys?.length) return `Unknown key ${quoted(zi.keys)}. Remove it.`;
  const accepted = zi.values ?? zi.options;
  if (accepted?.length)
    return `Expected ${accepted.length > 1 ? "one of " : ""}${quoted(accepted)}.`;
  if (zi.code === "invalid_type" && zi.expected) return `Expected ${zi.expected}.`;
  return zi.message;
}

const quoted = (values: readonly unknown[]) => values.map((v) => JSON.stringify(v)).join(", ");
