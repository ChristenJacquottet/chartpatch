import { canBeDimension, canBeMeasure, fieldMap, isAdditiveInDataset } from "../fields.js";
import { type FormatOptions, formatValue, NULL_DISPLAY } from "../formatting/format.js";
import { toSafeTitle } from "../inference/suggest.js";
import { LIMITS, UNSAFE_KEYS } from "../limits.js";
import type { ChartDataset, ChartRow, DataWarning, Field, Scalar } from "../schemas/dataset.js";
import type {
  ChangeDriver,
  ConcentrationClass,
  DimensionBreakdown,
  DominantEffect,
  ExplainChangeDirection,
  ExplainChangeMode,
  ExplainChangeModelFacts,
  ExplainChangeOptions,
  ExplainChangeResult,
  ExplainChangeUiSummary,
  ExplainChangeWaterfall,
} from "../schemas/insights.js";
import type { WaterfallSpec } from "../schemas/spec.js";
import { validateChart } from "../validate/chart.js";
import { validateDataset } from "../validate/dataset.js";
import {
  addDecimal,
  addRat,
  compareAbsDecimal,
  compareAbsRat,
  decimalToNumber,
  decimalToRational,
  divRat,
  type ExactDecimal,
  type ExactRational,
  equalsRat,
  isZeroDecimal,
  isZeroRat,
  mulRat,
  negRat,
  type ParseDecimalResult,
  parseExactDecimalChecked,
  rationalToNumber,
  signDecimal,
  signRat,
  subDecimal,
  subRat,
  sumRationals,
  ZERO_DECIMAL,
  ZERO_RAT,
} from "./decimal.js";
import {
  formatCount,
  formatPercentFraction,
  formatSignedMeasure,
  resolveLocale,
} from "./format.js";

const DEFAULT_MAX_DRIVERS = 5;
const FLAT_THRESHOLD = 0.005;
const REL_EPS = 1e-12;
const RECONCILE_REL_TOL = 1e-9;
const UNATTRIBUTED_KEY = "null:null";
const UNATTRIBUTED_LABEL = "Unattributed";

interface ValidRow {
  row: ChartRow;
  isBase: boolean;
  isCurr: boolean;
  mExact: ExactDecimal;
  dExact: ExactDecimal;
}

interface BucketAccum {
  key: string;
  rawValue: Scalar;
  isNullBucket: boolean;
  baseNum: ExactDecimal;
  currNum: ExactDecimal;
  baseDenom: ExactDecimal;
  currDenom: ExactDecimal;
}

interface DriverWithExact {
  driver: ChangeDriver;
  exactDelta: ExactDecimal | null;
  exactRat: ExactRational | null;
  exactMixRat: ExactRational | null;
  exactRateRat: ExactRational | null;
  exactSign: -1 | 0 | 1;
}

interface RankedDimension {
  breakdown: DimensionBreakdown;
  allDrivers: DriverWithExact[];
  top1SameSignShare: number;
  simpsonsParadox: boolean;
  unattributedRowCount: number;
  hasUnrepresentableSegmentRate: boolean;
}

interface OverallTotals {
  baseNum: ExactDecimal;
  currNum: ExactDecimal;
  baseDenom: ExactDecimal;
  currDenom: ExactDecimal;
  baseNumRat: ExactRational;
  currNumRat: ExactRational;
  baseDenomRat: ExactRational;
  currDenomRat: ExactRational;
  r0Rat: ExactRational;
  r1Rat: ExactRational;
  netDeltaRat: ExactRational;
  baselineTotal: number;
  currentTotal: number;
  netDelta: number;
  netDeltaExact: ExactDecimal | null;
  netDeltaSign: -1 | 0 | 1;
  netDeltaPct: number | null;
}

/**
 * Deterministic multi-dimensional change-driver engine (`explainChange`).
 *
 * Floating-point reconciliation contract:
 * - **Additive mode** (default): Totals, per-segment values, segment deltas, and `otherDelta`
 *   are parsed directly into exact `BigInt` base-10 decimals (preserving >15-digit validated
 *   decimal strings) and accumulated without intermediate rounding before converting each output
 *   to its nearest IEEE-754 double. Missing dimension values are preserved in an explicit
 *   `Unattributed` bucket so every breakdown reconciles against the published overall totals.
 * - **Ratio / Rate mode** (`denominator` provided): Numerators, denominators, weights, rates,
 *   mix/rate contributions, and totals are computed in exact `BigInt` rational arithmetic before
 *   converting published outputs to IEEE-754 doubles. Scale-aware zero snapping preserves PVM
 *   reconciliation; if IEEE-754 float64 conversion still cannot reconcile published effects with
 *   `netDelta`, the breakdown is rejected with an explicit `ratio-precision-mismatch` warning.
 * - **Waterfall bridge**: Every generated waterfall is validated with both `validateDataset` and
 *   `validateChart` before returning; if IEEE-754 running-sum reconciliation cannot satisfy
 *   `validateChart`'s tolerance, `waterfall` is returned as `null` with an explicit warning.
 * - **Privacy (`modelFacts`)**: `primaryDimensionId` defaults to a deterministic opaque identifier
 *   (`"dim_<index>"`) and emits raw field IDs only when explicitly listed in `approvedModelFieldIds`.
 */
export function explainChange(
  dataset: ChartDataset,
  options: ExplainChangeOptions,
): ExplainChangeResult {
  const mode: ExplainChangeMode = options.denominator !== undefined ? "ratio" : "additive";
  const formatOpts: FormatOptions = options.format ?? {};
  const locale = resolveLocale(formatOpts);
  const warnings: DataWarning[] = [];
  const cautions: string[] = [];
  const isPartialData = dataset.completeness.status !== "complete";

  if (dataset.completeness.status === "partial") {
    const returnedText = formatCount(dataset.completeness.returnedRows, locale);
    const scope =
      dataset.completeness.totalRows !== undefined
        ? `${returnedText} of ${formatCount(dataset.completeness.totalRows, locale)} rows`
        : `${returnedText} rows`;
    const reasonSuffix = dataset.completeness.reason ? ` (${dataset.completeness.reason})` : "";
    const msg = `Dataset is partial (${scope}${reasonSuffix}); totals and driver shares reflect returned rows only.`;
    warnings.push({ code: "partial-completeness", message: msg });
    cautions.push(msg);
  } else if (dataset.completeness.status === "unknown") {
    const msg =
      "Dataset completeness is unknown; totals and driver shares may not represent the full population.";
    warnings.push({ code: "unknown-completeness", message: msg });
    cautions.push(msg);
  }

  const fields = fieldMap(dataset);
  const measureField = fields.get(options.measure);
  const compareField = fields.get(options.compareField);
  const denominatorField =
    options.denominator !== undefined ? fields.get(options.denominator) : undefined;

  const baselineLabel = compareField
    ? formatValue(compareField, options.baseline, formatOpts)
    : String(options.baseline ?? NULL_DISPLAY);
  const currentLabel = compareField
    ? formatValue(compareField, options.current, formatOpts)
    : String(options.current ?? NULL_DISPLAY);

  const emptyResult = (
    overrides: Partial<{
      baselineTotal: number | null;
      currentTotal: number | null;
      nullRowsSkipped: number;
      baselineRowCount: number;
      currentRowCount: number;
      headline: string;
      detail: string;
    }> = {},
  ): ExplainChangeResult => {
    const bTotal = overrides.baselineTotal ?? null;
    const cTotal = overrides.currentTotal ?? null;
    const nullRowsSkipped = overrides.nullRowsSkipped ?? 0;
    const baselineRowCount = overrides.baselineRowCount ?? 0;
    const currentRowCount = overrides.currentRowCount ?? 0;
    const hasNullRows = nullRowsSkipped > 0;
    const formattedBase =
      bTotal !== null && measureField
        ? formatMetric(bTotal, mode, measureField, denominatorField, false, formatOpts)
        : NULL_DISPLAY;
    const formattedCurr =
      cTotal !== null && measureField
        ? formatMetric(cTotal, mode, measureField, denominatorField, false, formatOpts)
        : NULL_DISPLAY;

    return {
      schemaVersion: "1",
      datasetId: dataset.id,
      mode,
      measureId: options.measure,
      ...(options.denominator !== undefined ? { denominatorId: options.denominator } : {}),
      compareFieldId: options.compareField,
      baseline: options.baseline,
      current: options.current,
      baselineLabel,
      currentLabel,
      baselineTotal: bTotal,
      currentTotal: cTotal,
      netDelta: null,
      netDeltaPct: null,
      nullRowsSkipped,
      baselineRowCount,
      currentRowCount,
      dimensions: [],
      primaryDimension: null,
      waterfall: null,
      uiSummary: {
        headline: overrides.headline ?? "Change explanation unavailable",
        detail:
          overrides.detail ?? "Insufficient valid data to compare baseline and current periods.",
        formattedBaselineTotal: formattedBase,
        formattedCurrentTotal: formattedCurr,
        formattedNetDelta: NULL_DISPLAY,
        formattedNetDeltaPct: null,
        topDriverSummaries: [],
        cautions,
      },
      modelFacts: {
        mode,
        direction: "flat",
        primaryDimensionId: null,
        concentrationClass: "broad-based",
        driverCount: 0,
        isPartialData,
        hasNullRows,
      },
      warnings,
    };
  };

  let maxDrivers = DEFAULT_MAX_DRIVERS;
  if (options.maxDrivers !== undefined) {
    if (
      typeof options.maxDrivers !== "number" ||
      !Number.isInteger(options.maxDrivers) ||
      options.maxDrivers < 0 ||
      options.maxDrivers > LIMITS.rows
    ) {
      warnings.push({
        code: "invalid-option",
        message: `maxDrivers must be an integer between 0 and ${LIMITS.rows}.`,
      });
      return emptyResult({
        headline: "Invalid option",
        detail: `maxDrivers must be an integer between 0 and ${LIMITS.rows}.`,
      });
    }
    maxDrivers = options.maxDrivers;
  }

  if (!compareField) {
    warnings.push({
      code: "unknown-field",
      fieldId: options.compareField,
      message: `Compare field "${options.compareField}" does not exist in dataset "${dataset.id}".`,
    });
    return emptyResult();
  }

  if (!measureField) {
    warnings.push({
      code: "unknown-field",
      fieldId: options.measure,
      message: `Measure field "${options.measure}" does not exist in dataset "${dataset.id}".`,
    });
    return emptyResult();
  }

  if (!canBeMeasure(measureField)) {
    warnings.push({
      code: "incompatible-field",
      fieldId: measureField.id,
      message: `Field "${measureField.id}" is not a numeric measure and cannot be decomposed.`,
    });
    return emptyResult();
  }

  if (options.denominator !== undefined) {
    if (!denominatorField) {
      warnings.push({
        code: "unknown-field",
        fieldId: options.denominator,
        message: `Denominator field "${options.denominator}" does not exist in dataset "${dataset.id}".`,
      });
      return emptyResult();
    }
    if (!canBeMeasure(denominatorField)) {
      warnings.push({
        code: "incompatible-field",
        fieldId: denominatorField.id,
        message: `Denominator field "${denominatorField.id}" is not a numeric measure.`,
      });
      return emptyResult();
    }
    if (denominatorField.id === measureField.id) {
      warnings.push({
        code: "incompatible-field",
        fieldId: denominatorField.id,
        message: "Measure and denominator must be distinct fields for ratio decomposition.",
      });
      return emptyResult();
    }
  } else if (!isAdditiveInDataset(dataset, measureField)) {
    const msg = `Field "${measureField.id}" is not additive; pass \`denominator\` for exact Mix vs. Rate decomposition.`;
    warnings.push({ code: "non-additive-measure", fieldId: measureField.id, message: msg });
    cautions.push(msg);
  }

  if (dataset.rows.length === 0) {
    warnings.push({
      code: "empty-dataset",
      message: "Dataset has no rows to compare.",
    });
    return emptyResult({
      headline: "No rows to compare",
      detail: `Dataset "${dataset.id}" contains no rows.`,
    });
  }

  // Scan rows into baseline and current buckets, parsing decimal strings directly into
  // exact BigInt decimals without pre-filtering through toPlotNumber's 15-digit plot cap.
  const validRows: ValidRow[] = [];
  let nullRowsSkipped = 0;
  let baselineRowCount = 0;
  let currentRowCount = 0;
  let overallBaseNum: ExactDecimal = ZERO_DECIMAL;
  let overallCurrNum: ExactDecimal = ZERO_DECIMAL;
  let overallBaseDenom: ExactDecimal = ZERO_DECIMAL;
  let overallCurrDenom: ExactDecimal = ZERO_DECIMAL;

  for (const row of dataset.rows) {
    const cmpVal = row[compareField.id];
    const isBase = cmpVal === options.baseline;
    const isCurr = cmpVal === options.current;

    if (!isBase && !isCurr) {
      if (
        (cmpVal === null || cmpVal === undefined) &&
        options.baseline !== null &&
        options.current !== null
      ) {
        nullRowsSkipped++;
      }
      continue;
    }

    const mParsed = parseFieldExactDecimal(measureField, row[measureField.id]);
    if (mParsed.status === "precision-limit") {
      const msg = `Field "${measureField.id}" contains a decimal value exceeding exact decomposition precision bounds.`;
      warnings.push({ code: "numeric-overflow", fieldId: measureField.id, message: msg });
      cautions.push(msg);
      return emptyResult({
        nullRowsSkipped,
        baselineRowCount,
        currentRowCount,
        headline: "Decimal precision limit exceeded",
        detail: msg,
      });
    }
    if (mParsed.status !== "ok") {
      nullRowsSkipped++;
      continue;
    }
    const mExact = mParsed.value;

    let dExact: ExactDecimal = ZERO_DECIMAL;
    if (denominatorField) {
      const dParsed = parseFieldExactDecimal(denominatorField, row[denominatorField.id]);
      if (dParsed.status === "precision-limit") {
        const msg = `Field "${denominatorField.id}" contains a decimal value exceeding exact decomposition precision bounds.`;
        warnings.push({ code: "numeric-overflow", fieldId: denominatorField.id, message: msg });
        cautions.push(msg);
        return emptyResult({
          nullRowsSkipped,
          baselineRowCount,
          currentRowCount,
          headline: "Decimal precision limit exceeded",
          detail: msg,
        });
      }
      if (dParsed.status !== "ok") {
        nullRowsSkipped++;
        continue;
      }
      dExact = dParsed.value;
    }

    validRows.push({ row, isBase, isCurr, mExact, dExact });

    if (isBase) {
      baselineRowCount++;
      overallBaseNum = addDecimal(overallBaseNum, mExact);
      overallBaseDenom = addDecimal(overallBaseDenom, dExact);
    }
    if (isCurr) {
      currentRowCount++;
      overallCurrNum = addDecimal(overallCurrNum, mExact);
      overallCurrDenom = addDecimal(overallCurrDenom, dExact);
    }
  }

  if (nullRowsSkipped > 0) {
    const countText = formatCount(nullRowsSkipped, locale);
    const noun = nullRowsSkipped === 1 ? "row" : "rows";
    const msg = `${countText} ${noun} with missing or non-finite values skipped without coercing to zero.`;
    warnings.push({ code: "null-rows-skipped", message: msg });
    cautions.push(msg);
  }

  if (baselineRowCount === 0 && currentRowCount === 0) {
    warnings.push({
      code: "no-matching-periods",
      fieldId: compareField.id,
      message: `No valid rows matched baseline "${baselineLabel}" or current "${currentLabel}".`,
    });
    return emptyResult({
      nullRowsSkipped,
      headline: "No matching periods found",
      detail: `No valid rows matched ${compareField.label} values "${baselineLabel}" or "${currentLabel}".`,
    });
  }

  if (baselineRowCount === 0 || currentRowCount === 0) {
    const missingCode =
      baselineRowCount === 0 ? "missing-baseline-period" : "missing-current-period";
    const missingLabel = baselineRowCount === 0 ? baselineLabel : currentLabel;
    warnings.push({
      code: missingCode,
      fieldId: compareField.id,
      message: `No valid rows matched "${missingLabel}" in "${compareField.id}"; change cannot be computed without both periods.`,
    });
    const rawKnownBase =
      baselineRowCount > 0
        ? mode === "ratio"
          ? !isZeroDecimal(overallBaseDenom)
            ? rationalToNumber(
                divRat(decimalToRational(overallBaseNum), decimalToRational(overallBaseDenom)),
              )
            : null
          : decimalToNumber(overallBaseNum)
        : null;
    const rawKnownCurr =
      currentRowCount > 0
        ? mode === "ratio"
          ? !isZeroDecimal(overallCurrDenom)
            ? rationalToNumber(
                divRat(decimalToRational(overallCurrNum), decimalToRational(overallCurrDenom)),
              )
            : null
          : decimalToNumber(overallCurrNum)
        : null;
    return emptyResult({
      baselineTotal: rawKnownBase !== null && Number.isFinite(rawKnownBase) ? rawKnownBase : null,
      currentTotal: rawKnownCurr !== null && Number.isFinite(rawKnownCurr) ? rawKnownCurr : null,
      nullRowsSkipped,
      baselineRowCount,
      currentRowCount,
      headline: `Missing ${baselineRowCount === 0 ? "baseline" : "current"} period`,
      detail: `No valid rows matched "${missingLabel}" for ${compareField.label}.`,
    });
  }

  if (mode === "ratio" && (isZeroDecimal(overallBaseDenom) || isZeroDecimal(overallCurrDenom))) {
    warnings.push({
      code: "zero-denominator",
      fieldId: denominatorField!.id,
      message: `Denominator "${denominatorField!.id}" summed to zero in the baseline or current period; rate decomposition is undefined.`,
    });
    const knownBase = !isZeroDecimal(overallBaseDenom)
      ? rationalToNumber(
          divRat(decimalToRational(overallBaseNum), decimalToRational(overallBaseDenom)),
        )
      : null;
    const knownCurr = !isZeroDecimal(overallCurrDenom)
      ? rationalToNumber(
          divRat(decimalToRational(overallCurrNum), decimalToRational(overallCurrDenom)),
        )
      : null;
    return emptyResult({
      baselineTotal: knownBase !== null && Number.isFinite(knownBase) ? knownBase : null,
      currentTotal: knownCurr !== null && Number.isFinite(knownCurr) ? knownCurr : null,
      nullRowsSkipped,
      baselineRowCount,
      currentRowCount,
      headline: "Rate undefined (zero denominator)",
      detail: `${denominatorField!.label} summed to zero in one of the compared periods.`,
    });
  }

  let baseNumRat = ZERO_RAT;
  let currNumRat = ZERO_RAT;
  let baseDenomRat = ZERO_RAT;
  let currDenomRat = ZERO_RAT;
  let r0Rat = ZERO_RAT;
  let r1Rat = ZERO_RAT;
  let netDeltaRat = ZERO_RAT;
  let baselineTotal: number;
  let currentTotal: number;
  let netDelta: number;
  let netDeltaExact: ExactDecimal | null = null;
  let netDeltaSign: -1 | 0 | 1 = 0;

  if (mode === "ratio") {
    baseNumRat = decimalToRational(overallBaseNum);
    currNumRat = decimalToRational(overallCurrNum);
    baseDenomRat = decimalToRational(overallBaseDenom);
    currDenomRat = decimalToRational(overallCurrDenom);
    r0Rat = divRat(baseNumRat, baseDenomRat);
    r1Rat = divRat(currNumRat, currDenomRat);
    netDeltaRat = subRat(r1Rat, r0Rat);

    baselineTotal = rationalToNumber(r0Rat);
    currentTotal = rationalToNumber(r1Rat);
    if (!Number.isFinite(baselineTotal) || !Number.isFinite(currentTotal)) {
      warnings.push({
        code: "numeric-overflow",
        fieldId: measureField.id,
        message: "Overall ratio exceeded finite IEEE-754 numeric range; decomposition skipped.",
      });
      return emptyResult({
        nullRowsSkipped,
        baselineRowCount,
        currentRowCount,
        headline: "Rate out of finite range",
        detail: "The overall ratio overflowed IEEE-754 finite bounds.",
      });
    }

    const rawDelta = rationalToNumber(netDeltaRat);
    if (!Number.isFinite(rawDelta)) {
      warnings.push({
        code: "numeric-overflow",
        fieldId: measureField.id,
        message:
          "Overall ratio delta exceeded finite IEEE-754 numeric range; decomposition skipped.",
      });
      return emptyResult({
        baselineTotal,
        currentTotal,
        nullRowsSkipped,
        baselineRowCount,
        currentRowCount,
        headline: "Rate delta out of finite range",
        detail: "The overall ratio delta overflowed IEEE-754 finite bounds.",
      });
    }
    if (isZeroRat(netDeltaRat)) {
      netDelta = 0;
      netDeltaSign = 0;
    } else {
      netDelta = rawDelta;
      netDeltaSign = rawDelta === 0 ? 0 : signRat(netDeltaRat);
    }
  } else {
    baselineTotal = decimalToNumber(overallBaseNum);
    currentTotal = decimalToNumber(overallCurrNum);
    netDeltaExact = subDecimal(overallCurrNum, overallBaseNum);
    netDelta = decimalToNumber(netDeltaExact);
    netDeltaSign = netDelta === 0 ? 0 : signDecimal(netDeltaExact);
    if (
      !Number.isFinite(baselineTotal) ||
      !Number.isFinite(currentTotal) ||
      !Number.isFinite(netDelta)
    ) {
      warnings.push({
        code: "numeric-overflow",
        fieldId: measureField.id,
        message: "Overall totals exceeded finite IEEE-754 numeric range; decomposition skipped.",
      });
      return emptyResult({
        nullRowsSkipped,
        baselineRowCount,
        currentRowCount,
        headline: "Totals out of finite range",
        detail: "Aggregated totals overflowed IEEE-754 finite bounds.",
      });
    }
  }

  const netDeltaPct = baselineTotal !== 0 ? safeFiniteDiv(netDelta, Math.abs(baselineTotal)) : null;

  const overallTotals: OverallTotals = {
    baseNum: overallBaseNum,
    currNum: overallCurrNum,
    baseDenom: overallBaseDenom,
    currDenom: overallCurrDenom,
    baseNumRat,
    currNumRat,
    baseDenomRat,
    currDenomRat,
    r0Rat,
    r1Rat,
    netDeltaRat,
    baselineTotal,
    currentTotal,
    netDelta,
    netDeltaExact,
    netDeltaSign,
    netDeltaPct,
  };

  // Determine whether ratio formatting should display percentages (e.g. conversion rate in [0, 1]).
  const ratioAsPercent =
    mode === "ratio" &&
    measureField.unit !== "currency" &&
    denominatorField?.unit !== "currency" &&
    baselineTotal >= 0 &&
    baselineTotal <= 1 &&
    currentTotal >= 0 &&
    currentTotal <= 1;

  // Resolve candidate breakdown dimensions.
  const candidateDimensions = resolveCandidateDimensions(
    dataset,
    fields,
    compareField,
    measureField,
    denominatorField,
    options.dimensions,
    warnings,
  );

  // Decompose across every candidate dimension, preserving missing dimensions in an explicit
  // Unattributed bucket so every breakdown reconciles against overallTotals.
  const ranked: RankedDimension[] = [];
  for (const dimField of candidateDimensions) {
    const analyzed = analyzeDimension(
      dimField,
      validRows,
      nullRowsSkipped,
      mode,
      overallTotals,
      measureField,
      denominatorField,
      ratioAsPercent,
      maxDrivers,
      formatOpts,
      warnings,
      cautions,
    );
    if (analyzed) ranked.push(analyzed);
  }

  // Rank dimensions: multi-segment breakdowns first, then explanatoryPower + surprise, then surprise, then parsimony, then id.
  ranked.sort((a, b) => {
    const aMulti = a.breakdown.totalSegmentCount >= 2 ? 1 : 0;
    const bMulti = b.breakdown.totalSegmentCount >= 2 ? 1 : 0;
    if (aMulti !== bMulti) return bMulti - aMulti;
    if (Math.abs(b.breakdown.rankScore - a.breakdown.rankScore) > REL_EPS) {
      return b.breakdown.rankScore - a.breakdown.rankScore;
    }
    if (Math.abs(b.breakdown.surprise - a.breakdown.surprise) > REL_EPS) {
      return b.breakdown.surprise - a.breakdown.surprise;
    }
    if (Math.abs(b.top1SameSignShare - a.top1SameSignShare) > REL_EPS) {
      return b.top1SameSignShare - a.top1SameSignShare;
    }
    return a.breakdown.dimensionId < b.breakdown.dimensionId
      ? -1
      : a.breakdown.dimensionId > b.breakdown.dimensionId
        ? 1
        : 0;
  });

  const dimensions = ranked.map((r) => r.breakdown);
  const primaryRanked = ranked[0] ?? null;
  const primaryDimension = primaryRanked ? primaryRanked.breakdown : null;

  // Emit dimension-specific caution when missing dimension rows were grouped into Unattributed.
  const anyDimNulls = ranked.some((r) => r.unattributedRowCount > 0);
  if (primaryRanked && primaryDimension && primaryRanked.unattributedRowCount > 0) {
    const countText = formatCount(primaryRanked.unattributedRowCount, locale);
    const noun = primaryRanked.unattributedRowCount === 1 ? "row" : "rows";
    const msg = `${countText} ${noun} with missing "${primaryDimension.dimensionLabel}" values grouped into an explicit ${UNATTRIBUTED_LABEL} bucket to preserve reconciliation.`;
    warnings.push({
      code: "null-dimension-unattributed",
      fieldId: primaryDimension.dimensionId,
      message: msg,
    });
    cautions.push(msg);
  }

  if (primaryRanked && primaryDimension && primaryRanked.hasUnrepresentableSegmentRate) {
    cautions.push(
      `One or more "${primaryDimension.dimensionLabel}" segments had a rate outside IEEE-754 finite range; segment rates were withheld as null while exact contributions were computed directly.`,
    );
  }

  const direction = classifyDirection(netDeltaSign, netDeltaPct);
  const concentrationClass = primaryRanked
    ? classifyConcentration(
        primaryRanked.allDrivers,
        netDeltaSign,
        primaryDimension?.totalSegmentCount ?? 0,
      )
    : "broad-based";

  const dominantEffect = mode === "ratio" ? primaryDimension?.dominantEffect : undefined;
  const mixEffectTotal = mode === "ratio" ? primaryDimension?.mixEffectTotal : undefined;
  const rateEffectTotal = mode === "ratio" ? primaryDimension?.rateEffectTotal : undefined;

  if (primaryRanked?.simpsonsParadox) {
    cautions.push(
      `Simpson's Paradox detected across ${primaryDimension!.dimensionLabel}: individual segment rates moved opposite to the overall rate due to mix shift.`,
    );
  }

  // Generate and strictly validate waterfall bridge for the primary breakdown dimension.
  const canGenerateWaterfall =
    primaryRanked !== null &&
    primaryDimension !== null &&
    primaryDimension.baselineTotal !== null &&
    primaryDimension.currentTotal !== null &&
    (mode === "ratio" || isAdditiveInDataset(dataset, measureField));

  let waterfall: ExplainChangeWaterfall | null = null;
  if (canGenerateWaterfall) {
    const built = buildWaterfallBridge(
      dataset,
      primaryRanked,
      mode,
      measureField,
      denominatorField,
      baselineLabel,
      currentLabel,
      maxDrivers,
    );
    waterfall = built.waterfall;
    if (built.warning) {
      warnings.push(built.warning);
      cautions.push(built.warning.message);
    }
  }

  const uiSummary = buildUiSummary({
    mode,
    direction,
    measureField,
    denominatorField,
    ratioAsPercent,
    baselineLabel,
    currentLabel,
    baselineTotal,
    currentTotal,
    netDelta,
    netDeltaPct,
    primaryDimension,
    mixEffectTotal,
    rateEffectTotal,
    dominantEffect,
    cautions,
    formatOpts,
  });

  const modelFacts: ExplainChangeModelFacts = {
    mode,
    direction,
    primaryDimensionId: resolveModelDimensionId(
      primaryDimension ? primaryDimension.dimensionId : null,
      candidateDimensions,
      options,
    ),
    concentrationClass,
    ...(dominantEffect !== undefined ? { dominantEffect } : {}),
    driverCount: primaryDimension ? primaryDimension.drivers.length : 0,
    isPartialData,
    hasNullRows: nullRowsSkipped > 0 || anyDimNulls,
  };

  return {
    schemaVersion: "1",
    datasetId: dataset.id,
    mode,
    measureId: measureField.id,
    ...(denominatorField ? { denominatorId: denominatorField.id } : {}),
    compareFieldId: compareField.id,
    baseline: options.baseline,
    current: options.current,
    baselineLabel,
    currentLabel,
    baselineTotal,
    currentTotal,
    netDelta,
    netDeltaPct,
    nullRowsSkipped,
    baselineRowCount,
    currentRowCount,
    ...(mixEffectTotal !== undefined ? { mixEffectTotal } : {}),
    ...(rateEffectTotal !== undefined ? { rateEffectTotal } : {}),
    ...(dominantEffect !== undefined ? { dominantEffect } : {}),
    dimensions,
    primaryDimension,
    waterfall,
    uiSummary,
    modelFacts,
    warnings,
  };
}

function parseFieldExactDecimal(field: Field, raw: Scalar | undefined): ParseDecimalResult {
  if (raw === null || raw === undefined) return { status: "invalid" };
  if (field.type === "decimal") {
    return typeof raw === "string" ? parseExactDecimalChecked(raw) : { status: "invalid" };
  }
  if (field.type === "number") {
    return typeof raw === "number" && Number.isFinite(raw)
      ? parseExactDecimalChecked(raw)
      : { status: "invalid" };
  }
  return { status: "invalid" };
}

/**
 * Safe-by-default model-facing dimension identifier: emits a deterministic opaque placeholder
 * (`"dim_<index>"`) unless the dimension ID is explicitly allowlisted via `approvedModelFieldIds`
 * (and `opaqueModelFieldIds` is not forced `true`).
 */
function resolveModelDimensionId(
  dimensionId: string | null,
  candidateDimensions: readonly Field[],
  options: ExplainChangeOptions,
): string | null {
  if (dimensionId === null) return null;
  const dimIndex = candidateDimensions.findIndex((f) => f.id === dimensionId);
  const opaqueId = `dim_${Math.max(dimIndex, 0)}`;
  if (options.opaqueModelFieldIds === true) {
    return opaqueId;
  }
  if (options.approvedModelFieldIds?.includes(dimensionId)) {
    return dimensionId;
  }
  return opaqueId;
}

function resolveCandidateDimensions(
  dataset: ChartDataset,
  fields: Map<string, Field>,
  compareField: Field,
  measureField: Field,
  denominatorField: Field | undefined,
  requested: readonly string[] | undefined,
  warnings: DataWarning[],
): Field[] {
  if (requested === undefined) {
    return dataset.fields.filter(
      (f) =>
        canBeDimension(f) &&
        f.id !== compareField.id &&
        f.id !== measureField.id &&
        f.id !== denominatorField?.id,
    );
  }

  const out: Field[] = [];
  const seen = new Set<string>();
  for (const id of requested) {
    if (seen.has(id)) continue;
    seen.add(id);
    const f = fields.get(id);
    if (!f) {
      warnings.push({
        code: "unknown-dimension",
        fieldId: id,
        message: `Dimension "${id}" does not exist in dataset "${dataset.id}" and was skipped.`,
      });
      continue;
    }
    if (!canBeDimension(f) || f.id === compareField.id) {
      warnings.push({
        code: "invalid-dimension",
        fieldId: id,
        message: `Field "${id}" cannot be used as a breakdown dimension and was skipped.`,
      });
      continue;
    }
    out.push(f);
  }
  return out;
}

function analyzeDimension(
  dimField: Field,
  validRows: readonly ValidRow[],
  baseNullRowsSkipped: number,
  mode: ExplainChangeMode,
  overall: OverallTotals,
  measureField: Field,
  denominatorField: Field | undefined,
  ratioAsPercent: boolean,
  maxDrivers: number,
  formatOpts: FormatOptions,
  warnings: DataWarning[],
  cautions: string[],
): RankedDimension | null {
  const buckets = new Map<string, BucketAccum>();
  let unattributedRowCount = 0;

  for (const entry of validRows) {
    const dimVal = entry.row[dimField.id];
    const isNullBucket = dimVal === null || dimVal === undefined;
    if (isNullBucket) {
      unattributedRowCount++;
    }
    const key = isNullBucket ? UNATTRIBUTED_KEY : scalarBucketKey(dimVal);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        key,
        rawValue: isNullBucket ? null : dimVal,
        isNullBucket,
        baseNum: ZERO_DECIMAL,
        currNum: ZERO_DECIMAL,
        baseDenom: ZERO_DECIMAL,
        currDenom: ZERO_DECIMAL,
      };
      buckets.set(key, bucket);
    }
    if (entry.isBase) {
      bucket.baseNum = addDecimal(bucket.baseNum, entry.mExact);
      bucket.baseDenom = addDecimal(bucket.baseDenom, entry.dExact);
    }
    if (entry.isCurr) {
      bucket.currNum = addDecimal(bucket.currNum, entry.mExact);
      bucket.currDenom = addDecimal(bucket.currDenom, entry.dExact);
    }
  }

  const list = [...buckets.values()];
  if (list.length === 0) {
    return null;
  }

  const locale = resolveLocale(formatOpts);

  if (mode === "additive") {
    const { baselineTotal, currentTotal, netDelta, netDeltaPct, netDeltaSign } = overall;

    const baseFloats: number[] = [];
    const currFloats: number[] = [];
    for (const b of list) {
      const bf = decimalToNumber(b.baseNum);
      const cf = decimalToNumber(b.currNum);
      if (!Number.isFinite(bf) || !Number.isFinite(cf)) {
        const msg = `Dimension "${dimField.id}" bucket sums exceeded finite IEEE-754 numeric range and were skipped.`;
        warnings.push({ code: "numeric-overflow", fieldId: dimField.id, message: msg });
        cautions.push(msg);
        return null;
      }
      baseFloats.push(bf);
      currFloats.push(cf);
    }

    const allBaseNonNeg = baseFloats.every((v) => v >= 0) && baselineTotal > 0;
    const allCurrNonNeg = currFloats.every((v) => v >= 0) && currentTotal > 0;

    const allDriversWithExact: DriverWithExact[] = [];
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      const bVal = baseFloats[i]!;
      const cVal = currFloats[i]!;
      const deltaExact = subDecimal(b.currNum, b.baseNum);
      const delta = decimalToNumber(deltaExact);
      if (!Number.isFinite(delta)) {
        const msg = `Dimension "${dimField.id}" bucket delta exceeded finite IEEE-754 numeric range and was skipped.`;
        warnings.push({ code: "numeric-overflow", fieldId: dimField.id, message: msg });
        cautions.push(msg);
        return null;
      }
      const deltaPct = bVal !== 0 ? safeFiniteDiv(delta, Math.abs(bVal)) : null;
      const contributionPct = netDelta !== 0 ? safeFiniteDiv(delta, netDelta) : null;
      const baselineShare = allBaseNonNeg ? safeFiniteDiv(bVal, baselineTotal) : null;
      const currentShare = allCurrNonNeg ? safeFiniteDiv(cVal, currentTotal) : null;
      const label = b.isNullBucket
        ? UNATTRIBUTED_LABEL
        : formatValue(dimField, b.rawValue, formatOpts);

      allDriversWithExact.push({
        exactDelta: deltaExact,
        exactRat: null,
        exactMixRat: null,
        exactRateRat: null,
        exactSign: signDecimal(deltaExact),
        driver: {
          key: b.key,
          rawValue: b.rawValue,
          label,
          baselineValue: bVal,
          currentValue: cVal,
          delta,
          deltaPct,
          contributionPct,
          baselineShare,
          currentShare,
          formattedBaseline: formatValue(measureField, bVal, formatOpts),
          formattedCurrent: formatValue(measureField, cVal, formatOpts),
          formattedDelta: formatSignedMeasure(measureField, delta, formatOpts),
          formattedContributionPct:
            contributionPct !== null ? formatPercentFraction(contributionPct, locale, true) : null,
        },
      });
    }

    sortDriversWithExact(allDriversWithExact, mode, netDeltaSign);
    const included = allDriversWithExact.slice(0, maxDrivers);
    const omitted = allDriversWithExact.slice(maxDrivers);
    let otherDeltaExact: ExactDecimal = ZERO_DECIMAL;
    for (const item of omitted) {
      otherDeltaExact = addDecimal(otherDeltaExact, item.exactDelta!);
    }
    const otherDelta = decimalToNumber(otherDeltaExact);
    if (!Number.isFinite(otherDelta)) {
      const msg = `Dimension "${dimField.id}" residual delta exceeded finite IEEE-754 numeric range and was skipped.`;
      warnings.push({ code: "numeric-overflow", fieldId: dimField.id, message: msg });
      cautions.push(msg);
      return null;
    }

    const drivers = included.map((d) => d.driver);
    const allDrivers = allDriversWithExact.map((d) => d.driver);
    const explanatoryPower = computeExplanatoryPower(drivers, netDelta);
    const surprise = computeJsdSurprise(baseFloats, currFloats);
    const top1SameSignShare = computeTop1SameSignShare(allDrivers, netDelta);

    return {
      breakdown: {
        dimensionId: dimField.id,
        dimensionLabel: dimField.label,
        baselineTotal,
        currentTotal,
        netDelta,
        netDeltaPct,
        explanatoryPower,
        surprise,
        rankScore: normalizeZero(explanatoryPower + surprise),
        totalSegmentCount: list.length,
        nullRowsSkipped: baseNullRowsSkipped,
        drivers,
        otherCount: omitted.length,
        otherDelta,
      },
      allDrivers: allDriversWithExact,
      top1SameSignShare,
      simpsonsParadox: false,
      unattributedRowCount,
      hasUnrepresentableSegmentRate: false,
    };
  }

  // Ratio / Rate mode (Exact BigInt Rational Mix vs. Rate / PVM decomposition).
  const R0 = overall.baselineTotal;
  const R1 = overall.currentTotal;
  const netDelta = overall.netDelta;
  const netDeltaPct = overall.netDeltaPct;
  const netDeltaSign = overall.netDeltaSign;

  let segmentsWithBothRates = 0;
  let segmentsOppositeToOverall = 0;
  let hasUnrepresentableSegmentRate = false;

  const baseNumFloats: number[] = [];
  const currNumFloats: number[] = [];
  const baseDenomFloats: number[] = [];
  const currDenomFloats: number[] = [];
  const mixRats: ExactRational[] = [];
  const allDriversWithExact: DriverWithExact[] = [];

  for (const b of list) {
    const baseNumFloat = decimalToNumber(b.baseNum);
    const currNumFloat = decimalToNumber(b.currNum);
    const baseDenomFloat = decimalToNumber(b.baseDenom);
    const currDenomFloat = decimalToNumber(b.currDenom);
    if (
      !Number.isFinite(baseNumFloat) ||
      !Number.isFinite(currNumFloat) ||
      !Number.isFinite(baseDenomFloat) ||
      !Number.isFinite(currDenomFloat)
    ) {
      const msg = `Dimension "${dimField.id}" had non-finite aggregated numerators or denominators and was skipped.`;
      warnings.push({ code: "non-finite-decomposition", fieldId: dimField.id, message: msg });
      cautions.push(msg);
      return null;
    }

    baseNumFloats.push(baseNumFloat);
    currNumFloats.push(currNumFloat);
    baseDenomFloats.push(baseDenomFloat);
    currDenomFloats.push(currDenomFloat);

    const n0Rat = decimalToRational(b.baseNum);
    const n1Rat = decimalToRational(b.currNum);
    const d0Rat = decimalToRational(b.baseDenom);
    const d1Rat = decimalToRational(b.currDenom);

    const w0Rat = divRat(d0Rat, overall.baseDenomRat);
    const w1Rat = divRat(d1Rat, overall.currDenomRat);
    const hasBaseDenom = !isZeroRat(d0Rat);
    const hasCurrDenom = !isZeroRat(d1Rat);

    const r0Rat = hasBaseDenom ? divRat(n0Rat, d0Rat) : null;
    const r1Rat = hasCurrDenom ? divRat(n1Rat, d1Rat) : null;

    let mixRat: ExactRational;
    let rateRat: ExactRational;

    if (r0Rat !== null && r1Rat !== null) {
      // Continuing segment: exact PVM algebra in BigInt rationals eliminates intermediate cancellation.
      mixRat = mulRat(subRat(w1Rat, w0Rat), subRat(r0Rat, overall.r0Rat));
      rateRat = mulRat(w1Rat, subRat(r1Rat, r0Rat));
    } else if (r0Rat !== null && r1Rat === null) {
      // Exiting segment (D1_i = 0): exact w0*R0 - N0/D0_total.
      mixRat = subRat(mulRat(w0Rat, overall.r0Rat), divRat(n0Rat, overall.baseDenomRat));
      rateRat = !isZeroRat(n1Rat) ? divRat(n1Rat, overall.currDenomRat) : ZERO_RAT;
    } else if (r0Rat === null && r1Rat !== null) {
      // Entering segment (D0_i = 0): exact N1/D1_total - w1*R0.
      mixRat = subRat(divRat(n1Rat, overall.currDenomRat), mulRat(w1Rat, overall.r0Rat));
      rateRat = !isZeroRat(n0Rat) ? negRat(divRat(n0Rat, overall.baseDenomRat)) : ZERO_RAT;
    } else {
      mixRat = ZERO_RAT;
      rateRat = subRat(divRat(n1Rat, overall.currDenomRat), divRat(n0Rat, overall.baseDenomRat));
    }

    const totalRat = addRat(mixRat, rateRat);
    mixRats.push(mixRat);

    const w0 = rationalToNumber(w0Rat);
    const w1 = rationalToNumber(w1Rat);
    const rawR0 = r0Rat !== null ? rationalToNumber(r0Rat) : null;
    const rawR1 = r1Rat !== null ? rationalToNumber(r1Rat) : null;

    let r0: number | null = rawR0;
    let r1: number | null = rawR1;
    if (rawR0 !== null && !Number.isFinite(rawR0)) {
      r0 = null;
      hasUnrepresentableSegmentRate = true;
    }
    if (rawR1 !== null && !Number.isFinite(rawR1)) {
      r1 = null;
      hasUnrepresentableSegmentRate = true;
    }

    const mixContribution = rationalToNumber(mixRat);
    const rateContribution = rationalToNumber(rateRat);
    const totalContribution = rationalToNumber(totalRat);

    if (
      !Number.isFinite(w0) ||
      !Number.isFinite(w1) ||
      !Number.isFinite(mixContribution) ||
      !Number.isFinite(rateContribution) ||
      !Number.isFinite(totalContribution)
    ) {
      const msg = `Dimension "${dimField.id}" produced a non-finite PVM contribution and was skipped.`;
      warnings.push({ code: "non-finite-decomposition", fieldId: dimField.id, message: msg });
      cautions.push(msg);
      return null;
    }

    const segScale =
      totalContribution !== 0
        ? Math.abs(totalContribution)
        : Math.max(Math.abs(mixContribution), Math.abs(rateContribution));
    const segTol = segScale * RECONCILE_REL_TOL;
    if (Math.abs(mixContribution + rateContribution - totalContribution) > segTol) {
      const msg = `Dimension "${dimField.id}" PVM decomposition omitted because IEEE-754 float64 mix/rate cancellation prevented reconciliation with segment contribution.`;
      warnings.push({ code: "ratio-precision-mismatch", fieldId: dimField.id, message: msg });
      cautions.push(msg);
      return null;
    }

    let rateDelta: number | null = null;
    if (r0 !== null && r1 !== null && r0Rat !== null && r1Rat !== null) {
      const rateDeltaRat = subRat(r1Rat, r0Rat);
      const rawRateDelta = rationalToNumber(rateDeltaRat);
      if (Number.isFinite(rawRateDelta)) {
        rateDelta = isZeroRat(rateDeltaRat) ? 0 : rawRateDelta;
      }
    }

    if (rateDelta !== null && netDelta !== 0) {
      segmentsWithBothRates++;
      if (Math.sign(rateDelta) !== 0 && Math.sign(rateDelta) === -Math.sign(netDelta)) {
        segmentsOppositeToOverall++;
      }
    }

    const deltaPct =
      r0 !== null && rateDelta !== null && r0 !== 0 ? safeFiniteDiv(rateDelta, Math.abs(r0)) : null;
    const contributionPct = netDelta !== 0 ? safeFiniteDiv(totalContribution, netDelta) : null;
    const label = b.isNullBucket
      ? UNATTRIBUTED_LABEL
      : formatValue(dimField, b.rawValue, formatOpts);

    allDriversWithExact.push({
      exactDelta: null,
      exactRat: totalRat,
      exactMixRat: mixRat,
      exactRateRat: rateRat,
      exactSign: signRat(totalRat),
      driver: {
        key: b.key,
        rawValue: b.rawValue,
        label,
        baselineValue: r0,
        currentValue: r1,
        delta: totalContribution,
        deltaPct,
        contributionPct,
        baselineShare: w0,
        currentShare: w1,
        rateDelta,
        mixContribution,
        rateContribution,
        totalContribution,
        baselineNumerator: baseNumFloat,
        currentNumerator: currNumFloat,
        baselineDenominator: baseDenomFloat,
        currentDenominator: currDenomFloat,
        formattedBaseline:
          r0 !== null
            ? formatMetric(r0, "ratio", measureField, denominatorField, ratioAsPercent, formatOpts)
            : NULL_DISPLAY,
        formattedCurrent:
          r1 !== null
            ? formatMetric(r1, "ratio", measureField, denominatorField, ratioAsPercent, formatOpts)
            : NULL_DISPLAY,
        formattedDelta: formatSignedMetric(
          totalContribution,
          "ratio",
          measureField,
          denominatorField,
          ratioAsPercent,
          formatOpts,
        ),
        formattedContributionPct:
          contributionPct !== null ? formatPercentFraction(contributionPct, locale, true) : null,
      },
    });
  }

  const mixEffectTotalRat = sumRationals(mixRats);
  const rateEffectTotalRat = subRat(overall.netDeltaRat, mixEffectTotalRat);
  const mixEffectTotal = isZeroRat(mixEffectTotalRat) ? 0 : rationalToNumber(mixEffectTotalRat);
  const rateEffectTotal = isZeroRat(rateEffectTotalRat) ? 0 : rationalToNumber(rateEffectTotalRat);

  if (!Number.isFinite(mixEffectTotal) || !Number.isFinite(rateEffectTotal)) {
    const msg = `Dimension "${dimField.id}" produced non-finite mix/rate totals and was skipped.`;
    warnings.push({ code: "non-finite-decomposition", fieldId: dimField.id, message: msg });
    cautions.push(msg);
    return null;
  }

  // Enforce BOTH exact rational identity and float64 reconciliation relative strictly to |netDelta|
  // (never scaled by baseline magnitude so genuine changes on large baselines cannot be erased).
  const reconcileScale =
    netDelta !== 0
      ? Math.abs(netDelta)
      : Math.max(Math.abs(mixEffectTotal), Math.abs(rateEffectTotal));
  const reconcileTol = reconcileScale * RECONCILE_REL_TOL;
  if (
    !equalsRat(addRat(mixEffectTotalRat, rateEffectTotalRat), overall.netDeltaRat) ||
    Math.abs(mixEffectTotal + rateEffectTotal - netDelta) > reconcileTol
  ) {
    const msg = `Dimension "${dimField.id}" PVM decomposition omitted because IEEE-754 float64 mix/rate totals could not reconcile with netDelta.`;
    warnings.push({ code: "ratio-precision-mismatch", fieldId: dimField.id, message: msg });
    cautions.push(msg);
    return null;
  }

  if (hasUnrepresentableSegmentRate) {
    warnings.push({
      code: "unrepresentable-segment-rate",
      fieldId: dimField.id,
      message: `One or more segments in "${dimField.id}" had a rate outside finite IEEE-754 bounds; segment rate reported as null while contribution was computed directly.`,
    });
  }

  const dominantEffect = classifyDominantEffect(mixEffectTotal, rateEffectTotal);

  sortDriversWithExact(allDriversWithExact, mode, netDeltaSign);
  const included = allDriversWithExact.slice(0, maxDrivers);
  const omitted = allDriversWithExact.slice(maxDrivers);
  const drivers = included.map((d) => d.driver);
  const allDrivers = allDriversWithExact.map((d) => d.driver);

  const otherDeltaRat = sumRationals(omitted.map((d) => d.exactRat!));
  const otherMixRat = sumRationals(omitted.map((d) => d.exactMixRat!));
  const otherRateRat = sumRationals(omitted.map((d) => d.exactRateRat!));
  const rawOtherDelta = rationalToNumber(otherDeltaRat);
  const rawOtherMix = rationalToNumber(otherMixRat);
  const rawOtherRate = rationalToNumber(otherRateRat);
  if (
    !Number.isFinite(rawOtherDelta) ||
    !Number.isFinite(rawOtherMix) ||
    !Number.isFinite(rawOtherRate)
  ) {
    const msg = `Dimension "${dimField.id}" residual PVM totals exceeded finite bounds and were skipped.`;
    warnings.push({ code: "non-finite-decomposition", fieldId: dimField.id, message: msg });
    cautions.push(msg);
    return null;
  }

  const otherDelta = isZeroRat(otherDeltaRat) ? 0 : rawOtherDelta;
  const otherMixContribution = isZeroRat(otherMixRat) ? 0 : rawOtherMix;
  const otherRateContribution = isZeroRat(otherRateRat) ? 0 : rawOtherRate;

  const explanatoryPower = computeExplanatoryPower(drivers, netDelta);
  const numSurprise = computeJsdSurprise(baseNumFloats, currNumFloats);
  const denomSurprise = computeJsdSurprise(baseDenomFloats, currDenomFloats);
  const surprise = normalizeZero(Math.max(numSurprise, denomSurprise));
  const top1SameSignShare = computeTop1SameSignShare(allDrivers, netDelta);
  const simpsonsParadox =
    segmentsWithBothRates >= 2 && segmentsOppositeToOverall === segmentsWithBothRates;

  return {
    breakdown: {
      dimensionId: dimField.id,
      dimensionLabel: dimField.label,
      baselineTotal: R0,
      currentTotal: R1,
      netDelta,
      netDeltaPct,
      explanatoryPower,
      surprise,
      rankScore: normalizeZero(explanatoryPower + surprise),
      totalSegmentCount: list.length,
      nullRowsSkipped: baseNullRowsSkipped,
      drivers,
      otherCount: omitted.length,
      otherDelta,
      mixEffectTotal,
      rateEffectTotal,
      dominantEffect,
      otherMixContribution,
      otherRateContribution,
    },
    allDrivers: allDriversWithExact,
    top1SameSignShare,
    simpsonsParadox,
    unattributedRowCount,
    hasUnrepresentableSegmentRate,
  };
}

/**
 * Sort drivers strictly by exact descending `|delta|` (using exact BigInt decimals/rationals),
 * breaking exact magnitude ties by same sign as `netDelta`, then deterministic segment key.
 */
function sortDriversWithExact(
  drivers: DriverWithExact[],
  mode: ExplainChangeMode,
  netSign: -1 | 0 | 1,
): void {
  drivers.sort((a, b) => {
    const magCmp =
      mode === "additive"
        ? compareAbsDecimal(b.exactDelta!, a.exactDelta!)
        : compareAbsRat(b.exactRat!, a.exactRat!);
    if (magCmp !== 0) return magCmp;
    if (netSign !== 0) {
      const aSame = a.exactSign === netSign ? 1 : 0;
      const bSame = b.exactSign === netSign ? 1 : 0;
      if (aSame !== bSame) return bSame - aSame;
    }
    return a.driver.key < b.driver.key ? -1 : a.driver.key > b.driver.key ? 1 : 0;
  });
}

/**
 * Adtributor Explanatory Power: cumulative share of `netDelta` explained by top drivers moving in
 * the same direction as `netDelta`, bounded cleanly to `[0, 1]`.
 */
function computeExplanatoryPower(drivers: readonly ChangeDriver[], netDelta: number): number {
  if (netDelta === 0) return 0;
  const sign = Math.sign(netDelta);
  let sum = 0;
  for (const d of drivers) {
    if (Math.sign(d.delta) === sign) {
      const ratio = safeFiniteDiv(d.delta, netDelta);
      if (ratio !== null) sum += ratio;
    }
  }
  return normalizeZero(Math.max(0, Math.min(1, sum)));
}

function computeTop1SameSignShare(allDrivers: readonly ChangeDriver[], netDelta: number): number {
  if (netDelta === 0) return 0;
  const sign = Math.sign(netDelta);
  let totalSame = 0;
  let maxSame = 0;
  for (const d of allDrivers) {
    if (Math.sign(d.delta) === sign) {
      const mag = Math.abs(d.delta);
      totalSame += mag;
      if (mag > maxSame) maxSame = mag;
    }
  }
  return totalSame > 0 ? maxSame / totalSame : 0;
}

/**
 * Symmetric base-2 Jensen-Shannon divergence bounded strictly in `[0, 1]`.
 *
 * - For nonnegative vectors, compares exact share distributions `p_i = b_i / sum(b)` vs `q_i = c_i / sum(c)`.
 * - For signed vectors (containing negatives), splits each bucket into nonnegative positive/negative
 *   mass `(max(v, 0), max(-v, 0))` normalized by L1 norm so sign flips register genuine surprise.
 * - When one period has zero total mass and the other is non-zero with `>= 2` buckets, compares the
 *   non-zero distribution against uniform `1/n` so concentrated launches outrank uniform ones.
 */
function computeJsdSurprise(baseVals: readonly number[], currVals: readonly number[]): number {
  const n = baseVals.length;
  if (n <= 1) return 0;

  let baseAbsSum = 0;
  let currAbsSum = 0;
  let hasNegative = false;
  for (let i = 0; i < n; i++) {
    const b = baseVals[i]!;
    const c = currVals[i]!;
    if (b < 0 || c < 0) hasNegative = true;
    baseAbsSum += Math.abs(b);
    currAbsSum += Math.abs(c);
  }

  if (!Number.isFinite(baseAbsSum) || !Number.isFinite(currAbsSum)) return 0;
  if (baseAbsSum === 0 && currAbsSum === 0) return 0;

  const p: number[] = [];
  const q: number[] = [];

  if (baseAbsSum === 0 || currAbsSum === 0) {
    // One period is identically zero: compare the active distribution against uniform.
    const active = baseAbsSum > 0 ? baseVals : currVals;
    const activeSum = baseAbsSum > 0 ? baseAbsSum : currAbsSum;
    const u = 1 / n;
    for (let i = 0; i < n; i++) {
      p.push(Math.abs(active[i]!) / activeSum);
      q.push(u);
    }
  } else if (!hasNegative) {
    for (let i = 0; i < n; i++) {
      p.push(baseVals[i]! / baseAbsSum);
      q.push(currVals[i]! / currAbsSum);
    }
  } else {
    for (let i = 0; i < n; i++) {
      const b = baseVals[i]!;
      const c = currVals[i]!;
      p.push(Math.max(b, 0) / baseAbsSum, Math.max(-b, 0) / baseAbsSum);
      q.push(Math.max(c, 0) / currAbsSum, Math.max(-c, 0) / currAbsSum);
    }
  }

  let jsd = 0;
  for (let i = 0; i < p.length; i++) {
    const pi = p[i]!;
    const qi = q[i]!;
    const mi = 0.5 * (pi + qi);
    if (mi <= 0) continue;
    if (pi > 0) jsd += 0.5 * pi * Math.log2(pi / mi);
    if (qi > 0) jsd += 0.5 * qi * Math.log2(qi / mi);
  }

  return normalizeZero(Math.max(0, Math.min(1, jsd)));
}

/**
 * Classify change direction using exact signed `netDeltaSign`, falling back to the 0.5% flat band
 * ONLY when `netDeltaPct` is finite (never returning `"flat"` when relative change overflows).
 */
function classifyDirection(
  netDeltaSign: -1 | 0 | 1,
  netDeltaPct: number | null,
): ExplainChangeDirection {
  if (netDeltaSign === 0) return "flat";
  if (netDeltaPct !== null && Math.abs(netDeltaPct) <= FLAT_THRESHOLD) {
    return "flat";
  }
  return netDeltaSign > 0 ? "up" : "down";
}

function classifyDominantEffect(mixTotal: number, rateTotal: number): DominantEffect {
  const absMix = Math.abs(mixTotal);
  const absRate = Math.abs(rateTotal);
  const totalMag = absMix + absRate;
  if (totalMag === 0) return "balanced";
  const mixShare = absMix / totalMag;
  if (mixShare >= 0.6) return "mix";
  if (mixShare <= 0.4) return "rate";
  return "balanced";
}

function classifyConcentration(
  allDrivers: readonly DriverWithExact[],
  targetSign: -1 | 0 | 1,
  totalSegments: number,
): ConcentrationClass {
  if (totalSegments <= 1 || allDrivers.length === 0) return "broad-based";

  const magnitudes: number[] = [];
  for (const item of allDrivers) {
    if (item.exactSign === 0) continue;
    const mag = Math.abs(item.driver.delta);
    if (mag === 0) continue;
    if (targetSign === 0 || item.exactSign === targetSign) {
      magnitudes.push(mag);
    }
  }

  if (magnitudes.length === 0) return "broad-based";
  magnitudes.sort((a, b) => b - a);
  const totalMag = magnitudes.reduce((acc, v) => acc + v, 0);
  if (totalMag === 0 || !Number.isFinite(totalMag)) return "broad-based";

  const shares = magnitudes.map((v) => v / totalMag);
  const top1 = shares[0]!;
  if (shares.length === 1 || top1 >= 0.65) return "single-driver";

  let cum = 0;
  let k70 = shares.length;
  for (let i = 0; i < shares.length; i++) {
    cum += shares[i]!;
    if (cum >= 0.7 - REL_EPS) {
      k70 = i + 1;
      break;
    }
  }

  if (k70 <= 3 && k70 < totalSegments && (k70 / totalSegments <= 0.5 || cum >= 0.8)) {
    return "few-drivers";
  }

  return "broad-based";
}

function buildWaterfallBridge(
  sourceDataset: ChartDataset,
  primary: RankedDimension,
  mode: ExplainChangeMode,
  measureField: Field,
  denominatorField: Field | undefined,
  baselineLabel: string,
  currentLabel: string,
  maxDrivers: number,
): { waterfall: ExplainChangeWaterfall | null; warning?: DataWarning } {
  const dim = primary.breakdown;
  if (dim.baselineTotal === null || dim.currentTotal === null) return { waterfall: null };
  if (!Number.isFinite(dim.baselineTotal) || !Number.isFinite(dim.currentTotal)) {
    return { waterfall: null };
  }

  // Reserve 3 slots for Baseline (start), optional Other (delta), and Current (total).
  const maxStepDrivers = Math.min(maxDrivers, LIMITS.waterfallSteps - 3);
  const included = primary.allDrivers.slice(0, Math.max(0, maxStepDrivers));
  const omitted = primary.allDrivers.slice(included.length);
  const omittedCount = omitted.length;

  const usedLabels = new Set<string>();
  const uniqueLabel = (preferred: string, fallbackPrefix: string): string => {
    const trimmed = preferred.trim() || fallbackPrefix;
    if (!usedLabels.has(trimmed)) {
      usedLabels.add(trimmed);
      return trimmed;
    }
    let idx = 2;
    while (usedLabels.has(`${trimmed} (${idx})`)) idx++;
    const disambiguated = `${trimmed} (${idx})`;
    usedLabels.add(disambiguated);
    return disambiguated;
  };

  const baseStepLabel = uniqueLabel(
    baselineLabel === currentLabel ? `Baseline (${baselineLabel})` : baselineLabel,
    "Baseline",
  );
  const rows: ChartRow[] = [{ step: baseStepLabel, role: "start", value: dim.baselineTotal }];

  for (const item of included) {
    const drv = item.driver;
    const label = uniqueLabel(drv.label, drv.key);
    rows.push({ step: label, role: "delta", value: drv.delta });
  }

  if (omittedCount > 0) {
    let otherValue: number;
    if (mode === "additive") {
      let otherExact: ExactDecimal = ZERO_DECIMAL;
      for (const item of omitted) {
        otherExact = addDecimal(otherExact, item.exactDelta!);
      }
      otherValue = decimalToNumber(otherExact);
    } else {
      otherValue = rationalToNumber(sumRationals(omitted.map((item) => item.exactRat!)));
    }
    const otherLabel = uniqueLabel(`Other (${omittedCount})`, "Other");
    rows.push({ step: otherLabel, role: "delta", value: otherValue });
  }

  const endStepLabel = uniqueLabel(
    baselineLabel === currentLabel ? `Current (${currentLabel})` : currentLabel,
    "Current",
  );
  rows.push({ step: endStepLabel, role: "total", value: dim.currentTotal });

  // Verify every numeric value is a finite safe JS number for ChartDataset validation.
  for (const r of rows) {
    const v = r.value;
    if (typeof v !== "number" || !Number.isFinite(v)) {
      return {
        waterfall: null,
        warning: {
          code: "waterfall-precision-mismatch",
          fieldId: measureField.id,
          message:
            "Waterfall bridge omitted because one or more bridge steps were not finite numbers.",
        },
      };
    }
    if (Number.isInteger(v) && !Number.isSafeInteger(v)) {
      return {
        waterfall: null,
        warning: {
          code: "waterfall-precision-mismatch",
          fieldId: measureField.id,
          message:
            "Waterfall bridge omitted because one or more integer step values exceeded JavaScript's exact safe integer range.",
        },
      };
    }
  }

  const metricLabel =
    mode === "ratio" && denominatorField
      ? `${measureField.label} / ${denominatorField.label}`
      : measureField.label;

  // Waterfall requires an additive value field (percent fields are disallowed by validateChart).
  const valueField: Field = {
    id: "value",
    label: metricLabel.slice(0, LIMITS.textMaxLength),
    type: "number",
    role: "measure",
    nullable: false,
    aggregation: "sum",
    ...(mode === "additive" && measureField.unit && measureField.unit !== "percent"
      ? {
          unit: measureField.unit,
          ...(measureField.unit === "currency" && measureField.currency
            ? { currency: measureField.currency }
            : {}),
        }
      : mode === "ratio" &&
          measureField.unit === "currency" &&
          measureField.currency &&
          denominatorField?.unit !== "currency"
        ? { unit: "currency" as const, currency: measureField.currency }
        : { unit: "number" as const }),
  };

  const wfDatasetId = safeId(`${sourceDataset.id}-explain-${dim.dimensionId}`);
  const wfDataset: ChartDataset = {
    schemaVersion: "1",
    id: wfDatasetId,
    fields: [
      {
        id: "step",
        label: dim.dimensionLabel.slice(0, LIMITS.textMaxLength),
        type: "string",
        role: "dimension",
        nullable: false,
      },
      {
        id: "role",
        label: "Role",
        type: "string",
        role: "dimension",
        nullable: false,
      },
      valueField,
    ],
    rows,
    grain: "aggregated",
    completeness:
      sourceDataset.completeness.status === "complete"
        ? { status: "complete", returnedRows: rows.length, totalRows: rows.length }
        : {
            status: sourceDataset.completeness.status,
            returnedRows: rows.length,
            ...(sourceDataset.completeness.reason
              ? { reason: sourceDataset.completeness.reason }
              : {}),
          },
    source: { ...sourceDataset.source },
    warnings: [],
  };

  const wfSpec: WaterfallSpec = {
    schemaVersion: "1",
    id: safeId(`${wfDatasetId}-waterfall`),
    datasetId: wfDatasetId,
    title: toSafeTitle(`${metricLabel} change by ${dim.dimensionLabel}`),
    type: "waterfall",
    category: "step",
    value: "value",
    roleField: "role",
  };

  // Validate with both core validators before returning so invalid bridges are never emitted.
  const dsCheck = validateDataset(wfDataset);
  if (!dsCheck.ok) {
    return {
      waterfall: null,
      warning: {
        code: "waterfall-validation-failed",
        fieldId: measureField.id,
        message: "Waterfall bridge omitted because generated bridge dataset failed validation.",
      },
    };
  }

  const chartCheck = validateChart(dsCheck.value, wfSpec);
  if (!chartCheck.ok) {
    const isTotalMismatch = chartCheck.issues.some((i) => i.code === "waterfall-total-mismatch");
    return {
      waterfall: null,
      warning: {
        code: isTotalMismatch ? "waterfall-precision-mismatch" : "waterfall-validation-failed",
        fieldId: measureField.id,
        message: isTotalMismatch
          ? "Waterfall bridge omitted because IEEE-754 floating-point running sum could not reconcile within waterfall validator tolerance."
          : "Waterfall bridge omitted because generated bridge spec failed chart validation.",
      },
    };
  }

  return { waterfall: { dataset: dsCheck.value, spec: chartCheck.value as WaterfallSpec } };
}

function buildUiSummary(args: {
  mode: ExplainChangeMode;
  direction: ExplainChangeDirection;
  measureField: Field;
  denominatorField: Field | undefined;
  ratioAsPercent: boolean;
  baselineLabel: string;
  currentLabel: string;
  baselineTotal: number;
  currentTotal: number;
  netDelta: number;
  netDeltaPct: number | null;
  primaryDimension: DimensionBreakdown | null;
  mixEffectTotal: number | undefined;
  rateEffectTotal: number | undefined;
  dominantEffect: DominantEffect | undefined;
  cautions: string[];
  formatOpts: FormatOptions;
}): ExplainChangeUiSummary {
  const {
    mode,
    direction,
    measureField,
    denominatorField,
    ratioAsPercent,
    baselineLabel,
    currentLabel,
    baselineTotal,
    currentTotal,
    netDelta,
    netDeltaPct,
    primaryDimension,
    mixEffectTotal,
    rateEffectTotal,
    dominantEffect,
    cautions,
    formatOpts,
  } = args;
  const locale = resolveLocale(formatOpts);

  const metricName =
    mode === "ratio" && denominatorField
      ? `${measureField.label} / ${denominatorField.label}`
      : measureField.label;

  const formattedBaselineTotal = formatMetric(
    baselineTotal,
    mode,
    measureField,
    denominatorField,
    ratioAsPercent,
    formatOpts,
  );
  const formattedCurrentTotal = formatMetric(
    currentTotal,
    mode,
    measureField,
    denominatorField,
    ratioAsPercent,
    formatOpts,
  );
  const formattedNetDelta = formatSignedMetric(
    netDelta,
    mode,
    measureField,
    denominatorField,
    ratioAsPercent,
    formatOpts,
  );
  const formattedNetDeltaPct =
    netDeltaPct !== null ? formatPercentFraction(netDeltaPct, locale, true) : null;

  const verb = direction === "up" ? "rose" : direction === "down" ? "fell" : "held steady";
  const pctPart = formattedNetDeltaPct ? ` (${formattedNetDeltaPct})` : "";
  const headline = `${metricName} ${verb} ${formattedNetDelta}${pctPart} from ${baselineLabel} to ${currentLabel}`;

  const detailParts: string[] = [
    `${metricName} moved from ${formattedBaselineTotal} in ${baselineLabel} to ${formattedCurrentTotal} in ${currentLabel} (${formattedNetDelta}${pctPart}).`,
  ];

  let formattedMixEffect: string | undefined;
  let formattedRateEffect: string | undefined;
  if (mode === "ratio" && mixEffectTotal !== undefined && rateEffectTotal !== undefined) {
    formattedMixEffect = formatSignedMetric(
      mixEffectTotal,
      "ratio",
      measureField,
      denominatorField,
      ratioAsPercent,
      formatOpts,
    );
    formattedRateEffect = formatSignedMetric(
      rateEffectTotal,
      "ratio",
      measureField,
      denominatorField,
      ratioAsPercent,
      formatOpts,
    );
    detailParts.push(
      `Mix effect: ${formattedMixEffect}; rate effect: ${formattedRateEffect} (${dominantEffect ?? "balanced"}-driven).`,
    );
  }

  const topDriverSummaries: string[] = [];
  if (primaryDimension && primaryDimension.drivers.length > 0) {
    const lead = primaryDimension.drivers[0]!;
    const shareSuffix = lead.formattedContributionPct
      ? ` (${lead.formattedContributionPct} of net change)`
      : "";
    detailParts.push(
      `Primary breakdown is ${primaryDimension.dimensionLabel}, led by ${lead.label} at ${lead.formattedDelta}${shareSuffix}.`,
    );

    for (const d of primaryDimension.drivers) {
      const contribPart = d.formattedContributionPct ? ` (${d.formattedContributionPct})` : "";
      if (mode === "ratio" && d.mixContribution !== undefined && d.rateContribution !== undefined) {
        const mixStr = formatSignedMetric(
          d.mixContribution,
          "ratio",
          measureField,
          denominatorField,
          ratioAsPercent,
          formatOpts,
        );
        const rateStr = formatSignedMetric(
          d.rateContribution,
          "ratio",
          measureField,
          denominatorField,
          ratioAsPercent,
          formatOpts,
        );
        topDriverSummaries.push(
          `${d.label}: ${d.formattedDelta}${contribPart} [mix ${mixStr}, rate ${rateStr}]`,
        );
      } else {
        topDriverSummaries.push(
          `${d.label}: ${d.formattedBaseline} -> ${d.formattedCurrent} (${d.formattedDelta}${contribPart})`,
        );
      }
    }
  }

  return {
    headline,
    detail: detailParts.join(" "),
    formattedBaselineTotal,
    formattedCurrentTotal,
    formattedNetDelta,
    formattedNetDeltaPct,
    ...(formattedMixEffect !== undefined ? { formattedMixEffect } : {}),
    ...(formattedRateEffect !== undefined ? { formattedRateEffect } : {}),
    topDriverSummaries,
    cautions,
  };
}

function formatMetric(
  value: number,
  mode: ExplainChangeMode,
  measureField: Field,
  denominatorField: Field | undefined,
  ratioAsPercent: boolean,
  options: FormatOptions,
): string {
  const normalized = normalizeZero(value);
  if (mode === "additive") {
    return formatValue(measureField, normalized, options);
  }
  const locale = resolveLocale(options);
  if (
    measureField.unit === "currency" &&
    measureField.currency &&
    denominatorField?.unit !== "currency"
  ) {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: measureField.currency,
      maximumFractionDigits: 2,
    }).format(normalized);
  }
  if (ratioAsPercent) {
    return formatPercentFraction(normalized, locale, false);
  }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(normalized);
}

function formatSignedMetric(
  delta: number,
  mode: ExplainChangeMode,
  measureField: Field,
  denominatorField: Field | undefined,
  ratioAsPercent: boolean,
  options: FormatOptions,
): string {
  const normalized = normalizeZero(delta);
  if (mode === "additive") {
    return formatSignedMeasure(measureField, normalized, options);
  }
  const locale = resolveLocale(options);
  if (
    measureField.unit === "currency" &&
    measureField.currency &&
    denominatorField?.unit !== "currency"
  ) {
    const formatted = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: measureField.currency,
      maximumFractionDigits: 2,
    }).format(normalized);
    return normalized > 0 ? `+${formatted}` : formatted;
  }
  if (ratioAsPercent) {
    const pp = normalized * 100;
    const cleaned = Math.abs(pp) < 0.05 ? 0 : pp;
    const numStr = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
      signDisplay: "exceptZero",
    }).format(cleaned);
    return `${numStr} pp`;
  }
  const numStr = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 4,
    signDisplay: "exceptZero",
  }).format(normalized);
  return numStr;
}

function safeFiniteDiv(num: number, denom: number): number | null {
  if (denom === 0) return null;
  const q = num / denom;
  if (!Number.isFinite(q)) return null;
  return normalizeZero(q);
}

function scalarBucketKey(value: Scalar): string {
  return `${typeof value}:${String(value)}`;
}

function normalizeZero(v: number): number {
  return Object.is(v, -0) ? 0 : v;
}

function safeId(raw: string): string {
  const cleaned = raw.replace(/\s+/g, "_").slice(0, LIMITS.idMaxLength);
  if (!cleaned || UNSAFE_KEYS.has(cleaned)) return "explain_change";
  return cleaned;
}
