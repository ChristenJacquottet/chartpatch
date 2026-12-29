import type { ChartDataset, Scalar } from "@chartpatch/core";
import * as z from "zod/mini";

/**
 * 3-tier configurable privacy posture for LLM chart tool summaries:
 * - `"strict-zero-row"` (default): 0 cell values sent; structural metadata, row count, and closed tags only.
 * - `"pseudonymized-vault"`: schema-driven deterministic entity tokenization (`[[E01]]`, `[[E02]]`)
 *   paired with optional relative magnitude normalization and a streaming re-hydrator.
 * - `"aggregated-only"`: enterprise ZDR / VPC mode exposing bounded pre-aggregated summary rows
 *   with strict row capping, raw-grain refusal by default, and PII/sensitive column stripping.
 */
export const PRIVACY_MODES = ["strict-zero-row", "pseudonymized-vault", "aggregated-only"] as const;

export type PrivacyMode = (typeof PRIVACY_MODES)[number];

export const PrivacyModeSchema = z.enum(PRIVACY_MODES);

/**
 * Policy applied by `rehydrateText` and `createRehydrationStream` when the model emits a
 * syntactically valid vault token (such as a hallucinated `[[E99]]`) that is not registered
 * in the active vault session.
 */
export type UnknownTokenPolicy = "strip" | "placeholder" | "keep";

export const DEFAULT_PRIVACY_MAX_ROWS = 50;
export const DEFAULT_TOKEN_PREFIX = "E";
export const DEFAULT_UNKNOWN_TOKEN_PLACEHOLDER = "[redacted entity]";

/**
 * Relative analytical summary replacing an exact numeric/decimal measure cell when
 * `normalizeMagnitudes` is enabled in `"pseudonymized-vault"` mode.
 */
export interface NormalizedMeasureValue {
  /** Relative index where the column's mean absolute magnitude equals 100 (`null` if mean is 0). */
  index: number | null;
  /**
   * Percentage share of the dataset total (`0`–`100`). Present only when the measure is additive,
   * all non-null values are nonnegative, the dataset completeness is `"complete"`, and total > 0.
   */
  sharePct?: number | null;
  /**
   * Period-over-period percentage change versus the preceding temporal bucket within the same
   * non-temporal dimension group. Present only for datasets with a temporal dimension field.
   */
  deltaPct?: number | null;
  /** 1-based descending competition rank across all non-null rows in the dataset (`1` = highest). */
  rank: number | null;
}

export type TokenizedCell = Scalar | NormalizedMeasureValue;
export type TokenizedRow = Record<string, TokenizedCell>;

/**
 * Model-safe pseudonymized dataset summary emitted in `"pseudonymized-vault"` mode.
 * Contains deterministic entity tokens (`[[E01]]`, `[[E02]]`) and (by default) relative
 * magnitude summaries rather than exact raw numbers.
 */
export interface TokenizedDatasetSummary {
  privacyMode: "pseudonymized-vault";
  magnitudeNormalization: "relative" | "none";
  rows: TokenizedRow[];
  includedRows: number;
  totalRows: number;
  maxRows: number;
  truncated: boolean;
  /** Declared field IDs whose values were replaced with session-scoped vault tokens. */
  tokenizedFields: string[];
  /** Declared measure field IDs whose raw magnitudes were replaced with relative metrics. */
  normalizedFields: string[];
}

/**
 * Model-safe bounded aggregate summary emitted in `"aggregated-only"` mode (enterprise ZDR / VPC).
 * Enforces a strict row cap, refuses `grain === "raw"` datasets unless `allowRawGrain: true`,
 * and strips PII/sensitive columns.
 */
export interface AggregatedDatasetSummary {
  privacyMode: "aggregated-only";
  /** `false` when row inclusion was refused (for example, `grain === "raw"` without `allowRawGrain: true`). */
  rowsIncluded: boolean;
  /** Populated when `rowsIncluded` is `false`. */
  refusalReason?: "raw-grain-blocked";
  rows: Record<string, Scalar>[];
  includedRows: number;
  totalRows: number;
  maxRows: number;
  truncated: boolean;
  /** Declared field IDs dropped from every row due to the PII/sensitive column blocklist. */
  strippedFields: string[];
}

export interface PrivacyVaultOptions {
  /**
   * Prefix placed inside `[[<prefix><nn>]]` tokens. Must match `/^[A-Za-z][A-Za-z0-9_-]{0,7}$/`.
   * Defaults to `"E"` (producing `[[E01]]`, `[[E02]]`, ...).
   */
  tokenPrefix?: string;
  /** Default maximum rows returned by `tokenizeDataset`. Defaults to `50`. */
  maxRows?: number;
  /**
   * Default magnitude normalization behavior in `tokenizeDataset`. When `true` (default),
   * exact numeric/decimal measure values are replaced with relative metrics (`index`, `sharePct`,
   * `deltaPct`, `rank`) so neither entity names nor exact raw amounts leave the server.
   */
  normalizeMagnitudes?: boolean;
  /** Additional field IDs always treated as sensitive/PII and tokenized. */
  sensitiveFields?: readonly string[];
  /**
   * Field IDs excluded from entity tokenization (for example, non-sensitive enum flags).
   * Always overridden by `sensitiveFields`.
   */
  preserveFields?: readonly string[];
  /**
   * Fail-closed behavior when the model emits an unknown/hallucinated token such as `[[E99]]`.
   * Defaults to `"placeholder"`.
   */
  onUnknownToken?: UnknownTokenPolicy;
  /** Replacement string used when `onUnknownToken` is `"placeholder"`. Defaults to `"[redacted entity]"`. */
  unknownTokenPlaceholder?: string;
}

export interface TokenizeDatasetOptions {
  /** Override the vault's default row cap for this dataset. */
  maxRows?: number;
  /** Override the vault's default magnitude normalization setting for this dataset. */
  normalizeMagnitudes?: boolean;
  /** Additional field IDs treated as sensitive/PII for this call (merged with vault defaults). */
  sensitiveFields?: readonly string[];
  /** Additional field IDs preserved verbatim for this call (merged with vault defaults). */
  preserveFields?: readonly string[];
}

export interface RehydrateOptions {
  /** Override the vault's default unknown-token policy for this call or stream. */
  onUnknownToken?: UnknownTokenPolicy;
  /** Override the vault's default unknown-token placeholder for this call or stream. */
  unknownTokenPlaceholder?: string;
}

export interface AggregatedDatasetOptions {
  /** Maximum number of aggregated rows exposed to the model. Defaults to `50`. */
  maxRows?: number;
  /** Additional field IDs treated as sensitive/PII and stripped from every row. */
  sensitiveFields?: readonly string[];
  /**
   * Allow datasets whose `grain` is `"raw"` to include capped rows. Defaults to `false`,
   * refusing row inclusion for raw-grain datasets.
   */
  allowRawGrain?: boolean;
}

/**
 * Ephemeral, server-side-only schema-driven PII token vault.
 *
 * Security notice:
 * - Bidirectional mappings live strictly in private server closure memory and are never serialized
 *   by `JSON.stringify(vault)` or included in error messages.
 * - Pseudonymization and magnitude normalization provide **defense-in-depth PII and commercial
 *   secret minimization**, NOT formal differential privacy against quasi-identifier triangulation
 *   (for example, unique market shares combined with domain context in the prompt). Keep
 *   `privacyMode: "strict-zero-row"` for formal zero-egress compliance floors.
 */
export interface PrivacyVault {
  readonly tokenPrefix: string;
  /** Number of distinct real entity values currently registered in this vault session. */
  readonly size: number;
  /** Deterministically map a real entity value to its session token (`[[E01]]`, `[[E02]]`, ...). */
  tokenizeValue(value: string): string;
  /** Server-side lookup returning the real entity value for a registered token, or `undefined`. */
  resolveToken(token: string): string | undefined;
  /** Whether a token string is registered in this vault session. */
  hasToken(token: string): boolean;
  /**
   * Produce a bounded, schema-driven pseudonymized summary of `dataset`.
   * String/categorical/entity dimension columns and PII columns are replaced with deterministic
   * tokens; numeric measures are optionally replaced with relative metrics.
   */
  tokenizeDataset(dataset: ChartDataset, options?: TokenizeDatasetOptions): TokenizedDatasetSummary;
  /**
   * Sanitize an inbound user message (such as a follow-up question) before sending it to the LLM
   * by replacing known vault entities longest-match-first with case-insensitive word-boundary checks.
   */
  sanitizeUserPrompt(text: string): string;
  /**
   * Synchronously replace registered vault tokens in model output text, applying the configured
   * fail-closed policy for unknown/hallucinated tokens.
   */
  rehydrateText(text: string, options?: RehydrateOptions): string;
  /**
   * Create a zero-dependency `TransformStream<string, string>` that transparently re-hydrates
   * streamed LLM text chunks across arbitrary chunk boundaries with bounded lookahead.
   */
  createRehydrationStream(options?: RehydrateOptions): TransformStream<string, string>;
  /** Erase all in-memory mappings held by this vault session. */
  clear(): void;
  /** Safe, opaque JSON representation that never exposes vault mappings. */
  toJSON(): {
    type: "ChartpatchPrivacyVault";
    tokenPrefix: string;
    tokenCount: number;
  };
  toString(): string;
}
