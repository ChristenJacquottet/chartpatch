import {
  type ChartDataset,
  type ChartSpec,
  type ChartType,
  canBeDimension,
  canBeMeasure,
  isTemporal,
  validateChart,
} from "@chartpatch/core";
import type { TypeOption } from "@chartpatch/react";
import { auditDatasetChartTypes, type ValidatorAuditEntry } from "@/lib/parse-tabular";

const EXTENDED_TYPES: readonly Exclude<ChartType, "table">[] = [
  "combo",
  "funnel",
  "waterfall",
  "heatmap",
];

/**
 * Compute verbatim `validateChart` error codes and messages for every unavailable chart type
 * (including Combo, Funnel, Waterfall, and Heatmap) so Studio shows validator reasons in one
 * unified place without repeating them.
 */
export function auditAllStudioChartTypes(
  dataset: ChartDataset,
  typeOptions: readonly TypeOption[],
): Map<ChartType, ValidatorAuditEntry> {
  const byType = new Map<ChartType, ValidatorAuditEntry>();
  for (const entry of auditDatasetChartTypes(dataset, typeOptions)) {
    byType.set(entry.type, entry);
  }

  if (dataset.fields.length === 0 || dataset.rows.length === 0) {
    return byType;
  }

  const optionByType = new Map(typeOptions.map((o) => [o.type, o]));
  const measures = dataset.fields.filter(canBeMeasure);
  const temporal = dataset.fields.filter((f) => canBeDimension(f) && isTemporal(f));
  const categorical = dataset.fields.filter((f) => canBeDimension(f) && !isTemporal(f));
  const dimensions = dataset.fields.filter(canBeDimension);

  const m0 = measures[0] ?? dataset.fields[0]!;
  const m1 = measures[1] ?? dataset.fields.find((f) => f.id !== m0.id);
  const c0 = categorical[0] ?? dimensions[0] ?? dataset.fields[0]!;
  const d1 = dimensions.find((f) => f.id !== c0.id);
  const axis = temporal[0] ?? c0;

  const base = (type: string) => ({
    schemaVersion: "1" as const,
    id: `audit-${type}`,
    datasetId: dataset.id,
    title: "Audit",
  });

  for (const type of EXTENDED_TYPES) {
    const opt = optionByType.get(type);
    if (!opt || opt.spec) continue;

    let candidate: ChartSpec | null = null;
    switch (type) {
      case "combo":
        if (m1) {
          candidate = {
            ...base("combo"),
            type: "combo",
            category: axis.id,
            barMeasures: [m0.id],
            lineMeasures: [m1.id],
          };
        }
        break;
      case "funnel":
        candidate = {
          ...base("funnel"),
          type: "funnel",
          stage: c0.id,
          value: m0.id,
          showConversion: true,
        };
        break;
      case "waterfall":
        candidate = {
          ...base("waterfall"),
          type: "waterfall",
          category: c0.id,
          value: m0.id,
        };
        break;
      case "heatmap":
        if (d1) {
          candidate = {
            ...base("heatmap"),
            type: "heatmap",
            x: c0.id,
            y: d1.id,
            value: m0.id,
            scale: "sequential",
          };
        }
        break;
    }

    if (candidate) {
      const result = validateChart(dataset, candidate);
      if (!result.ok && result.issues[0]) {
        byType.set(type, {
          type,
          code: result.issues[0].code,
          message: result.issues[0].message,
          severity: "error",
        });
        continue;
      }
    }

    if (opt.reason) {
      const fallbackCode =
        type === "combo"
          ? "needs-two-measures"
          : type === "heatmap"
            ? "needs-two-dimensions"
            : "unavailable";
      byType.set(type, {
        type,
        code: fallbackCode,
        message: opt.reason,
        severity: "error",
      });
    }
  }

  return byType;
}
