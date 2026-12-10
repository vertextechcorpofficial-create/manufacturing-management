import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { isValidTimeZone, parseUtc } from "@/lib/datetime";
import { formatPhtDateTime, parsePhtDateTime } from "@/app/api/manufacturing/directus-api";

export const COOKIE_NAME = "vos_mm_access_token";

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

type DirectusRow = Record<string, unknown>;

export function getDirectusBaseUrl(): string {
    const raw =
        process.env.DIRECTUS_URL ||
        process.env.NEXT_PUBLIC_DIRECTUS_URL ||
        process.env.NEXT_PUBLIC_API_BASE_URL ||
        "";
    return raw.trim().replace(/\/+$/, "");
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

export function positiveInt(value: unknown): number | null {
    if (value && typeof value === "object") {
        const rec = value as Record<string, unknown>;
        for (const key of ["id", "product_id", "job_order_id", "work_center_id", "unit_id", "lot_id", "jo_route_id", "user_id"]) {
            const candidate = Number(rec[key]);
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

export async function requireAuthenticatedUser(): Promise<
    { ok: true; user: AuthenticatedTerminalUser } | { ok: false; response: NextResponse }
> {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;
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
        const payload = (await authRes.json().catch(() => null)) as Record<string, unknown> | null;
        const data = (payload?.data ?? payload) as Record<string, unknown> | null;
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
        throw new Error(`${label} failed: Directus configuration is missing.`);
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
        throw new Error(`${label} failed (${res.status})${detail ? `: ${detail}` : ""}`);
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

export async function fetchConfiguredTimeZone(): Promise<string | null> {
    const rows = await directusOptionalRows(
        "general_setting",
        {
            "filter[setting_key][_in]": "time_zone,timezone",
            fields: "setting_key,setting_value",
            limit: "5",
        },
        "Fetch configured timezone"
    );
    const preferred =
        rows.find((r) => String(r.setting_key || "").trim() === "time_zone") ||
        rows.find((r) => String(r.setting_key || "").trim() === "timezone");
    const val = cleanText(preferred?.setting_value);
    return val && isValidTimeZone(val) ? val : null;
}

export function classifyInventoryPolicy(productTypeName: string | null, inventoryType: string | null): "FEFO" | "FIFO" {
    const combined = `${productTypeName || ""} ${inventoryType || ""}`.toLowerCase();
    if (combined.includes("packag")) {
        return "FIFO";
    }
    return "FEFO";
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
        directusOptionalRows("product_type", { fields: "product_type_id,product_type_name" }, "Fetch product types"),
    ]);

    const typeMap = new Map<number, string>();
    for (const row of typeRows) {
        const id = positiveInt(row.product_type_id ?? row.id);
        const name = cleanText(row.product_type_name ?? row.name);
        if (id && name) typeMap.set(id, name);
    }

    const map = new Map<number, ProductDescriptionMeta>();
    for (const row of productRows) {
        const productId = positiveInt(row.product_id);
        if (!productId) continue;
        const productTypeId = positiveInt(row.product_type);
        const productTypeName = productTypeId ? typeMap.get(productTypeId) || null : null;
        const inventoryType = cleanText(row.inventory_type);
        const uom = row.unit_of_measurement as Record<string, unknown> | null | undefined;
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

    const activeRows = runningRows.filter((row) => {
        const val = String(row.is_active ?? "1").trim().toLowerCase();
        return !["0", "false", "no", "inactive"].includes(val);
    });

    if (activeRows.length === 0) return [];

    const routeIds = [...new Set(activeRows.map((r) => positiveInt(r.jo_route_id)).filter((id): id is number => id !== null))];
    const routes = routeIds.length > 0
        ? await directusOptionalRows(
            "manufacturing_job_order_routes",
            {
                "filter[jo_route_id][_in]": routeIds.join(","),
                fields: "jo_route_id,job_order_id,operation_id",
            },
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
            const startedAt = normalizeLegacyPhtToUtcIso(row.started_at);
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
                sfeYieldAtHalt: row.sfe_yield_at_halt !== null && row.sfe_yield_at_halt !== undefined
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
 * Normalizes timestamps written by legacy PHT wall-clock handlers (`formatPhtDateTime`)
 * into explicit UTC ISO strings so every frontend view using `@/lib/datetime` (`parseUtc`
 * and `formatInZone`) displays the exact instant in `general_setting.time_zone` without
 * double-shifting by +8 hours. Offset-bearing values keep their exact UTC instant.
 */
export function normalizeLegacyPhtToUtcIso(value: unknown): string | null {
    const raw = cleanText(value);
    if (!raw) return null;
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
        const parsed = parseUtc(raw);
        return parsed ? parsed.toISOString() : raw;
    }
    const ms = parsePhtDateTime(raw);
    if (ms === null || !Number.isFinite(ms)) return raw;
    return new Date(ms).toISOString();
}

/**
 * Converts a UTC timestamp sent by our frontend (`POST keep utc`) into the naive PHT
 * wall-clock format expected only by legacy `route-operators` (`normalizePhtInput`).
 */
export function utcInputToLegacyPhtSql(value: unknown): string | null {
    const parsed = parseUtc(value);
    if (!parsed) return null;
    return formatPhtDateTime(parsed);
}

export function buildInternalRequest(source: Request, urlPath: string, init?: RequestInit): Request {
    const origin = new URL(source.url).origin;
    const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
    const headers = new Headers();

    const forwardCookie = source.headers.get("cookie");
    const forwardAuth = source.headers.get("authorization");
    if (forwardCookie) headers.set("cookie", forwardCookie);
    if (forwardAuth) headers.set("authorization", forwardAuth);

    if (init?.headers) {
        const override = new Headers(init.headers);
        override.forEach((val, key) => {
            headers.set(key, val);
        });
    } else if (!isFormData) {
        const ct = source.headers.get("content-type");
        if (ct) headers.set("content-type", ct);
    }

    if (isFormData) {
        headers.delete("content-type");
        headers.delete("content-length");
    }

    return new Request(`${origin}${urlPath}`, {
        method: init?.method || source.method,
        headers,
        body: init?.body,
    });
}
