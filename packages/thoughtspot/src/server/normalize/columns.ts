import { type DataWarning, LIMITS } from "@chartpatch/core";
import type { FieldMap, FieldMapColumn } from "../../types.js";

export interface ResolvedColumn {
  /** Position in the upstream column list. */
  index: number;
  id: string;
  /** Untrusted upstream name, or a positional label when the name is empty. */
  label: string;
  /** Trusted metadata, when the field map names this column unambiguously. */
  mapping?: FieldMapColumn;
}

/**
 * Assign stable field ids to upstream columns (SPEC.md §7.1, §13.7 step 6).
 *
 * - A column named exactly once upstream and listed in the field map takes the mapped id.
 * - Every other column gets a positional id `c<index>`, suffixed if it collides with a
 *   mapped id. Duplicate and empty names stay distinguishable; labels keep the original text.
 * - A mapped name that appears more than once upstream is ambiguous: it is not mapped, and a
 *   warning says so. A mapped name that is missing upstream produces a warning.
 */
export function resolveColumns(
  names: readonly string[],
  fieldMap: FieldMap | undefined,
): { columns: ResolvedColumn[]; warnings: DataWarning[] } {
  const warnings: DataWarning[] = [];
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);

  const byColumn = new Map<string, FieldMapColumn>();
  for (const entry of fieldMap?.columns ?? []) {
    const seen = counts.get(entry.column) ?? 0;
    if (seen === 0) {
      warnings.push({
        code: "mapped-column-missing",
        message: `The mapped field "${entry.id}" is not in the upstream result.`,
        fieldId: entry.id,
      });
    } else if (seen > 1) {
      warnings.push({
        code: "ambiguous-column-mapping",
        message: `The mapped field "${entry.id}" matches ${seen} upstream columns with the same name, so it was not applied.`,
        fieldId: entry.id,
      });
    } else {
      byColumn.set(entry.column, entry);
    }
  }

  const used = new Set<string>();
  for (const entry of byColumn.values()) used.add(entry.id);

  const columns = names.map((name, index): ResolvedColumn => {
    const label = clipLabel(name.trim() === "" ? `Column ${index + 1}` : name);
    const mapping = byColumn.get(name);
    if (mapping) return { index, id: mapping.id, label: mapping.label ?? label, mapping };
    let id = `c${index}`;
    for (let n = 2; used.has(id); n++) id = `c${index}_${n}`;
    used.add(id);
    return { index, id, label };
  });

  return { columns, warnings };
}

function clipLabel(label: string): string {
  return label.length > LIMITS.textMaxLength ? label.slice(0, LIMITS.textMaxLength) : label;
}
