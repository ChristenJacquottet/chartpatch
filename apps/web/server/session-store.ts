/**
 * Injectable session store (SPEC.md §15.1). The default is a bounded in-memory map for a
 * single-process Node demo: 30-minute idle TTL, at most 100 sessions. Do not run it across
 * multiple serverless instances; production consumers supply a shared store.
 */
export interface StoredConversation {
  /** Application-owned opaque id given to the browser. */
  id: string;
  subjectId: string;
  tenantKey: string;
  authorizationScopeKey: string;
  upstreamConversationId: string;
  activeRequestId?: string | undefined;
  /** Server-registered model key the conversation is bound to. */
  model?: string;
  /** Generated-answer references produced in this conversation, keyed by `${sessionId}:${gen}`. */
  answers: Map<string, { sessionId: string; generationNumber: number }>;
}

export interface SessionStore {
  getConversation(id: string): StoredConversation | undefined;
  putConversation(c: StoredConversation): void;
  deleteConversation(id: string): void;
  size(): number;
}

export class MemorySessionStore implements SessionStore {
  readonly #items = new Map<string, { value: StoredConversation; touched: number }>();
  constructor(
    readonly maxItems = 100,
    readonly idleTtlMs = 30 * 60 * 1000,
    readonly now: () => number = Date.now,
  ) {}

  getConversation(id: string) {
    this.#evictExpired();
    const hit = this.#items.get(id);
    if (!hit) return undefined;
    hit.touched = this.now();
    // Refresh recency for LRU eviction.
    this.#items.delete(id);
    this.#items.set(id, hit);
    return hit.value;
  }

  putConversation(value: StoredConversation) {
    this.#evictExpired();
    this.#items.delete(value.id);
    this.#items.set(value.id, { value, touched: this.now() });
    while (this.#items.size > this.maxItems) {
      const oldest = this.#items.keys().next().value;
      if (oldest === undefined) break;
      this.#items.delete(oldest);
    }
  }

  deleteConversation(id: string) {
    this.#items.delete(id);
  }

  size() {
    this.#evictExpired();
    return this.#items.size;
  }

  #evictExpired() {
    const cutoff = this.now() - this.idleTtlMs;
    for (const [id, item] of this.#items) if (item.touched < cutoff) this.#items.delete(id);
  }
}

let shared: SessionStore | undefined;
export function sessionStore(): SessionStore {
  shared ??= new MemorySessionStore();
  return shared;
}
