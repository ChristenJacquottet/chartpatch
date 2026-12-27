import {
  type ChartDataset,
  DEFAULT_LOCALE,
  type FormatOptions,
  formatValue,
  toPlotNumber,
} from "@chartpatch/core";

export type ReferenceLineDirection = "above" | "below";

export interface ReferenceLineSpec {
  id: string;
  fieldId: string;
  value: number;
  label: string;
  direction?: ReferenceLineDirection;
  color?: string;
}

export interface EvaluateReferenceLineOptions {
  locale?: string;
}

export interface ReferenceLineEvaluation {
  line: ReferenceLineSpec;
  formattedValue: string;
  totalCount: number;
  meetingCount: number;
  exceedingCount: number;
  belowCount: number;
  meetingRatio: number;
  summary: string;
}

/**
 * Evaluates finite numeric rows of `line.fieldId` against `line.value` and returns
 * exact counts, meeting ratio, and a human-readable summary formatted with `@chartpatch/core`.
 */
export function evaluateReferenceLine(
  dataset: ChartDataset,
  line: ReferenceLineSpec,
  options: EvaluateReferenceLineOptions = {},
): ReferenceLineEvaluation {
  const locale = options.locale ?? DEFAULT_LOCALE;
  const formatOptions: FormatOptions = { locale };
  const field = dataset.fields.find((f) => f.id === line.fieldId);
  const direction: ReferenceLineDirection = line.direction ?? "above";
  const labelText = line.label.trim() || "target";

  const formattedValue = field
    ? formatValue(field, line.value, formatOptions)
    : new Intl.NumberFormat(locale).format(line.value);

  if (!field || !Number.isFinite(line.value)) {
    return {
      line,
      formattedValue,
      totalCount: 0,
      meetingCount: 0,
      exceedingCount: 0,
      belowCount: 0,
      meetingRatio: 0,
      summary: `0 of 0 meet ${formattedValue} ${labelText}`,
    };
  }

  let totalCount = 0;
  let meetingCount = 0;
  let exceedingCount = 0;
  let belowCount = 0;

  for (const row of dataset.rows) {
    const numeric = toPlotNumber(field, row[field.id]);
    if (numeric === null || !Number.isFinite(numeric)) continue;
    totalCount += 1;
    if (numeric > line.value) exceedingCount += 1;
    if (numeric < line.value) belowCount += 1;
    if (direction === "below" ? numeric <= line.value : numeric >= line.value) {
      meetingCount += 1;
    }
  }

  const meetingRatio = totalCount > 0 ? meetingCount / totalCount : 0;
  const summary = `${meetingCount} of ${totalCount} meet ${formattedValue} ${labelText}`;

  return {
    line,
    formattedValue,
    totalCount,
    meetingCount,
    exceedingCount,
    belowCount,
    meetingRatio,
    summary,
  };
}
