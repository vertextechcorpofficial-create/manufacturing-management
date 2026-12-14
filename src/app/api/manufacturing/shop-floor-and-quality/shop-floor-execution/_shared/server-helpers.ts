import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { parseUtc } from "@/lib/datetime";

export const COOKIE_NAME = "vos_mm_access_token";
const SPRING_TIMEOUT_MS = 20_000;

export interface AuthenticatedTerminalUser {
    userId: number;
    token: string;
}

export interface ProductDescriptionMeta {
    productId: number;
    description: string | null;
    productCode: string | null;
    productTypeId: number | null;
    productTypeName: string | null;
    inventoryType: string | null;
    unitShortcut: string | null;
    policy: "FEFO" | "FIFO";
}

export interface ActiveRunningOperatorInfo {
    routeOperatorId: number;
    taskId: number;
    operatorId: number;
    startedAt: string;
    jobOrderId: number | null;
    jobOrderNo: string | null;
    stepName: string | null;
}

export interface BreakdownTicketSummary {
    id: number;
    ticketNo: string;
    assetId: number;
    workCenterId: number | null;
    stage: string;
    category: string;
    severity: string;
    description: string;
    productionStopped: boolean;
    reportedByName: string;
    technicianName: string | null;
    actionTaken: string | null;
    sfeYieldAtHalt: number | null;
    sfeRouteCode: string | null;
    sfeSourceHistoryId: number | null;
    reportedAt: string;
    resolvedAt: string | null;
    isOpen: boolean;
}

export type DirectusRow = Record<string, unknown>;

export class TerminalApiError extends Error {
    constructor(
        public readonly status: number,
        message: string,
        public readonly code?: string,
        public readonly details?: Record<string, unknown>
    ) {
        super(message);
        this.name = "TerminalApiError";
    }
}

export function getDirectusBaseUrls(): string[] {
    return Array.from(
        new Set(
            [
                process.env.DIRECTUS_URL,
                process.env.NEXT_PUBLIC_DIRECTUS_URL,
                process.env.NEXT_PUBLIC_API_BASE_URL,
            ]
                .filter((u): u is string => Boolean(u && u.trim()))
                .map((u) => u.trim().replace(/\/+$/, ""))
        )
    );
}

export function getDirectusBaseUrl(): string {
    return getDirectusBaseUrls()[0] || "";
}

export function getDirectusHeaders(): HeadersInit {
    const token = process.env.DIRECTUS_STATIC_TOKEN || "";
    return {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
    };
}

export function isRecord(value: unknown): value is DirectusRow {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function positiveInt(value: unknown): number | null {
    if (isRecord(value)) {
        for (const key of [
            "id",
            "product_id",
            "job_order_id",
            "work_center_id",
            "unit_id",
            "lot_id",
            "inventory_lot_id",
            "mm_lot_id",
            "jo_route_id",
            "jo_material_id",
            "jo_materials_reservation_id",
            "user_id",
            "version_id",
            "order_id",
            "detail_id",
            "branch_id",
            "department_id",
        ]) {
            const candidate = Number(value[key]);
            if (Number.isSafeInteger(candidate) && candidate > 0) return candidate;
        }
        return null;
    }
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function cleanText(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

export function round6(value: number): number {
    return Math.round((Number.isFinite(value) ? value : 0) * 1_000_000) / 1_000_000;
}

export function isActiveFlag(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    const normalized = String(value).trim().toLowerCase();
    return !["0", "false", "no", "inactive"].includes(normalized);
}

export function directusFileUuid(value: unknown): string | null {
    if (typeof value === "string") return cleanText(value);
    if (isRecord(value)) return cleanText(value.id);
    return null;
}

export function localFileProxyUrl(fileId: string | null | undefined): string | null {
    const id = cleanText(fileId);
    if (!id) return null;
    return `/api/manufacturing/shop-floor-and-quality/shop-floor-execution/files?id=${encodeURIComponent(id)}`;
}

export async function requireAuthenticatedUser(): Promise<
    { ok: true; user: AuthenticatedTerminalUser } | { ok: false; response: NextResponse }
> {
    const cookieStore = await cookies();
    const token =
        cookieStore.get(COOKIE_NAME)?.value ||
        cookieStore.get("vos_mm_springboot_token")?.value ||
        cookieStore.get("token")?.value;
    if (!token) {
        return {
            ok: false,
            response: NextResponse.json(
                { error: "Your session has expired. Please sign in again.", code: "AUTHENTICATION_REQUIRED" },
                { status: 401 }
            ),
        };
    }

    const springBase = process.env.SPRING_API_BASE_URL?.trim().replace(/\/+$/, "");
    if (!springBase) {
        return {
            ok: false,
            response: NextResponse.json(
                { error: "Authentication service is not configured.", code: "AUTH_SERVICE_UNAVAILABLE" },
                { status: 503 }
            ),
        };
    }

    try {
        const authRes = await fetch(`${springBase}/auth/me`, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            cache: "no-store",
        });
        if (authRes.status === 401 || authRes.status === 403) {
            return {
                ok: false,
                response: NextResponse.json(
                    { error: "Your session is invalid or has expired. Please sign in again.", code: "AUTHENTICATION_REQUIRED" },
                    { status: 401 }
                ),
            };
        }
        if (!authRes.ok) {
            return {
                ok: false,
                response: NextResponse.json(
                    { error: "Authentication service is temporarily unavailable.", code: "AUTH_SERVICE_UNAVAILABLE" },
                    { status: 503 }
                ),
            };
        }
        const payload = (await authRes.json().catch(() => null)) as DirectusRow | null;
        const data = (isRecord(payload?.data) ? payload?.data : payload) as DirectusRow | null;
        const userId = positiveInt(data?.id ?? data?.user_id);
        if (!userId) {
            return {
                ok: false,
                response: NextResponse.json(
                    { error: "Unable to verify the signed-in account.", code: "AUTHENTICATION_REQUIRED" },
                    { status: 401 }
                ),
            };
        }
        return { ok: true, user: { userId, token } };
    } catch {
        return {
            ok: false,
            response: NextResponse.json(
                { error: "Unable to reach the authentication service.", code: "AUTH_SERVICE_UNAVAILABLE" },
                { status: 503 }
            ),
        };
    }
}

export async function directusRows(
    collection: string,
    params: Record<string, string>,
    label: string
): Promise<DirectusRow[]> {
    const base = getDirectusBaseUrl();
    if (!base || !process.env.DIRECTUS_STATIC_TOKEN) {
        throw new TerminalApiError(500, `${label} failed: Directus configuration is missing.`);
    }
    const sp = new URLSearchParams({ limit: "-1", ...params });
    const res = await fetch(`${base}/items/${collection}?${sp.toString()}`, {
        headers: getDirectusHeaders(),
        cache: "no-store",
    });
    const payload = (await res.json().catch(() => null)) as { data?: unknown; errors?: Array<{ message?: string }> } | null;
    if (!res.ok || !Array.isArray(payload?.data)) {
        const detail = Array.isArray(payload?.errors)
            ? payload.errors.map((e) => e?.message).filter(Boolean).join(" ")
            : "";
        throw new TerminalApiError(res.status >= 500 ? 502 : res.status, `${label} failed (${res.status})${detail ? `: ${detail}` : ""}`);
    }
    return payload.data as DirectusRow[];
}

export async function directusOptionalRows(
    collection: string,
    params: Record<string, string>,
    label: string
): Promise<DirectusRow[]> {
    try {
        return await directusRows(collection, params, label);
    } catch (error) {
        console.warn(`[ShopFloorTerminal] Optional lookup failed (${label}):`, error);
        return [];
    }
}

export async function directusGetOne(
    collection: string,
    id: number | string,
    fields?: string,
    label = `Load ${collection}`
): Promise<DirectusRow | null> {
    const base = getDirectusBaseUrl();
    if (!base || !process.env.DIRECTUS_STATIC_TOKEN) {
        throw new TerminalApiError(500, `${label} failed: Directus configuration is missing.`);
    }
    const qs = fields ? `?fields=${encodeURIComponent(fields)}` : "";
    const res = await fetch(`${base}/items/${collection}/${encodeURIComponent(String(id))}${qs}`, {
        headers: getDirectusHeaders(),
        cache: "no-store",
    });
    if (res.status === 404) return null;
    const payload = (await res.json().catch(() => null)) as { data?: unknown; errors?: Array<{ message?: string }> } | null;
    if (!res.ok || !isRecord(payload?.data)) {
        const detail = Array.isArray(payload?.errors)
            ? payload.errors.map((e) => e?.message).filter(Boolean).join(" ")
            : "";
        throw new TerminalApiError(res.status >= 500 ? 502 : res.status, `${label} failed (${res.status})${detail ? `: ${detail}` : ""}`);
    }
    return payload.data;
}

export async function directusPost(
    collection: string,
    body: DirectusRow | DirectusRow[],
    label = `Create ${collection}`
): Promise<DirectusRow> {
    const base = getDirectusBaseUrl();
    if (!base || !process.env.DIRECTUS_STATIC_TOKEN) {
        throw new TerminalApiError(500, `${label} failed: Directus configuration is missing.`);
    }
    const res = await fetch(`${base}/items/${collection}`, {
        method: "POST",
        headers: getDirectusHeaders(),
        cache: "no-store",
        body: JSON.stringify(body),
    });
    const payload = (await res.json().catch(() => null)) as { data?: unknown; errors?: Array<{ message?: string }> } | null;
    if (!res.ok) {
        const detail = Array.isArray(payload?.errors)
            ? payload.errors.map((e) => e?.message).filter(Boolean).join(" ")
            : "";
        throw new TerminalApiError(res.status >= 500 ? 502 : res.status, `${label} failed (${res.status})${detail ? `: ${detail}` : ""}`);
    }
    return isRecord(payload?.data) ? payload.data : {};
}

export async function directusPatch(
    collection: string,
    id: number | string,
    body: Record<string, unknown>,
    label = `Update ${collection}`
): Promise<DirectusRow> {
    const base = getDirectusBaseUrl();
    if (!base || !process.env.DIRECTUS_STATIC_TOKEN) {
        throw new TerminalApiError(500, `${label} failed: Directus configuration is missing.`);
    }
    const res = await fetch(`${base}/items/${collection}/${encodeURIComponent(String(id))}`, {
        method: "PATCH",
        headers: getDirectusHeaders(),
        cache: "no-store",
        body: JSON.stringify(body),
    });
    const payload = (await res.json().catch(() => null)) as { data?: unknown; errors?: Array<{ message?: string }> } | null;
    if (!res.ok) {
        const detail = Array.isArray(payload?.errors)
            ? payload.errors.map((e) => e?.message).filter(Boolean).join(" ")
            : "";
        throw new TerminalApiError(res.status >= 500 ? 502 : res.status, `${label} failed (${res.status})${detail ? `: ${detail}` : ""}`);
    }
    return isRecord(payload?.data) ? payload.data : {};
}

export async function directusDelete(collection: string, id: number | string): Promise<void> {
    const base = getDirectusBaseUrl();
    if (!base || !process.env.DIRECTUS_STATIC_TOKEN) return;
    await fetch(`${base}/items/${collection}/${encodeURIComponent(String(id))}`, {
        method: "DELETE",
        headers: getDirectusHeaders(),
        cache: "no-store",
    }).catch(() => {});
}

export async function directusUploadFile(file: File, titlePrefix: string): Promise<string> {
    const baseUrls = getDirectusBaseUrls();
    const token = process.env.DIRECTUS_STATIC_TOKEN || "";
    if (!baseUrls.length || !token) {
        throw new TerminalApiError(500, "File storage is not configured.", "FILE_STORAGE_NOT_CONFIGURED");
    }

    const mime = (file.type || "").toLowerCase();
    const isVideo = mime.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogg)$/i.test(file.name || "");
    const maxBytes = isVideo ? 100 * 1024 * 1024 : 5 * 1024 * 1024;
    if (file.size <= 0 || file.size > maxBytes) {
        throw new TerminalApiError(
            422,
            `File "${file.name}" exceeds the allowed ${isVideo ? "100 MB video" : "5 MB image"} limit.`,
            "EVIDENCE_FILE_SIZE_INVALID"
        );
    }

    let lastStatus = 502;
    let lastError = "Failed to upload evidence file.";
    for (const baseUrl of baseUrls) {
        try {
            const fd = new FormData();
            fd.set("title", `${titlePrefix} - ${file.name || "evidence"}`);
            fd.set("file", file, file.name || "evidence");
            const res = await fetch(`${baseUrl}/files`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
                body: fd,
            });
            const payload = (await res.json().catch(() => null)) as { data?: { id?: string }; errors?: Array<{ message?: string }> } | null;
            if (res.ok && payload?.data?.id) {
                return String(payload.data.id);
            }
            lastStatus = res.status >= 500 ? 502 : res.status;
            lastError = payload?.errors?.map((e) => e?.message).filter(Boolean).join(" ") || lastError;
        } catch (err) {
            lastError = err instanceof Error ? err.message : lastError;
        }
    }
    throw new TerminalApiError(lastStatus, lastError, "EVIDENCE_UPLOAD_FAILED");
}

export async function directusDeleteFile(fileId: string): Promise<void> {
    const base = getDirectusBaseUrl();
    const token = process.env.DIRECTUS_STATIC_TOKEN || "";
    if (!base || !token || !fileId) return;
    await fetch(`${base}/files/${encodeURIComponent(fileId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
}

export async function directusStreamAsset(fileId: string, rangeHeader: string | null): Promise<Response> {
    const baseUrls = getDirectusBaseUrls();
    const token = process.env.DIRECTUS_STATIC_TOKEN || "";
    if (!baseUrls.length || !token) {
        return NextResponse.json(
            { error: "File storage is not configured.", code: "FILE_STORAGE_NOT_CONFIGURED" },
            { status: 500 }
        );
    }

    let lastResponse: Response | null = null;
    for (const baseUrl of baseUrls) {
        try {
            const reqHeaders = new Headers({ Authorization: `Bearer ${token}` });
            if (rangeHeader) reqHeaders.set("range", rangeHeader);
            const res = await fetch(`${baseUrl}/assets/${encodeURIComponent(fileId)}`, {
                headers: reqHeaders,
                cache: "no-store",
            });
            if (res.ok || res.status === 416) {
                const resHeaders = new Headers();
                for (const h of [
                    "accept-ranges",
                    "cache-control",
                    "content-disposition",
                    "content-length",
                    "content-range",
                    "content-type",
                    "etag",
                    "last-modified",
                ]) {
                    const val = res.headers.get(h);
                    if (val) resHeaders.set(h, val);
                }
                return new Response(res.body, { status: res.status, headers: resHeaders });
            }
            lastResponse = res;
        } catch {
            // Try next configured Directus URL if present
        }
    }

    return NextResponse.json(
        { error: "Unable to retrieve the requested file.", code: "FILE_READ_FAILED" },
        { status: lastResponse ? (lastResponse.status >= 500 ? 502 : lastResponse.status) : 502 }
    );
}

export interface SpringMovementRow {
    movement_id: number | null;
    movement_key: string | null;
    product_id: number;
    branch_id: number | null;
    mm_lot_id: number | null;
    inventory_lot_id: number | null;
    batch_no: string | null;
    transaction_type: string | null;
    movement_type: string | null;
    movement_direction: string | null;
    source_module: string | null;
    source_document_id: number | null;
    source_document_no: string | null;
    quantity: number;
    quantity_in: number;
    quantity_out: number;
    expiry_date: string | null;
    manufacturing_date: string | null;
    remarks: string | null;
    created_at: string | null;
    created_by: number | null;
}

export async function fetchSpringInventoryMovements(
    filters: { referenceId?: number; branch?: number; product?: number },
    bearerToken: string
): Promise<SpringMovementRow[]> {
    const springBase = process.env.SPRING_API_BASE_URL?.trim().replace(/\/+$/, "");
    if (!springBase) {
        throw new TerminalApiError(503, "Inventory movements service is not configured.");
    }

    const params = new URLSearchParams();
    if (filters.referenceId) params.set("referenceId", String(filters.referenceId));
    if (filters.branch) params.set("branch", String(filters.branch));
    if (filters.product) params.set("product", String(filters.product));

    const hasServerFilter = params.size > 0;
    const endpoint = hasServerFilter ? "/api/mm-inventory-movements/filter" : "/api/mm-inventory-movements/all";
    const url = `${springBase}${endpoint}${hasServerFilter ? `?${params.toString()}` : ""}`;
    const res = await fetch(url, {
        headers: {
            Authorization: `Bearer ${bearerToken}`,
            Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(SPRING_TIMEOUT_MS),
    });

    const payload = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
        throw new TerminalApiError(
            res.status >= 500 ? 502 : res.status,
            `Failed to load inventory movements (${res.status}).`
        );
    }

    const list: DirectusRow[] = Array.isArray(payload)
        ? payload.filter(isRecord)
        : isRecord(payload) && Array.isArray(payload.data)
            ? payload.data.filter(isRecord)
            : isRecord(payload) && Array.isArray(payload.content)
                ? payload.content.filter(isRecord)
                : [];

    return list.map((raw) => {
        const qtyIn = Number(raw.quantityIn ?? raw.quantity_in ?? 0) || 0;
        const qtyOut = Number(raw.quantityOut ?? raw.quantity_out ?? 0) || 0;
        const dir = String(raw.movementDirection ?? raw.movement_direction ?? "").toUpperCase();
        const signedQty =
            raw.quantity !== undefined && raw.quantity !== null && Number.isFinite(Number(raw.quantity))
                ? Number(raw.quantity)
                : dir === "OUT"
                    ? -Math.abs(qtyOut)
                    : qtyIn - qtyOut;

        return {
            movement_id: positiveInt(raw.movementId ?? raw.movement_id),
            movement_key: cleanText(raw.movementKey ?? raw.movement_key),
            product_id: positiveInt(raw.productId ?? raw.product_id) || 0,
            branch_id: positiveInt(raw.branchId ?? raw.branch_id),
            mm_lot_id: positiveInt(raw.mmLotId ?? raw.mm_lot_id ?? raw.lotId ?? raw.lot_id),
            inventory_lot_id: positiveInt(raw.inventoryLotId ?? raw.inventory_lot_id),
            batch_no: cleanText(raw.batchNo ?? raw.batch_no),
            transaction_type: cleanText(raw.transactionType ?? raw.transaction_type),
            movement_type: cleanText(raw.movementDirection ?? raw.movement_direction),
            movement_direction: cleanText(raw.movementDirection ?? raw.movement_direction),
            source_module: cleanText(raw.sourceModule ?? raw.source_module),
            source_document_id: positiveInt(raw.referenceId ?? raw.reference_id ?? raw.source_document_id),
            source_document_no: cleanText(raw.referenceNo ?? raw.reference_no ?? raw.source_document_no),
            quantity: signedQty,
            quantity_in: qtyIn,
            quantity_out: qtyOut,
            expiry_date: cleanText(raw.expirationDate ?? raw.expiration_date ?? raw.expiryDate ?? raw.expiry_date),
            manufacturing_date: cleanText(raw.manufacturingDate ?? raw.manufacturing_date),
            remarks: cleanText(raw.remarks),
            created_at: cleanText(raw.transactionDate ?? raw.transaction_date ?? raw.postedAt ?? raw.posted_at ?? raw.created_at),
            created_by: positiveInt(raw.postedBy ?? raw.posted_by ?? raw.created_by),
        };
    });
}

export interface SpringBatchOnhandRow {
    product_id: number;
    branch_id: number | null;
    mm_lot_id: number | null;
    inventory_lot_id: number | null;
    batch_no: string | null;
    inventory_condition: string | null;
    onhand_quantity: number;
    expiration_date: string | null;
    manufacturing_date: string | null;
}

export async function fetchSpringBatchOnhand(
    filters: { branch?: number; product?: number; inventoryCondition?: string },
    bearerToken: string
): Promise<SpringBatchOnhandRow[]> {
    const springBase = process.env.SPRING_API_BASE_URL?.trim().replace(/\/+$/, "");
    if (!springBase) {
        throw new TerminalApiError(503, "Batch on-hand service is not configured.");
    }

    const params = new URLSearchParams();
    if (filters.branch) params.set("branch", String(filters.branch));
    if (filters.product) params.set("product", String(filters.product));
    if (filters.inventoryCondition) params.set("inventoryCondition", filters.inventoryCondition);

    const hasServerFilter = params.size > 0;
    const endpoint = hasServerFilter ? "/api/mm-batch-onhand/filter" : "/api/mm-batch-onhand/all";
    const url = `${springBase}${endpoint}${hasServerFilter ? `?${params.toString()}` : ""}`;

    const res = await fetch(url, {
        headers: {
            Authorization: `Bearer ${bearerToken}`,
            Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(SPRING_TIMEOUT_MS),
    });

    const payload = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
        throw new TerminalApiError(
            res.status >= 500 ? 502 : res.status,
            `Failed to load batch on-hand stock (${res.status}).`
        );
    }

    const list: DirectusRow[] = Array.isArray(payload)
        ? payload.filter(isRecord)
        : isRecord(payload) && Array.isArray(payload.data)
            ? payload.data.filter(isRecord)
            : isRecord(payload) && Array.isArray(payload.content)
                ? payload.content.filter(isRecord)
                : [];

    return list.map((raw) => ({
        product_id: positiveInt(raw.productId ?? raw.product_id) || 0,
        branch_id: positiveInt(raw.branchId ?? raw.branch_id),
        mm_lot_id: positiveInt(raw.mmLotId ?? raw.mm_lot_id ?? raw.lotId ?? raw.lot_id),
        inventory_lot_id: positiveInt(raw.inventoryLotId ?? raw.inventory_lot_id),
        batch_no: cleanText(raw.batchNo ?? raw.batch_no),
        inventory_condition: cleanText(raw.inventoryCondition ?? raw.inventory_condition),
        onhand_quantity: Number(raw.onhandQuantity ?? raw.onhand_quantity ?? raw.availableQuantity ?? raw.available_quantity ?? 0) || 0,
        expiration_date: cleanText(raw.expirationDate ?? raw.expiration_date ?? raw.expiryDate ?? raw.expiry_date),
        manufacturing_date: cleanText(raw.manufacturingDate ?? raw.manufacturing_date),
    }));
}

export function classifyInventoryPolicy(productTypeName: string | null, inventoryType: string | null): "FEFO" | "FIFO" {
    const combined = `${productTypeName || ""} ${inventoryType || ""}`.toLowerCase();
    return combined.includes("packag") ? "FIFO" : "FEFO";
}

export async function fetchProductsDescriptionMap(productIds?: number[]): Promise<Map<number, ProductDescriptionMeta>> {
    const uniqueIds = productIds
        ? [...new Set(productIds.filter((id) => Number.isSafeInteger(id) && id > 0))]
        : [];
    const params: Record<string, string> = {
        fields: "product_id,product_code,description,product_type,inventory_type,unit_of_measurement.unit_shortcut",
    };
    if (productIds) {
        if (uniqueIds.length === 0) return new Map();
        params["filter[product_id][_in]"] = uniqueIds.join(",");
    }

    const [productRows, typeRows] = await Promise.all([
        directusOptionalRows("products", params, "Fetch product descriptions"),
        directusOptionalRows("product_type", { fields: "id,name" }, "Fetch product types"),
    ]);

    const typeMap = new Map<number, string>();
    for (const row of typeRows) {
        const id = positiveInt(row.id ?? row.product_type_id);
        const name = cleanText(row.name ?? row.product_type_name);
        if (id && name) typeMap.set(id, name);
    }

    const map = new Map<number, ProductDescriptionMeta>();
    for (const row of productRows) {
        const productId = positiveInt(row.product_id);
        if (!productId) continue;
        const productTypeId = positiveInt(row.product_type);
        const productTypeName = productTypeId ? typeMap.get(productTypeId) || null : null;
        const inventoryType = cleanText(row.inventory_type);
        const uom = isRecord(row.unit_of_measurement) ? row.unit_of_measurement : null;
        map.set(productId, {
            productId,
            description: cleanText(row.description),
            productCode: cleanText(row.product_code),
            productTypeId,
            productTypeName,
            inventoryType,
            unitShortcut: cleanText(uom?.unit_shortcut),
            policy: classifyInventoryPolicy(productTypeName, inventoryType),
        });
    }
    return map;
}

export async function fetchRouteManpowerMap(
    versionIds: number[]
): Promise<{ byRoutingId: Map<number, number>; byVersionSequence: Map<string, number> }> {
    const uniqueVersionIds = [...new Set(versionIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
    const byRoutingId = new Map<number, number>();
    const byVersionSequence = new Map<string, number>();
    if (uniqueVersionIds.length === 0) {
        return { byRoutingId, byVersionSequence };
    }

    const rows = await directusOptionalRows(
        "manufacturing_routes",
        {
            "filter[version_id][_in]": uniqueVersionIds.join(","),
            fields: "route_id,version_id,sequence_order,default_manpower",
        },
        "Fetch manufacturing route manpower requirements"
    );

    for (const row of rows) {
        const routeId = positiveInt(row.route_id);
        const versionId = positiveInt(row.version_id);
        const seq = Number(row.sequence_order || 0);
        const manpower = Math.max(1, Number(row.default_manpower || 1));
        if (routeId) byRoutingId.set(routeId, manpower);
        if (versionId && seq > 0) byVersionSequence.set(`${versionId}:${seq}`, manpower);
    }
    return { byRoutingId, byVersionSequence };
}

export async function fetchActiveRunningOperators(): Promise<ActiveRunningOperatorInfo[]> {
    const runningRows = await directusOptionalRows(
        "manufacturing_job_order_route_operators",
        {
            "filter[started_at][_nnull]": "true",
            "filter[stopped_at][_null]": "true",
            fields: "jo_route_operator_id,jo_route_id,operator_id,started_at,is_active",
        },
        "Fetch active running operator timers"
    );

    const activeRows = runningRows.filter((row) => isActiveFlag(row.is_active));
    if (activeRows.length === 0) return [];

    const routeIds = [...new Set(activeRows.map((r) => positiveInt(r.jo_route_id)).filter((id): id is number => id !== null))];
    const routes = routeIds.length > 0
        ? await directusOptionalRows(
            "manufacturing_job_order_routes",
            { "filter[jo_route_id][_in]": routeIds.join(","), fields: "jo_route_id,job_order_id,operation_id" },
            "Fetch routes for active timers"
        )
        : [];

    const jobOrderIds = [...new Set(routes.map((r) => positiveInt(r.job_order_id)).filter((id): id is number => id !== null))];
    const operationIds = [...new Set(routes.map((r) => positiveInt(r.operation_id)).filter((id): id is number => id !== null))];

    const [jobOrders, operations] = await Promise.all([
        jobOrderIds.length > 0
            ? directusOptionalRows(
                "manufacturing_job_orders",
                { "filter[job_order_id][_in]": jobOrderIds.join(","), fields: "job_order_id,job_order_no" },
                "Fetch job orders for active timers"
            )
            : Promise.resolve([]),
        operationIds.length > 0
            ? directusOptionalRows(
                "manufacturing_operations",
                { "filter[id][_in]": operationIds.join(","), fields: "id,operation_name" },
                "Fetch operations for active timers"
            )
            : Promise.resolve([]),
    ]);

    const joNoMap = new Map<number, string>();
    for (const jo of jobOrders) {
        const id = positiveInt(jo.job_order_id);
        const no = cleanText(jo.job_order_no);
        if (id && no) joNoMap.set(id, no);
    }
    const opNameMap = new Map<number, string>();
    for (const op of operations) {
        const id = positiveInt(op.id);
        const name = cleanText(op.operation_name);
        if (id && name) opNameMap.set(id, name);
    }
    const routeMap = new Map<number, { jobOrderId: number | null; operationId: number | null }>();
    for (const rt of routes) {
        const id = positiveInt(rt.jo_route_id);
        if (id) {
            routeMap.set(id, {
                jobOrderId: positiveInt(rt.job_order_id),
                operationId: positiveInt(rt.operation_id),
            });
        }
    }

    return activeRows
        .map((row): ActiveRunningOperatorInfo | null => {
            const routeOperatorId = positiveInt(row.jo_route_operator_id);
            const taskId = positiveInt(row.jo_route_id);
            const operatorId = positiveInt(row.operator_id);
            const startedAt = normalizeUtcOrLegacyTimestamp(row.started_at);
            if (!routeOperatorId || !taskId || !operatorId || !startedAt) return null;
            const rt = routeMap.get(taskId);
            const jobOrderId = rt?.jobOrderId ?? null;
            const opId = rt?.operationId ?? null;
            return {
                routeOperatorId,
                taskId,
                operatorId,
                startedAt,
                jobOrderId,
                jobOrderNo: jobOrderId ? joNoMap.get(jobOrderId) ?? null : null,
                stepName: opId ? opNameMap.get(opId) ?? null : null,
            };
        })
        .filter((item): item is ActiveRunningOperatorInfo => item !== null);
}

export async function fetchBreakdownTickets(options?: {
    workCenterIds?: number[];
    assetIds?: number[];
    openOnly?: boolean;
}): Promise<BreakdownTicketSummary[]> {
    const params: Record<string, string> = {
        fields: [
            "id",
            "ticket_no",
            "asset_id",
            "work_center_id",
            "stage",
            "category",
            "severity",
            "description",
            "production_stopped",
            "reported_by_name",
            "technician_name",
            "action_taken",
            "sfe_yield_at_halt",
            "sfe_route_code",
            "sfe_source_history_id",
            "reported_at",
            "resolved_at",
        ].join(","),
        sort: "-reported_at",
    };
    if (options?.openOnly) {
        params["filter[stage][_neq]"] = "resolved";
    }

    const rows = await directusOptionalRows("mm_breakdown_tickets", params, "Fetch machine breakdown tickets");
    const wcSet = options?.workCenterIds?.length ? new Set(options.workCenterIds) : null;
    const assetSet = options?.assetIds?.length ? new Set(options.assetIds) : null;

    return rows
        .map((row): BreakdownTicketSummary | null => {
            const id = positiveInt(row.id);
            const assetId = positiveInt(row.asset_id);
            if (!id || !assetId) return null;
            const workCenterId = positiveInt(row.work_center_id);
            if (wcSet || assetSet) {
                const matchWc = workCenterId ? wcSet?.has(workCenterId) : false;
                const matchAsset = assetSet?.has(assetId) ?? false;
                if (!matchWc && !matchAsset) return null;
            }
            const stage = cleanText(row.stage) || "reported";
            const isOpen = stage.toLowerCase() !== "resolved";
            if (options?.openOnly && !isOpen) return null;
            return {
                id,
                ticketNo: cleanText(row.ticket_no) || "-",
                assetId,
                workCenterId,
                stage,
                category: cleanText(row.category) || "-",
                severity: cleanText(row.severity) || "-",
                description: cleanText(row.description) || "-",
                productionStopped: Boolean(Number(row.production_stopped ?? 1)),
                reportedByName: cleanText(row.reported_by_name) || "-",
                technicianName: cleanText(row.technician_name),
                actionTaken: cleanText(row.action_taken),
                sfeYieldAtHalt:
                    row.sfe_yield_at_halt !== null && row.sfe_yield_at_halt !== undefined
                        ? Number(row.sfe_yield_at_halt)
                        : null,
                sfeRouteCode: cleanText(row.sfe_route_code),
                sfeSourceHistoryId: positiveInt(row.sfe_source_history_id),
                reportedAt: cleanText(row.reported_at) || "",
                resolvedAt: cleanText(row.resolved_at),
                isOpen,
            };
        })
        .filter((item): item is BreakdownTicketSummary => item !== null);
}

/**
 * Parses a UTC timestamp (naive SQL or offset-bearing ISO) into an ISO string.
 */
export function normalizeUtcOrLegacyTimestamp(value: unknown): string | null {
    const raw = cleanText(value);
    if (!raw) return null;
    const parsed = parseUtc(raw);
    return parsed ? parsed.toISOString() : raw;
}

export function errorToNextResponse(error: unknown, fallbackMessage: string): NextResponse {
    if (error instanceof TerminalApiError) {
        return NextResponse.json(
            {
                error: error.message,
                ...(error.code ? { code: error.code } : {}),
                ...(error.details ? { details: error.details } : {}),
            },
            { status: error.status }
        );
    }
    return NextResponse.json(
        { error: error instanceof Error ? error.message : fallbackMessage },
        { status: 500 }
    );
}
