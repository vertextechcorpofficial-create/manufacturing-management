import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";

export type DirectusRecord = Record<string, unknown>;

export const COLLECTIONS = {
    TICKETS: "mm_breakdown_tickets",
    UPDATES: "mm_breakdown_ticket_updates",
    LOGS: "mm_breakdown_ticket_logs",
    MEDIA: "mm_breakdown_ticket_media",
    ASSETS: "assets_and_equipment",
    WORK_CENTERS: "manufacturing_work_centers",
    ROUTES: "manufacturing_routes",
    VERSIONS: "product_manufacturing_version",
    PRODUCTS: "products",
    USERS: "user",
    JOB_ORDERS: "manufacturing_job_orders",
    JO_ROUTES: "manufacturing_job_order_routes",
    JO_STATUS_HISTORY: "manufacturing_job_order_status_history",
    JO_HISTORY_EVIDENCE: "manufacturing_job_order_status_history_evidence",
    MAINTENANCE_HISTORY: "manufacturing_asset_maintenance_history",
    SPARE_PARTS: "mm_spare_parts",
    SPARE_PART_CUSTODY: "mm_spare_part_custody",
    SPARE_PART_MOVEMENTS: "mm_spare_part_movements",
    TICKET_PARTS: "mm_breakdown_ticket_parts",
    PURCHASE_REQUESTS: "mm_spare_part_purchase_requests",
    RECEIPTS: "mm_spare_part_receipts",
    CUSTODY_DOCS: "mm_spare_part_custody_docs",
    SUPPLIERS: "suppliers",
    PM_REGISTRATIONS: "mm_pm_registrations",
    PM_OCCURRENCES: "mm_pm_occurrences",
    PM_HOLIDAYS: "mm_pm_holidays",
    GENERAL_SETTING: "general_setting",
} as const;

export class DirectusRepoError extends Error {
    constructor(
        message: string,
        readonly status: number,
        readonly collection: string,
        readonly responseBody: string
    ) {
        super(message);
        this.name = "DirectusRepoError";
    }
}

function requireDirectusBase(): string {
    const base = DIRECTUS_URL.replace(/\/+$/, "");
    if (!base) {
        throw new DirectusRepoError(
            "Directus URL is not configured.",
            503,
            "config",
            ""
        );
    }
    return base;
}

function isRecord(value: unknown): value is DirectusRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function fetchCollectionRows(
    collection: string,
    params: Record<string, string> = {}
): Promise<DirectusRecord[]> {
    const base = requireDirectusBase();
    const qs = new URLSearchParams({ limit: "-1", ...params });
    const url = `${base}/items/${collection}?${qs.toString()}`;

    let res: Response;
    try {
        res = await fetch(url, { headers, cache: "no-store" });
    } catch (err) {
        throw new DirectusRepoError(
            `Network error reading ${collection}`,
            502,
            collection,
            err instanceof Error ? err.message : String(err)
        );
    }

    const bodyText = await res.text();
    let parsed: unknown = null;
    try {
        parsed = bodyText ? JSON.parse(bodyText) : null;
    } catch {
        parsed = null;
    }

    if (!res.ok) {
        throw new DirectusRepoError(
            `Failed to read ${collection} (${res.status})`,
            res.status,
            collection,
            bodyText
        );
    }

    const data = isRecord(parsed) ? parsed.data : null;
    return Array.isArray(data) ? data.filter(isRecord) : [];
}

export async function fetchOptionalRows(
    collection: string,
    params: Record<string, string> = {}
): Promise<DirectusRecord[]> {
    try {
        return await fetchCollectionRows(collection, params);
    } catch {
        return [];
    }
}

export async function fetchItemById(
    collection: string,
    id: number,
    fields = "*"
): Promise<DirectusRecord | null> {
    const base = requireDirectusBase();
    const qs = new URLSearchParams({ fields });
    const url = `${base}/items/${collection}/${encodeURIComponent(String(id))}?${qs.toString()}`;

    let res: Response;
    try {
        res = await fetch(url, { headers, cache: "no-store" });
    } catch (err) {
        throw new DirectusRepoError(
            `Network error reading ${collection}/${id}`,
            502,
            collection,
            err instanceof Error ? err.message : String(err)
        );
    }

    if (res.status === 404) return null;
    const bodyText = await res.text();
    let parsed: unknown = null;
    try {
        parsed = bodyText ? JSON.parse(bodyText) : null;
    } catch {
        parsed = null;
    }

    if (!res.ok) {
        throw new DirectusRepoError(
            `Failed to read ${collection}/${id} (${res.status})`,
            res.status,
            collection,
            bodyText
        );
    }

    return isRecord(parsed) && isRecord(parsed.data) ? parsed.data : null;
}

export async function createItem(
    collection: string,
    payload: DirectusRecord
): Promise<DirectusRecord> {
    const base = requireDirectusBase();
    const url = `${base}/items/${collection}`;

    let res: Response;
    try {
        res = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
            cache: "no-store",
        });
    } catch (err) {
        throw new DirectusRepoError(
            `Network error creating item in ${collection}`,
            502,
            collection,
            err instanceof Error ? err.message : String(err)
        );
    }

    const bodyText = await res.text();
    let parsed: unknown = null;
    try {
        parsed = bodyText ? JSON.parse(bodyText) : null;
    } catch {
        parsed = null;
    }

    if (!res.ok) {
        throw new DirectusRepoError(
            `Failed to create item in ${collection} (${res.status})`,
            res.status,
            collection,
            bodyText
        );
    }

    if (isRecord(parsed) && isRecord(parsed.data)) {
        return parsed.data;
    }
    return payload;
}

export async function updateItem(
    collection: string,
    id: number,
    payload: DirectusRecord
): Promise<DirectusRecord> {
    const base = requireDirectusBase();
    const url = `${base}/items/${collection}/${encodeURIComponent(String(id))}`;

    let res: Response;
    try {
        res = await fetch(url, {
            method: "PATCH",
            headers,
            body: JSON.stringify(payload),
            cache: "no-store",
        });
    } catch (err) {
        throw new DirectusRepoError(
            `Network error updating ${collection}/${id}`,
            502,
            collection,
            err instanceof Error ? err.message : String(err)
        );
    }

    const bodyText = await res.text();
    let parsed: unknown = null;
    try {
        parsed = bodyText ? JSON.parse(bodyText) : null;
    } catch {
        parsed = null;
    }

    if (!res.ok) {
        throw new DirectusRepoError(
            `Failed to update ${collection}/${id} (${res.status})`,
            res.status,
            collection,
            bodyText
        );
    }

    if (isRecord(parsed) && isRecord(parsed.data)) {
        return parsed.data;
    }
    return payload;
}

export async function deleteItem(collection: string, id: number): Promise<void> {
    const base = requireDirectusBase();
    const url = `${base}/items/${collection}/${encodeURIComponent(String(id))}`;

    let res: Response;
    try {
        res = await fetch(url, {
            method: "DELETE",
            headers,
            cache: "no-store",
        });
    } catch (err) {
        throw new DirectusRepoError(
            `Network error deleting ${collection}/${id}`,
            502,
            collection,
            err instanceof Error ? err.message : String(err)
        );
    }

    if (!res.ok && res.status !== 404) {
        const bodyText = await res.text();
        throw new DirectusRepoError(
            `Failed to delete ${collection}/${id} (${res.status})`,
            res.status,
            collection,
            bodyText
        );
    }
}
