import {
  CHART_TYPES,
  ChartSpecSchema,
  type ChartType,
  COLOR_TOKENS,
  LIMITS,
  LINT_CODES,
  PALETTES,
  SUPPORTED_VARIANTS,
} from "@chartpatch/core";
import { DEFAULT_TOKEN_PREFIX, type PrivacyMode } from "./privacy/types.js";

/** Keys every ChartSpec shares; listed once instead of per type. */
const COMMON_KEYS = new Set([
  "schemaVersion",
  "id",
  "datasetId",
  "title",
  "description",
  "presentation",
  "type",
]);

interface ShapeEntry {
  _zod: { optin?: string };
}

/** Per-type field keys, read from the runtime schema so the prompt cannot drift from it. */
export function chartTypeFields(): Record<ChartType, { required: string[]; optional: string[] }> {
  const out = {} as Record<ChartType, { required: string[]; optional: string[] }>;
  for (const option of ChartSpecSchema._zod.def.options) {
    const shape = option.shape as unknown as Record<string, ShapeEntry>;
    const type = (option.shape.type as unknown as { _zod: { def: { values: ChartType[] } } })._zod
      .def.values[0] as ChartType;
    const required: string[] = [];
    const optional: string[] = [];
    for (const [key, schema] of Object.entries(shape)) {
      if (COMMON_KEYS.has(key)) continue;
      (schema._zod.optin === "optional" ? optional : required).push(key);
    }
    out[type] = { required, optional };
  }
  return out;
}

const list = (values: readonly string[]) => values.map((v) => `\`${v}\``).join(", ");

function typeLines(): string[] {
  const fields = chartTypeFields();
  return CHART_TYPES.map((type) => {
    const f = fields[type];
    const opt = f.optional.length > 0 ? `; optional ${list(f.optional)}` : "";
    return `- \`${type}\`: requires ${list(f.required)}${opt}. Variants: ${list(SUPPORTED_VARIANTS[type])}.`;
  });
}

export interface ChartToolDescriptionOptions {
  /** Privacy mode controlling what data summary the tool returns to the model. Defaults to `"strict-zero-row"`. */
  privacyMode?: PrivacyMode;
  /** Token prefix used in `"pseudonymized-vault"` mode (defaults to `"E"`, producing `[[E01]]`). */
  tokenPrefix?: string;
}

export interface ChartSystemPromptOptions {
  /** Tool key registered with the model. Defaults to `"chart"`. */
  toolName?: string;
  /** Privacy mode controlling how the model is instructed to reason over chart tool outputs. Defaults to `"strict-zero-row"`. */
  privacyMode?: PrivacyMode;
  /** Token prefix used in `"pseudonymized-vault"` mode (defaults to `"E"`, producing `[[E01]]`). */
  tokenPrefix?: string;
}

const VALID_PREFIX_RE = /^[A-Za-z][A-Za-z0-9_-]{0,7}$/;

function resolveTokenPrefix(tokenPrefix: string | undefined): string {
  const prefix = tokenPrefix ?? DEFAULT_TOKEN_PREFIX;
  if (!VALID_PREFIX_RE.test(prefix)) {
    throw new RangeError(
      "tokenPrefix must start with a letter and contain 1-8 alphanumeric, underscore, or hyphen characters.",
    );
  }
  return prefix;
}

function toolPrivacyLine(privacyMode: PrivacyMode, tokenPrefix: string | undefined): string {
  if (privacyMode === "pseudonymized-vault") {
    const prefix = resolveTokenPrefix(tokenPrefix);
    return `You see field metadata plus a bounded pseudonymized summary (entity tokens like \`[[${prefix}01]]\` and relative analytical metrics). Never supply, invent, or copy data rows: the application resolves the dataset by id on the server.`;
  }
  if (privacyMode === "aggregated-only") {
    return "You see field metadata plus bounded, PII-stripped aggregated summary rows when permitted. Never supply, invent, or copy data rows: the application resolves the dataset by id on the server.";
  }
  return "You see field metadata only. Never supply, invent, or copy data rows: the application resolves the dataset by id on the server.";
}

/**
 * The chart tool description (SPEC.md §14.6), generated from core's constants and schemas.
 */
export function chartToolDescription(): string;
export function chartToolDescription(options?: ChartToolDescriptionOptions): string;
export function chartToolDescription(options?: ChartToolDescriptionOptions): string {
  const opts: ChartToolDescriptionOptions =
    options !== null && typeof options === "object" && !Array.isArray(options) ? options : {};
  const privacyMode = opts.privacyMode ?? "strict-zero-row";
  return [
    'Render a chart of a dataset the application already holds. Pass `datasetId` and either a `spec` (ChartSpec, schemaVersion "1") or nothing to get ranked suggestions; `preferredType` biases suggestions.',
    toolPrivacyLine(privacyMode, opts.tokenPrefix),
    "",
    "Chart types:",
    ...typeLines(),
    "",
    `Every spec needs \`schemaVersion\`, \`id\`, \`datasetId\` (must equal the dataset id), \`title\` (plain text, at most ${LIMITS.textMaxLength} characters, no markup or URLs), and \`type\`. Field references are field ids.`,
    `Presentation palettes: ${list(PALETTES)}. Series colors: tokens ${COLOR_TOKENS[0]} to ${COLOR_TOKENS[COLOR_TOKENS.length - 1]} only.`,
    `Limits: ${LIMITS.seriesPerPlot} measures or series per plot, ${LIMITS.donutCategories} donut categories (donuts need a complete result), height ${LIMITS.specHeightMin}–${LIMITS.specHeightMax}. With \`series\`, give exactly one measure.`,
    "",
    "Results: `complete` (render it), `needs-mapping` (ask the user to confirm a field mapping or show the table), or `error`. On `CHART_INVALID`, read `error.issues` (code, path, message), fix the spec, and call again; do not retry unchanged.",
    `Lint warnings (${list(Object.values(LINT_CODES))}) are advisory; mention them to the user instead of hiding them.`,
  ].join("\n");
}

/** A short system-prompt snippet to pair with the chart tool. `toolName` is the key you register. */
export function chartSystemPrompt(options: ChartSystemPromptOptions = {}): string {
  const name = options.toolName ?? "chart";
  const privacyMode = options.privacyMode ?? "strict-zero-row";

  if (privacyMode === "pseudonymized-vault") {
    const prefix = resolveTokenPrefix(options.tokenPrefix);
    const sample1 = `[[${prefix}01]]`;
    const sample2 = `[[${prefix}02]]`;
    return [
      `You can chart data with the \`${name}\` tool. Charts come only from datasets the application provides by id; entity identifiers are replaced with opaque vault tokens such as \`${sample1}\` and \`${sample2}\`, and numeric measures may be provided as relative metrics (\`index\`, \`sharePct\`, \`deltaPct\`, \`rank\`).`,
      `Preserve every vault token verbatim (exact brackets, prefix, and digits, e.g. \`${sample1}\`) when referring to entities so the server can re-hydrate your response. Never alter, strip brackets from, guess real names behind, or invent token IDs that were not provided.`,
      "Use the provided relative shares, deltas, indices, and ranks to explain why trends moved, and never fabricate raw amounts or unprovided rows or code for a chart.",
      `Prefer omitting \`spec\` to get ranked suggestions. Allowed chart types: ${list(CHART_TYPES)}.`,
      "If the tool returns `needs-mapping`, ask the user which fields to use. If it returns an error with issues, repair the spec once from the issues; otherwise explain the error.",
    ].join("\n");
  }

  if (privacyMode === "aggregated-only") {
    return [
      `You can chart data with the \`${name}\` tool. Charts come only from datasets the application provides by id; tool results may include bounded, PII-stripped aggregated summary rows when permitted.`,
      "Never supply rows or code in tool calls, never invent values beyond the returned summary or stripped columns, and note when a summary is truncated or withheld.",
      `Prefer omitting \`spec\` to get ranked suggestions. Allowed chart types: ${list(CHART_TYPES)}.`,
      "If the tool returns `needs-mapping`, ask the user which fields to use. If it returns an error with issues, repair the spec once from the issues; otherwise explain the error.",
    ].join("\n");
  }

  return [
    `You can chart data with the \`${name}\` tool. Charts come only from datasets the application provides by id; you see field metadata and summaries, never rows.`,
    "Never write numbers, rows, or code for a chart, and never claim values you were not given.",
    `Prefer omitting \`spec\` to get ranked suggestions. Allowed chart types: ${list(CHART_TYPES)}.`,
    "If the tool returns `needs-mapping`, ask the user which fields to use. If it returns an error with issues, repair the spec once from the issues; otherwise explain the error.",
  ].join("\n");
}
