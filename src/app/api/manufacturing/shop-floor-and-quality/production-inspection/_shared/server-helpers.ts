import { cookies } from "next/headers";
import { isValidTimeZone, nowUtcSql } from "@/lib/datetime";
import {
    ACTIVE_QA_JOB_ORDER_STATUS,
    CLOSED_JOB_ORDER_STATUS,
    DISPOSITION_OPTIONS,
    INSPECTABLE_JOB_ORDER_STATUSES,
    isInspectableJobOrderStatus,
    POST_INSPECTION_JOB_ORDER_STATUS,
    PRODUCTION_STAGE_CODES,
    type InspectionDisposition,
    type ProductionStageCode,
    type QueueStatusView,
} from "@/modules/manufacturing-management/shop-floor-and-quality/production-inspection/constants";
import type {
    ApproverOption,
    CheckKind,
    ControlTag,
    DefectClass,
    EligibleTemplateCandidate,
    FilterLookupOption,
    InspectionRunLineRecord,
    InspectionRunRecord,
    JobOrderHubResponse,
    JobOrderInspectionState,
    JobOrderQueueRow,
    JobOrderRouteItem,
    ProductionInspectionQueueResponse,
    QARecordFields,
    QASamplingConfig,
    SamplingLevel,
    SamplingMode,
    ShiftOutputItem,
    SpecialCharacteristic,
    SubmitInspectionRunPayload,
    SubmitInspectionRunResponse,
    TemplateParameterSnapshot,
    TemplateSectionSnapshot,
} from "@/modules/manufacturing-management/shop-floor-and-quality/production-inspection/types";
import {
    calculateSamplingPlan,
    computeRunVerdict,
    evaluateLineVerdict,
    getSampleLockReason,
    isCompletingDisposition,
    isFixedSamplingMode,
    quantitiesMatchTotal,
    todayInZone,
    yymmInZone,
} from "@/modules/manufacturing-management/shop-floor-and-quality/production-inspection/utils/iso2859";

const DIRECTUS_URL = (process.env.DIRECTUS_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "").replace(/\/+$/, "");
const DIRECTUS_TOKEN = process.env.DIRECTUS_STATIC_TOKEN || "";
const SPRING_API_BASE = (process.env.SPRING_API_BASE_URL || "").replace(/\/+$/, "");

const ALLOWED_MODULE_SLUGS = new Set([
    "production-inspection",
    "manufacturing-qa",
    "manufacturing-job-order-inspection-qa",
    "job-order-inspection-qa",
    "inspection-qa",
    "qa-template",
    "qa-template-list",
    "qa",
    "quality-assurance",
]);

const ALLOWED_MODULE_PATHS = [
    "/mm/shop-floor-and-quality/production-inspection",
    "/mm/manufacturing-qa",
    "/mm/manufacturing-job-order-inspection-qa",
    "/mm/shop-floor-and-quality/qa-template",
];

export class ProductionInspectionApiError extends Error {
    constructor(
        message: string,
        readonly status: number = 500,
        readonly code: string = "PRODUCTION_INSPECTION_ERROR",
        readonly meta?: Record<string, unknown>
    ) {
        super(message);
        this.name = "ProductionInspectionApiError";
    }
}

export interface AuthenticatedActor {
    userId: number;
    fullName: string;
    isAdmin: boolean;
    canVoid: boolean;
}

function directusHeaders(): Record<string, string> {
    const h: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json",
    };
    if (DIRECTUS_TOKEN) {
        h.Authorization = `Bearer ${DIRECTUS_TOKEN}`;
    }
    return h;
}

function extractDirectusError(payload: unknown, fallback: string): string {
    if (payload && typeof payload === "object") {
        const rec = payload as Record<string, unknown>;
        if (Array.isArray(rec.errors) && rec.errors.length > 0) {
            const first = rec.errors[0];
            if (first && typeof first === "object" && typeof (first as Record<string, unknown>).message === "string") {
                return String((first as Record<string, unknown>).message);
            }
        }
        if (typeof rec.error === "string" && rec.error.trim()) return rec.error.trim();
        if (typeof rec.message === "string" && rec.message.trim()) return rec.message.trim();
    }
    return fallback;
}

export async function directusRequest<T>(
    pathname: string,
    init: RequestInit = {},
    operation = "Directus request"
): Promise<T> {
    if (!DIRECTUS_URL) {
        throw new ProductionInspectionApiError("DIRECTUS_URL is not configured.", 500, "CONFIG_MISSING");
    }

    let response: Response;
    try {
        response = await fetch(`${DIRECTUS_URL}${pathname}`, {
            ...init,
            headers: {
                ...directusHeaders(),
                ...(init.headers || {}),
            },
            cache: "no-store",
        });
    } catch (error) {
        throw new ProductionInspectionApiError(
            `${operation} failed: could not reach Directus (${error instanceof Error ? error.message : String(error)})`,
            502,
            "DIRECTUS_UNREACHABLE"
        );
    }

    const rawText = await response.text();
    let parsed: unknown = null;
    try {
        parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
        parsed = null;
    }

    if (!response.ok) {
        const message = extractDirectusError(parsed, `Directus returned HTTP ${response.status}`);
        throw new ProductionInspectionApiError(
            `${operation} failed: ${message}`,
            response.status >= 400 && response.status < 500 ? response.status : 502,
            "DIRECTUS_ERROR"
        );
    }

    if (parsed && typeof parsed === "object" && "data" in parsed) {
        return (parsed as { data: T }).data;
    }
    return parsed as T;
}

export async function directusReadByIds(
    collection: string,
    filterField: string,
    ids: number[],
    fields: string,
    operation: string,
    extraParams: Record<string, string> = {}
): Promise<Record<string, unknown>[]> {
    const uniqueIds = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))];
    if (uniqueIds.length === 0) return [];

    const batches: number[][] = [];
    for (let i = 0; i < uniqueIds.length; i += 100) {
        batches.push(uniqueIds.slice(i, i + 100));
    }

    const rows: Record<string, unknown>[] = [];
    for (let i = 0; i < batches.length; i += 4) {
        const results = await Promise.all(
            batches.slice(i, i + 4).map((batch) => {
                const params = new URLSearchParams({
                    [`filter[${filterField}][_in]`]: batch.join(","),
                    fields,
                    limit: "-1",
                    ...extraParams,
                });
                return directusRequest<Record<string, unknown>[]>(
                    `/items/${collection}?${params.toString()}`,
                    {},
                    operation
                );
            })
        );
        for (const list of results) {
            if (Array.isArray(list)) rows.push(...list);
        }
    }
    return rows;
}

export function relationId(value: unknown, keys: string[] = ["id"]): number | null {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "object") {
        const obj = value as Record<string, unknown>;
        for (const k of keys) {
            const nested = relationId(obj[k], keys);
            if (nested !== null) return nested;
        }
        return null;
    }
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function toBool(value: unknown, defaultValue = false): boolean {
    if (value === null || value === undefined) return defaultValue;
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    if (typeof value === "string") {
        const v = value.trim().toLowerCase();
        if (v === "1" || v === "true" || v === "yes") return true;
        if (v === "0" || v === "false" || v === "no") return false;
    }
    return defaultValue;
}

export function numOrZero(value: unknown): number {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
}

export function nullableNum(value: unknown): number | null {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

export function textOrEmpty(value: unknown): string {
    if (value === null || value === undefined) return "";
    return String(value).trim();
}

export function textOrDash(value: unknown): string {
    const t = textOrEmpty(value);
    return t || "-";
}

export function requireUtcNow(): string {
    const utc = nowUtcSql();
    if (!utc) {
        throw new ProductionInspectionApiError("Could not compute a valid UTC timestamp.", 500, "CLOCK_ERROR");
    }
    return utc;
}

export async function fetchConfiguredTimeZone(): Promise<string | null> {
    try {
        const rows = await directusRequest<Array<{ setting_key?: string; setting_value?: string }>>(
            `/items/general_setting?filter[setting_key][_in]=time_zone,timezone&limit=5`,
            {},
            "Fetch timezone setting"
        );
        const list = Array.isArray(rows) ? rows : [];
        const preferred = list.find((r) => r.setting_key === "time_zone") || list.find((r) => r.setting_key === "timezone");
        const val = typeof preferred?.setting_value === "string" ? preferred.setting_value.trim() : "";
        return isValidTimeZone(val) ? val : null;
    } catch {
        return null;
    }
}

function isAdminRoleValue(role: unknown, isAdminFlag: unknown): boolean {
    if (toBool(isAdminFlag, false)) return true;
    const raw =
        role && typeof role === "object"
            ? (role as Record<string, unknown>).name ?? (role as Record<string, unknown>).code
            : role;
    return String(raw ?? "").trim().toUpperCase() === "ADMIN";
}

function isQaSupervisorRole(role: unknown): boolean {
    const raw =
        role && typeof role === "object"
            ? (role as Record<string, unknown>).name ?? (role as Record<string, unknown>).code
            : role;
    const norm = String(raw ?? "").trim().toUpperCase();
    return norm.includes("ADMIN") || norm.includes("QA") || norm.includes("QUALITY") || norm.includes("SUPERVISOR") || norm.includes("MANAGER");
}

/**
 * Verifies the user's session via Spring Boot `/auth/me` (signature + expiry)
 * and checks Directus user role / module authorization.
 */
export async function requireProductionInspectionAccess(): Promise<AuthenticatedActor> {
    const cookieStore = await cookies();
    const token = cookieStore.get("vos_mm_access_token")?.value?.trim();
    if (!token) {
        throw new ProductionInspectionApiError(
            "Authentication is required. Please sign in again.",
            401,
            "AUTHENTICATION_REQUIRED"
        );
    }

    if (!SPRING_API_BASE) {
        throw new ProductionInspectionApiError(
            "Authentication service is not configured.",
            503,
            "AUTH_SERVICE_UNCONFIGURED"
        );
    }

    let authRes: Response;
    try {
        authRes = await fetch(`${SPRING_API_BASE}/auth/me`, {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/json",
            },
            cache: "no-store",
            signal: AbortSignal.timeout(12_000),
        });
    } catch {
        throw new ProductionInspectionApiError(
            "Authentication service could not be reached.",
            503,
            "AUTH_SERVICE_UNAVAILABLE"
        );
    }

    if (authRes.status === 401 || authRes.status === 403) {
        throw new ProductionInspectionApiError(
            "Your session is invalid or has expired. Please sign in again.",
            401,
            "SESSION_EXPIRED"
        );
    }
    if (!authRes.ok) {
        throw new ProductionInspectionApiError(
            "Authentication service returned an unexpected error.",
            503,
            "AUTH_SERVICE_ERROR"
        );
    }

    const authBody = (await authRes.json().catch(() => null)) as Record<string, unknown> | null;
    const authUser = (
        authBody && typeof authBody.data === "object" && authBody.data ? authBody.data : authBody
    ) as Record<string, unknown> | null;

    const userId = relationId(authUser?.id ?? authUser?.user_id, ["id", "user_id"]);
    if (!userId) {
        throw new ProductionInspectionApiError("Unable to verify the signed-in user.", 401, "AUTHENTICATION_REQUIRED");
    }

    const [directusUser, accessRows] = await Promise.all([
        directusRequest<Record<string, unknown>>(
            `/items/user/${userId}?fields=user_id,user_fname,user_lname,role,isAdmin`,
            {},
            "Load user profile"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/user_access_modules?filter[user_id][_eq]=${userId}&fields=module_id.base_path,module_id.slug&limit=-1`,
            {},
            "Verify module access"
        ),
    ]);

    const fullName =
        [textOrEmpty(directusUser?.user_fname), textOrEmpty(directusUser?.user_lname)].filter(Boolean).join(" ") ||
        textOrEmpty(authUser?.email) ||
        `User #${userId}`;

    const isAdmin = isAdminRoleValue(directusUser?.role ?? authUser?.role, directusUser?.isAdmin ?? authUser?.isAdmin);

    if (!isAdmin) {
        const list = Array.isArray(accessRows) ? accessRows : [];
        const hasAccess = list.some((row) => {
            const mod = row.module_id;
            if (!mod || typeof mod !== "object") return false;
            const rec = mod as Record<string, unknown>;
            const slug = textOrEmpty(rec.slug).toLowerCase();
            const basePath = textOrEmpty(rec.base_path).toLowerCase();
            if (slug && ALLOWED_MODULE_SLUGS.has(slug)) return true;
            return ALLOWED_MODULE_PATHS.some((allowed) => basePath.startsWith(allowed));
        });

        if (!hasAccess) {
            throw new ProductionInspectionApiError(
                "You do not have permission to access Production Inspection.",
                403,
                "MODULE_ACCESS_DENIED"
            );
        }
    }

    return {
        userId,
        fullName,
        isAdmin,
        canVoid: isAdmin || isQaSupervisorRole(directusUser?.role ?? authUser?.role),
    };
}

function buildEffectiveProductMaps(productsRaw: Record<string, unknown>[]) {
    const productById = new Map<number, Record<string, unknown>>();
    const ownTypeById = new Map<number, number | null>();
    const parentById = new Map<number, number | null>();

    for (const p of productsRaw) {
        const id = relationId(p.product_id, ["product_id", "id"]);
        if (!id) continue;
        productById.set(id, p);
        ownTypeById.set(id, relationId(p.product_type, ["id"]));
        parentById.set(id, relationId(p.parent_id, ["product_id", "id"]));
    }

    const effectiveTypeById = new Map<number, number | null>();
    for (const [id, ownType] of ownTypeById.entries()) {
        if (ownType !== null) {
            effectiveTypeById.set(id, ownType);
        } else {
            const parentId = parentById.get(id) ?? null;
            effectiveTypeById.set(id, parentId !== null ? ownTypeById.get(parentId) ?? null : null);
        }
    }

    return { productById, effectiveTypeById, parentById };
}

function isCommittedYield(row: Record<string, unknown>): boolean {
    const commitStatus = textOrEmpty(row.commit_status).toUpperCase();
    return commitStatus === "COMMITTED";
}

function normalizeRunLine(
    raw: Record<string, unknown>,
    unitMap: Map<number, string>
): InspectionRunLineRecord {
    const uomId = relationId(raw.uom_id, ["unit_id", "id"]);
    const defectClassRaw = textOrEmpty(raw.defect_class);
    const defectClass: DefectClass =
        defectClassRaw === "Critical" || defectClassRaw === "Minor" ? defectClassRaw : "Major";
    const checkKind: CheckKind = textOrEmpty(raw.check_kind) === "Attribute" ? "Attribute" : "Measured";
    const scRaw = textOrEmpty(raw.special_characteristic);
    const sc: SpecialCharacteristic = scRaw === "SC" || scRaw === "CC" ? scRaw : "";
    const tagRaw = textOrEmpty(raw.control_tag);
    const tag: ControlTag = tagRaw === "CCP" || tagRaw === "OPRP" ? tagRaw : "";

    return {
        run_line_id: relationId(raw.run_line_id, ["run_line_id", "id"]) || 0,
        run_id: relationId(raw.run_id, ["run_id", "id"]) || 0,
        parameter_id: relationId(raw.parameter_id, ["parameter_id", "id"]),
        section_title: textOrDash(raw.section_title),
        sequence_order: Number(raw.sequence_order ?? 1) || 1,
        characteristic_name: textOrDash(raw.characteristic_name),
        specification: textOrDash(raw.specification),
        measurement_method: textOrEmpty(raw.measurement_method),
        defect_class: defectClass,
        check_kind: checkKind,
        special_characteristic: sc,
        control_tag: tag,
        reaction_plan: textOrEmpty(raw.reaction_plan),
        uom_id: uomId,
        uom_shortcut: uomId ? unitMap.get(uomId) || "" : "",
        min_limit: nullableNum(raw.min_limit),
        max_limit: nullableNum(raw.max_limit),
        code_letter: textOrEmpty(raw.code_letter) || null,
        planned_sample_size: Number(raw.planned_sample_size ?? 1) || 1,
        actual_sample_size: Number(raw.actual_sample_size ?? 1) || 1,
        ac_limit: Number(raw.ac_limit ?? 0) || 0,
        re_limit: Number(raw.re_limit ?? 1) || 1,
        defective_qty: Number(raw.defective_qty ?? 0) || 0,
        reading_min: nullableNum(raw.reading_min),
        reading_max: nullableNum(raw.reading_max),
        gauge_id: textOrEmpty(raw.gauge_id) || null,
        gauge_cal_due: textOrEmpty(raw.gauge_cal_due).slice(0, 10) || null,
        line_result: textOrEmpty(raw.line_result) === "NG" ? "NG" : "OK",
    };
}

function normalizeRunRecord(
    raw: Record<string, unknown>,
    lines: InspectionRunLineRecord[],
    userMap: Map<number, string>
): InspectionRunRecord {
    const runId = relationId(raw.run_id, ["run_id", "id"]) || 0;
    const inspectorId = relationId(raw.inspector_id, ["user_id", "id"]) || 0;
    const approverId = relationId(raw.approver_id, ["user_id", "id"]);
    const voidedBy = relationId(raw.voided_by, ["user_id", "id"]);

    const stageRaw =
        typeof raw.inspection_type === "object" && raw.inspection_type !== null
            ? textOrEmpty((raw.inspection_type as Record<string, unknown>).type_code)
            : textOrEmpty(raw.inspection_type);
    const stage: ProductionStageCode =
        stageRaw === "ini" || stageRaw === "ipqc" ? stageRaw : "fqc";

    const lvlRaw = textOrEmpty(raw.sampling_level);
    const samplingLevel: SamplingLevel | null =
        lvlRaw === "I" || lvlRaw === "II" || lvlRaw === "III" ? lvlRaw : null;

    const dispRaw = textOrEmpty(raw.disposition);
    const disposition: InspectionDisposition = (DISPOSITION_OPTIONS as readonly string[]).includes(dispRaw)
        ? (dispRaw as InspectionDisposition)
        : "Hold";

    return {
        run_id: runId,
        record_no: textOrDash(raw.record_no),
        inspection_category: textOrEmpty(raw.inspection_category) || "production",
        inspection_type: stage,
        template_id: relationId(raw.template_id, ["template_id", "id"]) || 0,
        template_revision_id: relationId(raw.template_revision_id, ["revision_id", "id"]) || 0,
        template_doc_no: textOrDash(raw.template_doc_no),
        template_revision_code: textOrDash(raw.template_revision_code),
        template_name_snapshot: textOrDash(raw.template_name_snapshot),
        job_order_id: relationId(raw.job_order_id, ["job_order_id", "id"]) || 0,
        yield_ledger_id: relationId(raw.yield_ledger_id, ["ledger_id", "id"]),
        jo_route_id: relationId(raw.jo_route_id, ["jo_route_id", "id"]),
        product_id: relationId(raw.product_id, ["product_id", "id"]) || 0,
        branch_id: relationId(raw.branch_id, ["id", "branch_id"]) || 0,
        work_center_id: relationId(raw.work_center_id, ["work_center_id", "id"]),
        shift_label: textOrEmpty(raw.shift_label) || null,
        inspected_lot_qty: numOrZero(raw.inspected_lot_qty),
        is_manual_qty: toBool(raw.is_manual_qty, false),
        manual_qty_reason: textOrEmpty(raw.manual_qty_reason) || null,
        good_qty: nullableNum(raw.good_qty),
        bad_qty: nullableNum(raw.bad_qty),
        inspection_date: textOrEmpty(raw.inspection_date).slice(0, 10) || "-",
        is_reinspection: toBool(raw.is_reinspection, false),
        reinspection_of_run_id: relationId(raw.reinspection_of_run_id, ["run_id", "id"]),
        superseded_by_run_id: relationId(raw.superseded_by_run_id, ["run_id", "id"]),
        sampling_mode: (textOrEmpty(raw.sampling_mode) === "fixed" ? "fixed" : "iso_2859_1") as SamplingMode,
        sampling_level: samplingLevel,
        fixed_sample_size: nullableNum(raw.fixed_sample_size),
        aql_critical: textOrEmpty(raw.aql_critical) || null,
        aql_major: textOrEmpty(raw.aql_major) || null,
        aql_minor: textOrEmpty(raw.aql_minor) || null,
        sampling_result: textOrEmpty(raw.sampling_result) === "Reject" ? "Reject" : "Accept",
        disposition,
        ncr_no: textOrEmpty(raw.ncr_no) || null,
        car_no: textOrEmpty(raw.car_no) || null,
        has_sample_deviation: toBool(raw.has_sample_deviation, false),
        deviation_reason: textOrEmpty(raw.deviation_reason) || null,
        notes: textOrEmpty(raw.notes) || null,
        inspector_id: inspectorId,
        inspector_name: inspectorId ? userMap.get(inspectorId) || "-" : "-",
        approver_id: approverId,
        approver_name: approverId ? userMap.get(approverId) || "-" : null,
        voided_at: textOrEmpty(raw.voided_at) || null,
        voided_by: voidedBy,
        voided_by_name: voidedBy ? userMap.get(voidedBy) || "-" : null,
        void_reason: textOrEmpty(raw.void_reason) || null,
        is_active: toBool(raw.is_active, false),
        created_at: textOrEmpty(raw.created_at),
        updated_at: textOrEmpty(raw.updated_at) || null,
        lines: [...lines].sort((a, b) => a.sequence_order - b.sequence_order || a.run_line_id - b.run_line_id),
    };
}

function isAuthoritativeActiveRun(row: Record<string, unknown>): boolean {
    return (
        toBool(row.is_active, false) &&
        !textOrEmpty(row.voided_at) &&
        relationId(row.superseded_by_run_id, ["run_id", "id"]) === null
    );
}

function evaluateJobOrderCompletion(
    committedYields: Record<string, unknown>[],
    runsRaw: Record<string, unknown>[]
): {
    allFinalComplete: boolean;
    inspectedYieldCount: number;
    verifiedGoodQty: number;
    verifiedBadQty: number;
    hasHold: boolean;
    hasRework: boolean;
    hasRejected: boolean;
    oldestHoldAt: string | null;
} {
    const authFinals = runsRaw.filter((r) => {
        const st =
            typeof r.inspection_type === "object" && r.inspection_type !== null
                ? textOrEmpty((r.inspection_type as Record<string, unknown>).type_code)
                : textOrEmpty(r.inspection_type);
        return st === "fqc" && isAuthoritativeActiveRun(r);
    });

    const finalByYield = new Map<number, Record<string, unknown>>();
    const joLevelFinals: Record<string, unknown>[] = [];
    for (const run of authFinals) {
        const yid = relationId(run.yield_ledger_id, ["ledger_id", "id"]);
        if (yid) {
            const existing = finalByYield.get(yid);
            const currId = relationId(run.run_id, ["run_id", "id"]) || 0;
            const prevId = existing ? relationId(existing.run_id, ["run_id", "id"]) || 0 : 0;
            if (!existing || currId > prevId) finalByYield.set(yid, run);
        } else {
            joLevelFinals.push(run);
        }
    }

    let inspectedYieldCount = 0;
    let verifiedGoodQty = 0;
    let verifiedBadQty = 0;
    let hasHold = false;
    let hasRework = false;
    let hasRejected = false;
    let oldestHoldAt: string | null = null;

    const recordDispositionFlags = (run: Record<string, unknown>) => {
        const disp = textOrEmpty(run.disposition);
        if (disp === "Hold") {
            hasHold = true;
            const created = textOrEmpty(run.created_at);
            if (created && (!oldestHoldAt || created < oldestHoldAt)) {
                oldestHoldAt = created;
            }
        }
        if (disp === "Rework and re-inspect") hasRework = true;
        if (disp === "Reject" || textOrEmpty(run.sampling_result) === "Reject") hasRejected = true;
    };

    for (const run of authFinals) {
        recordDispositionFlags(run);
    }

    if (committedYields.length > 0) {
        for (const y of committedYields) {
            const yid = relationId(y.ledger_id, ["ledger_id", "id"]);
            if (!yid) continue;
            const finalRun = finalByYield.get(yid);
            if (!finalRun) continue;
            const disp = textOrEmpty(finalRun.disposition);
            if (isCompletingDisposition(disp)) {
                inspectedYieldCount += 1;
                verifiedGoodQty += numOrZero(finalRun.good_qty);
                verifiedBadQty += numOrZero(finalRun.bad_qty);
            }
        }
        const allFinalComplete =
            inspectedYieldCount === committedYields.length && !hasHold && !hasRework;
        return {
            allFinalComplete,
            inspectedYieldCount,
            verifiedGoodQty,
            verifiedBadQty,
            hasHold,
            hasRework,
            hasRejected,
            oldestHoldAt,
        };
    }

    // Zero committed shift yields: check latest authoritative JO-level final check
    joLevelFinals.sort((a, b) => (relationId(b.run_id, ["run_id", "id"]) || 0) - (relationId(a.run_id, ["run_id", "id"]) || 0));
    const latestJoFinal = joLevelFinals[0];
    if (latestJoFinal && isCompletingDisposition(textOrEmpty(latestJoFinal.disposition))) {
        verifiedGoodQty = numOrZero(latestJoFinal.good_qty);
        verifiedBadQty = numOrZero(latestJoFinal.bad_qty);
        return {
            allFinalComplete: !hasHold && !hasRework,
            inspectedYieldCount: 1,
            verifiedGoodQty,
            verifiedBadQty,
            hasHold,
            hasRework,
            hasRejected,
            oldestHoldAt,
        };
    }

    return {
        allFinalComplete: false,
        inspectedYieldCount: 0,
        verifiedGoodQty: 0,
        verifiedBadQty: 0,
        hasHold,
        hasRework,
        hasRejected,
        oldestHoldAt,
    };
}

function buildJobOrderQueueRow(
    jo: Record<string, unknown>,
    ctx: {
        productById: Map<number, Record<string, unknown>>;
        effectiveTypeById: Map<number, number | null>;
        productTypeMap: Map<number, string>;
        branchMap: Map<number, string>;
        workCenterMap: Map<number, { name: string; lineName: string | null }>;
        firstRouteWcByJo: Map<number, number>;
        unitMap: Map<number, string>;
        yieldsByJo: Map<number, Record<string, unknown>[]>;
        runsByJo: Map<number, Record<string, unknown>[]>;
        todayStr: string | null;
    }
): JobOrderQueueRow {
    const joId = relationId(jo.job_order_id, ["job_order_id", "id"]) || 0;
    const productId = relationId(jo.product_id, ["product_id", "id"]) || 0;
    const branchId = relationId(jo.branch_id, ["id", "branch_id"]) || 0;
    const product = ctx.productById.get(productId);
    const productTypeId = ctx.effectiveTypeById.get(productId) ?? null;

    const primaryWcId =
        relationId(jo.primary_work_center_id, ["work_center_id", "id"]) ??
        ctx.firstRouteWcByJo.get(joId) ??
        null;
    const wcInfo = primaryWcId ? ctx.workCenterMap.get(primaryWcId) : undefined;

    const joUomId =
        relationId(jo.uom_id, ["unit_id", "id"]) ??
        relationId(product?.unit_of_measurement, ["unit_id", "id"]);

    const committedYields = ctx.yieldsByJo.get(joId) || [];
    const loggedShiftQty = committedYields.reduce((acc, y) => acc + numOrZero(y.yield_quantity), 0);

    const joRuns = (ctx.runsByJo.get(joId) || []).filter(
        (r) => toBool(r.is_active, false) && !textOrEmpty(r.voided_at)
    );

    const stageOf = (r: Record<string, unknown>) =>
        typeof r.inspection_type === "object" && r.inspection_type !== null
            ? textOrEmpty((r.inspection_type as Record<string, unknown>).type_code)
            : textOrEmpty(r.inspection_type);

    const initialAcceptedCount = joRuns.filter(
        (r) => stageOf(r) === "ini" && textOrEmpty(r.disposition) === "Accept"
    ).length;
    const inProcessCount = joRuns.filter((r) => stageOf(r) === "ipqc").length;
    const finalCount = joRuns.filter((r) => stageOf(r) === "fqc").length;

    const completion = evaluateJobOrderCompletion(committedYields, joRuns);

    const statusStr = textOrDash(jo.status);
    const startDate = textOrEmpty(jo.start_date).slice(0, 10) || null;
    const endDate = textOrEmpty(jo.end_date).slice(0, 10) || null;
    const isTerminalOrDone = statusStr === POST_INSPECTION_JOB_ORDER_STATUS || statusStr === CLOSED_JOB_ORDER_STATUS;
    const isOverdue = Boolean(endDate && ctx.todayStr && endDate < ctx.todayStr && !isTerminalOrDone);

    let inspectionState: JobOrderInspectionState = "not_started";
    let inspectionStateLabel = "Not Started";
    if (statusStr === CLOSED_JOB_ORDER_STATUS) {
        inspectionState = "closed";
        inspectionStateLabel = "Closed";
    } else if (statusStr === POST_INSPECTION_JOB_ORDER_STATUS) {
        inspectionState = "for_closing";
        inspectionStateLabel = POST_INSPECTION_JOB_ORDER_STATUS;
    } else if (statusStr === ACTIVE_QA_JOB_ORDER_STATUS && completion.allFinalComplete) {
        inspectionState = "ready_for_closing";
        inspectionStateLabel = "Ready for Closing";
    } else if (completion.hasHold || completion.hasRework) {
        inspectionState = "attention";
        inspectionStateLabel = completion.hasHold ? "On Hold" : "Needs Rework";
    } else if (joRuns.length > 0) {
        inspectionState = "in_progress";
        inspectionStateLabel = "In Progress";
    }

    const actualProduced = Math.max(
        numOrZero(jo.actual_quantity_produced),
        numOrZero(jo.completed_quantity)
    );

    return {
        job_order_id: joId,
        job_order_no: textOrDash(jo.job_order_no),
        status: statusStr,
        product_id: productId,
        // Strictly use products.description (never products.product_name)
        product_description: textOrDash(product?.description),
        product_code: textOrDash(product?.product_code),
        product_type_id: productTypeId,
        product_type_name: productTypeId ? ctx.productTypeMap.get(productTypeId) || "-" : "-",
        branch_id: branchId,
        branch_name: branchId ? ctx.branchMap.get(branchId) || "-" : "-",
        work_center_id: primaryWcId,
        work_center_name: wcInfo?.name || "-",
        production_line_name: wcInfo?.lineName || null,
        uom_shortcut: joUomId ? ctx.unitMap.get(joUomId) || "-" : "-",
        target_quantity: numOrZero(jo.target_quantity),
        actual_quantity_produced: actualProduced,
        logged_shift_quantity: loggedShiftQty,
        total_yield_rows: committedYields.length,
        inspected_yield_rows: completion.inspectedYieldCount,
        verified_good_qty: completion.verifiedGoodQty,
        verified_bad_qty: completion.verifiedBadQty,
        start_date: startDate,
        end_date: endDate,
        is_overdue: isOverdue,
        inspection_count: joRuns.length,
        initial_accepted_count: initialAcceptedCount,
        in_process_count: inProcessCount,
        final_count: finalCount,
        has_hold: completion.hasHold,
        has_rework: completion.hasRework,
        has_rejected: completion.hasRejected,
        oldest_hold_at: completion.oldestHoldAt,
        all_final_complete: completion.allFinalComplete,
        inspection_state: inspectionState,
        inspection_state_label: inspectionStateLabel,
        created_at: textOrEmpty(jo.created_at) || null,
        modified_at: textOrEmpty(jo.modified_at) || null,
    };
}

export async function loadProductionInspectionQueue(options: {
    statusView?: QueueStatusView;
    page?: number;
    pageSize?: number;
    dateFrom?: string | null;
    dateTo?: string | null;
} = {}): Promise<ProductionInspectionQueueResponse> {
    const statusView: QueueStatusView =
        options.statusView === "for_closing" || options.statusView === "closed"
            ? options.statusView
            : "active";

    const joParams = new URLSearchParams({
        fields: "job_order_id,job_order_no,status,product_id,branch_id,target_quantity,actual_quantity_produced,completed_quantity,start_date,end_date,primary_work_center_id,uom_id,created_at,modified_at",
        sort: "-created_at,-job_order_id",
        limit: "-1",
    });

    if (statusView === "active") {
        joParams.set("filter[status][_in]", INSPECTABLE_JOB_ORDER_STATUSES.join(","));
    } else {
        joParams.set(
            "filter[status][_eq]",
            statusView === "for_closing" ? POST_INSPECTION_JOB_ORDER_STATUS : CLOSED_JOB_ORDER_STATUS
        );
    }

    if (options.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(options.dateFrom)) {
        joParams.set("filter[start_date][_gte]", options.dateFrom);
    }
    if (options.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(options.dateTo)) {
        joParams.set("filter[start_date][_lte]", options.dateTo);
    }

    const [
        jobOrdersRaw,
        productsRaw,
        productTypesRaw,
        branchesRaw,
        workCentersRaw,
        prodLinesRaw,
        unitsRaw,
        timeZone,
    ] = await Promise.all([
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_job_orders?${joParams.toString()}`,
            {},
            "Fetch job orders for production inspection"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/products?fields=product_id,description,product_code,product_type,parent_id,unit_of_measurement&limit=-1`,
            {},
            "Fetch products"
        ),
        directusRequest<Record<string, unknown>[]>(`/items/product_type?fields=id,name&limit=-1`, {}, "Fetch product types"),
        directusRequest<Record<string, unknown>[]>(
            `/items/branches?fields=id,branch_name,isActive&filter[isActive][_eq]=1&limit=-1`,
            {},
            "Fetch active branches"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_work_centers?fields=work_center_id,work_center_name,production_line_id&limit=-1`,
            {},
            "Fetch work centers"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_production_lines?fields=production_line_id,line_name&limit=-1`,
            {},
            "Fetch production lines"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/units?fields=unit_id,unit_shortcut,unit_name&limit=-1`,
            {},
            "Fetch units"
        ),
        fetchConfiguredTimeZone(),
    ]);

    const branchMap = new Map<number, string>();
    for (const b of Array.isArray(branchesRaw) ? branchesRaw : []) {
        if (!toBool(b.isActive, false)) continue;
        const id = relationId(b.id, ["id"]);
        const name = textOrEmpty(b.branch_name);
        if (id && name) branchMap.set(id, name);
    }

    const allJos = (Array.isArray(jobOrdersRaw) ? jobOrdersRaw : []).filter((jo) => {
        const branchId = relationId(jo.branch_id, ["id"]);
        return branchId !== null && branchMap.has(branchId);
    });
    const totalCount = allJos.length;

    // For historical views (for_closing / closed), slice server-side before fetching child tables
    let scopedJos = allJos;
    let pagination: ProductionInspectionQueueResponse["pagination"];
    if (statusView !== "active" && options.page && options.pageSize) {
        const safePageSize = Math.max(1, Math.min(100, Math.floor(options.pageSize)));
        const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));
        const safePage = Math.max(1, Math.min(totalPages, Math.floor(options.page)));
        const start = (safePage - 1) * safePageSize;
        scopedJos = allJos.slice(start, start + safePageSize);
        pagination = { page: safePage, pageSize: safePageSize, totalCount, totalPages };
    }

    const joIds = scopedJos
        .map((j) => relationId(j.job_order_id, ["job_order_id", "id"]))
        .filter((id): id is number => id !== null);

    const [routesRaw, yieldsRaw, runsRaw] = await Promise.all([
        directusReadByIds(
            "manufacturing_job_order_routes",
            "job_order_id",
            joIds,
            "jo_route_id,job_order_id,sequence_order,work_center_id",
            "Fetch job order routes",
            { sort: "sequence_order" }
        ),
        directusReadByIds(
            "manufacturing_job_order_yield_ledger",
            "job_order_id",
            joIds,
            "ledger_id,job_order_id,yield_quantity,commit_status",
            "Fetch shift yields"
        ),
        directusReadByIds(
            "quality_inspection_runs",
            "job_order_id",
            joIds,
            "run_id,job_order_id,yield_ledger_id,inspection_type,sampling_result,disposition,good_qty,bad_qty,is_active,voided_at,superseded_by_run_id,created_at",
            "Fetch inspection runs"
        ),
    ]);

    const { productById, effectiveTypeById } = buildEffectiveProductMaps(Array.isArray(productsRaw) ? productsRaw : []);
    const productTypeMap = new Map<number, string>();
    for (const pt of Array.isArray(productTypesRaw) ? productTypesRaw : []) {
        const id = relationId(pt.id, ["id"]);
        const name = textOrEmpty(pt.name);
        if (id && name) productTypeMap.set(id, name);
    }

    const lineNameMap = new Map<number, string>();
    for (const pl of Array.isArray(prodLinesRaw) ? prodLinesRaw : []) {
        const id = relationId(pl.production_line_id, ["production_line_id", "id"]);
        const name = textOrEmpty(pl.line_name);
        if (id && name) lineNameMap.set(id, name);
    }

    const workCenterMap = new Map<number, { name: string; lineName: string | null }>();
    for (const wc of Array.isArray(workCentersRaw) ? workCentersRaw : []) {
        const id = relationId(wc.work_center_id, ["work_center_id", "id"]);
        const name = textOrEmpty(wc.work_center_name);
        const plId = relationId(wc.production_line_id, ["production_line_id", "id"]);
        if (id && name) {
            workCenterMap.set(id, {
                name,
                lineName: plId ? lineNameMap.get(plId) || null : null,
            });
        }
    }

    const unitMap = new Map<number, string>();
    for (const u of Array.isArray(unitsRaw) ? unitsRaw : []) {
        const id = relationId(u.unit_id, ["unit_id", "id"]);
        const label = textOrEmpty(u.unit_shortcut) || textOrEmpty(u.unit_name);
        if (id && label) unitMap.set(id, label);
    }

    const firstRouteWcByJo = new Map<number, number>();
    for (const rt of routesRaw) {
        const joId = relationId(rt.job_order_id, ["job_order_id", "id"]);
        const wcId = relationId(rt.work_center_id, ["work_center_id", "id"]);
        if (joId && wcId && !firstRouteWcByJo.has(joId)) {
            firstRouteWcByJo.set(joId, wcId);
        }
    }

    const yieldsByJo = new Map<number, Record<string, unknown>[]>();
    for (const y of yieldsRaw) {
        if (!isCommittedYield(y)) continue;
        const joId = relationId(y.job_order_id, ["job_order_id", "id"]);
        if (!joId) continue;
        const list = yieldsByJo.get(joId) || [];
        list.push(y);
        yieldsByJo.set(joId, list);
    }

    const runsByJo = new Map<number, Record<string, unknown>[]>();
    for (const r of runsRaw) {
        const joId = relationId(r.job_order_id, ["job_order_id", "id"]);
        if (!joId) continue;
        const list = runsByJo.get(joId) || [];
        list.push(r);
        runsByJo.set(joId, list);
    }

    const todayStr = todayInZone(timeZone);

    const jobOrders = scopedJos.map((jo) =>
        buildJobOrderQueueRow(jo, {
            productById,
            effectiveTypeById,
            productTypeMap,
            branchMap,
            workCenterMap,
            firstRouteWcByJo,
            unitMap,
            yieldsByJo,
            runsByJo,
            todayStr,
        })
    );

    const wcFilterMap = new Map<number, string>();
    const ptFilterMap = new Map<number, string>();
    for (const row of jobOrders) {
        if (row.work_center_id && row.work_center_name !== "-") {
            wcFilterMap.set(
                row.work_center_id,
                row.production_line_name ? `${row.work_center_name} (${row.production_line_name})` : row.work_center_name
            );
        }
        if (row.product_type_id && row.product_type_name !== "-") {
            ptFilterMap.set(row.product_type_id, row.product_type_name);
        }
    }

    const toSortedOptions = (map: Map<number, string>): FilterLookupOption[] =>
        [...map.entries()]
            .map(([id, name]) => ({ id, name }))
            .sort((a, b) => a.name.localeCompare(b.name));

    return {
        statusView,
        jobOrders,
        workCenters: toSortedOptions(wcFilterMap),
        branches: toSortedOptions(branchMap),
        productTypes: toSortedOptions(ptFilterMap),
        timeZone,
        todayInZone: todayStr,
        ...(pagination ? { pagination } : {}),
    };
}

/**
 * SSR bootstrap used directly by `page.tsx` to eliminate reload flash.
 */
export async function loadProductionInspectionQueueBootstrap(): Promise<{
    data: ProductionInspectionQueueResponse | null;
    error: string | null;
}> {
    try {
        await requireProductionInspectionAccess();
        const data = await loadProductionInspectionQueue({ statusView: "active" });
        return { data, error: null };
    } catch (error) {
        const message =
            error instanceof ProductionInspectionApiError
                ? error.message
                : error instanceof Error
                    ? error.message
                    : "Failed to load Production Inspection queue.";
        return { data: null, error: message };
    }
}

interface ParsedRevisionSnapshot {
    template_name: string;
    description: string | null;
    document_no: string;
    revision: string;
    inspection_type: ProductionStageCode;
    effective_date: string | null;
    drawing_ref: string | null;
    control_plan_ref: string | null;
    retention_period: string | null;
    standards: string[];
    sampling: QASamplingConfig;
    record_fields: QARecordFields;
    sections: TemplateSectionSnapshot[];
}

export function parseRevisionSnapshot(
    revRow: Record<string, unknown>,
    tplFallback: Record<string, unknown> | null,
    unitMap: Map<number, string>
): ParsedRevisionSnapshot {
    let snap: Record<string, unknown> = {};
    if (typeof revRow.snapshot_json === "string") {
        try {
            snap = JSON.parse(revRow.snapshot_json) as Record<string, unknown>;
        } catch {
            snap = {};
        }
    } else if (revRow.snapshot_json && typeof revRow.snapshot_json === "object") {
        snap = revRow.snapshot_json as Record<string, unknown>;
    }

    const stageRaw = textOrEmpty(snap.inspection_type ?? tplFallback?.inspection_type);
    const inspectionType: ProductionStageCode =
        stageRaw === "ini" || stageRaw === "ipqc" ? stageRaw : "fqc";

    const snapSampling = (snap.sampling && typeof snap.sampling === "object"
        ? snap.sampling
        : snap) as Record<string, unknown>;

    const lvlRaw = textOrEmpty(snapSampling.sampling_level ?? tplFallback?.sampling_level);
    const samplingLevel: SamplingLevel = lvlRaw === "I" || lvlRaw === "III" ? lvlRaw : "II";

    const samplingModeRaw = textOrEmpty(snapSampling.sampling_mode ?? tplFallback?.sampling_mode);
    const sampling: QASamplingConfig = {
        sampling_mode:
            samplingModeRaw === "fixed" || inspectionType === "ini" || inspectionType === "ipqc"
                ? "fixed"
                : "iso_2859_1",
        sampling_level: samplingLevel,
        fixed_sample_size: Math.max(1, Number(snapSampling.fixed_sample_size ?? tplFallback?.fixed_sample_size ?? 5) || 5),
        aql_critical: textOrEmpty(snapSampling.aql_critical ?? tplFallback?.aql_critical) || "100",
        aql_major: textOrEmpty(snapSampling.aql_major ?? tplFallback?.aql_major) || "1.0",
        aql_minor: textOrEmpty(snapSampling.aql_minor ?? tplFallback?.aql_minor) || "2.5",
    };

    const snapRec = (snap.record_fields && typeof snap.record_fields === "object"
        ? snap.record_fields
        : tplFallback || {}) as Record<string, unknown>;

    const record_fields: QARecordFields = {
        rec_lot: toBool(snapRec.rec_lot, true),
        rec_qty: toBool(snapRec.rec_qty, true),
        rec_source_ref: toBool(snapRec.rec_source_ref, false),
        rec_gauge: toBool(snapRec.rec_gauge, false),
        rec_inspector: toBool(snapRec.rec_inspector, true),
        rec_approver: toBool(snapRec.rec_approver, false),
        rec_disposition: toBool(snapRec.rec_disposition, true),
        rec_ncr: toBool(snapRec.rec_ncr, false),
        rec_car: toBool(snapRec.rec_car, false),
        rec_special_char: toBool(snapRec.rec_special_char, true),
    };

    const rawSections = Array.isArray(snap.sections) ? (snap.sections as Record<string, unknown>[]) : [];
    const sections: TemplateSectionSnapshot[] = rawSections
        .map((sec, sIdx) => {
            const rawParams = Array.isArray(sec.parameters) ? (sec.parameters as Record<string, unknown>[]) : [];
            const parameters: TemplateParameterSnapshot[] = rawParams
                .map((p, pIdx) => {
                    const defectRaw = textOrEmpty(p.defect_class);
                    const defectClass: DefectClass =
                        defectRaw === "Critical" || defectRaw === "Minor"
                            ? defectRaw
                            : toBool(p.is_critical, false)
                                ? "Critical"
                                : "Major";
                    const checkKindRaw = textOrEmpty(p.check_kind);
                    const checkKind: CheckKind =
                        checkKindRaw === "Attribute" || textOrEmpty(p.test_type) === "Pass/Fail"
                            ? "Attribute"
                            : "Measured";
                    const scRaw = textOrEmpty(p.special_characteristic);
                    const specialChar: SpecialCharacteristic = scRaw === "SC" || scRaw === "CC" ? scRaw : "";
                    const tagRaw = textOrEmpty(p.control_tag);
                    const controlTag: ControlTag = tagRaw === "CCP" || tagRaw === "OPRP" ? tagRaw : "";
                    const uomId = relationId(p.uom_id, ["unit_id", "id"]);

                    return {
                        parameter_id: relationId(p.parameter_id, ["parameter_id", "id"]),
                        sequence_order: Number(p.sequence_order ?? pIdx + 1) || pIdx + 1,
                        test_name: textOrDash(p.test_name),
                        specification: textOrDash(p.specification ?? p.target_value),
                        measurement_method: textOrEmpty(p.measurement_method),
                        defect_class: defectClass,
                        check_kind: checkKind,
                        special_characteristic: specialChar,
                        control_tag: controlTag,
                        reaction_plan: textOrEmpty(p.reaction_plan),
                        min_value: nullableNum(p.min_value),
                        max_value: nullableNum(p.max_value),
                        uom_id: uomId,
                        uom_shortcut: uomId ? unitMap.get(uomId) || "" : "",
                    };
                })
                .sort((a, b) => a.sequence_order - b.sequence_order);

            return {
                section_id: relationId(sec.section_id, ["section_id", "id"]),
                section_title: textOrDash(sec.section_title || "General"),
                sequence_order: Number(sec.sequence_order ?? sIdx + 1) || sIdx + 1,
                parameters,
            };
        })
        .sort((a, b) => a.sequence_order - b.sequence_order);

    const standards = Array.isArray(snap.standards)
        ? snap.standards.map((s) => textOrEmpty(s)).filter(Boolean)
        : ["9001"];

    return {
        template_name: textOrDash(snap.template_name ?? tplFallback?.template_name),
        description: textOrEmpty(snap.description ?? tplFallback?.description) || null,
        document_no: textOrDash(revRow.document_no ?? snap.document_no ?? tplFallback?.document_no),
        revision: textOrDash(revRow.revision_code ?? snap.revision ?? tplFallback?.revision ?? "1"),
        inspection_type: inspectionType,
        effective_date:
            textOrEmpty(revRow.effective_date ?? snap.effective_date ?? tplFallback?.effective_date).slice(0, 10) || null,
        drawing_ref: textOrEmpty(snap.drawing_ref ?? tplFallback?.drawing_ref) || null,
        control_plan_ref: textOrEmpty(snap.control_plan_ref ?? tplFallback?.control_plan_ref) || null,
        retention_period: textOrEmpty(snap.retention_period ?? tplFallback?.retention_period) || null,
        standards: standards.length > 0 ? standards : ["9001"],
        sampling,
        record_fields,
        sections,
    };
}

export async function loadJobOrderHub(
    jobOrderId: number,
    actor: AuthenticatedActor
): Promise<JobOrderHubResponse> {
    const [
        joRows,
        routesRaw,
        operationsRaw,
        yieldsRaw,
        runsRaw,
        templatesRaw,
        productsRaw,
        productTypesRaw,
        branchesRaw,
        workCentersRaw,
        prodLinesRaw,
        unitsRaw,
        usersRaw,
        timeZone,
    ] = await Promise.all([
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_job_orders?filter[job_order_id][_eq]=${jobOrderId}&fields=job_order_id,job_order_no,status,product_id,branch_id,target_quantity,actual_quantity_produced,completed_quantity,start_date,end_date,primary_work_center_id,uom_id,created_at,modified_at&limit=1`,
            {},
            "Load job order"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_job_order_routes?filter[job_order_id][_eq]=${jobOrderId}&fields=jo_route_id,job_order_id,sequence_order,work_center_id,operation_id,status,qa_template_id,qa_template_revision_id&sort=sequence_order&limit=-1`,
            {},
            "Load job order routes"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_operations?fields=id,operation_name&limit=-1`,
            {},
            "Load manufacturing operations"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_job_order_yield_ledger?filter[job_order_id][_eq]=${jobOrderId}&fields=ledger_id,job_order_id,shift_name,yield_quantity,scrap_quantity,rejected_quantity,lot_number,production_date,logged_at,commit_status,work_center_id&sort=-logged_at&limit=-1`,
            {},
            "Load shift yields"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/quality_inspection_runs?filter[job_order_id][_eq]=${jobOrderId}&filter[is_active][_eq]=1&sort=-run_id&limit=-1`,
            {},
            "Load inspection runs"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/quality_inspection_templates?filter[inspection_category][_eq]=production&filter[is_active][_eq]=1&limit=-1`,
            {},
            "Load production QA templates"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/products?fields=product_id,description,product_code,product_type,parent_id,unit_of_measurement&limit=-1`,
            {},
            "Load products"
        ),
        directusRequest<Record<string, unknown>[]>(`/items/product_type?fields=id,name&limit=-1`, {}, "Load product types"),
        directusRequest<Record<string, unknown>[]>(
            `/items/branches?fields=id,branch_name,isActive&filter[isActive][_eq]=1&limit=-1`,
            {},
            "Fetch active branches"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_work_centers?fields=work_center_id,work_center_name,production_line_id&limit=-1`,
            {},
            "Load work centers"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_production_lines?fields=production_line_id,line_name&limit=-1`,
            {},
            "Load production lines"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/units?fields=unit_id,unit_shortcut,unit_name&limit=-1`,
            {},
            "Load units"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/user?fields=user_id,user_fname,user_lname,role,isAdmin,is_deleted&limit=-1`,
            {},
            "Load users"
        ),
        fetchConfiguredTimeZone(),
    ]);

    const jo = Array.isArray(joRows) ? joRows[0] : null;
    if (!jo) {
        throw new ProductionInspectionApiError(`Job Order #${jobOrderId} was not found.`, 404, "JOB_ORDER_NOT_FOUND");
    }

    const todayStr = todayInZone(timeZone);
    const { productById, effectiveTypeById, parentById } = buildEffectiveProductMaps(
        Array.isArray(productsRaw) ? productsRaw : []
    );

    const productTypeMap = new Map<number, string>();
    for (const pt of Array.isArray(productTypesRaw) ? productTypesRaw : []) {
        const id = relationId(pt.id, ["id"]);
        const name = textOrEmpty(pt.name);
        if (id && name) productTypeMap.set(id, name);
    }

    const branchMap = new Map<number, string>();
    for (const b of Array.isArray(branchesRaw) ? branchesRaw : []) {
        if (!toBool(b.isActive, false)) continue;
        const id = relationId(b.id, ["id"]);
        const name = textOrEmpty(b.branch_name);
        if (id && name) branchMap.set(id, name);
    }

    const lineNameMap = new Map<number, string>();
    for (const pl of Array.isArray(prodLinesRaw) ? prodLinesRaw : []) {
        const id = relationId(pl.production_line_id, ["production_line_id", "id"]);
        const name = textOrEmpty(pl.line_name);
        if (id && name) lineNameMap.set(id, name);
    }

    const workCenterMap = new Map<number, { name: string; lineName: string | null }>();
    for (const wc of Array.isArray(workCentersRaw) ? workCentersRaw : []) {
        const id = relationId(wc.work_center_id, ["work_center_id", "id"]);
        const name = textOrEmpty(wc.work_center_name);
        const plId = relationId(wc.production_line_id, ["production_line_id", "id"]);
        if (id && name) {
            workCenterMap.set(id, {
                name,
                lineName: plId ? lineNameMap.get(plId) || null : null,
            });
        }
    }

    const unitMap = new Map<number, string>();
    for (const u of Array.isArray(unitsRaw) ? unitsRaw : []) {
        const id = relationId(u.unit_id, ["unit_id", "id"]);
        const label = textOrEmpty(u.unit_shortcut) || textOrEmpty(u.unit_name);
        if (id && label) unitMap.set(id, label);
    }

    const opMap = new Map<number, string>();
    for (const op of Array.isArray(operationsRaw) ? operationsRaw : []) {
        const id = relationId(op.id, ["id"]);
        const name = textOrEmpty(op.operation_name);
        if (id && name) opMap.set(id, name);
    }

    const userMap = new Map<number, string>();
    const approvers: ApproverOption[] = [];
    for (const u of Array.isArray(usersRaw) ? usersRaw : []) {
        const uid = relationId(u.user_id, ["user_id", "id"]);
        if (!uid) continue;
        const fullName = [textOrEmpty(u.user_fname), textOrEmpty(u.user_lname)].filter(Boolean).join(" ");
        if (fullName) userMap.set(uid, fullName);
        const isDeleted = toBool(u.is_deleted, false);
        if (!isDeleted && fullName && (isAdminRoleValue(u.role, u.isAdmin) || isQaSupervisorRole(u.role))) {
            approvers.push({
                user_id: uid,
                full_name: fullName,
                role: textOrEmpty(u.role) || (toBool(u.isAdmin, false) ? "Admin" : null),
            });
        }
    }
    approvers.sort((a, b) => a.full_name.localeCompare(b.full_name));

    const runList = Array.isArray(runsRaw) ? runsRaw : [];
    const runIds = runList
        .map((r) => relationId(r.run_id, ["run_id", "id"]))
        .filter((id): id is number => id !== null);

    // Determine eligible production templates and load their pinned current revisions
    const joProductId = relationId(jo.product_id, ["product_id", "id"]) || 0;
    const joParentProductId = parentById.get(joProductId) ?? null;
    const joProductTypeId = effectiveTypeById.get(joProductId) ?? null;

    const matchingTemplates = (Array.isArray(templatesRaw) ? templatesRaw : []).filter((tpl) => {
        const currentRevId = relationId(tpl.current_revision_id, ["revision_id", "id"]);
        if (!currentRevId) return false;
        const eff = textOrEmpty(tpl.effective_date).slice(0, 10);
        if (eff && todayStr && eff > todayStr) return false;

        const tplProductId = relationId(tpl.product_id, ["product_id", "id"]);
        const tplProductTypeId = relationId(tpl.product_type_id, ["id"]);

        if (tplProductId !== null) {
            return tplProductId === joProductId || (joParentProductId !== null && tplProductId === joParentProductId);
        }
        return tplProductTypeId !== null && joProductTypeId !== null && tplProductTypeId === joProductTypeId;
    });

    const revIds = matchingTemplates
        .map((t) => relationId(t.current_revision_id, ["revision_id", "id"]))
        .filter((id): id is number => id !== null);

    const [runLinesRaw, revisionsRaw] = await Promise.all([
        directusReadByIds(
            "quality_inspection_run_lines",
            "run_id",
            runIds,
            "*",
            "Load inspection run lines"
        ),
        directusReadByIds(
            "quality_inspection_template_revisions",
            "revision_id",
            revIds,
            "revision_id,template_id,document_no,revision_code,effective_date,snapshot_json",
            "Load pinned template revisions"
        ),
    ]);

    const linesByRun = new Map<number, InspectionRunLineRecord[]>();
    for (const rawLine of runLinesRaw) {
        if (!toBool(rawLine.is_active, true)) continue;
        const normalized = normalizeRunLine(rawLine, unitMap);
        const list = linesByRun.get(normalized.run_id) || [];
        list.push(normalized);
        linesByRun.set(normalized.run_id, list);
    }

    const runs = runList.map((r) => {
        const rid = relationId(r.run_id, ["run_id", "id"]) || 0;
        return normalizeRunRecord(r, linesByRun.get(rid) || [], userMap);
    });

    const revById = new Map<number, Record<string, unknown>>();
    for (const rev of revisionsRaw) {
        const id = relationId(rev.revision_id, ["revision_id", "id"]);
        if (id) revById.set(id, rev);
    }

    const templatesByStage: Record<ProductionStageCode, EligibleTemplateCandidate[]> = {
        ini: [],
        ipqc: [],
        fqc: [],
    };

    for (const tpl of matchingTemplates) {
        const tplId = relationId(tpl.template_id, ["template_id", "id"]);
        const currentRevId = relationId(tpl.current_revision_id, ["revision_id", "id"]);
        if (!tplId || !currentRevId) continue;
        const revRow = revById.get(currentRevId);
        if (!revRow) continue;

        const parsed = parseRevisionSnapshot(revRow, tpl, unitMap);
        const tplProductId = relationId(tpl.product_id, ["product_id", "id"]);
        const tplProductTypeId = relationId(tpl.product_type_id, ["id"]);

        const matchRank: EligibleTemplateCandidate["match_rank"] =
            tplProductId === joProductId
                ? "exact_product"
                : tplProductId !== null && tplProductId === joParentProductId
                    ? "parent_product"
                    : "product_type";

        const candidate: EligibleTemplateCandidate = {
            template_id: tplId,
            current_revision_id: currentRevId,
            document_no: parsed.document_no,
            revision: parsed.revision,
            template_name: parsed.template_name,
            description: parsed.description,
            inspection_type: parsed.inspection_type,
            effective_date: parsed.effective_date,
            product_type_id: tplProductTypeId,
            product_type_name: tplProductTypeId ? productTypeMap.get(tplProductTypeId) || "-" : "-",
            product_id: tplProductId,
            product_description: tplProductId ? textOrEmpty(productById.get(tplProductId)?.description) || null : null,
            match_rank: matchRank,
            drawing_ref: parsed.drawing_ref,
            control_plan_ref: parsed.control_plan_ref,
            retention_period: parsed.retention_period,
            standards: parsed.standards,
            sampling: parsed.sampling,
            record_fields: parsed.record_fields,
            sections: parsed.sections,
        };

        templatesByStage[parsed.inspection_type].push(candidate);
    }

    const rankWeight = { exact_product: 0, parent_product: 1, product_type: 2 } as const;
    for (const code of PRODUCTION_STAGE_CODES) {
        templatesByStage[code].sort((a, b) => {
            const rw = rankWeight[a.match_rank] - rankWeight[b.match_rank];
            if (rw !== 0) return rw;
            const effCmp = (b.effective_date || "").localeCompare(a.effective_date || "");
            if (effCmp !== 0) return effCmp;
            const docCmp = a.document_no.localeCompare(b.document_no, undefined, { numeric: true });
            if (docCmp !== 0) return docCmp;
            return a.template_id - b.template_id;
        });
    }

    const routesList = Array.isArray(routesRaw) ? routesRaw : [];
    const firstRouteWcByJo = new Map<number, number>();
    const routes: JobOrderRouteItem[] = routesList.map((rt) => {
        const wcId = relationId(rt.work_center_id, ["work_center_id", "id"]);
        const opId = relationId(rt.operation_id, ["id", "operation_id"]);
        if (wcId && !firstRouteWcByJo.has(jobOrderId)) firstRouteWcByJo.set(jobOrderId, wcId);
        return {
            jo_route_id: relationId(rt.jo_route_id, ["jo_route_id", "id"]) || 0,
            sequence_order: Number(rt.sequence_order ?? 1) || 1,
            operation_name: opId ? opMap.get(opId) || "-" : "-",
            work_center_id: wcId,
            work_center_name: wcId ? workCenterMap.get(wcId)?.name || "-" : "-",
            status: textOrDash(rt.status),
            qa_template_id: relationId(rt.qa_template_id, ["template_id", "id"]),
            qa_template_revision_id: relationId(rt.qa_template_revision_id, ["revision_id", "id"]),
        };
    });

    const committedYields = (Array.isArray(yieldsRaw) ? yieldsRaw : []).filter(isCommittedYield);
    const yieldsByJo = new Map<number, Record<string, unknown>[]>([[jobOrderId, committedYields]]);
    const runsByJo = new Map<number, Record<string, unknown>[]>([[jobOrderId, runList]]);

    const jobOrder = buildJobOrderQueueRow(jo, {
        productById,
        effectiveTypeById,
        productTypeMap,
        branchMap,
        workCenterMap,
        firstRouteWcByJo,
        unitMap,
        yieldsByJo,
        runsByJo,
        todayStr,
    });

    const authFinalByYield = new Map<number, InspectionRunRecord>();
    for (const run of runs) {
        if (run.inspection_type !== "fqc" || run.voided_at || run.superseded_by_run_id) continue;
        if (!run.yield_ledger_id) continue;
        const existing = authFinalByYield.get(run.yield_ledger_id);
        if (!existing || run.run_id > existing.run_id) {
            authFinalByYield.set(run.yield_ledger_id, run);
        }
    }

    const shiftOutputs: ShiftOutputItem[] = committedYields.map((y) => {
        const lid = relationId(y.ledger_id, ["ledger_id", "id"]) || 0;
        const wcId = relationId(y.work_center_id, ["work_center_id", "id"]);
        const finalRun = authFinalByYield.get(lid) || null;

        let status: ShiftOutputItem["status"] = "pending";
        if (finalRun) {
            if (finalRun.disposition === "Accept") status = "accepted";
            else if (finalRun.disposition === "Reject") status = "rejected";
            else if (finalRun.disposition === "Hold") status = "hold";
            else if (finalRun.disposition === "Rework and re-inspect") status = "rework";
        }

        return {
            ledger_id: lid,
            shift_name: textOrDash(y.shift_name),
            production_date: textOrEmpty(y.production_date).slice(0, 10) || null,
            logged_at: textOrEmpty(y.logged_at) || null,
            yield_quantity: numOrZero(y.yield_quantity),
            scrap_quantity: numOrZero(y.scrap_quantity),
            rejected_quantity: numOrZero(y.rejected_quantity),
            lot_number: textOrEmpty(y.lot_number) || null,
            work_center_name: wcId ? workCenterMap.get(wcId)?.name || "-" : jobOrder.work_center_name,
            latest_final_run_id: finalRun?.run_id ?? null,
            latest_final_record_no: finalRun?.record_no ?? null,
            latest_final_result: finalRun?.sampling_result ?? null,
            latest_final_disposition: finalRun?.disposition ?? null,
            latest_good_qty: finalRun?.good_qty ?? null,
            latest_bad_qty: finalRun?.bad_qty ?? null,
            latest_inspected_at: finalRun?.created_at ?? null,
            status,
        };
    });

    const isReadOnly = !isInspectableJobOrderStatus(jobOrder.status);
    const canReconcileStatus =
        jobOrder.status === ACTIVE_QA_JOB_ORDER_STATUS && jobOrder.all_final_complete;

    return {
        jobOrder,
        routes,
        shiftOutputs,
        templatesByStage,
        runs,
        approvers,
        currentUser: {
            user_id: actor.userId,
            full_name: actor.fullName,
            can_void: actor.canVoid,
        },
        timeZone,
        todayInZone: todayStr,
        isReadOnly,
        canReconcileStatus,
    };
}

function nextRecordNumber(prefix: string, existingRecordNos: Array<string | null | undefined>): string {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`^${escaped}-(\\d+)$`, "i");
    let maxNum = 0;
    for (const recNo of existingRecordNos) {
        if (!recNo) continue;
        const m = regex.exec(recNo.trim());
        if (m) {
            const parsed = Number(m[1]);
            if (Number.isSafeInteger(parsed) && parsed > maxNum) maxNum = parsed;
        }
    }
    return `${prefix}-${String(maxNum + 1).padStart(4, "0")}`;
}

function isDuplicateKeyError(error: unknown): boolean {
    const msg = error instanceof Error ? error.message : String(error ?? "");
    return /duplicate|unique|uq_qir_record_no|already exists/i.test(msg);
}

async function conditionalTransitionJobOrderStatus(input: {
    jobOrderId: number;
    expectedStatus: string;
    newStatus: string;
    actorId: number;
    eventKey: string;
    remarks: string;
    nowUtc: string;
}): Promise<boolean> {
    const updated = await directusRequest<Record<string, unknown>[]>(
        `/items/manufacturing_job_orders`,
        {
            method: "PATCH",
            body: JSON.stringify({
                query: {
                    filter: {
                        _and: [
                            { job_order_id: { _eq: input.jobOrderId } },
                            { status: { _eq: input.expectedStatus } },
                        ],
                    },
                },
                data: {
                    status: input.newStatus,
                    modified_at: input.nowUtc,
                    modified_by: input.actorId,
                },
            }),
        },
        `Transition job order #${input.jobOrderId} to ${input.newStatus}`
    );

    const updatedRows = Array.isArray(updated) ? updated : [];
    if (updatedRows.length === 0) {
        return false;
    }

    try {
        await directusRequest<Record<string, unknown>>(
            `/items/manufacturing_job_order_status_history`,
            {
                method: "POST",
                body: JSON.stringify({
                    job_order_id: input.jobOrderId,
                    old_status: input.expectedStatus,
                    new_status: input.newStatus,
                    changed_by: input.actorId,
                    changed_at: input.nowUtc,
                    remarks: input.remarks,
                    event_key: input.eventKey,
                    workflow_action: "production-inspection",
                }),
            },
            "Write job order status history"
        );
    } catch (historyErr) {
        // Ignore idempotent duplicate event_key; rethrow other errors
        if (!isDuplicateKeyError(historyErr)) {
            throw historyErr;
        }
    }
    return true;
}

async function checkAndTransitionToForClosing(
    jobOrderId: number,
    triggerRunId: number,
    actorId: number,
    nowUtc: string
): Promise<{ transitioned: boolean; transitionPending: boolean; warning: string | null }> {
    const [yieldsRaw, runsRaw] = await Promise.all([
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_job_order_yield_ledger?filter[job_order_id][_eq]=${jobOrderId}&fields=ledger_id,yield_quantity,commit_status&limit=-1`,
            {},
            "Re-check committed yields"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/quality_inspection_runs?filter[job_order_id][_eq]=${jobOrderId}&filter[is_active][_eq]=1&fields=run_id,yield_ledger_id,inspection_type,sampling_result,disposition,good_qty,bad_qty,is_active,voided_at,superseded_by_run_id,created_at&limit=-1`,
            {},
            "Re-check inspection runs"
        ),
    ]);

    const committedYields = (Array.isArray(yieldsRaw) ? yieldsRaw : []).filter(isCommittedYield);
    const completion = evaluateJobOrderCompletion(committedYields, Array.isArray(runsRaw) ? runsRaw : []);

    if (!completion.allFinalComplete) {
        return { transitioned: false, transitionPending: false, warning: null };
    }

    try {
        const flipped = await conditionalTransitionJobOrderStatus({
            jobOrderId,
            expectedStatus: ACTIVE_QA_JOB_ORDER_STATUS,
            newStatus: POST_INSPECTION_JOB_ORDER_STATUS,
            actorId,
            eventKey: `prod-insp-for-closing-jo-${jobOrderId}-run-${triggerRunId}`,
            remarks: `Production inspection complete (Run #${triggerRunId}). Verified Good: ${completion.verifiedGoodQty}, Bad: ${completion.verifiedBadQty}. Ready for downstream allocation.`,
            nowUtc,
        });

        if (!flipped) {
            return { transitioned: false, transitionPending: false, warning: null };
        }

        // Post-flip re-evaluation to guard against a concurrent void racing the transition
        const postRunsRaw = await directusRequest<Record<string, unknown>[]>(
            `/items/quality_inspection_runs?filter[job_order_id][_eq]=${jobOrderId}&filter[is_active][_eq]=1&fields=run_id,yield_ledger_id,inspection_type,sampling_result,disposition,good_qty,bad_qty,is_active,voided_at,superseded_by_run_id,created_at&limit=-1`,
            {},
            "Post-flip completion verification"
        );
        const postCompletion = evaluateJobOrderCompletion(
            committedYields,
            Array.isArray(postRunsRaw) ? postRunsRaw : []
        );
        if (!postCompletion.allFinalComplete) {
            await conditionalTransitionJobOrderStatus({
                jobOrderId,
                expectedStatus: POST_INSPECTION_JOB_ORDER_STATUS,
                newStatus: ACTIVE_QA_JOB_ORDER_STATUS,
                actorId,
                eventKey: `prod-insp-revert-jo-${jobOrderId}-run-${triggerRunId}`,
                remarks: "Reverted to For QA and Reconciliation because a concurrent void invalidated final inspection completion.",
                nowUtc: requireUtcNow(),
            });
            return {
                transitioned: false,
                transitionPending: false,
                warning: "Another inspection was voided concurrently; Job Order remains in For QA and Reconciliation.",
            };
        }

        return { transitioned: true, transitionPending: false, warning: null };
    } catch (err) {
        return {
            transitioned: false,
            transitionPending: true,
            warning:
                err instanceof Error
                    ? `Inspection saved, but status update to ${POST_INSPECTION_JOB_ORDER_STATUS} failed: ${err.message}. Click Retry Status Update.`
                    : `Inspection saved, but status update to ${POST_INSPECTION_JOB_ORDER_STATUS} did not complete. Click Retry Status Update.`,
        };
    }
}

export async function submitInspectionRun(
    jobOrderId: number,
    payload: SubmitInspectionRunPayload,
    actor: AuthenticatedActor
): Promise<SubmitInspectionRunResponse> {
    if (!PRODUCTION_STAGE_CODES.includes(payload.inspection_type)) {
        throw new ProductionInspectionApiError("Invalid inspection stage.", 400, "VALIDATION_ERROR");
    }
    if (!DISPOSITION_OPTIONS.includes(payload.disposition)) {
        throw new ProductionInspectionApiError("Choose a valid disposition.", 400, "VALIDATION_ERROR");
    }
    if (!Number.isSafeInteger(payload.template_id) || payload.template_id <= 0) {
        throw new ProductionInspectionApiError("A valid QA template is required.", 400, "VALIDATION_ERROR");
    }
    if (!Number.isSafeInteger(payload.template_revision_id) || payload.template_revision_id <= 0) {
        throw new ProductionInspectionApiError("A pinned QA template revision is required.", 400, "VALIDATION_ERROR");
    }
    if (!Array.isArray(payload.lines) || payload.lines.length === 0) {
        throw new ProductionInspectionApiError("Inspection checklist results are required.", 400, "VALIDATION_ERROR");
    }

    const nowUtc = requireUtcNow();

    // Parallel pre-write verification reads
    const [joRows, revRow, tplRow, yieldsRaw, existingRunsRaw, unitsRaw, timeZone] = await Promise.all([
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_job_orders?filter[job_order_id][_eq]=${jobOrderId}&fields=job_order_id,job_order_no,status,product_id,branch_id,primary_work_center_id,target_quantity,actual_quantity_produced,completed_quantity&limit=1`,
            {},
            "Verify job order status"
        ),
        directusRequest<Record<string, unknown>>(
            `/items/quality_inspection_template_revisions/${payload.template_revision_id}?fields=revision_id,template_id,document_no,revision_code,effective_date,snapshot_json`,
            {},
            "Load pinned template revision"
        ),
        directusRequest<Record<string, unknown>>(
            `/items/quality_inspection_templates/${payload.template_id}?fields=template_id,current_revision_id,revision,is_active,inspection_type,document_no,template_name`,
            {},
            "Verify template metadata"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_job_order_yield_ledger?filter[job_order_id][_eq]=${jobOrderId}&fields=ledger_id,shift_name,yield_quantity,commit_status,work_center_id&limit=-1`,
            {},
            "Load job order shift yields"
        ),
        directusRequest<Record<string, unknown>[]>(
            `/items/quality_inspection_runs?filter[job_order_id][_eq]=${jobOrderId}&filter[is_active][_eq]=1&fields=run_id,yield_ledger_id,inspection_type,disposition,voided_at,superseded_by_run_id&limit=-1`,
            {},
            "Check existing runs"
        ),
        directusRequest<Record<string, unknown>[]>(`/items/units?fields=unit_id,unit_shortcut,unit_name&limit=-1`, {}, "Load units"),
        fetchConfiguredTimeZone(),
    ]);

    const jo = Array.isArray(joRows) ? joRows[0] : null;
    if (!jo) {
        throw new ProductionInspectionApiError(`Job Order #${jobOrderId} was not found.`, 404, "JOB_ORDER_NOT_FOUND");
    }
    const currentJoStatus = textOrEmpty(jo.status);
    if (!isInspectableJobOrderStatus(currentJoStatus)) {
        throw new ProductionInspectionApiError(
            `Job Order is currently "${textOrDash(jo.status)}" and can only be inspected while in ${INSPECTABLE_JOB_ORDER_STATUSES.map((s) => `"${s}"`).join(", ")}.`,
            409,
            "INVALID_JOB_ORDER_STATUS"
        );
    }

    if (!timeZone) {
        throw new ProductionInspectionApiError(
            "System timezone is not configured in general_setting. Cannot compute inspection date.",
            500,
            "TIMEZONE_NOT_CONFIGURED"
        );
    }
    const inspectionDate = todayInZone(timeZone);
    const yymm = yymmInZone(timeZone);
    if (!inspectionDate || !yymm) {
        throw new ProductionInspectionApiError("Could not compute calendar date in configured timezone.", 500, "TIMEZONE_ERROR");
    }

    const revTemplateId = relationId(revRow?.template_id, ["template_id", "id"]);
    if (!revRow || revTemplateId !== payload.template_id) {
        throw new ProductionInspectionApiError("Template revision does not match the selected template.", 400, "TEMPLATE_MISMATCH");
    }

    let templateRevisionNotice: string | null = null;
    const liveCurrentRevId = relationId(tplRow?.current_revision_id, ["revision_id", "id"]);
    if (liveCurrentRevId && liveCurrentRevId !== payload.template_revision_id) {
        templateRevisionNotice = `Template was updated to Rev ${textOrDash(tplRow?.revision)} after this inspection started; your record was saved against pinned Rev ${textOrDash(revRow.revision_code)}.`;
    } else if (tplRow && !toBool(tplRow.is_active, true)) {
        templateRevisionNotice = `Template was archived after this inspection started; your record was saved against pinned Rev ${textOrDash(revRow.revision_code)}.`;
    }

    const unitMap = new Map<number, string>();
    for (const u of Array.isArray(unitsRaw) ? unitsRaw : []) {
        const id = relationId(u.unit_id, ["unit_id", "id"]);
        const label = textOrEmpty(u.unit_shortcut) || textOrEmpty(u.unit_name);
        if (id && label) unitMap.set(id, label);
    }

    const snapshot = parseRevisionSnapshot(revRow, tplRow, unitMap);
    if (snapshot.inspection_type !== payload.inspection_type) {
        throw new ProductionInspectionApiError(
            "Selected template type does not match the inspection stage.",
            400,
            "STAGE_TEMPLATE_MISMATCH"
        );
    }

    const committedYields = (Array.isArray(yieldsRaw) ? yieldsRaw : []).filter(isCommittedYield);
    const existingActiveRuns = (Array.isArray(existingRunsRaw) ? existingRunsRaw : []).filter(
        (r) => !textOrEmpty(r.voided_at) && relationId(r.superseded_by_run_id, ["run_id", "id"]) === null
    );

    // Derive inspected_lot_qty server-side (or accept manual qty on zero-yield JOs)
    let inspectedLotQty = 0;
    let resolvedYieldId: number | null = null;
    let resolvedShiftLabel = textOrEmpty(payload.shift_label) || null;
    let resolvedWorkCenterId = relationId(jo.primary_work_center_id, ["work_center_id", "id"]);
    let isManualQty = false;
    let manualQtyReason: string | null = null;

    if (payload.yield_ledger_id !== null) {
        const matchedYield = committedYields.find(
            (y) => relationId(y.ledger_id, ["ledger_id", "id"]) === payload.yield_ledger_id
        );
        if (!matchedYield) {
            throw new ProductionInspectionApiError(
                "Selected shift output was not found or is not committed.",
                400,
                "YIELD_NOT_FOUND"
            );
        }
        resolvedYieldId = payload.yield_ledger_id;
        inspectedLotQty = numOrZero(matchedYield.yield_quantity);
        if (!resolvedShiftLabel) resolvedShiftLabel = textOrEmpty(matchedYield.shift_name) || null;
        const yieldWc = relationId(matchedYield.work_center_id, ["work_center_id", "id"]);
        if (yieldWc) resolvedWorkCenterId = yieldWc;
    } else if (payload.inspection_type === "fqc") {
        if (committedYields.length > 0) {
            throw new ProductionInspectionApiError(
                "Select a shift output to run Final Check.",
                400,
                "SHIFT_OUTPUT_REQUIRED"
            );
        }
        const actualProduced = Math.max(numOrZero(jo.actual_quantity_produced), numOrZero(jo.completed_quantity));
        if (payload.is_manual_qty) {
            const mq = Number(payload.manual_qty);
            const reason = textOrEmpty(payload.manual_qty_reason);
            if (!Number.isFinite(mq) || mq <= 0) {
                throw new ProductionInspectionApiError("Enter a valid positive quantity for manual Final Check.", 400, "VALIDATION_ERROR");
            }
            if (!reason) {
                throw new ProductionInspectionApiError("Provide a reason when entering a manual quantity.", 400, "VALIDATION_ERROR");
            }
            inspectedLotQty = mq;
            isManualQty = true;
            manualQtyReason = reason;
        } else if (actualProduced > 0) {
            inspectedLotQty = actualProduced;
        } else {
            throw new ProductionInspectionApiError(
                "No produced output is logged yet. Enter a manual quantity with a reason to proceed.",
                400,
                "MANUAL_QTY_REQUIRED"
            );
        }
    } else {
        // INI / IPQC: reference total committed shift qty, else actual produced, else target qty
        const totalLogged = committedYields.reduce((acc, y) => acc + numOrZero(y.yield_quantity), 0);
        const actualProduced = Math.max(numOrZero(jo.actual_quantity_produced), numOrZero(jo.completed_quantity));
        inspectedLotQty = totalLogged > 0 ? totalLogged : actualProduced > 0 ? actualProduced : numOrZero(jo.target_quantity);
        if (inspectedLotQty <= 0) inspectedLotQty = snapshot.sampling.fixed_sample_size || 5;
    }

    if (inspectedLotQty <= 0) {
        throw new ProductionInspectionApiError("Inspected quantity must be greater than zero.", 400, "VALIDATION_ERROR");
    }

    // Duplicate / Re-inspection check for Final Check
    let reinspectionOfRunId: number | null = null;
    if (payload.inspection_type === "fqc") {
        const existingSameTarget = existingActiveRuns.find((r) => {
            const st =
                typeof r.inspection_type === "object" && r.inspection_type !== null
                    ? textOrEmpty((r.inspection_type as Record<string, unknown>).type_code)
                    : textOrEmpty(r.inspection_type);
            if (st !== "fqc") return false;
            return relationId(r.yield_ledger_id, ["ledger_id", "id"]) === resolvedYieldId;
        });

        if (existingSameTarget) {
            const existingId = relationId(existingSameTarget.run_id, ["run_id", "id"]);
            const existingDisp = textOrEmpty(existingSameTarget.disposition);
            if (existingDisp === "Accept") {
                throw new ProductionInspectionApiError(
                    "This shift output already has an accepted Final Check. Void it first if a correction is needed.",
                    409,
                    "DUPLICATE_FINAL_CHECK"
                );
            }
            if (payload.reinspection_of_run_id && payload.reinspection_of_run_id !== existingId) {
                throw new ProductionInspectionApiError(
                    "Re-inspection target does not match the current active run. Refresh and try again.",
                    409,
                    "REINSPECTION_MISMATCH"
                );
            }
            reinspectionOfRunId = existingId;
        }
    }

    // Build server-authoritative lines from pinned revision snapshot
    const snapshotLines = snapshot.sections.flatMap((sec) =>
        sec.parameters.map((param) => ({
            section_title: sec.section_title,
            param,
        }))
    );

    if (snapshotLines.length === 0) {
        throw new ProductionInspectionApiError(
            "Pinned template revision has no inspection characteristics.",
            400,
            "EMPTY_TEMPLATE"
        );
    }

    const clientLineBySeq = new Map<number, SubmitInspectionRunPayload["lines"][number]>();
    const clientLineByParam = new Map<number, SubmitInspectionRunPayload["lines"][number]>();
    for (const cl of payload.lines) {
        clientLineBySeq.set(cl.sequence_order, cl);
        if (cl.parameter_id !== null) clientLineByParam.set(cl.parameter_id, cl);
    }

    let hasReducedSample = false;
    const preparedLines: Array<Record<string, unknown>> = [];
    const verdictInputs: Parameters<typeof computeRunVerdict>[3] = [];

    for (let idx = 0; idx < snapshotLines.length; idx++) {
        const seq = idx + 1;
        const { section_title, param } = snapshotLines[idx];
        const submitted =
            (param.parameter_id !== null ? clientLineByParam.get(param.parameter_id) : undefined) ||
            clientLineBySeq.get(seq) ||
            payload.lines[idx];

        if (!submitted) {
            throw new ProductionInspectionApiError(
                `Missing inspection result for line #${seq} (${param.test_name}).`,
                400,
                "MISSING_LINE_RESULT"
            );
        }

        const plan = calculateSamplingPlan(snapshot.sampling, param.defect_class, inspectedLotQty, payload.inspection_type);
        const lockReason = getSampleLockReason(
            snapshot.sampling,
            payload.inspection_type,
            param.defect_class,
            param.control_tag,
            inspectedLotQty
        );

        const actualSample = lockReason ? plan.sampleSize : Math.floor(Number(submitted.actual_sample_size));
        if (!Number.isSafeInteger(actualSample) || actualSample < 1 || actualSample > Math.ceil(inspectedLotQty)) {
            throw new ProductionInspectionApiError(
                `Actual sample size for "${param.test_name}" must be between 1 and ${Math.ceil(inspectedLotQty)}.`,
                400,
                "INVALID_SAMPLE_SIZE"
            );
        }

        if (!lockReason && actualSample < plan.sampleSize) {
            hasReducedSample = true;
        }

        const defectiveQty = Math.floor(Number(submitted.defective_qty));
        if (
            submitted.defective_qty === null ||
            submitted.defective_qty === undefined ||
            !Number.isSafeInteger(defectiveQty) ||
            defectiveQty < 0 ||
            defectiveQty > actualSample
        ) {
            throw new ProductionInspectionApiError(
                `Defective units for "${param.test_name}" must be a whole number from 0 to ${actualSample}.`,
                400,
                "INVALID_DEFECTIVE_QTY"
            );
        }

        const readingMin = param.check_kind === "Measured" ? nullableNum(submitted.reading_min) : null;
        const readingMax = param.check_kind === "Measured" ? nullableNum(submitted.reading_max) : null;
        if (readingMin !== null && readingMax !== null && readingMin > readingMax) {
            throw new ProductionInspectionApiError(
                `Lowest reading cannot exceed highest reading for "${param.test_name}".`,
                400,
                "INVALID_READING_RANGE"
            );
        }

        const lineEval = evaluateLineVerdict({
            checkKind: param.check_kind,
            defectiveQty,
            readingMin,
            readingMax,
            minLimit: param.min_value,
            maxLimit: param.max_value,
        });

        verdictInputs.push({
            defectClass: param.defect_class,
            checkKind: param.check_kind,
            defectiveQty,
            readingMin,
            readingMax,
            minLimit: param.min_value,
            maxLimit: param.max_value,
        });

        preparedLines.push({
            parameter_id: param.parameter_id,
            section_title,
            sequence_order: seq,
            characteristic_name: param.test_name,
            specification: param.specification,
            measurement_method: param.measurement_method || null,
            defect_class: param.defect_class,
            check_kind: param.check_kind,
            special_characteristic: param.special_characteristic || null,
            control_tag: param.control_tag || null,
            reaction_plan: param.reaction_plan || null,
            uom_id: param.uom_id,
            min_limit: param.min_value,
            max_limit: param.max_value,
            code_letter: plan.codeLetter !== "-" ? plan.codeLetter : null,
            planned_sample_size: plan.sampleSize,
            actual_sample_size: actualSample,
            ac_limit: plan.ac,
            re_limit: plan.re,
            defective_qty: defectiveQty,
            reading_min: readingMin,
            reading_max: readingMax,
            gauge_id: textOrEmpty(submitted.gauge_id) || null,
            gauge_cal_due: textOrEmpty(submitted.gauge_cal_due).slice(0, 10) || null,
            line_result: lineEval.verdict || "OK",
            is_active: 1,
            created_at: nowUtc,
        });
    }

    const verdictEval = computeRunVerdict(snapshot.sampling, payload.inspection_type, inspectedLotQty, verdictInputs);
    if (!verdictEval.verdict) {
        throw new ProductionInspectionApiError("All inspection lines must be recorded.", 400, "INCOMPLETE_LINES");
    }

    // Pragmatic governance validations
    const ncrNo = textOrEmpty(payload.ncr_no) || null;
    const carNo = textOrEmpty(payload.car_no) || null;
    const notes = textOrEmpty(payload.notes) || null;
    const deviationReason = hasReducedSample ? textOrEmpty(payload.deviation_reason) || null : null;
    const approverId = relationId(payload.approver_id, ["user_id", "id"]);

    if (hasReducedSample) {
        if (!deviationReason) {
            throw new ProductionInspectionApiError("Select a deviation reason for reduced sampling.", 400, "DEVIATION_REASON_REQUIRED");
        }
        if (!approverId) {
            throw new ProductionInspectionApiError("Select an approver for reduced sampling.", 400, "APPROVER_REQUIRED");
        }
        if (deviationReason.startsWith("Other") && !notes) {
            throw new ProductionInspectionApiError("Explain the reduced sample deviation in Notes.", 400, "NOTES_REQUIRED");
        }
    }

    if (payload.disposition === "Hold" || payload.disposition === "Rework and re-inspect") {
        if (!ncrNo) {
            throw new ProductionInspectionApiError(
                `An NCR reference is required for "${payload.disposition}" disposition.`,
                400,
                "NCR_REQUIRED"
            );
        }
    }

    if (verdictEval.verdict === "Reject" && payload.disposition === "Accept") {
        if (!approverId) {
            throw new ProductionInspectionApiError(
                "Accepting a rejected sampling result (concession) requires selecting an approver.",
                400,
                "APPROVER_REQUIRED"
            );
        }
        if (!notes) {
            throw new ProductionInspectionApiError(
                "Accepting a rejected sampling result requires recording the concession details in Notes.",
                400,
                "NOTES_REQUIRED"
            );
        }
    }

    // Final Check Good/Bad decimal-safe validation
    let goodQty: number | null = null;
    let badQty: number | null = null;
    if (payload.inspection_type === "fqc") {
        const g = nullableNum(payload.good_qty);
        const b = nullableNum(payload.bad_qty);
        if (g === null || b === null) {
            throw new ProductionInspectionApiError(
                "Enter both Good Quantity and Bad Quantity (0 if none) for Final Check.",
                400,
                "GOOD_BAD_REQUIRED"
            );
        }
        if (!quantitiesMatchTotal(g, b, inspectedLotQty)) {
            throw new ProductionInspectionApiError(
                `Good Quantity (${g}) + Bad Quantity (${b}) must equal Inspected Quantity (${inspectedLotQty}).`,
                400,
                "GOOD_BAD_SUM_MISMATCH"
            );
        }
        goodQty = g;
        badQty = b;
    }

    const recordPrefix = `PIR-${yymm}`;
    const existingRecRows = await directusRequest<Record<string, unknown>[]>(
        `/items/quality_inspection_runs?filter[record_no][_starts_with]=${encodeURIComponent(recordPrefix)}&fields=record_no&limit=-1`,
        {},
        "Read existing inspection record numbers"
    );

    const productId = relationId(jo.product_id, ["product_id", "id"]);
    const branchId = relationId(jo.branch_id, ["id", "branch_id"]);
    if (!productId || !branchId) {
        throw new ProductionInspectionApiError("Job Order is missing product or branch reference.", 409, "INVALID_JOB_ORDER");
    }

    // Phase 1 of Atomic Write: insert inactive header (is_active = 0) with record_no retry
    let createdRun: Record<string, unknown> | null = null;
    let recordList = Array.isArray(existingRecRows) ? existingRecRows : [];
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) {
            const refreshed = await directusRequest<Record<string, unknown>[]>(
                `/items/quality_inspection_runs?filter[record_no][_starts_with]=${encodeURIComponent(recordPrefix)}&fields=record_no&limit=-1`,
                {},
                "Re-read inspection record numbers"
            );
            recordList = Array.isArray(refreshed) ? refreshed : [];
        }
        const candidateRecordNo = nextRecordNumber(
            recordPrefix,
            recordList.map((r) => textOrEmpty(r.record_no) || null)
        );
        try {
            createdRun = await directusRequest<Record<string, unknown>>(
                `/items/quality_inspection_runs`,
                {
                    method: "POST",
                    body: JSON.stringify({
                        record_no: candidateRecordNo,
                        inspection_category: "production",
                        inspection_type: payload.inspection_type,
                        template_id: payload.template_id,
                        template_revision_id: payload.template_revision_id,
                        template_doc_no: snapshot.document_no,
                        template_revision_code: snapshot.revision,
                        template_name_snapshot: snapshot.template_name,
                        job_order_id: jobOrderId,
                        yield_ledger_id: resolvedYieldId,
                        jo_route_id: payload.jo_route_id || null,
                        product_id: productId,
                        branch_id: branchId,
                        work_center_id: resolvedWorkCenterId,
                        shift_label: resolvedShiftLabel,
                        inspected_lot_qty: inspectedLotQty,
                        is_manual_qty: isManualQty ? 1 : 0,
                        manual_qty_reason: manualQtyReason,
                        good_qty: goodQty,
                        bad_qty: badQty,
                        inspection_date: inspectionDate,
                        is_reinspection: reinspectionOfRunId ? 1 : 0,
                        reinspection_of_run_id: reinspectionOfRunId,
                        superseded_by_run_id: null,
                        sampling_mode: isFixedSamplingMode(snapshot.sampling.sampling_mode, payload.inspection_type)
                            ? "fixed"
                            : "iso_2859_1",
                        sampling_level: snapshot.sampling.sampling_level,
                        fixed_sample_size: snapshot.sampling.fixed_sample_size,
                        aql_critical: snapshot.sampling.aql_critical,
                        aql_major: snapshot.sampling.aql_major,
                        aql_minor: snapshot.sampling.aql_minor,
                        sampling_result: verdictEval.verdict,
                        disposition: payload.disposition,
                        ncr_no: ncrNo,
                        car_no: carNo,
                        has_sample_deviation: hasReducedSample ? 1 : 0,
                        deviation_reason: deviationReason,
                        notes,
                        inspector_id: actor.userId,
                        approver_id: approverId,
                        is_active: 0,
                        created_at: nowUtc,
                        created_by: actor.userId,
                        updated_at: nowUtc,
                        updated_by: actor.userId,
                    }),
                },
                "Create inspection run header"
            );
            break;
        } catch (err) {
            if (attempt < 2 && isDuplicateKeyError(err)) continue;
            throw err;
        }
    }

    const newRunId = relationId(createdRun?.run_id, ["run_id", "id"]);
    if (!createdRun || !newRunId) {
        throw new ProductionInspectionApiError("Could not confirm created inspection run ID.", 502, "WRITE_UNCONFIRMED");
    }

    // Phase 2: Single Directus bulk array POST for all run lines (atomic transaction)
    const linesToInsert = preparedLines.map((line) => ({ ...line, run_id: newRunId }));
    const createdLinesRaw = await directusRequest<Record<string, unknown>[]>(
        `/items/quality_inspection_run_lines`,
        {
            method: "POST",
            body: JSON.stringify(linesToInsert),
        },
        "Save inspection characteristic lines"
    );

    // Phase 3: Activate header (and atomically supersede prior run if re-inspecting)
    if (reinspectionOfRunId) {
        await directusRequest<Record<string, unknown>[]>(
            `/items/quality_inspection_runs`,
            {
                method: "PATCH",
                body: JSON.stringify([
                    {
                        run_id: reinspectionOfRunId,
                        superseded_by_run_id: newRunId,
                        updated_at: nowUtc,
                        updated_by: actor.userId,
                    },
                    {
                        run_id: newRunId,
                        is_active: 1,
                        updated_at: nowUtc,
                        updated_by: actor.userId,
                    },
                ]),
            },
            "Activate re-inspection and supersede prior run"
        );
    } else {
        await directusRequest<Record<string, unknown>>(
            `/items/quality_inspection_runs/${newRunId}`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    is_active: 1,
                    updated_at: nowUtc,
                    updated_by: actor.userId,
                }),
            },
            "Activate inspection run"
        );
    }

    // Check Job Order completion & guarded transition to For Closing
    // Only transitions once the Job Order has reached "For QA and Reconciliation"
    let transitionResult = { transitioned: false, transitionPending: false, warning: null as string | null };
    if (
        currentJoStatus === ACTIVE_QA_JOB_ORDER_STATUS &&
        payload.inspection_type === "fqc" &&
        isCompletingDisposition(payload.disposition)
    ) {
        transitionResult = await checkAndTransitionToForClosing(jobOrderId, newRunId, actor.userId, nowUtc);
    }

    // Resolve names for response
    const userIdsToResolve = [actor.userId, approverId].filter((id): id is number => id !== null && id > 0);
    const resolvedUsers = await directusReadByIds(
        "user",
        "user_id",
        userIdsToResolve,
        "user_id,user_fname,user_lname",
        "Resolve inspector and approver names"
    );
    const userMap = new Map<number, string>();
    for (const u of resolvedUsers) {
        const uid = relationId(u.user_id, ["user_id", "id"]);
        const name = [textOrEmpty(u.user_fname), textOrEmpty(u.user_lname)].filter(Boolean).join(" ");
        if (uid && name) userMap.set(uid, name);
    }

    const normalizedLines = (Array.isArray(createdLinesRaw) ? createdLinesRaw : []).map((l) =>
        normalizeRunLine(l, unitMap)
    );
    const finalizedRun = normalizeRunRecord(
        { ...createdRun, is_active: 1 },
        normalizedLines,
        userMap
    );

    return {
        run: finalizedRun,
        jobOrderStatus: transitionResult.transitioned
            ? POST_INSPECTION_JOB_ORDER_STATUS
            : currentJoStatus,
        transitionedToForClosing: transitionResult.transitioned,
        transitionPending: transitionResult.transitionPending,
        transitionWarning: transitionResult.warning,
        templateRevisionNotice,
    };
}

export async function voidInspectionRun(
    jobOrderId: number,
    runId: number,
    voidReasonInput: string,
    actor: AuthenticatedActor
): Promise<{
    runId: number;
    voidedAt: string;
    jobOrderStatus: string;
    revertedToForQa: boolean;
}> {
    if (!actor.canVoid) {
        throw new ProductionInspectionApiError(
            "Only QA Supervisors or Administrators can void an inspection record.",
            403,
            "VOID_FORBIDDEN"
        );
    }
    const voidReason = textOrEmpty(voidReasonInput);
    if (!voidReason) {
        throw new ProductionInspectionApiError("Provide a reason before voiding this inspection record.", 400, "VOID_REASON_REQUIRED");
    }

    const [joRows, runRow] = await Promise.all([
        directusRequest<Record<string, unknown>[]>(
            `/items/manufacturing_job_orders?filter[job_order_id][_eq]=${jobOrderId}&fields=job_order_id,status&limit=1`,
            {},
            "Load job order for void"
        ),
        directusRequest<Record<string, unknown>>(
            `/items/quality_inspection_runs/${runId}?fields=run_id,record_no,job_order_id,inspection_type,reinspection_of_run_id,superseded_by_run_id,voided_at,is_active`,
            {},
            "Load inspection run for void"
        ),
    ]);

    const jo = Array.isArray(joRows) ? joRows[0] : null;
    if (!jo) {
        throw new ProductionInspectionApiError(`Job Order #${jobOrderId} was not found.`, 404, "JOB_ORDER_NOT_FOUND");
    }
    const currentJoStatus = textOrEmpty(jo.status);
    if (currentJoStatus === CLOSED_JOB_ORDER_STATUS) {
        throw new ProductionInspectionApiError(
            "Closed Job Orders cannot have inspection records voided.",
            409,
            "JOB_ORDER_CLOSED"
        );
    }

    const runJoId = relationId(runRow?.job_order_id, ["job_order_id", "id"]);
    if (!runRow || runJoId !== jobOrderId) {
        throw new ProductionInspectionApiError("Inspection record does not belong to this Job Order.", 404, "RUN_NOT_FOUND");
    }
    if (textOrEmpty(runRow.voided_at)) {
        throw new ProductionInspectionApiError("This inspection record is already voided.", 409, "ALREADY_VOIDED");
    }

    const nowUtc = requireUtcNow();
    const priorRunId = relationId(runRow.reinspection_of_run_id, ["run_id", "id"]);

    // Soft-void the run (and restore prior run's superseded_by_run_id if this was a superseding run)
    if (priorRunId) {
        await directusRequest<Record<string, unknown>[]>(
            `/items/quality_inspection_runs`,
            {
                method: "PATCH",
                body: JSON.stringify([
                    {
                        run_id: runId,
                        voided_at: nowUtc,
                        voided_by: actor.userId,
                        void_reason: voidReason,
                        updated_at: nowUtc,
                        updated_by: actor.userId,
                    },
                    {
                        run_id: priorRunId,
                        superseded_by_run_id: null,
                        updated_at: nowUtc,
                        updated_by: actor.userId,
                    },
                ]),
            },
            "Void inspection run and restore prior run lineage"
        );
    } else {
        await directusRequest<Record<string, unknown>>(
            `/items/quality_inspection_runs/${runId}`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    voided_at: nowUtc,
                    voided_by: actor.userId,
                    void_reason: voidReason,
                    updated_at: nowUtc,
                    updated_by: actor.userId,
                }),
            },
            "Void inspection run"
        );
    }

    let revertedToForQa = false;
    let finalStatus = currentJoStatus;

    if (currentJoStatus === POST_INSPECTION_JOB_ORDER_STATUS) {
        const [yieldsRaw, runsRaw] = await Promise.all([
            directusRequest<Record<string, unknown>[]>(
                `/items/manufacturing_job_order_yield_ledger?filter[job_order_id][_eq]=${jobOrderId}&fields=ledger_id,yield_quantity,commit_status&limit=-1`,
                {},
                "Re-check yields after void"
            ),
            directusRequest<Record<string, unknown>[]>(
                `/items/quality_inspection_runs?filter[job_order_id][_eq]=${jobOrderId}&filter[is_active][_eq]=1&fields=run_id,yield_ledger_id,inspection_type,sampling_result,disposition,good_qty,bad_qty,is_active,voided_at,superseded_by_run_id,created_at&limit=-1`,
                {},
                "Re-check runs after void"
            ),
        ]);
        const committedYields = (Array.isArray(yieldsRaw) ? yieldsRaw : []).filter(isCommittedYield);
        const completion = evaluateJobOrderCompletion(committedYields, Array.isArray(runsRaw) ? runsRaw : []);

        if (!completion.allFinalComplete) {
            revertedToForQa = await conditionalTransitionJobOrderStatus({
                jobOrderId,
                expectedStatus: POST_INSPECTION_JOB_ORDER_STATUS,
                newStatus: ACTIVE_QA_JOB_ORDER_STATUS,
                actorId: actor.userId,
                eventKey: `prod-insp-void-rollback-jo-${jobOrderId}-run-${runId}`,
                remarks: `Voided inspection ${textOrDash(runRow.record_no)}: ${voidReason}. Returned to For QA and Reconciliation.`,
                nowUtc,
            });
            if (revertedToForQa) {
                finalStatus = ACTIVE_QA_JOB_ORDER_STATUS;
            }
        }
    }

    return {
        runId,
        voidedAt: nowUtc,
        jobOrderStatus: finalStatus,
        revertedToForQa,
    };
}

export async function reconcileJobOrderStatus(
    jobOrderId: number,
    actor: AuthenticatedActor
): Promise<{
    jobOrderStatus: string;
    transitioned: boolean;
    message: string;
}> {
    const joRows = await directusRequest<Record<string, unknown>[]>(
        `/items/manufacturing_job_orders?filter[job_order_id][_eq]=${jobOrderId}&fields=job_order_id,status&limit=1`,
        {},
        "Verify job order for reconciliation"
    );
    const jo = Array.isArray(joRows) ? joRows[0] : null;
    if (!jo) {
        throw new ProductionInspectionApiError(`Job Order #${jobOrderId} was not found.`, 404, "JOB_ORDER_NOT_FOUND");
    }

    const currentStatus = textOrEmpty(jo.status);
    if (currentStatus === POST_INSPECTION_JOB_ORDER_STATUS) {
        return {
            jobOrderStatus: POST_INSPECTION_JOB_ORDER_STATUS,
            transitioned: false,
            message: `Job Order is already in ${POST_INSPECTION_JOB_ORDER_STATUS}.`,
        };
    }
    if (currentStatus !== ACTIVE_QA_JOB_ORDER_STATUS) {
        throw new ProductionInspectionApiError(
            `Cannot update status from "${currentStatus}".`,
            409,
            "INVALID_JOB_ORDER_STATUS"
        );
    }

    const nowUtc = requireUtcNow();
    const res = await checkAndTransitionToForClosing(jobOrderId, Date.now() % 1_000_000, actor.userId, nowUtc);
    if (res.transitioned) {
        return {
            jobOrderStatus: POST_INSPECTION_JOB_ORDER_STATUS,
            transitioned: true,
            message: `Job Order moved to ${POST_INSPECTION_JOB_ORDER_STATUS}.`,
        };
    }
    if (res.transitionPending) {
        throw new ProductionInspectionApiError(
            res.warning || `Could not update status to ${POST_INSPECTION_JOB_ORDER_STATUS}.`,
            502,
            "TRANSITION_FAILED"
        );
    }
    throw new ProductionInspectionApiError(
        "Final Check is not yet complete for all shift outputs on this Job Order.",
        409,
        "INSPECTION_INCOMPLETE"
    );
}
