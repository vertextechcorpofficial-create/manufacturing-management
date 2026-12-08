interface CacheEntry<T> {
    value: T;
    expiresAt: number;
}

const DEFAULT_TTL_MS = 30_000;
const store = new Map<string, CacheEntry<unknown>>();

export function getCachedSummary<T>(key: string): T | null {
    const entry = store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
    }
    return entry.value as T;
}

export function setCachedSummary<T>(key: string, value: T, ttlMs: number = DEFAULT_TTL_MS): void {
    if (store.size > 200) {
        const now = Date.now();
        for (const [k, v] of store.entries()) {
            if (now > v.expiresAt) store.delete(k);
        }
    }
    store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function invalidateKpiCaches(prefix?: string): void {
    if (!prefix) {
        store.clear();
        return;
    }
    for (const k of store.keys()) {
        if (k.startsWith(prefix)) store.delete(k);
    }
}
