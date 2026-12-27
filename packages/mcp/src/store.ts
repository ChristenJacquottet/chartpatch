import { type ChartSpec, IdSchema, LIMITS } from "@chartpatch/core";
import { assertValidPrincipal, principalsEqual, toPrincipalKey } from "./principal.js";
import {
  CHART_RESOURCE_URI_PREFIX,
  CHART_RESOURCE_URI_TEMPLATE,
  MCP_APP_VIEW_URI,
  type McpPrincipal,
} from "./types.js";

export const DEFAULT_MAX_STORED_RESULTS = 50;

export interface StoredChartEntry {
  readonly resultId: string;
  /** Exact original dataset key requested by the caller (never substituted with `dataset.id`). */
  readonly datasetKey: string;
  readonly principal: McpPrincipal;
  readonly principalKey: string;
  /** Monotonic revision incremented on every spec mutation/undo for race-safe fencing. */
  revision: number;
  spec: ChartSpec;
  pastSpecs: ChartSpec[];
}

export interface ExpectedEntryGuard {
  readonly entry: StoredChartEntry;
  readonly revision: number;
}

export interface StoreEntryInput {
  resultId: string;
  datasetKey: string;
  spec: ChartSpec;
}

export function toChartResourceUri(resultId: string): string {
  return `${CHART_RESOURCE_URI_PREFIX}${resultId}`;
}

/**
 * Returns `true` when `uri` targets the preloadable MCP Apps view shell
 * (`ui://chartpatch/app` or the legacy template literal `ui://chartpatch/chart/{resultId}`).
 */
export function isAppShellResourceUri(uri: string): boolean {
  return uri === MCP_APP_VIEW_URI || uri === CHART_RESOURCE_URI_TEMPLATE;
}

/**
 * Parse a `ui://chartpatch/chart/<resultId>` URI into a validated `resultId`, or `null` when
 * the URI does not match, is a template literal, or contains invalid characters.
 */
export function parseChartResourceUri(uri: string): string | null {
  if (isAppShellResourceUri(uri)) return null;
  if (!uri.startsWith(CHART_RESOURCE_URI_PREFIX)) return null;
  const resultId = uri.slice(CHART_RESOURCE_URI_PREFIX.length);
  if (
    !resultId ||
    resultId.includes("/") ||
    resultId.includes("?") ||
    resultId.includes("#") ||
    resultId.includes("{") ||
    resultId.includes("}")
  ) {
    return null;
  }
  return IdSchema.safeParse(resultId).success ? resultId : null;
}

/**
 * Principal-partitioned, bounded LRU store for validated chart specs and their presentation undo
 * stacks. Stores ONLY `{ principal, datasetKey, spec, pastSpecs }` — never dataset rows or cached
 * HTML snapshots — so every read, edit, list, insight, and undo re-resolves fresh authorized data.
 */
export class ResultStore {
  readonly #partitions = new Map<string, Map<string, StoredChartEntry>>();
  readonly #globalOrder = new Map<string, { principalKey: string; resultId: string }>();
  readonly #maxEntries: number;
  readonly #maxUndo: number;

  constructor(
    maxEntries: number = DEFAULT_MAX_STORED_RESULTS,
    maxUndo: number = LIMITS.undoRevisions,
  ) {
    this.#maxEntries = Math.max(1, Math.floor(maxEntries));
    this.#maxUndo = Math.max(0, Math.floor(maxUndo));
  }

  get size(): number {
    return this.#globalOrder.size;
  }

  get(principal: McpPrincipal, resultId: string): StoredChartEntry | undefined {
    const p = assertValidPrincipal(principal);
    const principalKey = toPrincipalKey(p);
    const partition = this.#partitions.get(principalKey);
    const entry = partition?.get(resultId);
    if (!entry || entry.principalKey !== principalKey || !principalsEqual(entry.principal, p)) {
      return undefined;
    }
    this.#touch(partition!, entry);
    return entry;
  }

  /** Verify that the exact entry instance and revision are still live in the store. */
  isCurrent(entry: StoredChartEntry, expectedRevision: number): boolean {
    const partition = this.#partitions.get(entry.principalKey);
    const current = partition?.get(entry.resultId);
    return (
      current === entry &&
      current.revision === expectedRevision &&
      current.principalKey === entry.principalKey &&
      principalsEqual(current.principal, entry.principal)
    );
  }

  /** Delete only if the exact entry instance is still stored (never evicting a replacement). */
  deleteIfCurrent(entry: StoredChartEntry): boolean {
    const partition = this.#partitions.get(entry.principalKey);
    if (!partition || partition.get(entry.resultId) !== entry) {
      return false;
    }
    partition.delete(entry.resultId);
    if (partition.size === 0) {
      this.#partitions.delete(entry.principalKey);
    }
    this.#globalOrder.delete(this.#globalKey(entry.principalKey, entry.resultId));
    return true;
  }

  set(principal: McpPrincipal, input: StoreEntryInput): StoredChartEntry {
    const p = assertValidPrincipal(principal);
    const principalKey = toPrincipalKey(p);
    let partition = this.#partitions.get(principalKey);
    if (!partition) {
      partition = new Map<string, StoredChartEntry>();
      this.#partitions.set(principalKey, partition);
    }
    const existing = partition.get(input.resultId);
    const entry: StoredChartEntry = existing
      ? {
          resultId: input.resultId,
          datasetKey: input.datasetKey,
          principal: p,
          principalKey,
          revision: existing.revision + 1,
          spec: input.spec,
          pastSpecs: [...existing.pastSpecs],
        }
      : {
          resultId: input.resultId,
          datasetKey: input.datasetKey,
          principal: p,
          principalKey,
          revision: 0,
          spec: input.spec,
          pastSpecs: [],
        };
    this.#touch(partition, entry);
    this.#evictOverflow();
    return entry;
  }

  /** Record a validated presentation edit on a principal-owned entry, keeping bounded undo history. */
  applyRevision(
    principal: McpPrincipal,
    resultId: string,
    nextSpec: ChartSpec,
    expected?: ExpectedEntryGuard,
  ): StoredChartEntry | undefined {
    const p = assertValidPrincipal(principal);
    const principalKey = toPrincipalKey(p);
    const partition = this.#partitions.get(principalKey);
    const entry = partition?.get(resultId);
    if (!entry || entry.principalKey !== principalKey || !principalsEqual(entry.principal, p)) {
      return undefined;
    }
    if (expected && (entry !== expected.entry || entry.revision !== expected.revision)) {
      return undefined;
    }
    if (this.#maxUndo > 0) {
      entry.pastSpecs.push(entry.spec);
      if (entry.pastSpecs.length > this.#maxUndo) {
        entry.pastSpecs.shift();
      }
    }
    entry.spec = nextSpec;
    entry.revision += 1;
    this.#touch(partition!, entry);
    return entry;
  }

  /** Restore the previous spec in a principal-owned entry's undo stack, or `undefined` if empty. */
  undo(
    principal: McpPrincipal,
    resultId: string,
    expected?: ExpectedEntryGuard,
  ): StoredChartEntry | undefined {
    const p = assertValidPrincipal(principal);
    const principalKey = toPrincipalKey(p);
    const partition = this.#partitions.get(principalKey);
    const entry = partition?.get(resultId);
    if (!entry || entry.principalKey !== principalKey || !principalsEqual(entry.principal, p)) {
      return undefined;
    }
    if (expected && (entry !== expected.entry || entry.revision !== expected.revision)) {
      return undefined;
    }
    const previous = entry.pastSpecs.pop();
    if (!previous) return undefined;
    entry.spec = previous;
    entry.revision += 1;
    this.#touch(partition!, entry);
    return entry;
  }

  /** Evict a stored entry for a specific principal (e.g. after access revocation or narrowing). */
  delete(principal: McpPrincipal, resultId: string): boolean {
    const p = assertValidPrincipal(principal);
    const principalKey = toPrincipalKey(p);
    const partition = this.#partitions.get(principalKey);
    if (!partition) return false;
    const entry = partition.get(resultId);
    if (!entry || entry.principalKey !== principalKey || !principalsEqual(entry.principal, p)) {
      return false;
    }
    partition.delete(resultId);
    if (partition.size === 0) {
      this.#partitions.delete(principalKey);
    }
    this.#globalOrder.delete(this.#globalKey(principalKey, resultId));
    return true;
  }

  /** Return all stored entries owned by the given principal, most recently accessed first. */
  list(principal: McpPrincipal): StoredChartEntry[] {
    const p = assertValidPrincipal(principal);
    const principalKey = toPrincipalKey(p);
    const partition = this.#partitions.get(principalKey);
    if (!partition) return [];
    return [...partition.values()].reverse();
  }

  #globalKey(principalKey: string, resultId: string): string {
    return JSON.stringify([principalKey, resultId]);
  }

  #touch(partition: Map<string, StoredChartEntry>, entry: StoredChartEntry): void {
    partition.delete(entry.resultId);
    partition.set(entry.resultId, entry);
    const gk = this.#globalKey(entry.principalKey, entry.resultId);
    this.#globalOrder.delete(gk);
    this.#globalOrder.set(gk, { principalKey: entry.principalKey, resultId: entry.resultId });
  }

  #evictOverflow(): void {
    while (this.#globalOrder.size > this.#maxEntries) {
      const oldest = this.#globalOrder.entries().next().value;
      if (!oldest) break;
      const [gk, ref] = oldest;
      this.#globalOrder.delete(gk);
      const partition = this.#partitions.get(ref.principalKey);
      if (partition) {
        partition.delete(ref.resultId);
        if (partition.size === 0) {
          this.#partitions.delete(ref.principalKey);
        }
      }
    }
  }
}
