import type { Issue, Result } from "../errors.js";
import { issue } from "../errors.js";
import { LIMITS } from "../limits.js";
import type { ChartDataset } from "../schemas/dataset.js";
import { type ChartEdit, ChartEditSchema, type ChartSpec } from "../schemas/spec.js";
import { validateChart } from "../validate/chart.js";
import { fromZodError } from "../validate/zod-issues.js";

/**
 * Apply a presentation edit (SPEC.md §8.1). The complete new spec is validated before it is
 * returned; on failure the caller keeps `current` unchanged. Edits never touch rows: any
 * data-scope change needs a new dataset from the backend.
 */
export function applyChartEdit(
  dataset: ChartDataset,
  current: ChartSpec,
  editInput: unknown,
): Result<ChartSpec> {
  const parsed = ChartEditSchema.safeParse(editInput);
  if (!parsed.success) {
    return { ok: false, issues: fromZodError(parsed.error, ["edit"]), warnings: [] };
  }
  const edit: ChartEdit = parsed.data;
  let next: ChartSpec;
  const presentation = { ...(current.presentation ?? {}) };
  switch (edit.op) {
    case "setTitle":
      next = { ...current, title: edit.value };
      break;
    case "setLegend":
      next = { ...current, presentation: { ...presentation, legend: edit.value } };
      break;
    case "setPalette":
      next = { ...current, presentation: { ...presentation, palette: edit.value } };
      break;
    case "setVariant":
      next = { ...current, presentation: { ...presentation, variant: edit.value } };
      break;
    case "setSort": {
      const { sort: _drop, ...rest } = presentation;
      next = { ...current, presentation: edit.value ? { ...rest, sort: edit.value } : rest };
      break;
    }
    case "replaceSpec":
      if (edit.value.datasetId !== current.datasetId) {
        return {
          ok: false,
          issues: [
            issue(
              "data-scope-change",
              "A replacement spec must use the same dataset. Changing data needs a new governed query.",
            ),
          ],
          warnings: [],
        };
      }
      next = edit.value;
      break;
  }
  return validateChart(dataset, next);
}

/** Bounded in-memory presentation history for Undo. Holds specs only, never datasets. */
export class ChartHistory {
  #past: ChartSpec[] = [];
  #current: ChartSpec;
  readonly #limit: number;

  constructor(initial: ChartSpec, limit: number = LIMITS.undoRevisions) {
    this.#current = initial;
    this.#limit = limit;
  }

  get current(): ChartSpec {
    return this.#current;
  }

  get canUndo(): boolean {
    return this.#past.length > 0;
  }

  get size(): number {
    return this.#past.length;
  }

  apply(
    dataset: ChartDataset,
    edit: unknown,
  ): { ok: true; spec: ChartSpec } | { ok: false; issues: Issue[] } {
    const result = applyChartEdit(dataset, this.#current, edit);
    if (!result.ok) return { ok: false, issues: result.issues };
    this.#past.push(this.#current);
    if (this.#past.length > this.#limit) this.#past.shift();
    this.#current = result.value;
    return { ok: true, spec: this.#current };
  }

  undo(): ChartSpec {
    const prev = this.#past.pop();
    if (prev) this.#current = prev;
    return this.#current;
  }

  /** Call when the dataset or authenticated session changes. */
  reset(spec: ChartSpec): void {
    this.#past = [];
    this.#current = spec;
  }
}
