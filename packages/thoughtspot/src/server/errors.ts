import { ChartpatchError, type ErrorCode, type Issue } from "@chartpatch/core";
import type { ThoughtSpotDiagnostics } from "../types.js";

/**
 * A ChartpatchError with safe server-side diagnostics (endpoint category, status, and an
 * allowlisted upstream code). Messages never contain tokens, bodies, URLs, or ids, and no
 * `cause` is attached, because upstream errors can carry request URLs or headers.
 * `toJSON` (inherited) omits diagnostics, so they never reach a browser by serialization.
 */
export class ThoughtSpotError extends ChartpatchError {
  readonly diagnostics: ThoughtSpotDiagnostics;

  constructor(
    code: ErrorCode,
    diagnostics: ThoughtSpotDiagnostics,
    options: { message?: string; retryable?: boolean; action?: string; issues?: Issue[] } = {},
  ) {
    super(code, options);
    this.name = "ThoughtSpotError";
    this.diagnostics = diagnostics;
  }
}

/**
 * HTTP 409 from a conversation route: a turn is already active (SPEC.md §14.4). Surface it
 * as the one-active-generation rule. Uses the stable `UPSTREAM_RATE_LIMITED` ("busy") code.
 */
export class SessionBusyError extends ThoughtSpotError {
  readonly reason = "session-busy" as const;

  constructor(diagnostics: ThoughtSpotDiagnostics) {
    super(
      "UPSTREAM_RATE_LIMITED",
      { ...diagnostics, reason: "session-busy" },
      {
        message: "An answer is already being generated in this conversation.",
        retryable: true,
        action: "Wait for the current answer to finish, or stop it first.",
      },
    );
    this.name = "SessionBusyError";
  }
}

export function isThoughtSpotError(error: unknown): error is ThoughtSpotError {
  return error instanceof ThoughtSpotError;
}
