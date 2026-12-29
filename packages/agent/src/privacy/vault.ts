import { type ChartDataset, canBeMeasure, type Field } from "@chartpatch/core";
import { shouldTokenizeField } from "./heuristics.js";
import { computeMeasureNormalizations } from "./normalize.js";
import { createTokenRehydrationStream, createTokenRehydrator } from "./rehydrate.js";
import {
  DEFAULT_PRIVACY_MAX_ROWS,
  DEFAULT_TOKEN_PREFIX,
  DEFAULT_UNKNOWN_TOKEN_PLACEHOLDER,
  type PrivacyVault,
  type PrivacyVaultOptions,
  type RehydrateOptions,
  type TokenizeDatasetOptions,
  type TokenizedDatasetSummary,
  type TokenizedRow,
  type UnknownTokenPolicy,
} from "./types.js";

const VALID_PREFIX_RE = /^[A-Za-z][A-Za-z0-9_-]{0,7}$/;

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeMaxRows(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError("maxRows must be a finite non-negative integer.");
  }
  return Math.floor(value);
}

/**
 * Create an ephemeral, server-side-only, zero-dependency schema-driven PII token vault.
 *
 * Keep one vault instance per server conversation/session so entity tokens (`[[E01]]`, `[[E02]]`)
 * remain deterministic across tool calls, follow-up prompt sanitization (`sanitizeUserPrompt`),
 * and outbound streaming re-hydration (`createRehydrationStream`).
 *
 * Security notice:
 * - Token maps are closed over strictly in server memory and never appear in `JSON.stringify(vault)`
 *   or error messages.
 * - Pseudonymization and magnitude normalization are **defense-in-depth PII and commercial secret
 *   minimization**, not formal differential privacy against quasi-identifier triangulation. Use
 *   `privacyMode: "strict-zero-row"` whenever formal zero-egress isolation is required.
 */
export function createPrivacyVault(options: PrivacyVaultOptions = {}): PrivacyVault {
  const prefix = options.tokenPrefix ?? DEFAULT_TOKEN_PREFIX;
  if (!VALID_PREFIX_RE.test(prefix)) {
    throw new RangeError(
      "tokenPrefix must start with a letter and contain 1-8 alphanumeric, underscore, or hyphen characters.",
    );
  }

  const defaultMaxRows = normalizeMaxRows(options.maxRows, DEFAULT_PRIVACY_MAX_ROWS);
  const defaultNormalizeMagnitudes = options.normalizeMagnitudes ?? true;
  const defaultSensitiveFields = new Set(options.sensitiveFields ?? []);
  const defaultPreserveFields = new Set(options.preserveFields ?? []);
  const defaultUnknownPolicy: UnknownTokenPolicy = options.onUnknownToken ?? "placeholder";
  const defaultUnknownPlaceholder =
    options.unknownTokenPlaceholder ?? DEFAULT_UNKNOWN_TOKEN_PLACEHOLDER;

  // Private bidirectional maps: strictly confined to closure memory, never attached to `vault`.
  const realToToken = new Map<string, string>();
  const tokenToReal = new Map<string, string>();
  const lowerToToken = new Map<string, string>();
  let nextSequence = 0;

  // Cached compiled prompt regex, invalidated when new entities enter the vault or on clear().
  let cachedMatcher: { size: number; regex: RegExp } | null = null;

  function tokenizeValue(value: string): string {
    if (value.trim().length === 0) return value;
    const existing = realToToken.get(value);
    if (existing !== undefined) return existing;

    nextSequence += 1;
    const token = `[[${prefix}${String(nextSequence).padStart(2, "0")}]]`;
    realToToken.set(value, token);
    tokenToReal.set(token, value);
    const lower = value.toLowerCase();
    if (!lowerToToken.has(lower)) {
      lowerToToken.set(lower, token);
    }
    cachedMatcher = null;
    return token;
  }

  function resolveToken(token: string): string | undefined {
    return tokenToReal.get(token);
  }

  function hasToken(token: string): boolean {
    return tokenToReal.has(token);
  }

  function tokenizeDataset(
    dataset: ChartDataset,
    callOptions: TokenizeDatasetOptions = {},
  ): TokenizedDatasetSummary {
    const maxRows = normalizeMaxRows(callOptions.maxRows, defaultMaxRows);
    const normalizeMagnitudes = callOptions.normalizeMagnitudes ?? defaultNormalizeMagnitudes;
    const sensitiveFields = new Set([
      ...defaultSensitiveFields,
      ...(callOptions.sensitiveFields ?? []),
    ]);
    const preserveFields = new Set([
      ...defaultPreserveFields,
      ...(callOptions.preserveFields ?? []),
    ]);

    const tokenizedFieldIds = new Set<string>();
    const normalizedMeasureFields: Field[] = [];

    for (const field of dataset.fields) {
      if (shouldTokenizeField(field, sensitiveFields, preserveFields)) {
        tokenizedFieldIds.add(field.id);
      } else if (normalizeMagnitudes && !preserveFields.has(field.id) && canBeMeasure(field)) {
        normalizedMeasureFields.push(field);
      }
    }

    const normalizations = computeMeasureNormalizations(dataset, normalizedMeasureFields);
    const totalRows = dataset.rows.length;
    const includedCount = Math.min(totalRows, maxRows);
    const rows: TokenizedRow[] = [];

    for (let rowIndex = 0; rowIndex < includedCount; rowIndex += 1) {
      const sourceRow = dataset.rows[rowIndex]!;
      const outRow: TokenizedRow = {};
      for (const field of dataset.fields) {
        const raw = Object.hasOwn(sourceRow, field.id) ? sourceRow[field.id] : null;
        if (tokenizedFieldIds.has(field.id)) {
          if (raw === undefined || raw === null) {
            outRow[field.id] = null;
          } else {
            outRow[field.id] = tokenizeValue(String(raw));
          }
        } else {
          const normalizedCol = normalizations.get(field.id);
          if (normalizedCol) {
            outRow[field.id] = normalizedCol[rowIndex] ?? null;
          } else {
            outRow[field.id] = raw ?? null;
          }
        }
      }
      rows.push(outRow);
    }

    return {
      privacyMode: "pseudonymized-vault",
      magnitudeNormalization: normalizeMagnitudes ? "relative" : "none",
      rows,
      includedRows: rows.length,
      totalRows,
      maxRows,
      truncated: totalRows > rows.length,
      tokenizedFields: [...tokenizedFieldIds],
      normalizedFields: normalizedMeasureFields.map((f) => f.id),
    };
  }

  function getPromptRegex(): RegExp | null {
    if (realToToken.size === 0) return null;
    if (cachedMatcher && cachedMatcher.size === realToToken.size) {
      return cachedMatcher.regex;
    }

    // Longest-match-first prevents shorter entities ("Acme") from eclipsing longer ones ("Acme Corp").
    const entities = [...realToToken.keys()]
      .filter((key) => key.trim().length > 0)
      .sort((a, b) => b.length - a.length || a.localeCompare(b));
    if (entities.length === 0) return null;

    const existingTokenBranch = `\\[\\[${escapeRegExp(prefix)}\\d{1,6}\\]\\]`;
    const entityBranches = entities.map(
      (entity) => `(?<![\\p{L}\\p{N}_])${escapeRegExp(entity)}(?![\\p{L}\\p{N}_])`,
    );
    const regex = new RegExp(`${existingTokenBranch}|${entityBranches.join("|")}`, "giu");
    cachedMatcher = { size: realToToken.size, regex };
    return regex;
  }

  function sanitizeUserPrompt(text: string): string {
    if (text.length === 0 || realToToken.size === 0) return text;
    const regex = getPromptRegex();
    if (!regex) return text;

    regex.lastIndex = 0;
    return text.replace(regex, (match) => {
      if (tokenToReal.has(match)) return match;
      return realToToken.get(match) ?? lowerToToken.get(match.toLowerCase()) ?? match;
    });
  }

  function mergeRehydrateOptions(callOptions?: RehydrateOptions): RehydrateOptions {
    return {
      onUnknownToken: callOptions?.onUnknownToken ?? defaultUnknownPolicy,
      unknownTokenPlaceholder: callOptions?.unknownTokenPlaceholder ?? defaultUnknownPlaceholder,
    };
  }

  function rehydrateText(text: string, callOptions?: RehydrateOptions): string {
    if (text.length === 0) return "";
    const rehydrator = createTokenRehydrator(
      prefix,
      resolveToken,
      mergeRehydrateOptions(callOptions),
    );
    return rehydrator.push(text) + rehydrator.flush();
  }

  function createRehydrationStream(
    callOptions?: RehydrateOptions,
  ): TransformStream<string, string> {
    return createTokenRehydrationStream(prefix, resolveToken, mergeRehydrateOptions(callOptions));
  }

  function clear(): void {
    realToToken.clear();
    tokenToReal.clear();
    lowerToToken.clear();
    nextSequence = 0;
    cachedMatcher = null;
  }

  const vault: PrivacyVault = {
    get tokenPrefix() {
      return prefix;
    },
    get size() {
      return tokenToReal.size;
    },
    tokenizeValue,
    resolveToken,
    hasToken,
    tokenizeDataset,
    sanitizeUserPrompt,
    rehydrateText,
    createRehydrationStream,
    clear,
    toJSON() {
      return {
        type: "ChartpatchPrivacyVault",
        tokenPrefix: prefix,
        tokenCount: tokenToReal.size,
      };
    },
    toString() {
      return "[ChartpatchPrivacyVault]";
    },
  };

  Object.defineProperty(vault, Symbol.toStringTag, {
    value: "ChartpatchPrivacyVault",
    enumerable: false,
  });

  return Object.freeze(vault);
}
