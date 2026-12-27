import {
  type ChartDataset,
  type ChartRow,
  type ChartSpec,
  ChartSpecSchema,
  type Field,
  FieldSchema,
  IdSchema,
  LIMITS,
  PALETTES,
  type Palette,
  PaletteSchema,
  type Scalar,
  SUPPORTED_VARIANTS,
  type Variant,
  VariantSchema,
  validateChart,
  validateDataset,
} from "@chartpatch/core";

/** Canonical hosted registry origin used for copyable `shadcn add` CLI commands. */
export const CANONICAL_REGISTRY_ORIGIN = "https://chartpatch.dev";

/** Pinned shadcn CLI version verified by the Chartpatch consumer smoke test. */
export const SHADCN_CLI_VERSION = "4.23.0";

/** Prefix for URL-safe base64url Studio share hashes. */
export const SHARE_HASH_PREFIX = "#s=";

/**
 * Maximum UTF-8 JSON byte size for opted-in pasted rows embedded into a share URL.
 * Rows exceeding this cap are omitted safely rather than producing broken URLs.
 */
export const MAX_PASTED_ROWS_BYTES = 4096;

/** Maximum character length accepted or produced for a `#s=...` URL hash. */
export const MAX_SHARE_HASH_CHARS = 12_000;

/** Default cap on inline rows inside generated TSX component snippets. */
export const DEFAULT_MAX_INLINE_ROWS = 12;

/** Higher safe row cap for complete-only specs (donut, funnel) in sample exports. */
export const DEFAULT_COMPLETE_SPEC_MAX_INLINE_ROWS = 50;

const COMPLETE_DATASET_SPEC_TYPES = new Set<ChartSpec["type"]>(["donut", "funnel"]);

export type StudioSource = "sample" | "pasted";
export type StudioSize = "sm" | "md" | "lg";

const VALID_SIZES = new Set<string>(["sm", "md", "lg"]);
const VALID_COMPLETENESS = new Set<string>(["complete", "partial", "unknown"]);
const SAMPLE_WIRE_KEYS = new Set([
  "v",
  "source",
  "fixtureId",
  "spec",
  "variant",
  "palette",
  "size",
]);
const PASTED_WIRE_KEYS = new Set([
  "v",
  "source",
  "spec",
  "fields",
  "completeness",
  "rows",
  "variant",
  "palette",
  "size",
]);

const SPEC_TYPE_NAMES: Record<ChartSpec["type"], string> = {
  bar: "BarSpec",
  line: "LineSpec",
  area: "AreaSpec",
  donut: "DonutSpec",
  scatter: "ScatterSpec",
  kpi: "KpiSpec",
  table: "TableSpec",
  combo: "ComboSpec",
  funnel: "FunnelSpec",
  waterfall: "WaterfallSpec",
  heatmap: "HeatmapSpec",
};

export interface GenerateReactComponentOptions {
  /**
   * Data origin. Defaults to `"pasted"` when `dataset.source.provider === "custom"`,
   * otherwise `"sample"`.
   */
  source?: StudioSource;
  /** Card size prop to include when non-default (`"sm"` or `"lg"`). */
  size?: StudioSize;
  /**
   * Privacy guard for `source === "pasted"`: defaults to `false`.
   * When `false`, user rows are omitted and replaced with a placeholder comment.
   */
  includePastedRows?: boolean;
  /** Maximum rows to inline in the generated snippet (defaults to 12). */
  maxInlineRows?: number;
  /** Custom exported React function name (defaults to `<BlockComponent>Chart`). */
  exportName?: string;
}

export interface SampleShareState {
  source: "sample";
  fixtureId: string;
  spec: ChartSpec;
  variant?: Variant;
  palette?: Palette;
  size: StudioSize;
}

export interface PastedShareState {
  source: "pasted";
  spec: ChartSpec;
  fields: Field[];
  completeness?: "complete" | "partial" | "unknown";
  rows?: ChartRow[];
  /**
   * Privacy guard: MUST be explicitly `true` to embed pasted rows in the URL hash.
   * Defaults to `false`, stripping all pasted rows.
   */
  includePastedRows?: boolean;
  variant?: Variant;
  palette?: Palette;
  size: StudioSize;
}

export type ShareStateInput = SampleShareState | PastedShareState;

export interface EncodeShareOptions {
  /**
   * Privacy guard for `source: "pasted"`: defaults to `false`.
   * When `false` or omitted, ALL pasted rows are stripped from the share hash.
   */
  includePastedRows?: boolean;
  /** Override max UTF-8 JSON byte limit for embedded pasted rows (default: 4096). */
  maxPastedRowsBytes?: number;
  /** Override max total character length for `#s=...` (default: 12000). */
  maxHashLength?: number;
}

export interface ShareEncodeResult {
  /** Encoded `#s=...` hash, or `""` if the schema/spec alone exceeds `maxHashLength`. */
  hash: string;
  /** Number of pasted rows actually embedded into the hash (always 0 in sample mode or by default). */
  rowsIncluded: number;
  /** True when `includePastedRows` was requested, but rows exceeded the safe URL byte cap and were omitted. */
  rowsOmittedForSize: boolean;
  /** True when the encoded payload exceeded `maxHashLength` and could not produce a safe URL hash. */
  tooLarge: boolean;
}

export interface DecodedSampleShareState {
  source: "sample";
  fixtureId: string;
  spec: ChartSpec;
  variant: Variant;
  palette: Palette;
  size: StudioSize;
}

export interface DecodedPastedShareState {
  source: "pasted";
  spec: ChartSpec;
  fields: Field[];
  completeness: "complete" | "partial" | "unknown";
  /** Present only when the sender explicitly opted in AND rows fit the safe URL byte limit. */
  rows?: ChartRow[];
  variant: Variant;
  palette: Palette;
  size: StudioSize;
}

export type DecodedShareState = DecodedSampleShareState | DecodedPastedShareState;

/** Convert a kebab-case registry block slug (e.g. `bar-basic`, `kpi-single`) to its PascalCase component name. */
export function componentNameFromBlock(block: string): string {
  return block
    .trim()
    .split("-")
    .filter(Boolean)
    .map((part) => (part === "kpi" ? "Kpi" : part[0]!.toUpperCase() + part.slice(1)))
    .join("");
}

/** Build the canonical 1-click `shadcn add` CLI install command pointing at `https://chartpatch.dev`. */
export function buildCliInstallCommand(block: string): string {
  const clean = block.trim();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(clean)) {
    throw new Error(`Invalid Chartpatch block identifier: ${JSON.stringify(block)}`);
  }
  return `npx shadcn@${SHADCN_CLI_VERSION} add ${CANONICAL_REGISTRY_ORIGIN}/r/${clean}.json`;
}

/**
 * Generate a clean, self-contained, copy-pasteable TypeScript React component (`.tsx`)
 * for the active Chartpatch block, `ChartSpec`, and typed `ChartDataset` shape.
 *
 * Privacy guard: for pasted user data (`source === "pasted"` or `dataset.source.provider === "custom"`),
 * user rows are omitted by default (`includePastedRows` defaults to `false`), keeping only the
 * typed field schema and a clear placeholder comment so pasted rows stay in the browser.
 */
export function generateReactComponentCode(
  block: string,
  dataset: ChartDataset,
  spec: ChartSpec,
  options: GenerateReactComponentOptions = {},
): string {
  const cleanBlock = block.trim();
  const component = componentNameFromBlock(cleanBlock);
  const specType = SPEC_TYPE_NAMES[spec.type];
  const installCmd = buildCliInstallCommand(cleanBlock);
  const source: StudioSource =
    options.source ?? (dataset.source.provider === "custom" ? "pasted" : "sample");
  const includeRows = source === "sample" ? true : options.includePastedRows === true;
  const defaultMaxRows =
    source === "sample" && COMPLETE_DATASET_SPEC_TYPES.has(spec.type)
      ? DEFAULT_COMPLETE_SPEC_MAX_INLINE_ROWS
      : DEFAULT_MAX_INLINE_ROWS;
  const maxRows = Math.max(1, options.maxInlineRows ?? defaultMaxRows);
  const exportName = sanitizeExportName(options.exportName ?? `${component}Chart`);
  const sizeProp = options.size && options.size !== "md" ? ` size="${options.size}"` : "";

  const exportedSpec = includeRows ? spec : stripValueKeyedSeries(spec, dataset.fields);
  const datasetBlock = formatDatasetLiteral(dataset, {
    source,
    includeRows,
    maxRows,
    specType: spec.type,
  });
  const specLiteral = JSON.stringify(exportedSpec, null, 2);

  return [
    `// Install block: ${installCmd}`,
    '"use client";',
    "",
    `import type { ${specType}, ChartDataset } from "@chartpatch/core";`,
    `import { ${component} } from "@/components/chartpatch/${cleanBlock}/${cleanBlock}";`,
    "",
    datasetBlock,
    "",
    `const spec: ${specType} = ${specLiteral};`,
    "",
    `export function ${exportName}() {`,
    `  return <${component} dataset={dataset} spec={spec}${sizeProp} />;`,
    "}",
    "",
  ].join("\n");
}

/**
 * Encode the active Studio state into a bounded, URL-safe base64url `#s=...` hash and
 * return metadata about whether pasted rows were included or omitted.
 *
 * Privacy guard: when `state.source === "pasted"`, `includePastedRows` defaults to `false`.
 * Unless explicitly opted in with `includePastedRows: true` (and rows fit within
 * `maxPastedRowsBytes`, default 4 KB JSON), ALL pasted rows are stripped before encoding.
 */
export function encodeShareState(
  state: ShareStateInput,
  options: EncodeShareOptions = {},
): ShareEncodeResult {
  const maxPastedRowsBytes = options.maxPastedRowsBytes ?? MAX_PASTED_ROWS_BYTES;
  const maxHashLength = options.maxHashLength ?? MAX_SHARE_HASH_CHARS;
  const size: StudioSize = VALID_SIZES.has(state.size) ? state.size : "md";

  const rawVariant = state.variant ?? state.spec.presentation?.variant ?? "default";
  const variant: Variant = SUPPORTED_VARIANTS[state.spec.type].includes(rawVariant)
    ? rawVariant
    : "default";

  const rawPalette = state.palette ?? state.spec.presentation?.palette ?? "default";
  const palette: Palette = (PALETTES as readonly string[]).includes(rawPalette)
    ? rawPalette
    : "default";

  const normalizedSpec = normalizeSpecPresentation(state.spec, variant, palette);

  if (state.source === "sample") {
    const wire = {
      v: 1 as const,
      source: "sample" as const,
      fixtureId: state.fixtureId,
      spec: normalizedSpec,
      variant,
      palette,
      size,
    };
    const hash = encodeWirePayload(wire);
    if (hash.length > maxHashLength) {
      return { hash: "", rowsIncluded: 0, rowsOmittedForSize: false, tooLarge: true };
    }
    return { hash, rowsIncluded: 0, rowsOmittedForSize: false, tooLarge: false };
  }

  // CRITICAL PRIVACY GUARD: pasted rows are NEVER embedded unless explicitly opted in.
  const allowPastedRows =
    options.includePastedRows === true ||
    (options.includePastedRows === undefined && state.includePastedRows === true);

  const cleanFields = state.fields.map(pickFieldSchema);
  const completeness = VALID_COMPLETENESS.has(state.completeness ?? "")
    ? (state.completeness as "complete" | "partial" | "unknown")
    : "complete";

  // Strip value-keyed presentation.series entries whenever rows are not embedded so cell values
  // cannot leak through a zero-row schema-only share hash (including oversize row fallback).
  const schemaOnlySpec = stripValueKeyedSeries(normalizedSpec, cleanFields);
  const schemaOnlyWire = {
    v: 1 as const,
    source: "pasted" as const,
    spec: schemaOnlySpec,
    fields: cleanFields,
    completeness,
    variant,
    palette,
    size,
  };

  if (allowPastedRows && Array.isArray(state.rows) && state.rows.length > 0) {
    const fieldIds = cleanFields.map((f) => f.id);
    const cleanRows = state.rows.map((row) => pickRowScalars(row, fieldIds));
    const rowsBytes = utf8ByteLength(JSON.stringify(cleanRows));

    if (rowsBytes <= maxPastedRowsBytes) {
      const withRowsHash = encodeWirePayload({
        ...schemaOnlyWire,
        spec: normalizedSpec,
        rows: cleanRows,
      });
      if (withRowsHash.length <= maxHashLength) {
        return {
          hash: withRowsHash,
          rowsIncluded: cleanRows.length,
          rowsOmittedForSize: false,
          tooLarge: false,
        };
      }
    }

    // Rows exceeded safe byte or URL cap: omit rows safely rather than producing a broken URL.
    const fallbackHash = encodeWirePayload(schemaOnlyWire);
    if (fallbackHash.length > maxHashLength) {
      return { hash: "", rowsIncluded: 0, rowsOmittedForSize: true, tooLarge: true };
    }
    return {
      hash: fallbackHash,
      rowsIncluded: 0,
      rowsOmittedForSize: true,
      tooLarge: false,
    };
  }

  const schemaHash = encodeWirePayload(schemaOnlyWire);
  if (schemaHash.length > maxHashLength) {
    return { hash: "", rowsIncluded: 0, rowsOmittedForSize: false, tooLarge: true };
  }
  return { hash: schemaHash, rowsIncluded: 0, rowsOmittedForSize: false, tooLarge: false };
}

/**
 * Convenience wrapper returning the encoded `#s=...` share hash string (or `""` if oversized).
 * Enforces the exact same privacy guard as `encodeShareState`.
 */
export function encodeShareHash(state: ShareStateInput, options: EncodeShareOptions = {}): string {
  return encodeShareState(state, options).hash;
}

/**
 * Strictly decode and validate a `#s=...` Studio share hash.
 * Returns `null` on any malformed, corrupt, oversized, or schema-invalid input without throwing.
 */
export function decodeShareHash(hash: string): DecodedShareState | null {
  if (typeof hash !== "string") return null;
  const trimmed = hash.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SHARE_HASH_CHARS) return null;

  let token: string;
  if (trimmed.startsWith(SHARE_HASH_PREFIX)) {
    token = trimmed.slice(SHARE_HASH_PREFIX.length);
  } else if (trimmed.startsWith("s=")) {
    token = trimmed.slice(2);
  } else {
    return null;
  }
  if (token.length === 0) return null;

  const jsonText = fromBase64Url(token);
  if (jsonText === null) return null;

  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return null;
  }

  if (!isPlainObject(raw)) return null;
  if (raw.v !== 1) return null;

  const source = raw.source;
  if (source !== "sample" && source !== "pasted") return null;

  const allowedKeys = source === "sample" ? SAMPLE_WIRE_KEYS : PASTED_WIRE_KEYS;
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.has(key)) return null;
  }

  if (typeof raw.size !== "string" || !VALID_SIZES.has(raw.size)) return null;
  const size = raw.size as StudioSize;

  const specResult = ChartSpecSchema.safeParse(raw.spec);
  if (!specResult.success) return null;
  const parsedSpec = specResult.data;

  // Validate presentation variant inside spec if present.
  if (
    parsedSpec.presentation?.variant !== undefined &&
    !SUPPORTED_VARIANTS[parsedSpec.type].includes(parsedSpec.presentation.variant)
  ) {
    return null;
  }

  let variant: Variant = parsedSpec.presentation?.variant ?? "default";
  if (raw.variant !== undefined) {
    const vRes = VariantSchema.safeParse(raw.variant);
    if (!vRes.success) return null;
    if (!SUPPORTED_VARIANTS[parsedSpec.type].includes(vRes.data)) return null;
    variant = vRes.data;
  }

  let palette: Palette = parsedSpec.presentation?.palette ?? "default";
  if (raw.palette !== undefined) {
    const pRes = PaletteSchema.safeParse(raw.palette);
    if (!pRes.success) return null;
    palette = pRes.data;
  }

  const normalizedSpec = normalizeSpecPresentation(parsedSpec, variant, palette);

  if (source === "sample") {
    const fixtureIdResult = IdSchema.safeParse(raw.fixtureId);
    if (!fixtureIdResult.success) return null;
    return {
      source: "sample",
      fixtureId: fixtureIdResult.data,
      spec: normalizedSpec,
      variant,
      palette,
      size,
    };
  }

  // Validate pasted state: schema fields, completeness, optional bounded rows, and spec compatibility.
  if (typeof raw.completeness !== "string" || !VALID_COMPLETENESS.has(raw.completeness)) {
    return null;
  }
  const completeness = raw.completeness as "complete" | "partial" | "unknown";

  if (!Array.isArray(raw.fields) || raw.fields.length === 0 || raw.fields.length > LIMITS.fields) {
    return null;
  }

  const fields: Field[] = [];
  for (const item of raw.fields) {
    const fieldRes = FieldSchema.safeParse(item);
    if (!fieldRes.success) return null;
    fields.push(fieldRes.data);
  }

  let candidateRows: unknown[] = [];
  let hasEmbeddedRows = false;
  if (raw.rows !== undefined) {
    if (!Array.isArray(raw.rows)) return null;
    if (utf8ByteLength(JSON.stringify(raw.rows)) > MAX_PASTED_ROWS_BYTES) return null;
    candidateRows = raw.rows;
    hasEmbeddedRows = raw.rows.length > 0;
  }

  const candidateDataset = buildCandidateDataset({
    id: normalizedSpec.datasetId,
    fields,
    rows: candidateRows,
    completeness,
    resourceLabel: hasEmbeddedRows
      ? "Shared pasted data (from URL)"
      : "Shared spec & structure (0 rows)",
  });

  const validatedDataset = validateDataset(candidateDataset);
  if (!validatedDataset.ok) return null;

  const validatedSpec = validateChart(validatedDataset.value, normalizedSpec);
  if (!validatedSpec.ok) return null;

  return {
    source: "pasted",
    spec: validatedSpec.value,
    fields: validatedDataset.value.fields,
    completeness,
    ...(hasEmbeddedRows ? { rows: validatedDataset.value.rows } : {}),
    variant,
    palette,
    size,
  };
}

/**
 * Construct a validated 0-row `ChartDataset` from a decoded privacy-safe pasted share state
 * so Studio can hydrate the shared `ChartSpec` and field schema cleanly without any user rows.
 */
export function buildSharedSchemaDataset(decoded: DecodedPastedShareState): ChartDataset | null {
  const candidate = buildCandidateDataset({
    id: decoded.spec.datasetId,
    fields: decoded.fields,
    rows: [],
    completeness: decoded.completeness,
    resourceLabel: "Shared spec & structure (0 rows)",
  });
  const validated = validateDataset(candidate);
  return validated.ok ? validated.value : null;
}

function buildCandidateDataset(input: {
  id: string;
  fields: Field[];
  rows: unknown[];
  completeness: "complete" | "partial" | "unknown";
  resourceLabel: string;
}) {
  const rowCount = input.rows.length;
  return {
    schemaVersion: "1" as const,
    id: input.id,
    fields: input.fields,
    rows: input.rows,
    grain: "aggregated" as const,
    completeness:
      input.completeness === "complete"
        ? { status: "complete" as const, returnedRows: rowCount, totalRows: rowCount }
        : input.completeness === "partial"
          ? { status: "partial" as const, returnedRows: rowCount, reason: "limit" as const }
          : { status: "unknown" as const, returnedRows: rowCount },
    source: {
      provider: "custom" as const,
      resourceLabel: input.resourceLabel,
      retrievedAt: "2026-01-01T00:00:00.000Z",
    },
    warnings: [],
  };
}

function normalizeSpecPresentation(spec: ChartSpec, variant: Variant, palette: Palette): ChartSpec {
  const existing = spec.presentation;
  const shouldSetVariant = variant !== "default" || existing?.variant !== undefined;
  const shouldSetPalette = palette !== "default" || existing?.palette !== undefined;
  if (!existing && !shouldSetVariant && !shouldSetPalette) {
    return spec;
  }
  return {
    ...spec,
    presentation: {
      ...existing,
      ...(shouldSetVariant ? { variant } : {}),
      ...(shouldSetPalette ? { palette } : {}),
    },
  };
}

/**
 * Strip cell-value-keyed entries from `spec.presentation.series` so zero-row schema-only
 * share links and React snippets never leak pasted row cell values.
 *
 * Only unpivoted cartesian specs (`bar`/`line`/`area` without `spec.series`) and `combo`
 * key `presentation.series` by declared measure field IDs; `donut`, `funnel`, `scatter`,
 * pivoted `bar`/`line`/`area`, and non-series chart types strip `presentation.series` entirely.
 */
function stripValueKeyedSeries(spec: ChartSpec, fields: readonly Field[]): ChartSpec {
  const presentation = spec.presentation;
  if (!presentation?.series) return spec;

  const fieldIds = new Set(fields.map((field) => field.id));
  let allowedKeys: Set<string> | null = null;

  if (
    (spec.type === "bar" || spec.type === "line" || spec.type === "area") &&
    spec.series === undefined
  ) {
    allowedKeys = new Set(spec.measures.filter((id) => fieldIds.has(id)));
  } else if (spec.type === "combo") {
    allowedKeys = new Set(
      [...spec.barMeasures, ...spec.lineMeasures].filter((id) => fieldIds.has(id)),
    );
  }

  let nextSeries: NonNullable<ChartSpec["presentation"]>["series"] | undefined;
  if (allowedKeys && allowedKeys.size > 0) {
    const keptEntries = Object.entries(presentation.series).filter(([key]) => allowedKeys.has(key));
    if (keptEntries.length > 0) {
      nextSeries = Object.fromEntries(keptEntries);
    }
  }

  const { series: _removedSeries, ...restPresentation } = presentation;
  const nextPresentation = nextSeries
    ? { ...restPresentation, series: nextSeries }
    : restPresentation;

  if (Object.keys(nextPresentation).length === 0) {
    const { presentation: _removedPresentation, ...restSpec } = spec;
    return restSpec as ChartSpec;
  }

  return {
    ...spec,
    presentation: nextPresentation,
  };
}

function pickFieldSchema(field: Field): Field {
  const out: Field = {
    id: field.id,
    label: field.label,
    type: field.type,
    role: field.role,
    nullable: field.nullable,
  };
  if (field.unit !== undefined) out.unit = field.unit;
  if (field.currency !== undefined) out.currency = field.currency;
  if (field.percentScale !== undefined) out.percentScale = field.percentScale;
  if (field.timeZone !== undefined) out.timeZone = field.timeZone;
  if (field.timeGrain !== undefined) out.timeGrain = field.timeGrain;
  if (field.aggregation !== undefined) out.aggregation = field.aggregation;
  if (field.originalColumnId !== undefined) out.originalColumnId = field.originalColumnId;
  return out;
}

function pickRowScalars(row: ChartRow, fieldIds: readonly string[]): ChartRow {
  const entries: [string, Scalar][] = [];
  for (const id of fieldIds) {
    const val = Object.hasOwn(row, id) ? row[id] : null;
    if (
      val === null ||
      typeof val === "string" ||
      typeof val === "number" ||
      typeof val === "boolean"
    ) {
      entries.push([id, val]);
    } else {
      entries.push([id, null]);
    }
  }
  return Object.fromEntries(entries);
}

function formatDatasetLiteral(
  dataset: ChartDataset,
  opts: {
    source: StudioSource;
    includeRows: boolean;
    maxRows: number;
    specType: ChartSpec["type"];
  },
): string {
  const cleanFields = dataset.fields.map(pickFieldSchema);

  if (!opts.includeRows) {
    const completeness =
      dataset.completeness.status === "complete"
        ? { status: "complete" as const, returnedRows: 0, totalRows: 0 }
        : dataset.completeness.status === "partial"
          ? {
              status: "partial" as const,
              returnedRows: 0,
              reason: dataset.completeness.reason ?? ("limit" as const),
            }
          : { status: "unknown" as const, returnedRows: 0 };

    const placeholderToken = "__CHARTPATCH_ROWS_PLACEHOLDER__";
    const skeleton = {
      schemaVersion: dataset.schemaVersion,
      id: dataset.id,
      fields: cleanFields,
      rows: placeholderToken,
      grain: dataset.grain,
      ...(dataset.primaryKey ? { primaryKey: dataset.primaryKey } : {}),
      completeness,
      source: dataset.source,
      warnings: [],
    };
    const serialized = JSON.stringify(skeleton, null, 2).replace(
      `"${placeholderToken}"`,
      [
        "[",
        "    // Paste or load your rows matching `fields` above.",
        "    // Local rows are omitted by default so private data stays in your browser.",
        "  ]",
      ].join("\n"),
    );
    return `const dataset: ChartDataset = ${serialized};`;
  }

  const sliced = dataset.rows.slice(0, opts.maxRows);
  const wasTruncated = sliced.length < dataset.rows.length;
  const knownTotalRows =
    dataset.completeness.totalRows !== undefined
      ? Math.max(dataset.completeness.totalRows, dataset.rows.length)
      : dataset.completeness.status === "complete"
        ? dataset.rows.length
        : undefined;
  const completeness: ChartDataset["completeness"] = wasTruncated
    ? {
        status: "partial" as const,
        returnedRows: sliced.length,
        ...(knownTotalRows !== undefined ? { totalRows: knownTotalRows } : {}),
        reason: "limit" as const,
      }
    : dataset.completeness;

  const snippetDataset: ChartDataset = {
    schemaVersion: dataset.schemaVersion,
    id: dataset.id,
    fields: cleanFields,
    rows: sliced,
    grain: dataset.grain,
    ...(dataset.primaryKey ? { primaryKey: dataset.primaryKey } : {}),
    completeness,
    source: dataset.source,
    warnings: [],
  };

  const commentLines: string[] = [];
  if (wasTruncated) {
    commentLines.push(
      `// Showing ${sliced.length} of ${dataset.rows.length} rows — replace with your live ChartDataset.`,
    );
    if (COMPLETE_DATASET_SPEC_TYPES.has(opts.specType)) {
      commentLines.push(
        `// Warning: \`${opts.specType}\` requires a complete dataset; Chartpatch refuses this partial snippet until all rows are supplied.`,
      );
    }
  }
  const comment = commentLines.length > 0 ? `${commentLines.join("\n")}\n` : "";
  return `${comment}const dataset: ChartDataset = ${JSON.stringify(snippetDataset, null, 2)};`;
}

function sanitizeExportName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_$]/g, "");
  if (!cleaned || /^[0-9]/.test(cleaned)) return "StudioChart";
  return cleaned;
}

function encodeWirePayload(payload: unknown): string {
  return `${SHARE_HASH_PREFIX}${toBase64Url(JSON.stringify(payload))}`;
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  try {
    const binary = atob(padded + "=".repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
