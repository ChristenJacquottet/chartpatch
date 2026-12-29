import {
  canBeDimension,
  canBeMeasure,
  fieldMap,
  isAdditiveInDataset,
  toPlotNumber,
} from "../fields.js";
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
import {
  cleanFloat,
  countScalarDecimals,
  formatCount,
  formatPercentFraction,
  formatSignedMeasure,
  resolveLocale,
} from "./format.js";

const DEFAULT_MAX_DRIVERS = 5;
const FLAT_THRESHOLD = 0.005;
const EPS = 1e-12;

interface ValidRow {
  row: ChartRow;
  isBase: boolean;
  isCurr: boolean;
  mNum: number;
  dNum: number;
  mDecimals: number;
}

interface BucketAccum {
  key: string;
  rawValue: Scalar;
  baseNum: number;
  currNum: number;
  baseDenom: number;
  currDenom: number;
  maxDecimals: number;
}

interface RankedDimension {
  breakdown: DimensionBreakdown;
  allDrivers: ChangeDriver[];
  top1SameSignShare: number;
  simpsonsParadox: boolean;
}

/**
 * Deterministic multi-dimensional change-driver engine (`explainChange`).
 *
 * Supports two analytical modes:
 * - **Additive mode** (default): Contribution-to-Change, Adtributor Explanatory Power,
 *   symmetric base-2 Jensen-Shannon Surprise ranking, and a validated Waterfall bridge.
 * - **Ratio / Rate mode** (`denominator` provided): Exact Mix vs. Rate (Price-Volume-Mix)
 *   decomposition preventing Simpson's Paradox, where `sum(mix) + sum(rate) === R1 - R0`.
 *
 * Returns both browser-only formatted summaries (`uiSummary`, `dimensions`, `waterfall`)
 * and strictly zero-row-safe structural facts (`modelFacts`).
 */
export function explainChange(
  dataset: ChartDataset,
  options: ExplainChangeOptions,
): ExplainChangeResult {
  const mode: ExplainChangeMode = options.denominator !== undefined ? "ratio" : "additive";
  const maxDrivers = Math.max(0, Math.floor(options.maxDrivers ?? DEFAULT_MAX_DRIVERS));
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

  // Scan rows into baseline and current buckets, explicitly counting null/non-finite rows skipped.
  const validRows: ValidRow[] = [];
  let nullRowsSkipped = 0;
  let baselineRowCount = 0;
  let currentRowCount = 0;
  let overallBaseNum = 0;
  let overallCurrNum = 0;
  let overallBaseDenom = 0;
  let overallCurrDenom = 0;
  let overallMaxDecimals = 0;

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

    const rawM = row[measureField.id];
    const mNum = toPlotNumber(measureField, rawM);
    if (mNum === null || !Number.isFinite(mNum)) {
      nullRowsSkipped++;
      continue;
    }

    let dNum = 0;
    if (denominatorField) {
      const rawD = row[denominatorField.id];
      const parsedD = toPlotNumber(denominatorField, rawD);
      if (parsedD === null || !Number.isFinite(parsedD)) {
        nullRowsSkipped++;
        continue;
      }
      dNum = parsedD;
    }

    const mDecimals = countScalarDecimals(rawM ?? null);
    overallMaxDecimals = Math.max(overallMaxDecimals, mDecimals);
    validRows.push({ row, isBase, isCurr, mNum, dNum, mDecimals });

    if (isBase) {
      baselineRowCount++;
      overallBaseNum += mNum;
      overallBaseDenom += dNum;
    }
    if (isCurr) {
      currentRowCount++;
      overallCurrNum += mNum;
      overallCurrDenom += dNum;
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
    const knownBase =
      baselineRowCount > 0
        ? mode === "ratio"
          ? overallBaseDenom !== 0
            ? normalizeZero(overallBaseNum / overallBaseDenom)
            : null
          : cleanFloat(overallBaseNum, overallMaxDecimals)
        : null;
    const knownCurr =
      currentRowCount > 0
        ? mode === "ratio"
          ? overallCurrDenom !== 0
            ? normalizeZero(overallCurrNum / overallCurrDenom)
            : null
          : cleanFloat(overallCurrNum, overallMaxDecimals)
        : null;
    return emptyResult({
      baselineTotal: knownBase,
      currentTotal: knownCurr,
      nullRowsSkipped,
      baselineRowCount,
      currentRowCount,
      headline: `Missing ${baselineRowCount === 0 ? "baseline" : "current"} period`,
      detail: `No valid rows matched "${missingLabel}" for ${compareField.label}.`,
    });
  }

  if (mode === "ratio" && (overallBaseDenom === 0 || overallCurrDenom === 0)) {
    warnings.push({
      code: "zero-denominator",
      fieldId: denominatorField!.id,
      message: `Denominator "${denominatorField!.id}" summed to zero in the baseline or current period; rate decomposition is undefined.`,
    });
    return emptyResult({
      baselineTotal:
        overallBaseDenom !== 0 ? normalizeZero(overallBaseNum / overallBaseDenom) : null,
      currentTotal:
        overallCurrDenom !== 0 ? normalizeZero(overallCurrNum / overallCurrDenom) : null,
      nullRowsSkipped,
      baselineRowCount,
      currentRowCount,
      headline: "Rate undefined (zero denominator)",
      detail: `${denominatorField!.label} summed to zero in one of the compared periods.`,
    });
  }

  const baselineTotal =
    mode === "ratio"
      ? normalizeZero(overallBaseNum / overallBaseDenom)
      : cleanFloat(overallBaseNum, overallMaxDecimals);
  const currentTotal =
    mode === "ratio"
      ? normalizeZero(overallCurrNum / overallCurrDenom)
      : cleanFloat(overallCurrNum, overallMaxDecimals);
  const netDelta =
    mode === "ratio"
      ? normalizeZero(currentTotal - baselineTotal)
      : cleanFloat(currentTotal - baselineTotal, overallMaxDecimals);
  const netDeltaPct =
    baselineTotal !== 0 ? normalizeZero(netDelta / Math.abs(baselineTotal)) : null;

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

  // Decompose across every candidate dimension.
  const ranked: RankedDimension[] = [];
  for (const dimField of candidateDimensions) {
    const analyzed = analyzeDimension(
      dimField,
      validRows,
      nullRowsSkipped,
      mode,
      measureField,
      denominatorField,
      ratioAsPercent,
      maxDrivers,
      formatOpts,
    );
    if (analyzed) ranked.push(analyzed);
  }

  // Rank dimensions: multi-segment breakdowns first, then explanatoryPower + surprise, then surprise, then parsimony, then id.
  ranked.sort((a, b) => {
    const aMulti = a.breakdown.totalSegmentCount >= 2 ? 1 : 0;
    const bMulti = b.breakdown.totalSegmentCount >= 2 ? 1 : 0;
    if (aMulti !== bMulti) return bMulti - aMulti;
    if (Math.abs(b.breakdown.rankScore - a.breakdown.rankScore) > EPS) {
      return b.breakdown.rankScore - a.breakdown.rankScore;
    }
    if (Math.abs(b.breakdown.surprise - a.breakdown.surprise) > EPS) {
      return b.breakdown.surprise - a.breakdown.surprise;
    }
    if (Math.abs(b.top1SameSignShare - a.top1SameSignShare) > EPS) {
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

  // Emit dimension-specific null caution if primaryDimension skipped additional dimension-null rows.
  const anyDimNulls = dimensions.some((d) => d.nullRowsSkipped > nullRowsSkipped);
  if (primaryDimension && primaryDimension.nullRowsSkipped > nullRowsSkipped) {
    const extraNulls = primaryDimension.nullRowsSkipped - nullRowsSkipped;
    const countText = formatCount(extraNulls, locale);
    const noun = extraNulls === 1 ? "row" : "rows";
    const msg = `${countText} ${noun} with missing "${primaryDimension.dimensionLabel}" values excluded from the ${primaryDimension.dimensionLabel} breakdown.`;
    warnings.push({
      code: "null-dimension-rows-skipped",
      fieldId: primaryDimension.dimensionId,
      message: msg,
    });
    cautions.push(msg);
  }

  const direction = classifyDirection(baselineTotal, netDelta, netDeltaPct);
  const concentrationClass = primaryRanked
    ? classifyConcentration(
        primaryRanked.allDrivers,
        primaryDimension?.netDelta ?? null,
        primaryDimension?.totalSegmentCount ?? 0,
      )
    : "broad-based";

  const dominantEffect =
    mode === "ratio" ? (primaryDimension?.dominantEffect ?? "balanced") : undefined;
  const mixEffectTotal = mode === "ratio" ? primaryDimension?.mixEffectTotal : undefined;
  const rateEffectTotal = mode === "ratio" ? primaryDimension?.rateEffectTotal : undefined;

  if (primaryRanked?.simpsonsParadox) {
    cautions.push(
      `Simpson's Paradox detected across ${primaryDimension!.dimensionLabel}: individual segment rates moved opposite to the overall rate due to mix shift.`,
    );
  }

  // Generate validated waterfall bridge for the primary breakdown dimension.
  const canGenerateWaterfall =
    primaryRanked !== null &&
    primaryDimension !== null &&
    primaryDimension.baselineTotal !== null &&
    primaryDimension.currentTotal !== null &&
    (mode === "ratio" || isAdditiveInDataset(dataset, measureField));

  const waterfall = canGenerateWaterfall
    ? buildWaterfallBridge(
        dataset,
        primaryRanked,
        mode,
        measureField,
        denominatorField,
        baselineLabel,
        currentLabel,
        maxDrivers,
      )
    : null;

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
    primaryDimensionId: primaryDimension ? primaryDimension.dimensionId : null,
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
  measureField: Field,
  denominatorField: Field | undefined,
  ratioAsPercent: boolean,
  maxDrivers: number,
  formatOpts: FormatOptions,
): RankedDimension | null {
  const buckets = new Map<string, BucketAccum>();
  let dimNullRows = 0;
  let dimBaseRows = 0;
  let dimCurrRows = 0;
  let dimBaseNum = 0;
  let dimCurrNum = 0;
  let dimBaseDenom = 0;
  let dimCurrDenom = 0;
  let dimMaxDecimals = 0;

  for (const entry of validRows) {
    const dimVal = entry.row[dimField.id];
    if (dimVal === null || dimVal === undefined) {
      dimNullRows++;
      continue;
    }
    const key = scalarBucketKey(dimVal);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        key,
        rawValue: dimVal,
        baseNum: 0,
        currNum: 0,
        baseDenom: 0,
        currDenom: 0,
        maxDecimals: 0,
      };
      buckets.set(key, bucket);
    }
    bucket.maxDecimals = Math.max(bucket.maxDecimals, entry.mDecimals);
    dimMaxDecimals = Math.max(dimMaxDecimals, entry.mDecimals);
    if (entry.isBase) {
      dimBaseRows++;
      bucket.baseNum += entry.mNum;
      bucket.baseDenom += entry.dNum;
      dimBaseNum += entry.mNum;
      dimBaseDenom += entry.dNum;
    }
    if (entry.isCurr) {
      dimCurrRows++;
      bucket.currNum += entry.mNum;
      bucket.currDenom += entry.dNum;
      dimCurrNum += entry.mNum;
      dimCurrDenom += entry.dNum;
    }
  }

  const list = [...buckets.values()];
  const totalNullSkipped = baseNullRowsSkipped + dimNullRows;
  if (list.length === 0 || dimBaseRows === 0 || dimCurrRows === 0) {
    return null;
  }

  const locale = resolveLocale(formatOpts);

  if (mode === "additive") {
    const baselineTotal = cleanFloat(dimBaseNum, dimMaxDecimals);
    const currentTotal = cleanFloat(dimCurrNum, dimMaxDecimals);
    const netDelta = cleanFloat(currentTotal - baselineTotal, dimMaxDecimals);
    const netDeltaPct =
      baselineTotal !== 0 ? normalizeZero(netDelta / Math.abs(baselineTotal)) : null;

    const allBaseNonNeg = list.every((b) => b.baseNum >= 0) && baselineTotal > 0;
    const allCurrNonNeg = list.every((b) => b.currNum >= 0) && currentTotal > 0;

    const allDrivers: ChangeDriver[] = list.map((b) => {
      const bVal = cleanFloat(b.baseNum, b.maxDecimals);
      const cVal = cleanFloat(b.currNum, b.maxDecimals);
      const delta = cleanFloat(cVal - bVal, b.maxDecimals);
      const deltaPct = bVal !== 0 ? normalizeZero(delta / Math.abs(bVal)) : null;
      const contributionPct = netDelta !== 0 ? normalizeZero(delta / netDelta) : null;
      const baselineShare = allBaseNonNeg ? normalizeZero(bVal / baselineTotal) : null;
      const currentShare = allCurrNonNeg ? normalizeZero(cVal / currentTotal) : null;

      return {
        key: b.key,
        rawValue: b.rawValue,
        label: formatValue(dimField, b.rawValue, formatOpts),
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
      };
    });

    sortDrivers(allDrivers, netDelta);
    const drivers = allDrivers.slice(0, maxDrivers);
    const omitted = allDrivers.slice(maxDrivers);
    const otherDelta = cleanFloat(
      omitted.reduce((acc, d) => acc + d.delta, 0),
      dimMaxDecimals,
    );
    const explanatoryPower = computeExplanatoryPower(drivers, netDelta);
    const surprise = computeJsdSurprise(
      list.map((b) => b.baseNum),
      list.map((b) => b.currNum),
    );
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
        nullRowsSkipped: totalNullSkipped,
        drivers,
        otherCount: omitted.length,
        otherDelta,
      },
      allDrivers,
      top1SameSignShare,
      simpsonsParadox: false,
    };
  }

  // Ratio / Rate mode (Exact Mix vs. Rate / PVM decomposition).
  if (dimBaseDenom === 0 || dimCurrDenom === 0) {
    return null;
  }

  const R0 = normalizeZero(dimBaseNum / dimBaseDenom);
  const R1 = normalizeZero(dimCurrNum / dimCurrDenom);
  const netDelta = normalizeZero(R1 - R0);
  const netDeltaPct = R0 !== 0 ? normalizeZero(netDelta / Math.abs(R0)) : null;

  let mixEffectTotal = 0;
  let rateEffectTotal = 0;
  let segmentsWithBothRates = 0;
  let segmentsOppositeToOverall = 0;

  const allDrivers: ChangeDriver[] = list.map((b) => {
    const w0 = normalizeZero(b.baseDenom / dimBaseDenom);
    const w1 = normalizeZero(b.currDenom / dimCurrDenom);
    const r0 = b.baseDenom !== 0 ? normalizeZero(b.baseNum / b.baseDenom) : null;
    const r1 = b.currDenom !== 0 ? normalizeZero(b.currNum / b.currDenom) : null;

    let mixContribution: number;
    let rateContribution: number;

    if (r0 !== null && r1 !== null) {
      mixContribution = (w1 - w0) * (r0 - R0);
      rateContribution = w1 * (r1 - r0);
    } else if (r0 !== null && r1 === null) {
      // Disappeared segment (D1 = 0): exact identity holds when mix carries exit effect.
      mixContribution = (0 - w0) * (r0 - R0);
      rateContribution = b.currNum !== 0 ? b.currNum / dimCurrDenom : 0;
    } else if (r0 === null && r1 !== null) {
      // Brand-new segment (D0 = 0): entry relative to baseline average R0 is a pure mix effect.
      mixContribution = w1 * (r1 - R0);
      rateContribution = b.baseNum !== 0 ? -b.baseNum / dimBaseDenom : 0;
    } else {
      mixContribution = 0;
      rateContribution = b.currNum / dimCurrDenom - b.baseNum / dimBaseDenom;
    }

    mixContribution = normalizeZero(mixContribution);
    rateContribution = normalizeZero(rateContribution);
    const totalContribution = normalizeZero(mixContribution + rateContribution);
    mixEffectTotal += mixContribution;
    rateEffectTotal += rateContribution;

    const rateDelta = r0 !== null && r1 !== null ? normalizeZero(r1 - r0) : null;
    if (rateDelta !== null && Math.abs(netDelta) > EPS) {
      segmentsWithBothRates++;
      if (Math.sign(rateDelta) !== 0 && Math.sign(rateDelta) === -Math.sign(netDelta)) {
        segmentsOppositeToOverall++;
      }
    }

    const deltaPct =
      r0 !== null && r1 !== null && r0 !== 0 ? normalizeZero((r1 - r0) / Math.abs(r0)) : null;
    const contributionPct = netDelta !== 0 ? normalizeZero(totalContribution / netDelta) : null;

    return {
      key: b.key,
      rawValue: b.rawValue,
      label: formatValue(dimField, b.rawValue, formatOpts),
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
      baselineNumerator: normalizeZero(b.baseNum),
      currentNumerator: normalizeZero(b.currNum),
      baselineDenominator: normalizeZero(b.baseDenom),
      currentDenominator: normalizeZero(b.currDenom),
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
    };
  });

  mixEffectTotal = normalizeZero(mixEffectTotal);
  rateEffectTotal = normalizeZero(rateEffectTotal);
  const dominantEffect = classifyDominantEffect(mixEffectTotal, rateEffectTotal);

  sortDrivers(allDrivers, netDelta);
  const drivers = allDrivers.slice(0, maxDrivers);
  const omitted = allDrivers.slice(maxDrivers);
  const otherDelta = normalizeZero(omitted.reduce((acc, d) => acc + d.delta, 0));
  const otherMixContribution = normalizeZero(
    omitted.reduce((acc, d) => acc + (d.mixContribution ?? 0), 0),
  );
  const otherRateContribution = normalizeZero(
    omitted.reduce((acc, d) => acc + (d.rateContribution ?? 0), 0),
  );

  const explanatoryPower = computeExplanatoryPower(drivers, netDelta);
  const numSurprise = computeJsdSurprise(
    list.map((b) => b.baseNum),
    list.map((b) => b.currNum),
  );
  const denomSurprise = computeJsdSurprise(
    list.map((b) => b.baseDenom),
    list.map((b) => b.currDenom),
  );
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
      nullRowsSkipped: totalNullSkipped,
      drivers,
      otherCount: omitted.length,
      otherDelta,
      mixEffectTotal,
      rateEffectTotal,
      dominantEffect,
      otherMixContribution,
      otherRateContribution,
    },
    allDrivers,
    top1SameSignShare,
    simpsonsParadox,
  };
}

function sortDrivers(drivers: ChangeDriver[], netDelta: number): void {
  const netSign = Math.sign(netDelta);
  drivers.sort((a, b) => {
    const diffAbs = Math.abs(b.delta) - Math.abs(a.delta);
    if (Math.abs(diffAbs) > EPS) return diffAbs;
    if (netSign !== 0) {
      const aSame = Math.sign(a.delta) === netSign ? 1 : 0;
      const bSame = Math.sign(b.delta) === netSign ? 1 : 0;
      if (aSame !== bSame) return bSame - aSame;
    }
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}

/**
 * Adtributor Explanatory Power: cumulative share of `netDelta` explained by top drivers moving in
 * the same direction as `netDelta`, bounded cleanly to `[0, 1]`.
 */
function computeExplanatoryPower(drivers: readonly ChangeDriver[], netDelta: number): number {
  if (Math.abs(netDelta) <= EPS) return 0;
  const sign = Math.sign(netDelta);
  let sum = 0;
  for (const d of drivers) {
    if (Math.sign(d.delta) === sign) {
      sum += d.delta / netDelta;
    }
  }
  return normalizeZero(Math.max(0, Math.min(1, sum)));
}

function computeTop1SameSignShare(allDrivers: readonly ChangeDriver[], netDelta: number): number {
  if (Math.abs(netDelta) <= EPS) return 0;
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
  return totalSame > EPS ? maxSame / totalSame : 0;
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

  if (baseAbsSum <= EPS && currAbsSum <= EPS) return 0;

  const p: number[] = [];
  const q: number[] = [];

  if (baseAbsSum <= EPS || currAbsSum <= EPS) {
    // One period is identically zero: compare the active distribution against uniform.
    const active = baseAbsSum > EPS ? baseVals : currVals;
    const activeSum = baseAbsSum > EPS ? baseAbsSum : currAbsSum;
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

function classifyDirection(
  baselineTotal: number,
  netDelta: number,
  netDeltaPct: number | null,
): ExplainChangeDirection {
  if (Math.abs(netDelta) <= EPS) return "flat";
  if (netDeltaPct !== null) {
    if (Math.abs(netDeltaPct) <= FLAT_THRESHOLD) return "flat";
    return netDelta > 0 ? "up" : "down";
  }
  if (baselineTotal === 0) {
    return netDelta > 0 ? "up" : "down";
  }
  return "flat";
}

function classifyDominantEffect(mixTotal: number, rateTotal: number): DominantEffect {
  const absMix = Math.abs(mixTotal);
  const absRate = Math.abs(rateTotal);
  const totalMag = absMix + absRate;
  if (totalMag <= EPS) return "balanced";
  const mixShare = absMix / totalMag;
  if (mixShare >= 0.6) return "mix";
  if (mixShare <= 0.4) return "rate";
  return "balanced";
}

function classifyConcentration(
  allDrivers: readonly ChangeDriver[],
  netDelta: number | null,
  totalSegments: number,
): ConcentrationClass {
  if (totalSegments <= 1 || allDrivers.length === 0) return "broad-based";

  const targetSign = netDelta !== null && Math.abs(netDelta) > EPS ? Math.sign(netDelta) : 0;
  const magnitudes: number[] = [];
  for (const d of allDrivers) {
    const mag = Math.abs(d.delta);
    if (mag <= EPS) continue;
    if (targetSign === 0 || Math.sign(d.delta) === targetSign) {
      magnitudes.push(mag);
    }
  }

  if (magnitudes.length === 0) return "broad-based";
  magnitudes.sort((a, b) => b - a);
  const totalMag = magnitudes.reduce((acc, v) => acc + v, 0);
  if (totalMag <= EPS) return "broad-based";

  const shares = magnitudes.map((v) => v / totalMag);
  const top1 = shares[0]!;
  if (shares.length === 1 || top1 >= 0.65) return "single-driver";

  let cum = 0;
  let k70 = shares.length;
  for (let i = 0; i < shares.length; i++) {
    cum += shares[i]!;
    if (cum >= 0.7 - EPS) {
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
): ExplainChangeWaterfall | null {
  const dim = primary.breakdown;
  if (dim.baselineTotal === null || dim.currentTotal === null) return null;
  if (!Number.isFinite(dim.baselineTotal) || !Number.isFinite(dim.currentTotal)) return null;

  // Reserve 3 slots for Baseline (start), optional Other (delta), and Current (total).
  const maxStepDrivers = Math.min(maxDrivers, LIMITS.waterfallSteps - 3);
  const included = primary.allDrivers.slice(0, Math.max(0, maxStepDrivers));
  const omittedCount = primary.allDrivers.length - included.length;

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

  let running = dim.baselineTotal;
  for (const drv of included) {
    const label = uniqueLabel(drv.label, drv.key);
    rows.push({ step: label, role: "delta", value: drv.delta });
    running += drv.delta;
  }

  const residual = normalizeZero(dim.currentTotal - running);
  if (omittedCount > 0 || Math.abs(residual) > 1e-9) {
    const otherLabel = uniqueLabel(omittedCount > 0 ? `Other (${omittedCount})` : "Other", "Other");
    rows.push({ step: otherLabel, role: "delta", value: residual });
    running += residual;
  }

  const endStepLabel = uniqueLabel(
    baselineLabel === currentLabel ? `Current (${currentLabel})` : currentLabel,
    "Current",
  );
  rows.push({ step: endStepLabel, role: "total", value: dim.currentTotal });

  // Verify every numeric value is a finite safe JS number for ChartDataset validation.
  for (const r of rows) {
    const v = r.value;
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    if (Number.isInteger(v) && !Number.isSafeInteger(v)) return null;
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

  return { dataset: wfDataset, spec: wfSpec };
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
