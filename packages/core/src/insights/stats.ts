import { type FormatOptions, formatValue } from "../formatting/format.js";
import type { Field, Scalar } from "../schemas/dataset.js";
import type { ModelInsightDescriptor, UiInsight } from "../schemas/insights.js";
import {
  cleanFloat,
  countScalarDecimals,
  formatPercentFraction,
  formatSignedMeasure,
  formatZScore,
  resolveLocale,
} from "./format.js";

export interface LabeledPoint {
  label: string;
  raw: Scalar;
  num: number;
}

export interface TemporalPoint extends LabeledPoint {
  timeKey: number;
}

export interface InsightBatch {
  insights: UiInsight[];
  descriptors: ModelInsightDescriptor[];
}

const FLAT_TREND_THRESHOLD = 0.005;

/** Identify highest and lowest non-null values when at least two points differ. */
export function analyzeExtremes(
  points: readonly LabeledPoint[],
  measure: Field,
  options: FormatOptions,
): InsightBatch {
  if (points.length < 2) return { insights: [], descriptors: [] };

  let leader = points[0]!;
  let trailer = points[0]!;
  for (let i = 1; i < points.length; i++) {
    const pt = points[i]!;
    if (pt.num > leader.num) leader = pt;
    if (pt.num < trailer.num) trailer = pt;
  }

  if (leader.num === trailer.num) return { insights: [], descriptors: [] };

  const leaderVal = formatValue(measure, leader.raw, options);
  const trailerVal = formatValue(measure, trailer.raw, options);

  return {
    insights: [
      {
        id: `leader-${measure.id}`,
        kind: "leader",
        severity: "info",
        label: "Leader",
        value: leaderVal,
        detail: `${leader.label} leads ${measure.label} at ${leaderVal}.`,
        fieldId: measure.id,
      },
      {
        id: `trailer-${measure.id}`,
        kind: "trailer",
        severity: "info",
        label: "Lowest",
        value: trailerVal,
        detail: `${trailer.label} is lowest in ${measure.label} at ${trailerVal}.`,
        fieldId: measure.id,
      },
    ],
    descriptors: ["has-leader", "has-trailer"],
  };
}

/**
 * Compute exact top share and concentration ONLY for complete, additive, nonnegative,
 * null-free datasets with positive total and at least two points.
 */
export function analyzeShare(
  points: readonly LabeledPoint[],
  measure: Field,
  options: FormatOptions,
  concentrationThreshold: number,
): InsightBatch {
  if (points.length < 2) return { insights: [], descriptors: [] };

  let total = 0;
  let maxDecimals = 0;
  let leader = points[0]!;
  for (const pt of points) {
    if (pt.num < 0) return { insights: [], descriptors: [] };
    total += pt.num;
    maxDecimals = Math.max(maxDecimals, countScalarDecimals(pt.raw));
    if (pt.num > leader.num) leader = pt;
  }

  const cleanedTotal = cleanFloat(total, maxDecimals);
  if (cleanedTotal <= 0) return { insights: [], descriptors: [] };

  const locale = resolveLocale(options);
  const topShare = leader.num / cleanedTotal;
  const shareText = formatPercentFraction(topShare, locale);
  const totalText = formatValue(measure, cleanedTotal, options);
  const descriptors: ModelInsightDescriptor[] = ["has-complete-share"];

  if (topShare >= concentrationThreshold) {
    descriptors.push("concentrated-top-share");
    const thresholdText = formatPercentFraction(concentrationThreshold, locale);
    return {
      insights: [
        {
          id: `concentration-${measure.id}`,
          kind: "concentration",
          severity: "caution",
          label: "Concentrated",
          value: shareText,
          detail: `${leader.label} accounts for ${shareText} of total ${measure.label} (${totalText}), at or above the ${thresholdText} threshold.`,
          fieldId: measure.id,
        },
      ],
      descriptors,
    };
  }

  return {
    insights: [
      {
        id: `share-${measure.id}`,
        kind: "share",
        severity: "info",
        label: "Top share",
        value: shareText,
        detail: `${leader.label} accounts for ${shareText} of total ${measure.label} (${totalText}).`,
        fieldId: measure.id,
      },
    ],
    descriptors,
  };
}

/**
 * Compute period-over-period delta and overall trend direction across sorted non-null temporal points.
 * Never interpolates nulls, never invents a baseline, and never divides by zero.
 */
export function analyzeTrend(
  sortedPoints: readonly TemporalPoint[],
  measure: Field,
  options: FormatOptions,
  seriesPrefix?: string,
): InsightBatch {
  if (sortedPoints.length < 2) return { insights: [], descriptors: [] };

  const first = sortedPoints[0]!;
  const last = sortedPoints[sortedPoints.length - 1]!;
  const prev = sortedPoints[sortedPoints.length - 2]!;
  const locale = resolveLocale(options);

  const overallPrecision = Math.max(countScalarDecimals(first.raw), countScalarDecimals(last.raw));
  const overallDelta = cleanFloat(last.num - first.num, overallPrecision);
  const overallDeltaText = formatSignedMeasure(measure, overallDelta, options);
  const firstText = formatValue(measure, first.raw, options);
  const lastText = formatValue(measure, last.raw, options);

  let descriptor: "trend-up" | "trend-down" | "trend-flat";
  let severity: "positive" | "negative" | "info";
  let headlineValue: string;
  let changeSummary: string;

  if (first.num !== 0) {
    const relChange = overallDelta / Math.abs(first.num);
    const pctText = formatPercentFraction(relChange, locale, true);
    if (Math.abs(relChange) <= FLAT_TREND_THRESHOLD) {
      descriptor = "trend-flat";
      severity = "info";
    } else if (relChange > 0) {
      descriptor = "trend-up";
      severity = "positive";
    } else {
      descriptor = "trend-down";
      severity = "negative";
    }
    headlineValue = pctText;
    changeSummary = `${overallDeltaText} (${pctText})`;
  } else {
    if (overallDelta > 0) {
      descriptor = "trend-up";
      severity = "positive";
    } else if (overallDelta < 0) {
      descriptor = "trend-down";
      severity = "negative";
    } else {
      descriptor = "trend-flat";
      severity = "info";
    }
    headlineValue = overallDeltaText;
    changeSummary = overallDeltaText;
  }

  const subject = seriesPrefix ? `${seriesPrefix} ${measure.label}` : measure.label;
  const verb =
    descriptor === "trend-up" ? "rose" : descriptor === "trend-down" ? "fell" : "held steady at";

  let detail =
    descriptor === "trend-flat"
      ? `${subject} ${verb} ${lastText} (${changeSummary}) from ${first.label} (${firstText}) to ${last.label}.`
      : `${subject} ${verb} ${changeSummary} from ${first.label} (${firstText}) to ${last.label} (${lastText}).`;

  if (sortedPoints.length >= 3) {
    const latestPrecision = Math.max(countScalarDecimals(prev.raw), countScalarDecimals(last.raw));
    const latestDelta = cleanFloat(last.num - prev.num, latestPrecision);
    const latestDeltaText = formatSignedMeasure(measure, latestDelta, options);
    if (prev.num !== 0) {
      const latestPct = formatPercentFraction(latestDelta / Math.abs(prev.num), locale, true);
      detail += ` Latest period (${prev.label} to ${last.label}): ${latestDeltaText} (${latestPct}).`;
    } else {
      detail += ` Latest period (${prev.label} to ${last.label}): ${latestDeltaText}.`;
    }
  }

  return {
    insights: [
      {
        id: `trend-${measure.id}`,
        kind: "trend",
        severity,
        label: "Trend",
        value: headlineValue,
        detail,
        fieldId: measure.id,
      },
    ],
    descriptors: [descriptor],
  };
}

/**
 * Detect statistical outliers using sample standard deviation (n - 1 denominator).
 * Requires at least 4 non-null numeric points and strictly positive sample std dev.
 */
export function analyzeOutliers(
  points: readonly LabeledPoint[],
  measure: Field,
  options: FormatOptions,
  zThreshold: number,
): InsightBatch {
  const n = points.length;
  if (n < 4) return { insights: [], descriptors: [] };

  let sum = 0;
  let allEqual = true;
  const firstVal = points[0]!.num;
  for (const pt of points) {
    sum += pt.num;
    if (pt.num !== firstVal) allEqual = false;
  }
  if (allEqual) return { insights: [], descriptors: [] };

  const mean = sum / n;
  let sqDiffSum = 0;
  for (const pt of points) {
    const diff = pt.num - mean;
    sqDiffSum += diff * diff;
  }
  const sampleStdDev = Math.sqrt(sqDiffSum / (n - 1));
  if (!(sampleStdDev > 0) || !Number.isFinite(sampleStdDev)) {
    return { insights: [], descriptors: [] };
  }

  const outliers: { point: LabeledPoint; z: number }[] = [];
  for (const pt of points) {
    const z = (pt.num - mean) / sampleStdDev;
    if (Math.abs(z) >= zThreshold) {
      outliers.push({ point: pt, z });
    }
  }

  if (outliers.length === 0) return { insights: [], descriptors: [] };

  let extreme = outliers[0]!;
  for (let i = 1; i < outliers.length; i++) {
    const candidate = outliers[i]!;
    if (Math.abs(candidate.z) > Math.abs(extreme.z)) extreme = candidate;
  }

  const locale = resolveLocale(options);
  const valText = formatValue(measure, extreme.point.raw, options);
  const zText = formatZScore(Math.abs(extreme.z), locale);
  const direction = extreme.z > 0 ? "above" : "below";

  const detail =
    outliers.length === 1
      ? `${extreme.point.label} (${valText}) is an outlier at ${zText}σ ${direction} the ${measure.label} mean.`
      : `${outliers.length} outliers detected in ${measure.label}; most extreme is ${extreme.point.label} at ${valText} (${zText}σ ${direction} mean).`;

  return {
    insights: [
      {
        id: `outlier-${measure.id}`,
        kind: "outlier",
        severity: "caution",
        label: outliers.length === 1 ? "Outlier" : "Outliers",
        value: valText,
        detail,
        fieldId: measure.id,
      },
    ],
    descriptors: ["has-outlier"],
  };
}

/**
 * Funnel conversion analysis: overall first-to-last conversion and largest stage-to-stage dropoff.
 * Preserves stage order and never interpolates missing stages or divides by zero.
 */
export function analyzeFunnel(
  stages: readonly LabeledPoint[],
  measure: Field,
  options: FormatOptions,
): InsightBatch {
  if (stages.length < 2) return { insights: [], descriptors: [] };

  const first = stages[0]!;
  const last = stages[stages.length - 1]!;
  const locale = resolveLocale(options);
  const descriptors: ModelInsightDescriptor[] = [];

  let biggestDrop: {
    from: LabeledPoint;
    to: LabeledPoint;
    drop: number;
    dropRate: number | null;
  } | null = null;

  for (let i = 0; i < stages.length - 1; i++) {
    const from = stages[i]!;
    const to = stages[i + 1]!;
    const precision = Math.max(countScalarDecimals(from.raw), countScalarDecimals(to.raw));
    const drop = cleanFloat(from.num - to.num, precision);
    if (drop > 0) {
      const dropRate = from.num > 0 ? drop / from.num : null;
      if (
        !biggestDrop ||
        drop > biggestDrop.drop ||
        (drop === biggestDrop.drop &&
          dropRate !== null &&
          (biggestDrop.dropRate === null || dropRate > biggestDrop.dropRate))
      ) {
        biggestDrop = { from, to, drop, dropRate };
      }
    }
  }

  if (biggestDrop) {
    descriptors.push("has-conversion-dropoff");
  }

  const firstText = formatValue(measure, first.raw, options);
  const lastText = formatValue(measure, last.raw, options);

  let headlineValue: string;
  let detail: string;

  if (first.num > 0 && last.num >= 0) {
    const rate = last.num / first.num;
    headlineValue = formatPercentFraction(rate, locale);
    detail = `${headlineValue} overall conversion from ${first.label} (${firstText}) to ${last.label} (${lastText}).`;
  } else {
    const netPrecision = Math.max(countScalarDecimals(first.raw), countScalarDecimals(last.raw));
    const netDelta = cleanFloat(last.num - first.num, netPrecision);
    headlineValue = formatSignedMeasure(measure, netDelta, options);
    detail = `${first.label} (${firstText}) to ${last.label} (${lastText}) changed by ${headlineValue}.`;
  }

  if (biggestDrop) {
    const dropText = formatValue(measure, -biggestDrop.drop, options);
    const rateSuffix =
      biggestDrop.dropRate !== null
        ? ` (${formatPercentFraction(-biggestDrop.dropRate, locale, true)})`
        : "";
    detail += ` Largest dropoff: ${biggestDrop.from.label} to ${biggestDrop.to.label} (${dropText}${rateSuffix}).`;
  }

  return {
    insights: [
      {
        id: `conversion-${measure.id}`,
        kind: "conversion",
        severity: "info",
        label: "Conversion",
        value: headlineValue,
        detail,
        fieldId: measure.id,
      },
    ],
    descriptors,
  };
}

/**
 * Waterfall net variance across delta steps only (excluding "start", "subtotal", and "total" rows
 * so summary rows are never double-counted).
 */
export function analyzeWaterfall(
  deltaPoints: readonly LabeledPoint[],
  measure: Field,
  options: FormatOptions,
): InsightBatch {
  if (deltaPoints.length === 0) return { insights: [], descriptors: [] };

  let sum = 0;
  let maxDecimals = 0;
  let topPositive: LabeledPoint | null = null;
  let topNegative: LabeledPoint | null = null;

  for (const pt of deltaPoints) {
    sum += pt.num;
    maxDecimals = Math.max(maxDecimals, countScalarDecimals(pt.raw));
    if (pt.num > 0 && (!topPositive || pt.num > topPositive.num)) {
      topPositive = pt;
    }
    if (pt.num < 0 && (!topNegative || pt.num < topNegative.num)) {
      topNegative = pt;
    }
  }

  const net = cleanFloat(sum, maxDecimals);
  const netText = formatSignedMeasure(measure, net, options);
  const descriptors: ModelInsightDescriptor[] = [];
  let severity: "positive" | "negative" | "info" = "info";

  if (net > 0) {
    descriptors.push("has-net-positive-variance");
    severity = "positive";
  } else if (net < 0) {
    descriptors.push("has-net-negative-variance");
    severity = "negative";
  }

  const stepLabel = deltaPoints.length === 1 ? "1 delta step" : `${deltaPoints.length} delta steps`;
  const drivers: string[] = [];
  if (topPositive) {
    drivers.push(
      `top positive driver ${topPositive.label} (${formatSignedMeasure(measure, topPositive.num, options)})`,
    );
  }
  if (topNegative) {
    drivers.push(
      `largest drag ${topNegative.label} (${formatValue(measure, topNegative.raw, options)})`,
    );
  }

  const detail =
    drivers.length > 0
      ? `Net ${measure.label} variance across ${stepLabel} is ${netText}; ${drivers.join(", ")}.`
      : `Net ${measure.label} variance across ${stepLabel} is ${netText}.`;

  return {
    insights: [
      {
        id: `variance-${measure.id}`,
        kind: "variance",
        severity,
        label: "Net variance",
        value: netText,
        detail,
        fieldId: measure.id,
      },
    ],
    descriptors,
  };
}
