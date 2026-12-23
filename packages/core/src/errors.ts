/**
 * Chartpatch error taxonomy (SPEC.md §15.2). Codes are stable public API.
 */
export const ERROR_CODES = [
  "CONFIG_MISSING",
  "AUTH_REQUIRED",
  "ACCESS_DENIED",
  "CAPABILITY_UNAVAILABLE",
  "RESOURCE_NOT_FOUND",
  "UPSTREAM_RATE_LIMITED",
  "UPSTREAM_TIMEOUT",
  "UPSTREAM_SCHEMA_UNSUPPORTED",
  "RESULT_TOO_LARGE",
  "DATA_INVALID",
  "MAPPING_REQUIRED",
  "CHART_INVALID",
  "STREAM_INTERRUPTED",
  "CANCELLED",
  "INTERNAL_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Safe, user-readable defaults. Never include upstream bodies, tokens, or row values. */
const DEFAULT_MESSAGES: Record<
  ErrorCode,
  { message: string; retryable: boolean; action?: string }
> = {
  CONFIG_MISSING: {
    message: "This feature is not configured.",
    retryable: false,
    action: "Check the server configuration.",
  },
  AUTH_REQUIRED: { message: "Sign in to continue.", retryable: false, action: "Sign in again." },
  ACCESS_DENIED: { message: "You do not have access to this data.", retryable: false },
  CAPABILITY_UNAVAILABLE: {
    message: "This capability is not available for the connected source.",
    retryable: false,
  },
  RESOURCE_NOT_FOUND: { message: "The requested data could not be found.", retryable: false },
  UPSTREAM_RATE_LIMITED: {
    message: "The data source is busy. Try again shortly.",
    retryable: true,
    action: "Retry in a few seconds.",
  },
  UPSTREAM_TIMEOUT: {
    message: "The data source took too long to respond.",
    retryable: true,
    action: "Retry.",
  },
  UPSTREAM_SCHEMA_UNSUPPORTED: {
    message: "The data source returned a response shape Chartpatch does not support.",
    retryable: false,
  },
  RESULT_TOO_LARGE: {
    message: "The result is too large to display.",
    retryable: false,
    action: "Ask for a smaller result.",
  },
  DATA_INVALID: { message: "The data did not pass validation.", retryable: false },
  MAPPING_REQUIRED: {
    message: "Choose how fields map to the chart.",
    retryable: false,
    action: "Use the field mapper or the table.",
  },
  CHART_INVALID: {
    message: "The chart configuration is not valid for this data.",
    retryable: false,
  },
  STREAM_INTERRUPTED: {
    message: "The response was interrupted before it finished.",
    retryable: true,
    action: "Retry the question.",
  },
  CANCELLED: { message: "Stopped.", retryable: false },
  INTERNAL_ERROR: { message: "Something went wrong.", retryable: true, action: "Retry." },
};

export interface ChartpatchErrorShape {
  code: ErrorCode;
  message: string;
  retryable: boolean;
  action?: string;
  correlationId?: string;
}

export class ChartpatchError extends Error {
  readonly code: ErrorCode;
  readonly retryable: boolean;
  readonly action: string | undefined;
  readonly correlationId: string | undefined;
  readonly issues: readonly Issue[];

  constructor(
    code: ErrorCode,
    options: {
      message?: string;
      retryable?: boolean;
      action?: string;
      correlationId?: string;
      issues?: readonly Issue[];
      cause?: unknown;
    } = {},
  ) {
    const defaults = DEFAULT_MESSAGES[code];
    super(options.message ?? defaults.message, { cause: options.cause });
    this.name = "ChartpatchError";
    this.code = code;
    this.retryable = options.retryable ?? defaults.retryable;
    this.action = options.action ?? defaults.action;
    this.correlationId = options.correlationId;
    this.issues = options.issues ?? [];
  }

  toJSON(): ChartpatchErrorShape {
    return {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      ...(this.action ? { action: this.action } : {}),
      ...(this.correlationId ? { correlationId: this.correlationId } : {}),
    };
  }
}

export function errorShape(code: ErrorCode, overrides: Partial<ChartpatchErrorShape> = {}) {
  const d = DEFAULT_MESSAGES[code];
  return {
    code,
    message: d.message,
    retryable: d.retryable,
    ...(d.action ? { action: d.action } : {}),
    ...overrides,
  } satisfies ChartpatchErrorShape;
}

/** A structured validation finding. `code` values are stable, kebab-case identifiers. */
export interface Issue {
  code: string;
  message: string;
  severity: "error" | "warning";
  path?: (string | number)[];
  fieldId?: string;
}

export type Result<T> =
  | { ok: true; value: T; warnings: Issue[] }
  | { ok: false; issues: Issue[]; warnings: Issue[] };

export function issue(
  code: string,
  message: string,
  extra: Partial<Omit<Issue, "code" | "message">> = {},
): Issue {
  return { code, message, severity: "error", ...extra };
}

export function warning(
  code: string,
  message: string,
  extra: Partial<Omit<Issue, "code" | "message" | "severity">> = {},
): Issue {
  return { code, message, severity: "warning", ...extra };
}
