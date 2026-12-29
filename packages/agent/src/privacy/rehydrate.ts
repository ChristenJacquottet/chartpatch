import {
  DEFAULT_UNKNOWN_TOKEN_PLACEHOLDER,
  type RehydrateOptions,
  type UnknownTokenPolicy,
} from "./types.js";

/** Maximum decimal digits accepted inside a token (`[[E999999]]`), bounding lookahead memory. */
const MAX_TOKEN_DIGITS = 6;

function isAsciiDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/**
 * True if `candidate` is a valid non-empty prefix of (or complete match for) `[[<prefix><digits>]]`.
 */
function isValidTokenPrefix(candidate: string, open: string, maxDigits: number): boolean {
  if (candidate.length === 0) return false;
  if (candidate.length <= open.length) {
    return open.startsWith(candidate);
  }
  if (!candidate.startsWith(open)) return false;

  let i = open.length;
  let digits = 0;
  while (i < candidate.length && isAsciiDigit(candidate.charCodeAt(i))) {
    digits += 1;
    i += 1;
  }
  if (digits === 0 || digits > maxDigits) return false;
  if (i === candidate.length) return true;
  if (candidate[i] === "]") {
    if (i + 1 === candidate.length) return true;
    if (candidate[i + 1] === "]" && i + 2 === candidate.length) return true;
  }
  return false;
}

function isCompleteToken(candidate: string, open: string): boolean {
  return (
    candidate.length >= open.length + 3 &&
    candidate.endsWith("]]") &&
    isValidTokenPrefix(candidate, open, MAX_TOKEN_DIGITS)
  );
}

export interface TokenRehydrator {
  push(chunk: string): string;
  flush(): string;
}

/**
 * Zero-dependency streaming state machine that resolves `[[<prefix><digits>]]` tokens across
 * arbitrary chunk boundaries with strictly bounded lookahead (`<= 2 + prefix.length + 6 + 2` chars).
 *
 * Unknown/hallucinated tokens fail closed according to `onUnknownToken` without throwing or
 * exposing internal vault mappings.
 */
export function createTokenRehydrator(
  prefix: string,
  resolveToken: (token: string) => string | undefined,
  options: RehydrateOptions = {},
): TokenRehydrator {
  const open = `[[${prefix}`;
  const onUnknownToken: UnknownTokenPolicy = options.onUnknownToken ?? "placeholder";
  const unknownPlaceholder = options.unknownTokenPlaceholder ?? DEFAULT_UNKNOWN_TOKEN_PLACEHOLDER;
  let buffer = "";

  function substitute(token: string): string {
    const resolved = resolveToken(token);
    if (resolved !== undefined) return resolved;
    if (onUnknownToken === "strip") return "";
    if (onUnknownToken === "keep") return token;
    return unknownPlaceholder;
  }

  return {
    push(chunk: string): string {
      if (chunk.length === 0) return "";
      if (buffer.length === 0 && !chunk.includes("[")) {
        return chunk;
      }

      let out = "";
      let i = 0;
      while (i < chunk.length) {
        if (buffer.length === 0) {
          const nextBracket = chunk.indexOf("[", i);
          if (nextBracket === -1) {
            out += chunk.slice(i);
            break;
          }
          if (nextBracket > i) {
            out += chunk.slice(i, nextBracket);
            i = nextBracket;
          }
        }

        const ch = chunk[i]!;
        i += 1;
        const candidate = buffer + ch;

        if (isValidTokenPrefix(candidate, open, MAX_TOKEN_DIGITS)) {
          if (isCompleteToken(candidate, open)) {
            out += substitute(candidate);
            buffer = "";
          } else {
            buffer = candidate;
          }
          continue;
        }

        // Prefix diverged: emit leading characters one by one until the remaining suffix is
        // again a valid token prefix (handles restarted brackets such as `[[[E01]]` or `[[foo[[E01]]`).
        let shifted = candidate;
        while (shifted.length > 0 && !isValidTokenPrefix(shifted, open, MAX_TOKEN_DIGITS)) {
          out += shifted[0]!;
          shifted = shifted.slice(1);
        }
        if (isCompleteToken(shifted, open)) {
          out += substitute(shifted);
          buffer = "";
        } else {
          buffer = shifted;
        }
      }

      return out;
    },

    flush(): string {
      if (buffer.length === 0) return "";
      const tail = buffer;
      buffer = "";
      return tail;
    },
  };
}

/**
 * Create a Web-standard `TransformStream<string, string>` backed by `createTokenRehydrator`.
 */
export function createTokenRehydrationStream(
  prefix: string,
  resolveToken: (token: string) => string | undefined,
  options: RehydrateOptions = {},
): TransformStream<string, string> {
  const rehydrator = createTokenRehydrator(prefix, resolveToken, options);
  return new TransformStream<string, string>({
    transform(chunk, controller) {
      const out = rehydrator.push(chunk);
      if (out.length > 0) controller.enqueue(out);
    },
    flush(controller) {
      const tail = rehydrator.flush();
      if (tail.length > 0) controller.enqueue(tail);
    },
  });
}
