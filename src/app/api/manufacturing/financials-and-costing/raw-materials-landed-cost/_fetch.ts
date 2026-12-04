export class RawMaterialsLandedCostError extends Error {
    constructor(
        public readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 500 | 503,
        public readonly code: string,
        message: string,
        public readonly details: Record<string, unknown> = {}
    ) {
        super(message);
        this.name = "RawMaterialsLandedCostError";
    }
}

export type DirectusRow = Record<string, unknown>;

export interface DirectusEnvelope<T> {
    data: T;
    meta?: {
        total_count?: number;
        filter_count?: number;
    };
}

function getDirectusConfig(): { baseUrl: string; token: string } {
    const baseUrl = (process.env.NEXT_PUBLIC_API_BASE_URL || "").replace(/\/$/, "");
    const token = process.env.DIRECTUS_STATIC_TOKEN || "";
    if (!baseUrl || !token) {
        throw new RawMaterialsLandedCostError(
            500,
            "DIRECTUS_NOT_CONFIGURED",
            "Directus API URL or DIRECTUS_STATIC_TOKEN is not configured."
        );
    }
    return { baseUrl, token };
}

function extractDirectusError(payload: unknown): { message: string; directusCode: string | null } {
    if (payload && typeof payload === "object") {
        const record = payload as Record<string, unknown>;
        if (Array.isArray(record.errors) && record.errors.length > 0) {
            const first = record.errors[0] as {
                message?: unknown;
                extensions?: { code?: unknown };
            };
            const message =
                typeof first?.message === "string" && first.message.trim()
                    ? first.message.trim()
                    : "Directus request failed.";
            const directusCode =
                typeof first?.extensions?.code === "string" ? first.extensions.code : null;
            return { message, directusCode };
        }
        if (typeof record.error === "string" && record.error.trim()) {
            return { message: record.error.trim(), directusCode: null };
        }
    }
    return { message: "Directus request failed.", directusCode: null };
}

export async function directusRequest<T>(
    path: string,
    init: RequestInit = {}
): Promise<DirectusEnvelope<T>> {
    const { baseUrl, token } = getDirectusConfig();
    const url = `${baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

    let response: Response;
    try {
        response = await fetch(url, {
            ...init,
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
                ...(init.headers || {}),
            },
            cache: "no-store",
            signal: init.signal || AbortSignal.timeout(20000),
        });
    } catch {
        throw new RawMaterialsLandedCostError(
            503,
            "DIRECTUS_UNREACHABLE",
            "Unable to reach the data service. Please try again."
        );
    }

    const rawText = await response.text();
    let payload: unknown = null;
    try {
        payload = rawText ? JSON.parse(rawText) : null;
    } catch {
        payload = { error: rawText };
    }

    if (!response.ok) {
        const { message, directusCode } = extractDirectusError(payload);
        const mappedStatus: 400 | 404 | 409 | 413 | 503 =
            response.status >= 500
                ? 503
                : response.status === 413
                  ? 413
                  : response.status === 404
                    ? 404
                    : response.status === 409
                      ? 409
                      : 400;
        throw new RawMaterialsLandedCostError(
            mappedStatus,
            directusCode || "DIRECTUS_REQUEST_FAILED",
            message,
            { httpStatus: response.status, directusCode }
        );
    }

    const record = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
    return {
        data: (record.data ?? payload) as T,
        meta: record.meta as DirectusEnvelope<T>["meta"],
    };
}

export async function directusUploadFile(file: File): Promise<{ id: string }> {
    const { baseUrl, token } = getDirectusConfig();
    const formData = new FormData();
    formData.set("file", file, file.name);
    formData.set("title", file.name);

    let response: Response;
    try {
        response = await fetch(`${baseUrl}/files`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`,
            },
            body: formData,
            cache: "no-store",
            signal: AbortSignal.timeout(30000),
        });
    } catch {
        throw new RawMaterialsLandedCostError(
            503,
            "FILE_UPLOAD_UNREACHABLE",
            "Unable to reach file storage service."
        );
    }

    const rawText = await response.text();
    let payload: unknown = null;
    try {
        payload = rawText ? JSON.parse(rawText) : null;
    } catch {
        payload = { error: rawText };
    }

    if (!response.ok) {
        const { message } = extractDirectusError(payload);
        throw new RawMaterialsLandedCostError(
            response.status >= 500 ? 503 : response.status === 413 ? 413 : 400,
            "FILE_UPLOAD_FAILED",
            message
        );
    }

    const data = ((payload as Record<string, unknown>)?.data ?? payload) as { id?: unknown };
    const id = typeof data?.id === "string" ? data.id.trim() : "";
    if (!id) {
        throw new RawMaterialsLandedCostError(
            503,
            "FILE_UPLOAD_NO_ID",
            "File upload did not return a file identifier."
        );
    }
    return { id };
}

/**
 * Exhaustive, truncation-proof paginated fetch from Directus.
 * - Uses deterministic `sortField` + offset paging (`pageSize` default 500).
 * - Strictly asserts `rows.length === meta.filter_count` (never silently truncates).
 * - Strictly asserts all `sortField` keys are unique across pages (catches shifting pages).
 */
export async function fetchAll<T extends DirectusRow>(
    collection: string,
    options: {
        filter?: Record<string, unknown>;
        fields?: string;
        sortField: string;
        pageSize?: number;
    }
): Promise<T[]> {
    const pageSize = Math.max(1, Math.min(options.pageSize ?? 500, 500));
    const rows: T[] = [];
    const seenIds = new Set<string>();
    let expectedCount: number | null = null;
    let offset = 0;

    while (true) {
        const params = new URLSearchParams({
            limit: String(pageSize),
            offset: String(offset),
            sort: options.sortField,
            meta: "filter_count",
        });
        if (options.fields) params.set("fields", options.fields);
        if (options.filter && Object.keys(options.filter).length > 0) {
            params.set("filter", JSON.stringify(options.filter));
        }

        const res = await directusRequest<T[]>(`/items/${collection}?${params.toString()}`);
        const batch = Array.isArray(res.data) ? res.data : [];
        const filterCount = Number(res.meta?.filter_count);

        if (!Number.isFinite(filterCount) || filterCount < 0) {
            throw new RawMaterialsLandedCostError(
                503,
                "MISSING_FILTER_COUNT",
                `Directus did not return filter_count while paging ${collection}. Refusing to compute from an unverified result.`
            );
        }

        if (expectedCount === null) {
            expectedCount = filterCount;
        } else if (filterCount !== expectedCount) {
            throw new RawMaterialsLandedCostError(
                409,
                "PAGING_COUNT_DRIFT",
                `Row count changed while reading ${collection} (${expectedCount} -> ${filterCount}). Please retry.`
            );
        }

        for (const row of batch) {
            const key = row[options.sortField];
            if (key === null || key === undefined || String(key).trim() === "") {
                throw new RawMaterialsLandedCostError(
                    503,
                    "MISSING_SORT_KEY",
                    `Row from ${collection} is missing primary sort key "${options.sortField}".`
                );
            }
            const keyStr = String(key);
            if (seenIds.has(keyStr)) {
                throw new RawMaterialsLandedCostError(
                    409,
                    "DUPLICATE_PAGE_ROW",
                    `Duplicate key "${keyStr}" encountered while paging ${collection}. Please retry.`
                );
            }
            seenIds.add(keyStr);
            rows.push(row);
        }

        if (batch.length === 0 || rows.length >= expectedCount) {
            break;
        }
        offset += batch.length;
    }

    if (expectedCount !== null && rows.length !== expectedCount) {
        throw new RawMaterialsLandedCostError(
            503,
            "TRUNCATION_DETECTED",
            `Expected ${expectedCount} rows from ${collection} but received ${rows.length}. Calculation halted to prevent inaccurate results.`
        );
    }

    return rows;
}

export function chunkArray<T>(items: readonly T[], chunkSize = 200): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += chunkSize) {
        chunks.push(items.slice(i, i + chunkSize));
    }
    return chunks;
}

/**
 * Directus PATCH-by-query so every status transition or optimistic revision flip
 * asserts exact pre-state (`filter`) without relying solely on optional DB triggers.
 */
export async function patchByQuery<T extends DirectusRow>(
    collection: string,
    filter: Record<string, unknown>,
    data: Record<string, unknown>
): Promise<T[]> {
    const res = await directusRequest<T[] | T>(`/items/${collection}`, {
        method: "PATCH",
        body: JSON.stringify({
            query: { filter },
            data,
        }),
    });
    if (Array.isArray(res.data)) return res.data;
    return res.data ? [res.data] : [];
}

export async function countRows(
    collection: string,
    filter: Record<string, unknown>
): Promise<number> {
    const params = new URLSearchParams({
        limit: "0",
        meta: "filter_count",
        filter: JSON.stringify(filter),
    });
    const res = await directusRequest<DirectusRow[]>(`/items/${collection}?${params.toString()}`);
    const count = Number(res.meta?.filter_count);
    if (!Number.isFinite(count) || count < 0) {
        throw new RawMaterialsLandedCostError(
            503,
            "COUNT_VERIFICATION_FAILED",
            `Unable to verify persisted row count in ${collection}.`
        );
    }
    return count;
}
