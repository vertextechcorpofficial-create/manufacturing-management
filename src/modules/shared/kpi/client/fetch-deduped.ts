"use client";

export interface DedupedFetchResult {
    ok: boolean;
    status: number;
    json: unknown;
}

const inflightGets = new Map<string, Promise<DedupedFetchResult>>();

/**
 * Deduplicates identical concurrent GET requests (for example under React Strict Mode
 * double-mounts) without aborting in-flight fetches.
 */
export function fetchJsonDeduped(
    url: string,
    options?: { bypassDedup?: boolean }
): Promise<DedupedFetchResult> {
    if (!options?.bypassDedup) {
        const existing = inflightGets.get(url);
        if (existing) return existing;
    }

    const requestPromise = (async (): Promise<DedupedFetchResult> => {
        const res = await fetch(url, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        return { ok: res.ok, status: res.status, json };
    })().finally(() => {
        if (inflightGets.get(url) === requestPromise) {
            inflightGets.delete(url);
        }
    });

    if (!options?.bypassDedup) {
        inflightGets.set(url, requestPromise);
    }

    return requestPromise;
}
