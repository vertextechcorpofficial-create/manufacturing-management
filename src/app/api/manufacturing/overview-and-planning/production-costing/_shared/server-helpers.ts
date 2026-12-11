import { cookies } from "next/headers";
import { isValidTimeZone, nowUtcSql } from "@/lib/datetime";
import {
    CLOSED_STATUS,
    FOR_CLOSING_STATUS,
    FOR_QA_STATUS,
    IN_PRODUCTION_STATUS,
    JOURNAL_SETTING_CODE,
    MIN_REVERSAL_REASON_LENGTH,
} from "@/modules/manufacturing-management/overview-and-planning/production-costing/shared/constants";
import type {
    AvailableLotOption,
    CloseAuditEventRecord,
    CloseBlocker,
    CloseChecklistItem,
    CloseJobOrderPayload,
    CloseOutHistoryResponse,
    CloseReadinessState,
    CostingJournalEntryRecord,
    CostingJournalResponse,
    FilterLookupOption,
    InspectionEvidenceItem,
    InspectionRunSummary,
    JobCloseOutDetailResponse,
    JobCloseOutRegisterResponse,
    JobCloseOutRegisterRow,
    JobCloseRunRecord,
    JournalLinePreview,
    MaterialWipRow,
    OutputAllocationRow,
} from "@/modules/manufacturing-management/overview-and-planning/production-costing/shared/types";
import {
    allocationsMatchGoodQty,
    buildJobCloseJournalLines,
    buildPas2JobCostCard,
    buildReversalJournalLines,
    isReservationBalanced,
    round2,
    round4,
    round6,
    sumJournalTotals,
    todayInZone,
    WIP_TOLERANCE,
    yymmInZone,
    type MaterialConsumptionLineInput,
    type ResolvedAccountInfo,
} from "@/modules/manufacturing-management/overview-and-planning/production-costing/shared/utils/costing-engine";

const DIRECTUS_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "").replace(/\/+$/, "");
const DIRECTUS_TOKEN = process.env.DIRECTUS_STATIC_TOKEN || "";
const SPRING_API_BASE = (process.env.SPRING_API_BASE_URL || "").replace(/\/+$/, "");

const ALLOWED_MODULE_SLUGS = new Set([
    "production-costing",
    "job-close-out",
    "costing-journal",
    "close-out-history",
    "job-costing",
    "job-cost-and-close",
]);

const ALLOWED_MODULE_PATHS = [
    "/mm/overview-and-planning/production-costing",
    "/mm/overview-and-planning/job-costing",
];

type Row = Record<string, unknown>;

export class CostingServerError extends Error {
    constructor(
        message: string,
        readonly status: number = 500,
        readonly code?: string,
        readonly details?: unknown
    ) {
        super(message);
        this.name = "CostingServerError";
    }
}

export interface AuthenticatedCostingActor {
    userId: number;
    fullName: string;
    isAdmin: boolean;
    canReverse: boolean;
}

function posId(value: unknown, keys: string[] = ["id"]): number | null {
    if (value && typeof value === "object") {
        const obj = value as Row;
        for (const k of keys) {
            const parsed = Number(obj[k]);
            if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
        }
        return null;
    }
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function num(value: unknown, fallback = 0): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function str(value: unknown): string {
    if (typeof value === "string") return value.trim();
    if (value === null || value === undefined) return "";
    return String(value).trim();
}

function strOrDash(value: unknown): string {
    const s = str(value);
    return s || "-";
}

function toBool(value: unknown, fallback = false): boolean {
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    if (typeof value === "string") {
        const norm = value.trim().toLowerCase();
        if (norm === "1" || norm === "true" || norm === "yes") return true;
        if (norm === "0" || norm === "false" || norm === "no") return false;
    }
    return fallback;
}

function extractStageCode(value: unknown): string {
    if (value && typeof value === "object") {
        return str((value as Row).type_code).toLowerCase();
    }
    return str(value).toLowerCase();
}

function directusHeaders(): HeadersInit {
    if (!DIRECTUS_URL || !DIRECTUS_TOKEN) {
        throw new CostingServerError(
            "Directus configuration (NEXT_PUBLIC_API_BASE_URL / DIRECTUS_STATIC_TOKEN) is missing.",
            500,
            "DIRECTUS_UNCONFIGURED"
        );
    }
    return {
        Authorization: `Bearer ${DIRECTUS_TOKEN}`,
        "Content-Type": "application/json",
        Accept: "application/json",
    };
}

async function directusReq<T>(
    path: string,
    init: RequestInit = {},
    label = "Directus request"
): Promise<T> {
    const res = await fetch(`${DIRECTUS_URL}${path}`, {
        ...init,
        headers: { ...directusHeaders(), ...(init.headers || {}) },
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as {
            errors?: Array<{ message?: string }>;
        } | null;
        const detail = errBody?.errors?.[0]?.message || `HTTP ${res.status}`;
        throw new CostingServerError(`${label} failed: ${detail}`, res.status >= 500 ? 502 : res.status, "DIRECTUS_ERROR");
    }

    const json = (await res.json().catch(() => null)) as { data?: T } | null;
    return (json?.data ?? null) as T;
}

async function directusByIds(
    collection: string,
    field: string,
    ids: number[],
    fields: string,
    label: string,
    extraParams: Record<string, string> = {}
): Promise<Row[]> {
    const unique = [...new Set(ids.filter((n) => Number.isSafeInteger(n) && n > 0))];
    if (unique.length === 0) return [];
    const CHUNK = 150;
    const chunks: number[][] = [];
    for (let i = 0; i < unique.length; i += CHUNK) {
        chunks.push(unique.slice(i, i + CHUNK));
    }
    const results = await Promise.all(
        chunks.map((chunk) => {
            const qs = new URLSearchParams({
                [`filter[${field}][_in]`]: chunk.join(","),
                fields,
                limit: "-1",
                ...extraParams,
            });
            return directusReq<Row[]>(`/items/${collection}?${qs.toString()}`, {}, label);
        })
    );
    return results.flatMap((r) => (Array.isArray(r) ? r : []));
}

async function fetchConfiguredTimeZone(): Promise<string | null> {
    const rows = await directusReq<Row[]>(
        "/items/general_setting?filter[setting_key][_in]=time_zone,timezone&fields=setting_key,setting_value&limit=5",
        {},
        "Fetch system timezone"
    );
    const list = Array.isArray(rows) ? rows : [];
    const preferred =
        list.find((r) => str(r.setting_key) === "time_zone") ??
        list.find((r) => str(r.setting_key) === "timezone");
    const tz = str(preferred?.setting_value);
    return tz && isValidTimeZone(tz) ? tz : null;
}

function isAdminRole(role: unknown, isAdminFlag: unknown): boolean {
    if (toBool(isAdminFlag, false)) return true;
    const raw =
        role && typeof role === "object"
            ? (role as Row).name ?? (role as Row).code
            : role;
    return str(raw).toUpperCase() === "ADMIN";
}

function isFinanceOrSupervisorRole(role: unknown): boolean {
    const raw =
        role && typeof role === "object"
            ? (role as Row).name ?? (role as Row).code
            : role;
    const norm = str(raw).toUpperCase();
    return (
        norm.includes("ADMIN") ||
        norm.includes("FINANCE") ||
        norm.includes("ACCOUNT") ||
        norm.includes("COST") ||
        norm.includes("SUPERVISOR") ||
        norm.includes("MANAGER")
    );
}

export async function requireProductionCostingAccess(): Promise<AuthenticatedCostingActor> {
    const cookieStore = await cookies();
    const token = cookieStore.get("vos_mm_access_token")?.value?.trim();
    if (!token) {
        throw new CostingServerError(
            "Authentication is required. Please sign in again.",
            401,
            "AUTHENTICATION_REQUIRED"
        );
    }
    if (!SPRING_API_BASE) {
        throw new CostingServerError(
            "Authentication service is not configured.",
            503,
            "AUTH_SERVICE_UNCONFIGURED"
        );
    }

    let authRes: Response;
    try {
        authRes = await fetch(`${SPRING_API_BASE}/auth/me`, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            cache: "no-store",
            signal: AbortSignal.timeout(12_000),
        });
    } catch {
        throw new CostingServerError("Authentication service could not be reached.", 503, "AUTH_UNAVAILABLE");
    }

    if (authRes.status === 401 || authRes.status === 403) {
        throw new CostingServerError("Your session has expired. Please sign in again.", 401, "SESSION_EXPIRED");
    }
    if (!authRes.ok) {
        throw new CostingServerError("Authentication service returned an unexpected error.", 503, "AUTH_ERROR");
    }

    const authBody = (await authRes.json().catch(() => null)) as Row | null;
    const authUser = (authBody && typeof authBody.data === "object" && authBody.data ? authBody.data : authBody) as Row | null;
    const userId = posId(authUser?.id ?? authUser?.user_id, ["id", "user_id"]);
    if (!userId) {
        throw new CostingServerError("Unable to verify signed-in user.", 401, "AUTHENTICATION_REQUIRED");
    }

    const [directusUser, accessRows] = await Promise.all([
        directusReq<Row>(
            `/items/user/${userId}?fields=user_id,user_fname,user_lname,role,isAdmin`,
            {},
            "Load user profile"
        ),
        directusReq<Row[]>(
            `/items/user_access_modules?filter[user_id][_eq]=${userId}&fields=module_id.base_path,module_id.slug&limit=-1`,
            {},
            "Verify module access"
        ),
    ]);

    const fullName =
        [str(directusUser?.user_fname), str(directusUser?.user_lname)].filter(Boolean).join(" ") ||
        str(authUser?.email) ||
        `User #${userId}`;

    const isAdmin = isAdminRole(directusUser?.role ?? authUser?.role, directusUser?.isAdmin ?? authUser?.isAdmin);
    if (!isAdmin) {
        const list = Array.isArray(accessRows) ? accessRows : [];
        const hasAccess = list.some((row) => {
            const mod = row.module_id;
            if (!mod || typeof mod !== "object") return false;
            const rec = mod as Row;
            const slug = str(rec.slug).toLowerCase();
            const basePath = str(rec.base_path).toLowerCase();
            if (slug && ALLOWED_MODULE_SLUGS.has(slug)) return true;
            return ALLOWED_MODULE_PATHS.some((p) => basePath.startsWith(p));
        });
        if (!hasAccess) {
            throw new CostingServerError(
                "You do not have permission to access Production Costing.",
                403,
                "MODULE_ACCESS_DENIED"
            );
        }
    }

    return {
        userId,
        fullName,
        isAdmin,
        canReverse: isAdmin || isFinanceOrSupervisorRole(directusUser?.role ?? authUser?.role),
    };
}

/**
 * Resolves optional COA links from existing database settings (journal_setting,
 * manufacturing_landed_cost_settings, overhead_types) without ever blocking Close.
 */
async function resolveCostingAccounts(): Promise<Record<string, ResolvedAccountInfo>> {
    const map: Record<string, ResolvedAccountInfo> = {};

    const [settings, landedSettings, overheadTypes, coaRows] = await Promise.all([
        directusReq<Row[]>(
            `/items/journal_setting?filter[code][_eq]=${JOURNAL_SETTING_CODE}&filter[is_active][_eq]=1&fields=id,code&limit=1`,
            {},
            "Load JOB_CLOSE journal setting"
        ).catch(() => []),
        directusReq<Row[]>(
            `/items/manufacturing_landed_cost_settings?fields=inventory_account_id,rounding_variance_account_id&limit=1`,
            {},
            "Load landed cost account settings"
        ).catch(() => []),
        directusReq<Row[]>(
            `/items/overhead_types?fields=id,coa_id&filter[coa_id][_nnull]=true&limit=1`,
            {},
            "Load overhead type COA"
        ).catch(() => []),
        directusReq<Row[]>(
            `/items/chart_of_accounts?fields=coa_id,gl_code,account_title&limit=-1`,
            {},
            "Load chart of accounts"
        ).catch(() => []),
    ]);

    const coaMap = new Map<number, { glCode: string | null; title: string | null }>();
    for (const c of Array.isArray(coaRows) ? coaRows : []) {
        const id = posId(c.coa_id, ["coa_id", "id"]);
        if (!id) continue;
        coaMap.set(id, {
            glCode: str(c.gl_code) || null,
            title: str(c.account_title) || null,
        });
    }

    const bindAccount = (lineCode: string, accountId: number | null) => {
        if (!accountId || map[lineCode]?.accountId) return;
        const coa = coaMap.get(accountId);
        map[lineCode] = {
            accountId,
            glCode: coa?.glCode ?? null,
            accountTitle: coa?.title ?? null,
        };
    };

    const settingId = posId(settings?.[0]?.id, ["id"]);
    if (settingId) {
        const lines = await directusReq<Row[]>(
            `/items/journal_setting_line?filter[journal_setting_id][_eq]=${settingId}&fields=line_code,account_id&limit=-1`,
            {},
            "Load JOB_CLOSE journal setting lines"
        ).catch(() => []);
        for (const l of Array.isArray(lines) ? lines : []) {
            const code = str(l.line_code).toUpperCase();
            const accId = posId(l.account_id, ["coa_id", "id"]);
            if (code && accId) bindAccount(code, accId);
        }
    }

    // Opportunistic fallback from existing ERP account tables
    const invAcc = posId(landedSettings?.[0]?.inventory_account_id, ["coa_id", "id"]);
    if (invAcc) bindAccount("FG_INVENTORY", invAcc);

    const ovhAcc = posId(overheadTypes?.[0]?.coa_id, ["coa_id", "id"]);
    if (ovhAcc) bindAccount("WIP_OVERHEAD", ovhAcc);

    return map;
}

function summarizeQaForJob(committedYields: Row[], runs: Row[], jo: Row) {
    const isClosed = str(jo.status) === CLOSED_STATUS;
    const activeFqc = runs
        .filter((r) => {
            if (!toBool(r.is_active, false)) return false;
            if (r.voided_at) return false;
            if (posId(r.superseded_by_run_id, ["run_id", "id"])) return false;
            return extractStageCode(r.inspection_type) === "fqc";
        })
        .sort((a, b) => {
            const cmp = str(b.created_at).localeCompare(str(a.created_at));
            if (cmp !== 0) return cmp;
            return (posId(b.run_id, ["run_id", "id"]) ?? 0) - (posId(a.run_id, ["run_id", "id"]) ?? 0);
        });

    const latestByLedger = new Map<number, Row>();
    const jobLevelRuns: Row[] = [];
    for (const r of activeFqc) {
        const lid = posId(r.yield_ledger_id, ["ledger_id", "id"]);
        if (lid) {
            if (!latestByLedger.has(lid)) latestByLedger.set(lid, r);
        } else {
            jobLevelRuns.push(r);
        }
    }

    const isCompleteDisp = (d: string) => d === "Accept" || d === "Reject";
    const isBlockingDisp = (d: string) => d === "Hold" || d === "Rework and re-inspect";

    let pendingShiftCount = 0;
    let holdReworkCount = 0;
    let verifiedGood = 0;
    let verifiedBad = 0;
    let hasManualFinal = false;
    const authoritativeRunIds: number[] = [];

    if (committedYields.length > 0) {
        for (const y of committedYields) {
            const lid = posId(y.ledger_id, ["ledger_id", "id"]);
            const run = lid ? latestByLedger.get(lid) : undefined;
            if (!run) {
                pendingShiftCount += 1;
                continue;
            }
            const disp = str(run.disposition);
            const rid = posId(run.run_id, ["run_id", "id"]);
            if (isCompleteDisp(disp)) {
                if (rid) authoritativeRunIds.push(rid);
                verifiedGood += num(run.good_qty);
                verifiedBad += num(run.bad_qty);
            } else {
                pendingShiftCount += 1;
                if (isBlockingDisp(disp)) holdReworkCount += 1;
            }
        }
        for (const r of jobLevelRuns) {
            if (isBlockingDisp(str(r.disposition))) holdReworkCount += 1;
        }
    } else if (jobLevelRuns.length > 0) {
        const latest = jobLevelRuns[0];
        const disp = str(latest.disposition);
        const rid = posId(latest.run_id, ["run_id", "id"]);
        if (isCompleteDisp(disp)) {
            hasManualFinal = true;
            if (rid) authoritativeRunIds.push(rid);
            verifiedGood = num(latest.good_qty);
            verifiedBad = num(latest.bad_qty);
        } else {
            pendingShiftCount = 1;
            if (isBlockingDisp(disp)) holdReworkCount += 1;
        }
    } else {
        pendingShiftCount = 1;
    }

    const shiftScrapQty = committedYields.reduce((s, y) => s + num(y.scrap_quantity), 0);
    const historicalFallback = isClosed && authoritativeRunIds.length === 0;
    const finalGood = historicalFallback ? num(jo.actual_quantity_produced) : verifiedGood;
    const finalBad = historicalFallback ? num(jo.rejected_quantity) : verifiedBad;
    const shiftYieldSum = committedYields.reduce((s, y) => s + num(y.yield_quantity) + num(y.rejected_quantity), 0);
    const producedQty =
        committedYields.length > 0
            ? Math.max(shiftYieldSum, finalGood + finalBad)
            : hasManualFinal
              ? finalGood + finalBad
              : Math.max(num(jo.completed_quantity), finalGood + finalBad);

    return {
        pendingShiftCount,
        holdReworkCount,
        hasManualFinal,
        verifiedGoodQty: round4(finalGood),
        verifiedBadQty: round4(finalBad),
        shiftScrapQty: round4(shiftScrapQty),
        producedQty: round4(producedQty),
        authoritativeRunIds,
        allFinalComplete:
            (committedYields.length > 0 || hasManualFinal) &&
            pendingShiftCount === 0 &&
            holdReworkCount === 0,
    };
}

function normalizeCloseRun(
    r: Row,
    joMap: Map<number, Row>,
    productMap: Map<number, Row>,
    unitMap: Map<number, string>,
    branchMap: Map<number, string>,
    userMap: Map<number, string>
): JobCloseRunRecord {
    const joId = posId(r.job_order_id, ["job_order_id", "id"]) ?? 0;
    const jo = joMap.get(joId);
    const prodId = posId(r.product_id, ["product_id", "id"]) ?? posId(jo?.product_id, ["product_id", "id"]) ?? 0;
    const prod = productMap.get(prodId);
    const uomId = posId(jo?.uom_id, ["unit_id", "id"]) ?? posId(prod?.unit_of_measurement, ["unit_id", "id"]);
    const brId = posId(r.branch_id, ["id"]) ?? posId(jo?.branch_id, ["id"]) ?? 0;
    const closedBy = posId(r.closed_by, ["user_id", "id"]);
    const reversedBy = posId(r.reversed_by, ["user_id", "id"]);

    const statusRaw = str(r.status).toUpperCase();
    const status: JobCloseRunRecord["status"] =
        statusRaw === "POSTED" || statusRaw === "FAILED" || statusRaw === "REVERSED"
            ? statusRaw
            : "POSTING";

    return {
        closeRunId: posId(r.close_run_id, ["close_run_id", "id"]) ?? 0,
        closeNo: strOrDash(r.close_no),
        jobOrderId: joId,
        jobOrderNo: strOrDash(jo?.job_order_no),
        productId: prodId,
        productDescription: strOrDash(prod?.description),
        productCode: strOrDash(prod?.product_code),
        uomShortcut: uomId ? unitMap.get(uomId) || "-" : "-",
        branchId: brId,
        branchName: brId ? branchMap.get(brId) || "-" : "-",
        status,
        targetQty: num(r.target_qty),
        producedQty: num(r.produced_qty),
        verifiedGoodQty: num(r.verified_good_qty),
        verifiedBadQty: num(r.verified_bad_qty),
        allocatedGoodQty: num(r.allocated_good_qty),
        isShortClose: toBool(r.is_short_close, false),
        shortCloseReason: str(r.short_close_reason) || null,
        standardCostPerUnit: num(r.standard_cost_per_unit),
        actualCostPerGoodUnit: num(r.actual_cost_per_good_unit),
        totalStandardCost: num(r.total_standard_cost),
        totalActualCost: num(r.total_actual_cost),
        capitalizedFgCost: num(r.capitalized_fg_cost),
        abnormalSpoilageQty: num(r.abnormal_spoilage_qty),
        abnormalSpoilageCost: num(r.abnormal_spoilage_cost),
        idleCapacityCost: num(r.idle_capacity_cost),
        postingDate: str(r.posting_date).slice(0, 10) || "-",
        remarks: str(r.remarks) || null,
        closedByName: closedBy ? userMap.get(closedBy) || `User #${closedBy}` : "-",
        closedAt: str(r.closed_at),
        reversedByName: reversedBy ? userMap.get(reversedBy) || `User #${reversedBy}` : null,
        reversedAt: str(r.reversed_at) || null,
        reversalReason: str(r.reversal_reason) || null,
    };
}

export async function loadJobCloseOutRegister(): Promise<JobCloseOutRegisterResponse> {
    const [jobOrdersRaw, productsRaw, branchesRaw, unitsRaw, landedCostsRaw, timeZone] = await Promise.all([
        directusReq<Row[]>(
            "/items/manufacturing_job_orders?fields=job_order_id,job_order_no,status,product_id,branch_id,uom_id,target_quantity,actual_quantity_produced,completed_quantity,rejected_quantity,start_date,end_date,closed_at,created_at&sort=-created_at,-job_order_id&limit=-1",
            {},
            "Fetch job orders"
        ),
        directusReq<Row[]>(
            "/items/products?fields=product_id,description,product_code,unit_of_measurement,cost_per_unit,estimated_unit_cost&limit=-1",
            {},
            "Fetch products"
        ),
        directusReq<Row[]>(
            "/items/branches?fields=id,branch_name,isActive&filter[isActive][_eq]=1&limit=-1",
            {},
            "Fetch active branches"
        ),
        directusReq<Row[]>(
            "/items/units?fields=unit_id,unit_shortcut,unit_name&limit=-1",
            {},
            "Fetch units"
        ),
        directusReq<Row[]>(
            "/items/v_mm_rm_landed_cost_current?fields=product_id,reference_landed_unit_cost,median_purchase_unit_cost&limit=-1",
            {},
            "Fetch reference landed costs"
        ).catch(() => []),
        fetchConfiguredTimeZone(),
    ]);

    const branchMap = new Map<number, string>();
    for (const b of Array.isArray(branchesRaw) ? branchesRaw : []) {
        if (!toBool(b.isActive, false)) continue;
        const id = posId(b.id, ["id"]);
        const name = str(b.branch_name);
        if (id && name) branchMap.set(id, name);
    }

    // All statuses shown, restricted to active branches (isActive = 1)
    const activeBranchJos = (Array.isArray(jobOrdersRaw) ? jobOrdersRaw : []).filter((jo) => {
        const brId = posId(jo.branch_id, ["id"]);
        return brId !== null && branchMap.has(brId);
    });

    const joIds = activeBranchJos
        .map((j) => posId(j.job_order_id, ["job_order_id", "id"]))
        .filter((id): id is number => id !== null);

    const [yieldsRaw, qaRunsRaw, joMaterialsRaw, closeRunsRaw] = await Promise.all([
        directusByIds(
            "manufacturing_job_order_yield_ledger",
            "job_order_id",
            joIds,
            "ledger_id,job_order_id,yield_quantity,rejected_quantity,scrap_quantity,commit_status",
            "Fetch job order yields"
        ),
        directusByIds(
            "quality_inspection_runs",
            "job_order_id",
            joIds,
            "run_id,job_order_id,yield_ledger_id,inspection_type,disposition,good_qty,bad_qty,is_active,voided_at,superseded_by_run_id,created_at",
            "Fetch production inspection runs"
        ),
        directusByIds(
            "manufacturing_job_order_materials",
            "job_order_id",
            joIds,
            "jo_material_id,job_order_id",
            "Fetch job order materials"
        ),
        directusByIds(
            "mm_job_close_runs",
            "job_order_id",
            joIds,
            "close_run_id,close_no,job_order_id,status,allocated_good_qty,is_active,created_at",
            "Fetch job close runs"
        ).catch(() => []),
    ]);

    const joMatIds = joMaterialsRaw
        .map((m) => posId(m.jo_material_id, ["jo_material_id", "id"]))
        .filter((id): id is number => id !== null);

    const reservationsRaw = await directusByIds(
        "manufacturing_job_order_materials_reservations",
        "jo_material_id",
        joMatIds,
        "jo_materials_reservation_id,jo_material_id,product_id,issued_to_wip_quantity,actual_used_quantity,returned_quantity,remaining_wip_quantity",
        "Fetch material reservations"
    );

    const productMap = new Map<number, Row>();
    for (const p of Array.isArray(productsRaw) ? productsRaw : []) {
        const id = posId(p.product_id, ["product_id", "id"]);
        if (id) productMap.set(id, p);
    }
    const unitMap = new Map<number, string>();
    for (const u of Array.isArray(unitsRaw) ? unitsRaw : []) {
        const id = posId(u.unit_id, ["unit_id", "id"]);
        const label = str(u.unit_shortcut) || str(u.unit_name);
        if (id && label) unitMap.set(id, label);
    }
    const landedCostMap = new Map<number, number>();
    for (const lc of Array.isArray(landedCostsRaw) ? landedCostsRaw : []) {
        const pid = posId(lc.product_id, ["product_id", "id"]);
        const cost = num(lc.reference_landed_unit_cost) || num(lc.median_purchase_unit_cost);
        if (pid && cost > 0) landedCostMap.set(pid, cost);
    }

    const yieldsByJo = new Map<number, Row[]>();
    for (const y of yieldsRaw) {
        if (str(y.commit_status).toUpperCase() !== "COMMITTED") continue;
        const jid = posId(y.job_order_id, ["job_order_id", "id"]);
        if (!jid) continue;
        const arr = yieldsByJo.get(jid) ?? [];
        arr.push(y);
        yieldsByJo.set(jid, arr);
    }
    const qaByJo = new Map<number, Row[]>();
    for (const r of qaRunsRaw) {
        const jid = posId(r.job_order_id, ["job_order_id", "id"]);
        if (!jid) continue;
        const arr = qaByJo.get(jid) ?? [];
        arr.push(r);
        qaByJo.set(jid, arr);
    }
    const matToJo = new Map<number, number>();
    for (const m of joMaterialsRaw) {
        const mid = posId(m.jo_material_id, ["jo_material_id", "id"]);
        const jid = posId(m.job_order_id, ["job_order_id", "id"]);
        if (mid && jid) matToJo.set(mid, jid);
    }
    const resByJo = new Map<number, Row[]>();
    for (const r of reservationsRaw) {
        const jid = matToJo.get(posId(r.jo_material_id, ["jo_material_id", "id"]) ?? -1);
        if (!jid) continue;
        const arr = resByJo.get(jid) ?? [];
        arr.push(r);
        resByJo.set(jid, arr);
    }
    const latestPostedCloseByJo = new Map<number, Row>();
    for (const cr of closeRunsRaw) {
        if (!toBool(cr.is_active, true)) continue;
        if (str(cr.status).toUpperCase() !== "POSTED") continue;
        const jid = posId(cr.job_order_id, ["job_order_id", "id"]);
        if (!jid) continue;
        const prev = latestPostedCloseByJo.get(jid);
        if (!prev || str(cr.created_at) > str(prev.created_at)) {
            latestPostedCloseByJo.set(jid, cr);
        }
    }

    const jobOrders: JobCloseOutRegisterRow[] = activeBranchJos.map((jo) => {
        const joId = posId(jo.job_order_id, ["job_order_id", "id"]) ?? 0;
        const prodId = posId(jo.product_id, ["product_id", "id"]) ?? 0;
        const prod = productMap.get(prodId);
        const brId = posId(jo.branch_id, ["id"]) ?? 0;
        const uomId = posId(jo.uom_id, ["unit_id", "id"]) ?? posId(prod?.unit_of_measurement, ["unit_id", "id"]);
        const status = strOrDash(jo.status);
        const targetQty = num(jo.target_quantity);

        const qa = summarizeQaForJob(yieldsByJo.get(joId) ?? [], qaByJo.get(joId) ?? [], jo);
        const resRows = resByJo.get(joId) ?? [];

        let openWipQty = 0;
        let openWipValue = 0;
        let unbalancedCount = 0;
        for (const r of resRows) {
            const issued = num(r.issued_to_wip_quantity);
            const consumed = num(r.actual_used_quantity);
            const returned = num(r.returned_quantity);
            const rem = num(r.remaining_wip_quantity);
            if (!isReservationBalanced(issued, consumed, returned, rem)) unbalancedCount += 1;
            if (rem > WIP_TOLERANCE) {
                openWipQty += rem;
                const rProdId = posId(r.product_id, ["product_id", "id"]) ?? -1;
                const rProd = productMap.get(rProdId);
                const matCost =
                    landedCostMap.get(rProdId) ??
                    (num(rProd?.cost_per_unit) > 0
                        ? num(rProd?.cost_per_unit)
                        : num(rProd?.estimated_unit_cost));
                openWipValue += rem * matCost;
            }
        }

        const postedClose = latestPostedCloseByJo.get(joId);
        const allocatedGoodQty = postedClose ? num(postedClose.allocated_good_qty) : 0;

        let blockerCount = 0;
        if (status !== CLOSED_STATUS) {
            if (status !== FOR_CLOSING_STATUS) blockerCount += 1;
            if (!qa.allFinalComplete) blockerCount += 1;
            if (qa.holdReworkCount > 0) blockerCount += 1;
            if (openWipQty > WIP_TOLERANCE || unbalancedCount > 0) blockerCount += 1;
        }

        let readinessState: CloseReadinessState = "needs_review";
        let readinessLabel = "Needs Review";
        if (status === CLOSED_STATUS) {
            readinessState = "closed";
            readinessLabel = "Closed";
        } else if (status === IN_PRODUCTION_STATUS || status === FOR_QA_STATUS || status === "Production Completed") {
            readinessState = "live_cost";
            readinessLabel = "Live Cost";
        } else if (status === FOR_CLOSING_STATUS && blockerCount === 0) {
            readinessState = "ready_to_close";
            readinessLabel = "Ready to Close";
        }

        return {
            jobOrderId: joId,
            jobOrderNo: strOrDash(jo.job_order_no),
            status,
            productId: prodId,
            productDescription: strOrDash(prod?.description),
            productCode: strOrDash(prod?.product_code),
            branchId: brId,
            branchName: branchMap.get(brId) || "-",
            uomShortcut: uomId ? unitMap.get(uomId) || "-" : "-",
            targetQty: round4(targetQty),
            producedQty: qa.producedQty,
            verifiedGoodQty: qa.verifiedGoodQty,
            verifiedBadQty: qa.verifiedBadQty,
            allocatedGoodQty: round4(allocatedGoodQty),
            openWipQty: round4(openWipQty),
            openWipValue: round2(openWipValue),
            readinessState,
            readinessLabel,
            blockerCount,
            isShortClose: status === FOR_CLOSING_STATUS && qa.verifiedGoodQty < targetQty,
            latestCloseNo: postedClose ? str(postedClose.close_no) || null : null,
            startDate: str(jo.start_date).slice(0, 10) || null,
            endDate: str(jo.end_date).slice(0, 10) || null,
            closedAt: str(jo.closed_at) || null,
            createdAt: str(jo.created_at) || null,
        };
    });

    const branches: FilterLookupOption[] = [...branchMap.entries()]
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name));

    return {
        jobOrders,
        branches,
        timeZone,
        todayInZone: todayInZone(timeZone),
    };
}

export async function loadJobCloseOutRegisterBootstrap(): Promise<{
    data: JobCloseOutRegisterResponse | null;
    error: string | null;
}> {
    try {
        await requireProductionCostingAccess();
        const data = await loadJobCloseOutRegister();
        return { data, error: null };
    } catch (err) {
        return {
            data: null,
            error: err instanceof Error ? err.message : "Failed to load Job Close-Out register.",
        };
    }
}

export async function loadJobCloseOutDetail(
    jobOrderId: number,
    actor: AuthenticatedCostingActor
): Promise<JobCloseOutDetailResponse> {
    const joRows = await directusReq<Row[]>(
        `/items/manufacturing_job_orders?filter[job_order_id][_eq]=${jobOrderId}&fields=job_order_id,job_order_no,status,product_id,version_id,branch_id,uom_id,target_quantity,actual_quantity_produced,completed_quantity,rejected_quantity,start_date,end_date,closed_at,created_at&limit=1`,
        {},
        "Load job order"
    );
    const jo = joRows?.[0];
    if (!jo) {
        throw new CostingServerError(`Job Order #${jobOrderId} was not found.`, 404, "JOB_ORDER_NOT_FOUND");
    }

    const productId = posId(jo.product_id, ["product_id", "id"]) ?? 0;
    const versionId = posId(jo.version_id, ["version_id", "id"]) ?? 0;
    const branchId = posId(jo.branch_id, ["id"]) ?? 0;
    const uomId = posId(jo.uom_id, ["unit_id", "id"]);

    const [
        productsRaw,
        unitsRaw,
        branchesRaw,
        versionsRaw,
        versionPosRaw,
        versionOverheadsRaw,
        recipeRoutesRaw,
        joRoutesRaw,
        yieldsRaw,
        qaRunsRaw,
        joMaterialsRaw,
        maintenanceRaw,
        statusHistRaw,
        branchLotsRaw,
        closeRunsRaw,
        positionsRaw,
        accountLookup,
        timeZone,
    ] = await Promise.all([
        directusByIds("products", "product_id", [productId], "product_id,description,product_code,unit_of_measurement,product_type", "Load product"),
        directusReq<Row[]>("/items/units?fields=unit_id,unit_shortcut,unit_name&limit=-1", {}, "Load units"),
        directusReq<Row[]>("/items/branches?fields=id,branch_name,isActive&filter[isActive][_eq]=1&limit=-1", {}, "Load active branches"),
        directusByIds("product_manufacturing_version", "version_id", [versionId], "version_id,base_quantity,expected_yield_percentage,custom_overhead", "Load recipe version"),
        directusByIds("product_version_positions", "version_id", [versionId], "id,version_id,manpower_count,hourly_rate,hours_required,category,ot_hours,include_mandates,sss_amount,phic_amount,hdmf_amount", "Load version staffing"),
        directusByIds("product_version_overheads", "version_id", [versionId], "id,version_id,overhead_type_id,cost,allocation_basis,is_active,remarks", "Load version overheads", { "filter[is_active][_eq]": "1" }).catch(() => []),
        directusByIds("manufacturing_routes", "version_id", [versionId], "route_id,work_center_id,setup_time_hours,run_time_hours,expected_labor_cost", "Load recipe routes"),
        directusByIds("manufacturing_job_order_routes", "job_order_id", [jobOrderId], "jo_route_id,sequence_order,work_center_id,planned_setup_hours,planned_run_hours,actual_setup_hours,actual_run_hours,actual_labor_cost,status", "Load job order routes"),
        directusByIds("manufacturing_job_order_yield_ledger", "job_order_id", [jobOrderId], "ledger_id,job_order_id,shift_name,yield_quantity,rejected_quantity,scrap_quantity,commit_status", "Load yields"),
        directusByIds("quality_inspection_runs", "job_order_id", [jobOrderId], "run_id,record_no,inspection_type,yield_ledger_id,shift_label,inspected_lot_qty,is_manual_qty,good_qty,bad_qty,sampling_result,disposition,ncr_no,inspector_id,inspection_date,is_active,voided_at,superseded_by_run_id,created_at", "Load production inspection runs"),
        directusByIds("manufacturing_job_order_materials", "job_order_id", [jobOrderId], "jo_material_id,product_id,uom_id,allocated_quantity,actual_consumed_quantity", "Load job order materials"),
        directusByIds("manufacturing_asset_maintenance_history", "source_job_order_id", [jobOrderId], "id,asset_id,started_at,ended_at", "Load breakdowns"),
        directusByIds("manufacturing_job_order_status_history", "job_order_id", [jobOrderId], "history_id,old_status,new_status,changed_at", "Load status history"),
        directusReq<Row[]>(
            `/items/mm_lots?filter[branch_id][_eq]=${branchId}&filter[status][_eq]=ACTIVE&fields=lot_id,lot_name,branch_id,unit_id,max_batch_capacity,description&sort=lot_name&limit=-1`,
            {},
            "Load active branch lots"
        ),
        directusByIds("mm_job_close_runs", "job_order_id", [jobOrderId], "*", "Load job close runs").catch(() => []),
        directusReq<Row[]>("/items/positions?filter[is_active][_eq]=1&fields=id,position_name,daily_rate&limit=-1", {}, "Load active positions").catch(() => []),
        resolveCostingAccounts(),
        fetchConfiguredTimeZone(),
    ]);

    const recipeRouteIds = recipeRoutesRaw.map((r) => posId(r.route_id, ["route_id", "id"])).filter((n): n is number => n !== null);
    const joRouteIds = joRoutesRaw.map((r) => posId(r.jo_route_id, ["jo_route_id", "id"])).filter((n): n is number => n !== null);
    const ledgerIds = yieldsRaw.map((y) => posId(y.ledger_id, ["ledger_id", "id"])).filter((n): n is number => n !== null);
    const joMatIds = joMaterialsRaw.map((m) => posId(m.jo_material_id, ["jo_material_id", "id"])).filter((n): n is number => n !== null);
    const histIds = statusHistRaw.map((h) => posId(h.history_id, ["history_id", "id"])).filter((n): n is number => n !== null);
    const wcIds = [
        ...recipeRoutesRaw.map((r) => posId(r.work_center_id, ["work_center_id", "id"])),
        ...joRoutesRaw.map((r) => posId(r.work_center_id, ["work_center_id", "id"])),
    ].filter((n): n is number => n !== null);
    const lotIds = branchLotsRaw.map((l) => posId(l.lot_id, ["lot_id", "id"])).filter((n): n is number => n !== null);

    const activeCloseRow =
        [...closeRunsRaw]
            .filter((r) => toBool(r.is_active, true) && str(r.status).toUpperCase() === "POSTED")
            .sort((a, b) => str(b.created_at).localeCompare(str(a.created_at)))[0] || null;
    const activeCloseRunId = activeCloseRow ? posId(activeCloseRow.close_run_id, ["close_run_id", "id"]) : null;

    const [
        routeBomRaw,
        routeOpsRaw,
        consumagesRaw,
        reservationsRaw,
        workCentersRaw,
        yieldEvidenceRaw,
        histEvidenceRaw,
        lotBatchesRaw,
        postedAllocationsRaw,
    ] = await Promise.all([
        directusByIds("manufacturing_routes_bom", "route_id", recipeRouteIds, "id,route_id,product_id,quantity_required,wastage_factor_percentage,cost_per_unit", "Load recipe BOM"),
        directusByIds("manufacturing_job_order_route_operators", "jo_route_id", joRouteIds, "jo_route_operator_id,jo_route_id,operator_id,logged_hours,hourly_rate,started_at,stopped_at,is_active", "Load route operators"),
        directusByIds("manufacturing_job_order_yield_ledger_bom_consumage", "ledger_id", ledgerIds, "consumage_id,ledger_id,product_id,quantity_consumed,theoretical_quantity,batch_no,reservation_id,jo_material_id", "Load BOM consumption"),
        directusByIds("manufacturing_job_order_materials_reservations", "jo_material_id", joMatIds, "jo_materials_reservation_id,jo_material_id,product_id,branch_id,batch_no,uom_id,inventory_lot_id,issued_to_wip_quantity,actual_used_quantity,returned_quantity,remaining_wip_quantity", "Load WIP reservations"),
        directusByIds("manufacturing_work_centers", "work_center_id", wcIds, "work_center_id,work_center_name,overhead_cost_per_hour", "Load work centers"),
        directusByIds("manufacturing_job_order_yield_evidence", "ledger_id", ledgerIds, "evidence_id,ledger_id,directus_file_id,evidence_type,uploaded_at,file_size", "Load yield evidence").catch(() => []),
        directusByIds("manufacturing_job_order_status_history_evidence", "status_history_id", histIds, "evidence_id,status_history_id,directus_file_id", "Load status history evidence").catch(() => []),
        directusByIds("mm_inventory_lots", "lot_id", lotIds, "inventory_lot_id,lot_id,status", "Load active lot batches", { "filter[status][_eq]": "ACTIVE" }),
        activeCloseRunId
            ? directusByIds("mm_job_close_output_allocations", "close_run_id", [activeCloseRunId], "*", "Load posted FG allocations", { "filter[is_active][_eq]": "1" }).catch(() => [])
            : Promise.resolve([]),
    ]);

    const matProdIds = [
        ...consumagesRaw.map((c) => posId(c.product_id, ["product_id", "id"])),
        ...reservationsRaw.map((r) => posId(r.product_id, ["product_id", "id"])),
        ...joMaterialsRaw.map((m) => posId(m.product_id, ["product_id", "id"])),
        ...routeBomRaw.map((b) => posId(b.product_id, ["product_id", "id"])),
    ].filter((n): n is number => n !== null);
    const operatorIds = routeOpsRaw
        .map((op) => posId(op.operator_id, ["user_id", "id"]))
        .filter((n): n is number => n !== null);
    const userIds = [
        ...operatorIds,
        ...qaRunsRaw.map((r) => posId(r.inspector_id, ["user_id", "id"])),
        activeCloseRow ? posId(activeCloseRow.closed_by, ["user_id", "id"]) : null,
        activeCloseRow ? posId(activeCloseRow.reversed_by, ["user_id", "id"]) : null,
    ].filter((n): n is number => n !== null);

    const [matProductsRaw, landedCostsRaw, poReceivingRaw, usersRaw, userWagesRaw] = await Promise.all([
        directusByIds("products", "product_id", matProdIds, "product_id,description,product_code,cost_per_unit,estimated_unit_cost", "Load material products"),
        directusByIds("v_mm_rm_landed_cost_current", "product_id", matProdIds, "product_id,reference_landed_unit_cost,median_purchase_unit_cost", "Load reference landed costs").catch(() => []),
        directusByIds("purchase_order_receiving", "product_id", matProdIds, "product_id,batch_no,final_landed_unit_cost,unit_price,received_date", "Load PO receiving costs", {
            "filter[isPosted][_eq]": "1",
            "filter[is_reverted][_eq]": "0",
            sort: "-received_date,-purchase_order_product_id",
        }).catch(() => []),
        directusByIds("user", "user_id", userIds, "user_id,user_fname,user_lname,user_position", "Load user profiles"),
        directusByIds("user_wage_management", "user_id", operatorIds, "id,user_id,daily_wage,updated_date,created_date", "Load operator wages", {
            sort: "-updated_date,-id",
        }).catch(() => []),
    ]);

    // Build lookup maps
    const unitMap = new Map<number, string>();
    for (const u of unitsRaw) {
        const id = posId(u.unit_id, ["unit_id", "id"]);
        const label = str(u.unit_shortcut) || str(u.unit_name);
        if (id && label) unitMap.set(id, label);
    }
    const branchMap = new Map<number, string>();
    for (const b of branchesRaw) {
        if (!toBool(b.isActive, false)) continue;
        const id = posId(b.id, ["id"]);
        const name = str(b.branch_name);
        if (id && name) branchMap.set(id, name);
    }
    const wcMap = new Map<number, Row>();
    for (const w of workCentersRaw) {
        const id = posId(w.work_center_id, ["work_center_id", "id"]);
        if (id) wcMap.set(id, w);
    }
    const matProdMap = new Map<number, Row>();
    const prodMasterCostMap = new Map<number, number>();
    for (const p of matProductsRaw) {
        const id = posId(p.product_id, ["product_id", "id"]);
        if (!id) continue;
        matProdMap.set(id, p);
        const masterCost = num(p.cost_per_unit) > 0 ? num(p.cost_per_unit) : num(p.estimated_unit_cost);
        if (masterCost > 0) prodMasterCostMap.set(id, masterCost);
    }
    const landedCostMap = new Map<number, number>();
    for (const lc of landedCostsRaw) {
        const pid = posId(lc.product_id, ["product_id", "id"]);
        const cost = num(lc.reference_landed_unit_cost) > 0
            ? num(lc.reference_landed_unit_cost)
            : num(lc.median_purchase_unit_cost);
        if (pid && cost > 0) landedCostMap.set(pid, cost);
    }
    const poBatchCostMap = new Map<string, number>();
    const poLatestCostByProd = new Map<number, number>();
    for (const pr of poReceivingRaw) {
        const pid = posId(pr.product_id, ["product_id", "id"]);
        if (!pid) continue;
        const cost = num(pr.final_landed_unit_cost) > 0 ? num(pr.final_landed_unit_cost) : num(pr.unit_price);
        if (cost <= 0) continue;
        const batchKey = str(pr.batch_no).toUpperCase();
        if (batchKey && !poBatchCostMap.has(`${pid}:${batchKey}`)) {
            poBatchCostMap.set(`${pid}:${batchKey}`, cost);
        }
        if (!poLatestCostByProd.has(pid)) {
            poLatestCostByProd.set(pid, cost);
        }
    }
    const reservationById = new Map<number, Row>();
    for (const r of reservationsRaw) {
        const rid = posId(r.jo_materials_reservation_id, ["jo_materials_reservation_id", "id"]);
        if (rid) reservationById.set(rid, r);
    }
    const userMap = new Map<number, string>();
    const userPositionMap = new Map<number, string>();
    for (const u of usersRaw) {
        const id = posId(u.user_id, ["user_id", "id"]);
        if (!id) continue;
        const name = [str(u.user_fname), str(u.user_lname)].filter(Boolean).join(" ");
        if (name) userMap.set(id, name);
        const pos = str(u.user_position).toUpperCase();
        if (pos) userPositionMap.set(id, pos);
    }
    const operatorHourlyFromWage = new Map<number, number>();
    for (const w of userWagesRaw) {
        const uid = posId(w.user_id, ["user_id", "id"]);
        const daily = num(w.daily_wage);
        if (uid && daily > 0 && !operatorHourlyFromWage.has(uid)) {
            operatorHourlyFromWage.set(uid, round4(daily / 8));
        }
    }
    const positionHourlyMap = new Map<string, number>();
    for (const p of positionsRaw) {
        const nameKey = str(p.position_name).toUpperCase();
        const daily = num(p.daily_rate);
        if (nameKey && daily > 0 && !positionHourlyMap.has(nameKey)) {
            positionHourlyMap.set(nameKey, round4(daily / 8));
        }
    }
    const yieldShiftMap = new Map<number, string>();
    for (const y of yieldsRaw) {
        const lid = posId(y.ledger_id, ["ledger_id", "id"]);
        if (lid) yieldShiftMap.set(lid, strOrDash(y.shift_name));
    }

    const committedYields = yieldsRaw.filter((y) => str(y.commit_status).toUpperCase() === "COMMITTED");
    const qa = summarizeQaForJob(committedYields, qaRunsRaw, jo);

    // Standard costs from recipe version
    const version = versionsRaw[0];
    const baseQty = Math.max(1, num(version?.base_quantity, 1));
    const expectedYieldPct = num(version?.expected_yield_percentage, 100);
    const stdBomCostByProd = new Map<number, number>();
    let stdMatPerBatch = 0;
    for (const b of routeBomRaw) {
        const pid = posId(b.product_id, ["product_id", "id"]);
        const uCost = num(b.cost_per_unit);
        if (pid && uCost > 0) stdBomCostByProd.set(pid, uCost);
        stdMatPerBatch += num(b.quantity_required) * (1 + num(b.wastage_factor_percentage) / 100) * uCost;
    }
    const materialsStandardUnitCost = routeBomRaw.length > 0 ? stdMatPerBatch / baseQty : 0;

    const stdLaborPerBatch =
        versionPosRaw.length > 0
            ? versionPosRaw
                  .filter((p) => str(p.category || "direct_labor") === "direct_labor")
                  .reduce((sum, p) => {
                      const mp = num(p.manpower_count, 1);
                      const base = mp * num(p.hours_required) * num(p.hourly_rate);
                      const ot = mp * num(p.ot_hours) * num(p.hourly_rate) * 1.25;
                      const mand =
                          num(p.include_mandates) === 1
                              ? mp * (num(p.sss_amount) + num(p.phic_amount) + num(p.hdmf_amount))
                              : 0;
                      return sum + base + ot + mand;
                  }, 0)
            : recipeRoutesRaw.reduce((s, r) => s + num(r.expected_labor_cost), 0);
    const laborStandardUnitCost = stdLaborPerBatch / baseQty;

    const plannedMachineHours = recipeRoutesRaw.reduce(
        (s, r) => s + num(r.setup_time_hours) + num(r.run_time_hours),
        0
    );
    const stdRouteOverheadPerBatch = recipeRoutesRaw.reduce((s, r) => {
        const wc = wcMap.get(posId(r.work_center_id, ["work_center_id", "id"]) ?? -1);
        return s + (num(r.setup_time_hours) + num(r.run_time_hours)) * num(wc?.overhead_cost_per_hour);
    }, 0);
    const stdVersionOverheadPerBatch =
        versionOverheadsRaw.length > 0
            ? versionOverheadsRaw.reduce((sum, ov) => {
                  const cost = num(ov.cost);
                  const basis = str(ov.allocation_basis).toLowerCase();
                  if (basis === "per_batch") return sum + cost;
                  if (basis === "per_machine_hour") return sum + cost * plannedMachineHours;
                  if (basis === "percentage_of_labor") return sum + (cost / 100) * stdLaborPerBatch;
                  return sum + cost * baseQty;
              }, 0)
            : num(version?.custom_overhead);
    const stdOverheadPerBatch = stdRouteOverheadPerBatch + stdVersionOverheadPerBatch;
    const overheadStandardUnitCost = stdOverheadPerBatch / baseQty;

    // Helper: resolve real production material unit cost (never relies on mm_inventory_lots.unit_cost)
    const resolveMaterialUnitCost = (pid: number | null, batchNo: string): number | null => {
        if (!pid) return null;
        const batchKey = batchNo.trim().toUpperCase();
        if (batchKey) {
            const poBatch = poBatchCostMap.get(`${pid}:${batchKey}`);
            if (poBatch !== undefined && poBatch > 0) return poBatch;
        }
        const landed = landedCostMap.get(pid);
        if (landed !== undefined && landed > 0) return landed;
        const poLatest = poLatestCostByProd.get(pid);
        if (poLatest !== undefined && poLatest > 0) return poLatest;
        const prodMaster = prodMasterCostMap.get(pid);
        if (prodMaster !== undefined && prodMaster > 0) return prodMaster;
        const bomCost = stdBomCostByProd.get(pid);
        if (bomCost !== undefined && bomCost > 0) return bomCost;
        return null;
    };

    // Actual Direct Materials (from consumed shift materials, falling back to reservations/JO materials if consumage is empty)
    const materialsMissingSet = new Set<string>();
    const consumptionLines: MaterialConsumptionLineInput[] = [];
    let materialsActualCost = 0;

    const activeConsumages = consumagesRaw.filter((c) => num(c.quantity_consumed) > 0);
    if (activeConsumages.length > 0) {
        for (const c of activeConsumages) {
            const qty = num(c.quantity_consumed);
            const pid = posId(c.product_id, ["product_id", "id"]);
            const resRow = posId(c.reservation_id, ["jo_materials_reservation_id", "id"])
                ? reservationById.get(posId(c.reservation_id, ["jo_materials_reservation_id", "id"])!)
                : undefined;
            const batchNo = str(c.batch_no) || str(resRow?.batch_no);
            const matUnitCost = resolveMaterialUnitCost(pid, batchNo);
            if (matUnitCost === null || matUnitCost <= 0) {
                const matLabel =
                    (pid ? str(matProdMap.get(pid)?.description) || `Material #${pid}` : "Unknown material") +
                    (batchNo ? ` (${batchNo})` : "");
                materialsMissingSet.add(`Missing unit cost for material ${matLabel}`);
            } else {
                materialsActualCost += qty * matUnitCost;
            }
            consumptionLines.push({
                actualConsumedQty: qty,
                theoreticalQty: num(c.theoretical_quantity, qty),
                actualLotUnitCost: matUnitCost,
                standardBomUnitCost: pid ? stdBomCostByProd.get(pid) ?? null : null,
            });
        }
    } else {
        const usedReservations = reservationsRaw.filter((r) => num(r.actual_used_quantity) > 0);
        for (const r of usedReservations) {
            const qty = num(r.actual_used_quantity);
            const pid = posId(r.product_id, ["product_id", "id"]);
            const batchNo = str(r.batch_no);
            const matUnitCost = resolveMaterialUnitCost(pid, batchNo);
            if (matUnitCost === null || matUnitCost <= 0) {
                const matLabel =
                    (pid ? str(matProdMap.get(pid)?.description) || `Material #${pid}` : "Unknown material") +
                    (batchNo ? ` (${batchNo})` : "");
                materialsMissingSet.add(`Missing unit cost for material ${matLabel}`);
            } else {
                materialsActualCost += qty * matUnitCost;
            }
            consumptionLines.push({
                actualConsumedQty: qty,
                theoreticalQty: qty,
                actualLotUnitCost: matUnitCost,
                standardBomUnitCost: pid ? stdBomCostByProd.get(pid) ?? null : null,
            });
        }
    }
    const materialsMissing = [...materialsMissingSet];

    // Actual Direct Labor (operator logged hours × hourly rate from route operator -> user_wage_management -> positions)
    const routeLaborFallbackByRouteId = new Map<number, number>();
    for (const r of joRoutesRaw) {
        const rid = posId(r.jo_route_id, ["jo_route_id", "id"]);
        const actLabor = num(r.actual_labor_cost);
        if (rid && actLabor > 0) routeLaborFallbackByRouteId.set(rid, actLabor);
    }
    const appliedRouteFallbackIds = new Set<number>();
    const laborMissingSet = new Set<string>();
    let laborActualCost = 0;
    let runningTimersCount = 0;
    for (const op of routeOpsRaw) {
        if (toBool(op.is_active, true) && op.started_at && !op.stopped_at) {
            runningTimersCount += 1;
        }
        const hrs = num(op.logged_hours);
        const opId = posId(op.operator_id, ["user_id", "id"]);
        const joRtId = posId(op.jo_route_id, ["jo_route_id", "id"]);
        let rate = num(op.hourly_rate);
        if (rate <= 0 && opId) {
            rate = operatorHourlyFromWage.get(opId) ?? 0;
        }
        if (rate <= 0 && opId) {
            const posName = userPositionMap.get(opId);
            if (posName) rate = positionHourlyMap.get(posName) ?? 0;
        }
        if (hrs > 0 && rate <= 0) {
            if (joRtId && routeLaborFallbackByRouteId.has(joRtId)) {
                if (!appliedRouteFallbackIds.has(joRtId)) {
                    laborActualCost += routeLaborFallbackByRouteId.get(joRtId)!;
                    appliedRouteFallbackIds.add(joRtId);
                }
            } else {
                const opName = (opId ? userMap.get(opId) : null) || `Operator #${op.operator_id}`;
                laborMissingSet.add(`Missing hourly rate for ${opName} (configure in User Wage Management or Positions)`);
            }
        } else {
            laborActualCost += hrs * rate;
        }
    }
    const laborMissing = [...laborMissingSet];

    // Actual Manufacturing Overhead (work center machine/setup hours + version factory/other overheads)
    const overheadMissingSet = new Set<string>();
    let overheadActualCost = 0;
    let actualMachineHours = 0;
    let incompleteRoutesCount = 0;
    for (const r of joRoutesRaw) {
        const rtStatus = str(r.status).toLowerCase();
        if (rtStatus !== "completed" && rtStatus !== "done" && rtStatus !== "skipped") {
            incompleteRoutesCount += 1;
        }
        const hrs = num(r.actual_setup_hours) + num(r.actual_run_hours);
        actualMachineHours += hrs;
        const wc = wcMap.get(posId(r.work_center_id, ["work_center_id", "id"]) ?? -1);
        const rate = num(wc?.overhead_cost_per_hour);
        if (hrs > 0 && rate <= 0) {
            overheadMissingSet.add(`Missing overhead rate for work center ${str(wc?.work_center_name) || `#${r.work_center_id}`}`);
        } else {
            overheadActualCost += hrs * rate;
        }
    }
    if (versionOverheadsRaw.length > 0) {
        for (const ov of versionOverheadsRaw) {
            const cost = num(ov.cost);
            if (cost <= 0) continue;
            const basis = str(ov.allocation_basis).toLowerCase();
            if (basis === "per_batch") {
                overheadActualCost += cost;
            } else if (basis === "per_machine_hour") {
                overheadActualCost += cost * actualMachineHours;
            } else if (basis === "percentage_of_labor") {
                overheadActualCost += (cost / 100) * laborActualCost;
            } else {
                overheadActualCost += cost * qa.producedQty;
            }
        }
    } else if (num(version?.custom_overhead) > 0 && qa.producedQty > 0) {
        overheadActualCost += num(version?.custom_overhead) * (qa.producedQty / baseQty);
    }
    const overheadMissing = [...overheadMissingSet];

    let postedBreakdownMinutes = 0;
    let openBreakdownsCount = 0;
    for (const m of maintenanceRaw) {
        if (m.started_at && !m.ended_at) {
            openBreakdownsCount += 1;
        } else if (m.started_at && m.ended_at) {
            const diff = new Date(str(m.ended_at)).getTime() - new Date(str(m.started_at)).getTime();
            if (diff > 0) postedBreakdownMinutes += diff / 60_000;
        }
    }
    const primaryWcRate = workCentersRaw.length > 0 ? num(workCentersRaw[0]?.overhead_cost_per_hour) : null;

    // WIP reservation rows
    const wipRows: MaterialWipRow[] = reservationsRaw.map((r) => {
        const issued = num(r.issued_to_wip_quantity);
        const consumed = num(r.actual_used_quantity);
        const returned = num(r.returned_quantity);
        const remaining = num(r.remaining_wip_quantity);
        const rPid = posId(r.product_id, ["product_id", "id"]);
        const unitCost = resolveMaterialUnitCost(rPid, str(r.batch_no)) ?? 0;
        const prod = matProdMap.get(rPid ?? -1);
        const muId = posId(r.uom_id, ["unit_id", "id"]);
        const rBrId = posId(r.branch_id, ["id"]);
        return {
            reservationId: posId(r.jo_materials_reservation_id, ["jo_materials_reservation_id", "id"]) ?? 0,
            joMaterialId: posId(r.jo_material_id, ["jo_material_id", "id"]),
            productId: posId(r.product_id, ["product_id", "id"]) ?? 0,
            productDescription: strOrDash(prod?.description),
            productCode: strOrDash(prod?.product_code),
            batchNo: strOrDash(r.batch_no),
            uomShortcut: muId ? unitMap.get(muId) || "-" : "-",
            issuedQty: round4(issued),
            consumedQty: round4(consumed),
            returnedQty: round4(returned),
            remainingWipQty: round4(remaining),
            unitCost: round4(unitCost),
            remainingWipValue: round2(remaining * unitCost),
            isBalanced: isReservationBalanced(issued, consumed, returned, remaining),
            needsReturn: remaining > WIP_TOLERANCE,
            branchId: rBrId,
            branchName: rBrId ? branchMap.get(rBrId) || "-" : "-",
        };
    });

    const openWipQty = round4(wipRows.reduce((s, r) => s + r.remainingWipQty, 0));
    const openWipBalance = round2(wipRows.reduce((s, r) => s + r.remainingWipValue, 0));
    const unbalancedWipCount = wipRows.filter((r) => !r.isBalanced).length;

    const postedAllocations: OutputAllocationRow[] = postedAllocationsRaw.map((a) => ({
        allocationId: posId(a.allocation_id, ["allocation_id", "id"]) ?? undefined,
        mmLotId: posId(a.mm_lot_id, ["lot_id", "id"]) ?? 0,
        lotNo: strOrDash(a.lot_no),
        inventoryLotId: posId(a.inventory_lot_id, ["inventory_lot_id", "id"]),
        batchNo: strOrDash(a.batch_no),
        manufacturingDate: str(a.manufacturing_date).slice(0, 10),
        expiryDate: str(a.expiry_date).slice(0, 10) || null,
        quantity: round4(num(a.quantity)),
        unitCost: round6(num(a.unit_cost)),
        totalCost: round2(num(a.total_cost)),
        yieldLedgerId: posId(a.yield_ledger_id, ["ledger_id", "id"]),
        remarks: str(a.remarks) || null,
        postedAt: str(a.posted_at) || null,
    }));

    const allocatedGoodQty = round4(postedAllocations.reduce((s, a) => s + a.quantity, 0));
    const targetQty = num(jo.target_quantity);
    const status = strOrDash(jo.status);
    const isClosed = status === CLOSED_STATUS;
    const isForClosing = status === FOR_CLOSING_STATUS;

    const costCard = buildPas2JobCostCard({
        targetQty,
        producedQty: qa.producedQty,
        verifiedGoodQty: qa.verifiedGoodQty,
        verifiedBadQty: qa.verifiedBadQty,
        shiftScrapQty: qa.shiftScrapQty,
        allocatedGoodQty,
        expectedYieldPct,
        openWipBalance,
        materialsStandardUnitCost,
        materialsActualCost,
        materialsMissingInputs: materialsMissing,
        materialConsumptionLines: consumptionLines,
        laborStandardUnitCost,
        laborActualCost,
        laborMissingInputs: laborMissing,
        overheadStandardUnitCost,
        overheadActualCost,
        overheadMissingInputs: overheadMissing,
        postedBreakdownMinutes,
        openBreakdownsCount,
        downtimeIncidentsCount: maintenanceRaw.length,
        stationHourlyRate: primaryWcRate,
    });

    const journalPreview = buildJobCloseJournalLines(costCard, accountLookup, strOrDash(jo.job_order_no));

    // Inspection run summaries & evidence items
    const inspectionRuns: InspectionRunSummary[] = qaRunsRaw
        .filter((r) => toBool(r.is_active, false) && !r.voided_at && !posId(r.superseded_by_run_id, ["run_id", "id"]))
        .sort((a, b) => str(b.created_at).localeCompare(str(a.created_at)))
        .map((r) => {
            const inspId = posId(r.inspector_id, ["user_id", "id"]);
            const lid = posId(r.yield_ledger_id, ["ledger_id", "id"]);
            return {
                runId: posId(r.run_id, ["run_id", "id"]) ?? 0,
                recordNo: strOrDash(r.record_no),
                stageCode: extractStageCode(r.inspection_type),
                yieldLedgerId: lid,
                shiftLabel: str(r.shift_label) || (lid ? yieldShiftMap.get(lid) || "-" : "-"),
                inspectedQty: round4(num(r.inspected_lot_qty)),
                goodQty: round4(num(r.good_qty)),
                badQty: round4(num(r.bad_qty)),
                samplingResult: strOrDash(r.sampling_result),
                disposition: strOrDash(r.disposition),
                ncrNo: str(r.ncr_no) || null,
                isManualQty: toBool(r.is_manual_qty, false),
                inspectorName: inspId ? userMap.get(inspId) || `User #${inspId}` : "-",
                inspectionDate: str(r.inspection_date).slice(0, 10) || "-",
                createdAt: str(r.created_at),
            };
        });

    const evidence: InspectionEvidenceItem[] = [
        ...yieldEvidenceRaw.map((e) => {
            const lid = posId(e.ledger_id, ["ledger_id", "id"]);
            const fileId = str(e.directus_file_id);
            return {
                evidenceId: posId(e.evidence_id, ["evidence_id", "id"]) ?? 0,
                source: "yield" as const,
                ledgerId: lid,
                shiftName: lid ? yieldShiftMap.get(lid) || "-" : "-",
                evidenceType: strOrDash(e.evidence_type),
                fileId,
                fileUrl: fileId ? `${DIRECTUS_URL}/assets/${encodeURIComponent(fileId)}` : "",
                uploadedAt: str(e.uploaded_at) || null,
                fileSize: e.file_size ? num(e.file_size) : null,
            };
        }),
        ...histEvidenceRaw.map((e) => {
            const fileId = str(e.directus_file_id);
            return {
                evidenceId: posId(e.evidence_id, ["evidence_id", "id"]) ?? 0,
                source: "status_history" as const,
                ledgerId: null,
                shiftName: "Workflow History",
                evidenceType: "Status Evidence",
                fileId,
                fileUrl: fileId ? `${DIRECTUS_URL}/assets/${encodeURIComponent(fileId)}` : "",
                uploadedAt: null,
                fileSize: null,
            };
        }),
    ].filter((ev) => Boolean(ev.fileId));

    // Available lots for FG allocation (with live active batch counts)
    const activeBatchCountByLot = new Map<number, number>();
    for (const lb of lotBatchesRaw) {
        const lid = posId(lb.lot_id, ["lot_id", "id"]);
        if (lid) activeBatchCountByLot.set(lid, (activeBatchCountByLot.get(lid) ?? 0) + 1);
    }
    const availableLots: AvailableLotOption[] = branchLotsRaw.map((l) => {
        const lotId = posId(l.lot_id, ["lot_id", "id"]) ?? 0;
        const lUnitId = posId(l.unit_id, ["unit_id", "id"]) ?? 0;
        const maxCap = Math.max(1, num(l.max_batch_capacity, 1));
        const activeCount = activeBatchCountByLot.get(lotId) ?? 0;
        return {
            lotId,
            lotName: strOrDash(l.lot_name),
            branchId,
            unitId: lUnitId,
            unitName: unitMap.get(lUnitId) || "-",
            maxBatchCapacity: maxCap,
            activeBatchCount: activeCount,
            remainingCapacity: Math.max(0, maxCap - activeCount),
            description: str(l.description) || null,
        };
    });

    // Build Close Checklist & Blockers
    const blockers: CloseBlocker[] = [];
    if (!isClosed && !isForClosing) {
        blockers.push({
            code: "INVALID_LIFECYCLE_STATUS",
            title: "Job Order Not in For Closing",
            message: `Current status is "${status}". Finish production and Production Inspection so it moves to "${FOR_CLOSING_STATUS}".`,
            remediation: "Complete Production Inspection Final Checks to advance this Job Order to For Closing.",
        });
    }
    const routesPassed = joRoutesRaw.length === 0 || incompleteRoutesCount === 0 || isClosed || isForClosing;
    if (!routesPassed && !isClosed) {
        blockers.push({
            code: "ROUTES_INCOMPLETE",
            title: "Production Routes Incomplete",
            message: `${incompleteRoutesCount} route step(s) are not yet marked Completed.`,
            remediation: "Complete or terminate open route steps in Shop Floor Execution.",
        });
    }
    const timersAndBreakdownsClear = (runningTimersCount === 0 && openBreakdownsCount === 0) || isClosed;
    if (!timersAndBreakdownsClear) {
        blockers.push({
            code: "OPEN_TIMERS_OR_BREAKDOWNS",
            title: "Running Timers or Open Breakdowns",
            message: `${runningTimersCount} active operator timer(s) and ${openBreakdownsCount} open breakdown(s) must be stopped first.`,
            remediation: "Stop active operator timers and close open machine breakdowns before closing.",
        });
    }
    if (!qa.allFinalComplete && !isClosed) {
        blockers.push({
            code: "QA_INSPECTION_INCOMPLETE",
            title: "Production Inspection Final Check Incomplete",
            message: `${qa.pendingShiftCount} shift output(s) do not yet have a completed Final Check.`,
            remediation: "Finish Final Checks in Production Inspection before closing.",
        });
    }
    if (qa.holdReworkCount > 0 && !isClosed) {
        blockers.push({
            code: "QA_HOLD_OR_REWORK_OPEN",
            title: "Open Hold or Rework Checks",
            message: `${qa.holdReworkCount} Final Check record(s) are still on Hold or Rework and re-inspect.`,
            remediation: "Re-inspect and resolve all Hold / Rework runs in Production Inspection.",
        });
    }
    const wipResolved = (openWipQty <= WIP_TOLERANCE && unbalancedWipCount === 0) || isClosed;
    if (!wipResolved) {
        blockers.push({
            code: "MATERIAL_WIP_UNRESOLVED",
            title: "Unresolved Raw Material WIP",
            message:
                unbalancedWipCount > 0
                    ? `${unbalancedWipCount} material reservation(s) are unbalanced.`
                    : `${wipRows.filter((r) => r.needsReturn).length} material lot(s) still hold ${openWipQty} units in open WIP.`,
            remediation: "Return remaining unused WIP materials to Main Store before closing.",
            canInlineReturn: openWipQty > WIP_TOLERANCE,
        });
    }

    const isShortClose = !isClosed && qa.verifiedGoodQty < targetQty;
    const shortfallQty = round4(Math.max(0, targetQty - qa.verifiedGoodQty));

    const checklist: CloseChecklistItem[] = [
        {
            key: "lifecycle",
            label: "Job Order has reached For Closing",
            passed: isForClosing || isClosed,
            detail: isClosed ? "Closed" : isForClosing ? "Ready for close-out" : `Currently ${status} (read-only live cost)`,
        },
        {
            key: "routes",
            label: "All production routes completed",
            passed: routesPassed,
            detail: routesPassed ? "All routes completed" : `${incompleteRoutesCount} route(s) still open`,
        },
        {
            key: "timers",
            label: "No running operator timers or open breakdowns",
            passed: timersAndBreakdownsClear,
            detail: timersAndBreakdownsClear
                ? "All timers stopped & breakdowns closed"
                : `${runningTimersCount} timer(s), ${openBreakdownsCount} open breakdown(s)`,
        },
        {
            key: "qa",
            label: "Production Inspection Final Checks completed",
            passed: qa.allFinalComplete || isClosed,
            detail:
                qa.allFinalComplete || isClosed
                    ? `${qa.verifiedGoodQty} good · ${qa.verifiedBadQty} bad verified`
                    : `${qa.pendingShiftCount} pending check(s)`,
        },
        {
            key: "wip",
            label: "Raw material WIP reconciled (zero remaining balance)",
            passed: wipResolved,
            detail: wipResolved
                ? "All reservations balanced"
                : `${openWipQty} units remaining in open WIP`,
        },
        ...(isShortClose
            ? [
                  {
                      key: "short_close",
                      label: `Target quantity shortfall (${qa.verifiedGoodQty} / ${targetQty}) — closing now is a short close`,
                      passed: false,
                      warningOnly: true,
                      detail: "Allowed with a written short-close reason.",
                  },
              ]
            : []),
    ];

    const prod = productsRaw[0];
    const resolvedUomId = uomId ?? posId(prod?.unit_of_measurement, ["unit_id", "id"]);
    const canClose = isForClosing && blockers.length === 0;

    let readinessState: CloseReadinessState = "needs_review";
    let readinessLabel = "Needs Review";
    if (isClosed) {
        readinessState = "closed";
        readinessLabel = "Closed";
    } else if (status === IN_PRODUCTION_STATUS || status === FOR_QA_STATUS || status === "Production Completed") {
        readinessState = "live_cost";
        readinessLabel = "Live Cost";
    } else if (canClose) {
        readinessState = "ready_to_close";
        readinessLabel = "Ready to Close";
    }

    const joMap = new Map<number, Row>([[jobOrderId, jo]]);
    const prodMap = new Map<number, Row>(prod ? [[productId, prod]] : []);
    const activeCloseRun = activeCloseRow
        ? normalizeCloseRun(activeCloseRow, joMap, prodMap, unitMap, branchMap, userMap)
        : null;

    return {
        job: {
            jobOrderId,
            jobOrderNo: strOrDash(jo.job_order_no),
            status,
            productId,
            productDescription: strOrDash(prod?.description),
            productCode: strOrDash(prod?.product_code),
            branchId,
            branchName: branchMap.get(branchId) || "-",
            uomId: resolvedUomId ?? null,
            uomShortcut: resolvedUomId ? unitMap.get(resolvedUomId) || "-" : "-",
            productType: (prod?.product_type as number | string | null) ?? null,
            targetQty: round4(targetQty),
            producedQty: qa.producedQty,
            verifiedGoodQty: qa.verifiedGoodQty,
            verifiedBadQty: qa.verifiedBadQty,
            allocatedGoodQty,
            openWipQty,
            openWipValue: openWipBalance,
            readinessState,
            readinessLabel,
            blockerCount: blockers.length,
            isShortClose,
            latestCloseNo: activeCloseRun?.closeNo ?? null,
            startDate: str(jo.start_date).slice(0, 10) || null,
            endDate: str(jo.end_date).slice(0, 10) || null,
            closedAt: str(jo.closed_at) || null,
            createdAt: str(jo.created_at) || null,
        },
        costCard,
        wipRows,
        inspectionRuns,
        evidence,
        availableLots,
        postedAllocations,
        journalPreview,
        activeCloseRun,
        checklist,
        blockers,
        canClose,
        isShortClose,
        shortfallQty,
        canReverse: Boolean(isClosed && activeCloseRun && actor.canReverse),
        currentUser: {
            userId: actor.userId,
            fullName: actor.fullName,
            canReverse: actor.canReverse,
        },
        timeZone,
        todayInZone: todayInZone(timeZone),
    };
}

async function generateSequentialCode(
    collection: string,
    field: string,
    prefix: string
): Promise<string> {
    const rows = await directusReq<Row[]>(
        `/items/${collection}?filter[${field}][_starts_with]=${encodeURIComponent(prefix)}&fields=${field}&sort=-${field}&limit=1`,
        {},
        `Generate sequential ${prefix}`
    );
    const latest = str(rows?.[0]?.[field]);
    let nextNum = 1;
    if (latest.startsWith(prefix)) {
        const tail = Number(latest.slice(prefix.length));
        if (Number.isSafeInteger(tail) && tail >= 1) nextNum = tail + 1;
    }
    return `${prefix}${String(nextNum).padStart(4, "0")}`;
}

const CLOSE_HISTORY_ACTIONS = ["close", "reverse-close", "close-failed", "material-return"] as const;

async function appendCloseStatusHistory(input: {
    jobOrderId: number;
    oldStatus: string;
    newStatus: string;
    workflowAction: (typeof CLOSE_HISTORY_ACTIONS)[number];
    eventKey: string;
    actorId: number;
    changedAt: string;
    remarks: string;
}) {
    await directusReq(
        "/items/manufacturing_job_order_status_history",
        {
            method: "POST",
            body: JSON.stringify({
                job_order_id: input.jobOrderId,
                old_status: input.oldStatus,
                new_status: input.newStatus,
                event_key: input.eventKey.slice(0, 128),
                workflow_action: input.workflowAction,
                changed_by: input.actorId,
                changed_at: input.changedAt,
                remarks: input.remarks,
            }),
        },
        `Log status history (${input.workflowAction})`
    ).catch((err) => console.error("[production-costing] status history insert failed:", err));
}

export async function executeJobCloseOut(
    jobOrderId: number,
    payload: CloseJobOrderPayload,
    actor: AuthenticatedCostingActor
) {
    const idempotencyKey = str(payload.idempotencyKey);
    if (!idempotencyKey || idempotencyKey.length > 128) {
        throw new CostingServerError("A valid idempotency key is required.", 400, "IDEMPOTENCY_KEY_REQUIRED");
    }

    // 1. Check idempotency against mm_job_close_runs
    const existingRuns = await directusReq<Row[]>(
        `/items/mm_job_close_runs?filter[event_key][_eq]=${encodeURIComponent(idempotencyKey)}&fields=close_run_id,close_no,status,allocated_good_qty,capitalized_fg_cost,actual_cost_per_good_unit&limit=1`,
        {},
        "Check close-out idempotency"
    );
    const existing = existingRuns?.[0];
    if (existing && str(existing.status).toUpperCase() === "POSTED") {
        const existingRunId = posId(existing.close_run_id, ["close_run_id", "id"]) ?? 0;
        const jRows = await directusReq<Row[]>(
            `/items/mm_job_close_journal_entries?filter[close_run_id][_eq]=${existingRunId}&filter[entry_type][_eq]=ORIGINAL&fields=entry_no&limit=1`,
            {},
            "Load idempotent journal entry"
        ).catch(() => []);
        return {
            idempotent: true,
            closeRunId: existingRunId,
            closeNo: strOrDash(existing.close_no),
            entryNo: str(jRows?.[0]?.entry_no) || null,
            jobOrderStatus: CLOSED_STATUS,
            allocatedGoodQty: num(existing.allocated_good_qty),
            capitalizedFgCost: num(existing.capitalized_fg_cost),
            actualCostPerGoodUnit: num(existing.actual_cost_per_good_unit),
        };
    }

    // 2. Load live detail & enforce all gates
    const detail = await loadJobCloseOutDetail(jobOrderId, actor);
    if (detail.job.status === CLOSED_STATUS) {
        throw new CostingServerError(`Job Order ${detail.job.jobOrderNo} is already Closed.`, 409, "ALREADY_CLOSED");
    }
    if (!detail.canClose) {
        const first = detail.blockers[0];
        throw new CostingServerError(
            first?.message || "Job Order has unresolved close-out blockers.",
            422,
            first?.code || "CLOSURE_BLOCKED",
            { blockers: detail.blockers }
        );
    }

    const shortCloseReason = str(payload.shortCloseReason);
    if (detail.isShortClose && !shortCloseReason) {
        throw new CostingServerError(
            "A written short-close reason is required when verified good output is below target quantity.",
            422,
            "SHORT_CLOSE_REASON_REQUIRED"
        );
    }

    // 3. Validate Finished Goods lot allocations (GOOD units only)
    const allocs = Array.isArray(payload.allocations) ? payload.allocations : [];
    const lotLookup = new Map(detail.availableLots.map((l) => [l.lotId, l]));
    const validatedAllocs: Array<{
        mmLotId: number;
        lotNo: string;
        batchNo: string;
        manufacturingDate: string;
        expiryDate: string | null;
        quantity: number;
        remarks: string | null;
    }> = [];

    for (const a of allocs) {
        const lot = lotLookup.get(Number(a.mmLotId));
        if (!lot) {
            throw new CostingServerError(
                `Selected lot #${a.mmLotId} is not an active lot in branch ${detail.job.branchName}.`,
                422,
                "INVALID_LOT"
            );
        }
        const batchNo = str(a.batchNo);
        if (!batchNo) {
            throw new CostingServerError("Every lot allocation line requires a Batch Number.", 422, "BATCH_NO_REQUIRED");
        }
        const mfgDate = str(a.manufacturingDate).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(mfgDate)) {
            throw new CostingServerError(`Batch ${batchNo}: enter a valid manufacturing date.`, 422, "INVALID_MFG_DATE");
        }
        const expDate = str(a.expiryDate).slice(0, 10) || null;
        if (expDate) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(expDate)) {
                throw new CostingServerError(`Batch ${batchNo}: invalid expiry date.`, 422, "INVALID_EXPIRY_DATE");
            }
            if (expDate < mfgDate) {
                throw new CostingServerError(
                    `Batch ${batchNo}: expiry date (${expDate}) cannot be earlier than manufacturing date (${mfgDate}).`,
                    422,
                    "INVALID_EXPIRY_DATE"
                );
            }
        }
        const qty = num(a.quantity);
        if (qty <= 0) {
            throw new CostingServerError(`Batch ${batchNo}: quantity must be greater than zero.`, 422, "INVALID_ALLOC_QTY");
        }
        validatedAllocs.push({
            mmLotId: lot.lotId,
            lotNo: lot.lotName,
            batchNo,
            manufacturingDate: mfgDate,
            expiryDate: expDate,
            quantity: round4(qty),
            remarks: str(a.remarks) || null,
        });
    }

    if (!allocationsMatchGoodQty(validatedAllocs.map((a) => a.quantity), detail.costCard.verifiedGoodQty)) {
        throw new CostingServerError(
            `Allocated FG quantity must exactly equal verified good output (${detail.costCard.verifiedGoodQty} ${detail.job.uomShortcut}).`,
            422,
            "FG_ALLOCATION_MISMATCH"
        );
    }

    const timeZone = detail.timeZone;
    const postingDate = todayInZone(timeZone) || new Date().toISOString().slice(0, 10);
    const yymm = yymmInZone(timeZone) || postingDate.slice(2, 4) + postingDate.slice(5, 7);
    const nowUtc = nowUtcSql();

    const closeNo = await generateSequentialCode("mm_job_close_runs", "close_no", `JC-${yymm}-`);
    const matEl = detail.costCard.elements.find((e) => e.key === "materials");
    const labEl = detail.costCard.elements.find((e) => e.key === "labor");
    const ovhEl = detail.costCard.elements.find((e) => e.key === "overhead");
    const unitCost = detail.costCard.actualCostPerGoodUnit ?? 0;

    // 4. Create close run in POSTING state
    const createdRun = await directusReq<Row>(
        "/items/mm_job_close_runs",
        {
            method: "POST",
            body: JSON.stringify({
                close_no: closeNo,
                job_order_id: jobOrderId,
                product_id: detail.job.productId,
                branch_id: detail.job.branchId,
                status: "POSTING",
                event_key: idempotencyKey,
                target_qty: detail.costCard.targetQty,
                produced_qty: detail.costCard.producedQty,
                verified_good_qty: detail.costCard.verifiedGoodQty,
                verified_bad_qty: detail.costCard.verifiedBadQty,
                allocated_good_qty: detail.costCard.verifiedGoodQty,
                is_short_close: detail.isShortClose ? 1 : 0,
                short_close_reason: detail.isShortClose ? shortCloseReason : null,
                expected_yield_pct: detail.costCard.spoilage.expectedYieldPct,
                normal_loss_allowance_pct: detail.costCard.spoilage.normalLossAllowancePct,
                normal_loss_allowance_qty: detail.costCard.spoilage.normalLossAllowanceQty,
                abnormal_spoilage_qty: detail.costCard.spoilage.abnormalSpoilageQty,
                abnormal_spoilage_cost: detail.costCard.spoilage.abnormalSpoilageCost,
                breakdown_minutes: detail.costCard.downtime.postedBreakdownMinutes,
                idle_capacity_cost: detail.costCard.downtime.idleCapacityCost,
                std_materials_cost: matEl?.standardCost ?? 0,
                act_materials_cost: matEl?.actualCost ?? 0,
                mat_price_variance: matEl?.subBreakdown?.priceVariance ?? 0,
                mat_usage_variance: matEl?.subBreakdown?.usageVariance ?? 0,
                mat_yield_variance: matEl?.subBreakdown?.yieldVariance ?? 0,
                std_labor_cost: labEl?.standardCost ?? 0,
                act_labor_cost: labEl?.actualCost ?? 0,
                std_overhead_cost: ovhEl?.standardCost ?? 0,
                act_overhead_cost: ovhEl?.actualCost ?? 0,
                total_standard_cost: detail.costCard.totalStandardCost ?? 0,
                total_actual_cost: detail.costCard.totalActualCost ?? 0,
                capitalized_fg_cost: detail.costCard.capitalizedFgCost,
                standard_cost_per_unit: detail.costCard.standardCostPerUnit ?? 0,
                actual_cost_per_good_unit: unitCost,
                open_wip_balance: detail.costCard.openWipBalance,
                source_inspection_run_ids: detail.inspectionRuns
                    .filter((r) => r.stageCode === "fqc")
                    .map((r) => r.runId),
                snapshot_json: {
                    costCard: detail.costCard,
                    checklist: detail.checklist,
                    inspectionRuns: detail.inspectionRuns,
                },
                posting_date: postingDate,
                remarks: str(payload.remarks) || null,
                closed_by: actor.userId,
                closed_at: nowUtc,
                is_active: 1,
                created_at: nowUtc,
            }),
        },
        "Create job close run"
    );

    const closeRunId = posId(createdRun?.close_run_id ?? createdRun?.id, ["close_run_id", "id"]);
    if (!closeRunId) {
        throw new CostingServerError("Close-out record was created without an ID.", 502, "CLOSE_RUN_ID_MISSING");
    }

    try {
        // 5. Upsert mm_inventory_lots & bulk-insert mm_job_close_output_allocations (GOOD units only)
        if (validatedAllocs.length > 0) {
            const allocPayloads: Record<string, unknown>[] = [];
            for (const a of validatedAllocs) {
                // Find or register batch in authoritative mm_inventory_lots registry
                const existingInv = await directusReq<Row[]>(
                    `/items/mm_inventory_lots?filter[lot_id][_eq]=${a.mmLotId}&filter[product_id][_eq]=${detail.job.productId}&filter[batch_no][_eq]=${encodeURIComponent(a.batchNo)}&fields=inventory_lot_id&limit=1`,
                    {},
                    "Lookup FG inventory lot batch"
                );
                let inventoryLotId = posId(existingInv?.[0]?.inventory_lot_id, ["inventory_lot_id", "id"]);
                if (!inventoryLotId) {
                    const createdLot = await directusReq<Row>(
                        "/items/mm_inventory_lots",
                        {
                            method: "POST",
                            body: JSON.stringify({
                                lot_id: a.mmLotId,
                                branch_id: detail.job.branchId,
                                product_id: detail.job.productId,
                                batch_no: a.batchNo,
                                manufacturing_date: a.manufacturingDate,
                                expiry_date: a.expiryDate,
                                unit_cost: round6(unitCost),
                                qa_status: "GOOD",
                                status: "ACTIVE",
                                source_type: "JOB_CLOSE_OUT",
                                source_reference: closeNo,
                                remarks: a.remarks || `FG receipt from ${detail.job.jobOrderNo}`,
                                created_by: actor.userId,
                            }),
                        },
                        "Register FG batch in mm_inventory_lots"
                    );
                    inventoryLotId = posId(createdLot?.inventory_lot_id ?? createdLot?.id, ["inventory_lot_id", "id"]);
                } else {
                    await directusReq(
                        `/items/mm_inventory_lots/${inventoryLotId}`,
                        {
                            method: "PATCH",
                            body: JSON.stringify({
                                unit_cost: round6(unitCost),
                                status: "ACTIVE",
                                updated_by: actor.userId,
                            }),
                        },
                        "Update FG batch unit cost"
                    );
                }

                allocPayloads.push({
                    close_run_id: closeRunId,
                    job_order_id: jobOrderId,
                    product_id: detail.job.productId,
                    branch_id: detail.job.branchId,
                    mm_lot_id: a.mmLotId,
                    inventory_lot_id: inventoryLotId,
                    lot_no: a.lotNo,
                    batch_no: a.batchNo,
                    manufacturing_date: a.manufacturingDate,
                    expiry_date: a.expiryDate,
                    quantity: a.quantity,
                    unit_cost: round6(unitCost),
                    total_cost: round2(a.quantity * unitCost),
                    allocation_type: "GOOD",
                    remarks: a.remarks,
                    is_active: 1,
                    posted_by: actor.userId,
                    posted_at: nowUtc,
                    created_at: nowUtc,
                });
            }

            await directusReq(
                "/items/mm_job_close_output_allocations",
                { method: "POST", body: JSON.stringify(allocPayloads) },
                "Post FG lot allocations"
            );
        }

        // 6. Post balanced Costing Journal Entry + Lines
        let entryNo: string | null = null;
        const jTotals = sumJournalTotals(detail.journalPreview);
        if (detail.journalPreview.length > 0 && jTotals.totalDebit > 0) {
            if (!jTotals.isBalanced) {
                throw new CostingServerError("Generated costing journal is not balanced.", 500, "JOURNAL_UNBALANCED");
            }
            entryNo = await generateSequentialCode("mm_job_close_journal_entries", "entry_no", `JE-JC-${yymm}-`);
            const createdEntry = await directusReq<Row>(
                "/items/mm_job_close_journal_entries",
                {
                    method: "POST",
                    body: JSON.stringify({
                        entry_no: entryNo,
                        close_run_id: closeRunId,
                        job_order_id: jobOrderId,
                        entry_type: "ORIGINAL",
                        status: "POSTED",
                        posting_date: postingDate,
                        total_debit: jTotals.totalDebit,
                        total_credit: jTotals.totalCredit,
                        remarks: str(payload.remarks) || `Cost settlement for ${detail.job.jobOrderNo} (${closeNo})`,
                        posted_by: actor.userId,
                        posted_at: nowUtc,
                        is_active: 1,
                        created_at: nowUtc,
                    }),
                },
                "Create costing journal header"
            );
            const entryId = posId(createdEntry?.entry_id ?? createdEntry?.id, ["entry_id", "id"]);
            if (!entryId) {
                throw new CostingServerError("Journal header created without ID.", 502, "JOURNAL_ID_MISSING");
            }
            await directusReq(
                "/items/mm_job_close_journal_lines",
                {
                    method: "POST",
                    body: JSON.stringify(
                        detail.journalPreview.map((l) => ({
                            entry_id: entryId,
                            line_no: l.lineNo,
                            line_code: l.lineCode,
                            cost_category: l.costCategory,
                            account_id: l.accountId,
                            account_label: l.accountLabel,
                            debit: l.debit,
                            credit: l.credit,
                            remarks: l.remarks,
                            created_at: nowUtc,
                        }))
                    ),
                },
                "Create costing journal lines"
            );
        }

        // 7. Guarded PATCH on manufacturing_job_orders -> Closed (UTC)
        const patched = await directusReq<Row[]>(
            "/items/manufacturing_job_orders?fields=job_order_id,status",
            {
                method: "PATCH",
                body: JSON.stringify({
                    query: {
                        filter: {
                            job_order_id: { _eq: jobOrderId },
                            status: { _eq: FOR_CLOSING_STATUS },
                        },
                    },
                    data: {
                        status: CLOSED_STATUS,
                        closed_at: nowUtc,
                        closed_by: actor.userId,
                        actual_quantity_produced: detail.costCard.verifiedGoodQty,
                        rejected_quantity: detail.costCard.verifiedBadQty,
                    },
                }),
            },
            "Transition Job Order to Closed"
        );
        if (!Array.isArray(patched) || patched.length === 0) {
            throw new CostingServerError(
                "Job Order status changed concurrently before close completed.",
                409,
                "CONCURRENT_STATUS_CHANGE"
            );
        }

        await appendCloseStatusHistory({
            jobOrderId,
            oldStatus: FOR_CLOSING_STATUS,
            newStatus: CLOSED_STATUS,
            workflowAction: "close",
            eventKey: idempotencyKey,
            actorId: actor.userId,
            changedAt: nowUtc,
            remarks:
                str(payload.remarks) ||
                `Closed via Production Costing (${closeNo}${entryNo ? ` · ${entryNo}` : ""}${validatedAllocs.length > 0 ? ` · ${validatedAllocs.length} lot batch(es)` : ""})`,
        });

        // 8. Finalize close run -> POSTED
        await directusReq(
            `/items/mm_job_close_runs/${closeRunId}`,
            {
                method: "PATCH",
                body: JSON.stringify({ status: "POSTED", updated_at: nowUtc }),
            },
            "Mark close run POSTED"
        );

        return {
            idempotent: false,
            closeRunId,
            closeNo,
            entryNo,
            jobOrderStatus: CLOSED_STATUS,
            allocatedGoodQty: detail.costCard.verifiedGoodQty,
            capitalizedFgCost: detail.costCard.capitalizedFgCost,
            actualCostPerGoodUnit: unitCost,
        };
    } catch (err) {
        const msg = err instanceof Error ? err.message : "Close-out failed mid-execution.";
        const failNow = nowUtcSql();
        await Promise.all([
            directusReq(
                `/items/mm_job_close_runs/${closeRunId}`,
                { method: "PATCH", body: JSON.stringify({ status: "FAILED", updated_at: failNow }) },
                "Mark close run FAILED"
            ).catch(() => null),
            directusReq(
                "/items/mm_job_close_output_allocations",
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        query: { filter: { close_run_id: { _eq: closeRunId }, is_active: { _eq: 1 } } },
                        data: { is_active: 0, updated_at: failNow },
                    }),
                },
                "Deactivate allocations on failed close"
            ).catch(() => null),
            directusReq(
                "/items/mm_job_close_journal_entries",
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        query: { filter: { close_run_id: { _eq: closeRunId }, is_active: { _eq: 1 } } },
                        data: { is_active: 0 },
                    }),
                },
                "Deactivate journal entries on failed close"
            ).catch(() => null),
        ]);
        await appendCloseStatusHistory({
            jobOrderId,
            oldStatus: FOR_CLOSING_STATUS,
            newStatus: FOR_CLOSING_STATUS,
            workflowAction: "close-failed",
            eventKey: `${idempotencyKey}:failed`,
            actorId: actor.userId,
            changedAt: failNow,
            remarks: `Close-Out ${closeNo} failed: ${msg}`,
        });
        throw err;
    }
}

export async function reverseJobCloseOut(
    jobOrderId: number,
    payload: { closeRunId: number; confirmJobOrderNo: string; reason: string },
    actor: AuthenticatedCostingActor
) {
    if (!actor.canReverse) {
        throw new CostingServerError(
            "Only Administrators or Finance Supervisors can reverse a posted Job Close-Out.",
            403,
            "REVERSAL_FORBIDDEN"
        );
    }

    const reason = str(payload.reason);
    if (reason.length < MIN_REVERSAL_REASON_LENGTH) {
        throw new CostingServerError(
            `Please provide a detailed reversal reason (at least ${MIN_REVERSAL_REASON_LENGTH} characters).`,
            422,
            "REVERSAL_REASON_TOO_SHORT"
        );
    }

    const [joRows, runRows, timeZone] = await Promise.all([
        directusReq<Row[]>(
            `/items/manufacturing_job_orders?filter[job_order_id][_eq]=${jobOrderId}&fields=job_order_id,job_order_no,status&limit=1`,
            {},
            "Load job order for reversal"
        ),
        directusReq<Row[]>(
            `/items/mm_job_close_runs?filter[close_run_id][_eq]=${payload.closeRunId}&filter[job_order_id][_eq]=${jobOrderId}&fields=*&limit=1`,
            {},
            "Load close run for reversal"
        ),
        fetchConfiguredTimeZone(),
    ]);

    const jo = joRows?.[0];
    const closeRun = runRows?.[0];
    if (!jo || !closeRun) {
        throw new CostingServerError("Job Order or Close-Out run was not found.", 404, "NOT_FOUND");
    }

    const joNo = str(jo.job_order_no);
    if (str(payload.confirmJobOrderNo).toUpperCase() !== joNo.toUpperCase()) {
        throw new CostingServerError(
            `Confirmation text must match the exact Job Order number (${joNo}).`,
            422,
            "CONFIRMATION_MISMATCH"
        );
    }

    if (str(closeRun.status).toUpperCase() !== "POSTED") {
        throw new CostingServerError(
            `Close-Out ${strOrDash(closeRun.close_no)} is currently "${strOrDash(closeRun.status)}" and cannot be reversed.`,
            409,
            "NOT_REVERSIBLE"
        );
    }

    const closeRunId = posId(closeRun.close_run_id, ["close_run_id", "id"])!;
    const closeNo = strOrDash(closeRun.close_no);
    const nowUtc = nowUtcSql();
    const postingDate = todayInZone(timeZone) || new Date().toISOString().slice(0, 10);
    const yymm = yymmInZone(timeZone) || postingDate.slice(2, 4) + postingDate.slice(5, 7);

    // 1. Soft-deactivate posted FG allocations (never deleted)
    const activeAllocs = await directusByIds(
        "mm_job_close_output_allocations",
        "close_run_id",
        [closeRunId],
        "allocation_id",
        "Load posted allocations for reversal",
        { "filter[is_active][_eq]": "1" }
    );
    if (activeAllocs.length > 0) {
        await directusReq(
            "/items/mm_job_close_output_allocations",
            {
                method: "PATCH",
                body: JSON.stringify(
                    activeAllocs.map((a) => ({
                        allocation_id: posId(a.allocation_id, ["allocation_id", "id"]),
                        is_active: 0,
                        updated_at: nowUtc,
                    }))
                ),
            },
            "Deactivate reversed FG allocations"
        );
    }

    // 2. Create offsetting REVERSAL journal entry if an ORIGINAL entry exists
    const origEntries = await directusReq<Row[]>(
        `/items/mm_job_close_journal_entries?filter[close_run_id][_eq]=${closeRunId}&filter[entry_type][_eq]=ORIGINAL&filter[status][_eq]=POSTED&fields=*&limit=1`,
        {},
        "Load original journal entry"
    );
    let reversalEntryNo: string | null = null;
    const origEntry = origEntries?.[0];
    if (origEntry) {
        const origEntryId = posId(origEntry.entry_id, ["entry_id", "id"])!;
        const origLinesRaw = await directusByIds(
            "mm_job_close_journal_lines",
            "entry_id",
            [origEntryId],
            "*",
            "Load original journal lines",
            { sort: "line_no" }
        );
        const origLines: JournalLinePreview[] = origLinesRaw.map((l) => ({
            lineNo: num(l.line_no, 1),
            lineCode: str(l.line_code),
            costCategory: (str(l.cost_category) as JournalLinePreview["costCategory"]) || "WIP",
            accountId: posId(l.account_id, ["coa_id", "id"]),
            glCode: null,
            accountLabel: strOrDash(l.account_label),
            debit: num(l.debit),
            credit: num(l.credit),
            remarks: str(l.remarks),
        }));

        const revLines = buildReversalJournalLines(origLines, strOrDash(origEntry.entry_no), reason);
        const revTotals = sumJournalTotals(revLines);
        reversalEntryNo = await generateSequentialCode("mm_job_close_journal_entries", "entry_no", `JE-REV-${yymm}-`);

        const createdRev = await directusReq<Row>(
            "/items/mm_job_close_journal_entries",
            {
                method: "POST",
                body: JSON.stringify({
                    entry_no: reversalEntryNo,
                    close_run_id: closeRunId,
                    job_order_id: jobOrderId,
                    entry_type: "REVERSAL",
                    status: "POSTED",
                    reversal_of_entry_id: origEntryId,
                    posting_date: postingDate,
                    total_debit: revTotals.totalDebit,
                    total_credit: revTotals.totalCredit,
                    remarks: `Reversal of ${strOrDash(origEntry.entry_no)}: ${reason}`,
                    posted_by: actor.userId,
                    posted_at: nowUtc,
                    is_active: 1,
                    created_at: nowUtc,
                }),
            },
            "Create reversal journal header"
        );
        const revEntryId = posId(createdRev?.entry_id ?? createdRev?.id, ["entry_id", "id"])!;
        await directusReq(
            "/items/mm_job_close_journal_lines",
            {
                method: "POST",
                body: JSON.stringify(
                    revLines.map((l) => ({
                        entry_id: revEntryId,
                        line_no: l.lineNo,
                        line_code: l.lineCode,
                        cost_category: l.costCategory,
                        account_id: l.accountId,
                        account_label: l.accountLabel,
                        debit: l.debit,
                        credit: l.credit,
                        remarks: l.remarks,
                        created_at: nowUtc,
                    }))
                ),
            },
            "Create reversal journal lines"
        );
        await directusReq(
            `/items/mm_job_close_journal_entries/${origEntryId}`,
            { method: "PATCH", body: JSON.stringify({ status: "REVERSED" }) },
            "Mark original journal entry REVERSED"
        );
    }

    // 3. Mark close run REVERSED & reopen Job Order to For Closing
    await directusReq(
        `/items/mm_job_close_runs/${closeRunId}`,
        {
            method: "PATCH",
            body: JSON.stringify({
                status: "REVERSED",
                reversed_by: actor.userId,
                reversed_at: nowUtc,
                reversal_reason: reason,
                updated_at: nowUtc,
            }),
        },
        "Mark close run REVERSED"
    );

    await directusReq(
        `/items/manufacturing_job_orders/${jobOrderId}`,
        {
            method: "PATCH",
            body: JSON.stringify({
                status: FOR_CLOSING_STATUS,
                closed_at: null,
                closed_by: null,
            }),
        },
        "Reopen Job Order to For Closing"
    );

    await appendCloseStatusHistory({
        jobOrderId,
        oldStatus: CLOSED_STATUS,
        newStatus: FOR_CLOSING_STATUS,
        workflowAction: "reverse-close",
        eventKey: `rev-close-${closeRunId}-${Date.now()}`,
        actorId: actor.userId,
        changedAt: nowUtc,
        remarks: `Reversed Close-Out ${closeNo}${reversalEntryNo ? ` (${reversalEntryNo})` : ""}: ${reason}`,
    });

    return {
        closeRunId,
        closeNo,
        reversalEntryNo,
        jobOrderStatus: FOR_CLOSING_STATUS,
    };
}

export async function returnJobOrderWipMaterials(
    jobOrderId: number,
    reservationIds: number[] | undefined,
    actor: AuthenticatedCostingActor
) {
    const detail = await loadJobCloseOutDetail(jobOrderId, actor);
    if (detail.job.status === CLOSED_STATUS) {
        throw new CostingServerError("Cannot return WIP on a Closed Job Order.", 409, "ALREADY_CLOSED");
    }

    const filterSet = Array.isArray(reservationIds) && reservationIds.length > 0 ? new Set(reservationIds.map(Number)) : null;
    const targets = detail.wipRows.filter(
        (r) => r.remainingWipQty > WIP_TOLERANCE && (!filterSet || filterSet.has(r.reservationId))
    );

    if (targets.length === 0) {
        return { updatedCount: 0, totalReturnedQty: 0 };
    }

    let totalReturnedQty = 0;
    for (const row of targets) {
        const newReturned = round4(row.returnedQty + row.remainingWipQty);
        await directusReq(
            `/items/manufacturing_job_order_materials_reservations/${row.reservationId}`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    returned_quantity: newReturned,
                    remaining_wip_quantity: 0,
                }),
            },
            `Return remaining WIP on reservation #${row.reservationId}`
        );
        totalReturnedQty += row.remainingWipQty;
    }

    await appendCloseStatusHistory({
        jobOrderId,
        oldStatus: detail.job.status,
        newStatus: detail.job.status,
        workflowAction: "material-return",
        eventKey: `wip-return-${jobOrderId}-${Date.now()}`,
        actorId: actor.userId,
        changedAt: nowUtcSql(),
        remarks: `Returned ${round4(totalReturnedQty)} unused WIP unit(s) across ${targets.length} material reservation(s).`,
    });

    return {
        updatedCount: targets.length,
        totalReturnedQty: round4(totalReturnedQty),
    };
}

export async function loadCostingJournal(
    params: { dateFrom?: string; dateTo?: string },
    actor: AuthenticatedCostingActor
): Promise<CostingJournalResponse> {
    const qs = new URLSearchParams({
        fields: "*",
        "filter[is_active][_eq]": "1",
        sort: "-posted_at,-entry_id",
        limit: "-1",
    });
    if (params.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(params.dateFrom)) {
        qs.set("filter[posting_date][_gte]", params.dateFrom);
    }
    if (params.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(params.dateTo)) {
        qs.set("filter[posting_date][_lte]", params.dateTo);
    }

    const [entriesRaw, coaRaw, branchesRaw, timeZone] = await Promise.all([
        directusReq<Row[]>(`/items/mm_job_close_journal_entries?${qs.toString()}`, {}, "Load costing journal entries"),
        directusReq<Row[]>("/items/chart_of_accounts?fields=coa_id,gl_code,account_title&limit=-1", {}, "Load chart of accounts").catch(() => []),
        directusReq<Row[]>("/items/branches?fields=id,branch_name,isActive&filter[isActive][_eq]=1&limit=-1", {}, "Load active branches"),
        fetchConfiguredTimeZone(),
    ]);

    const entryList = Array.isArray(entriesRaw) ? entriesRaw : [];
    const entryIds = entryList.map((e) => posId(e.entry_id, ["entry_id", "id"])).filter((n): n is number => n !== null);
    const closeRunIds = entryList.map((e) => posId(e.close_run_id, ["close_run_id", "id"])).filter((n): n is number => n !== null);
    const joIds = entryList.map((e) => posId(e.job_order_id, ["job_order_id", "id"])).filter((n): n is number => n !== null);
    const userIds = entryList.map((e) => posId(e.posted_by, ["user_id", "id"])).filter((n): n is number => n !== null);

    const [linesRaw, closeRunsRaw, josRaw, usersRaw] = await Promise.all([
        directusByIds("mm_job_close_journal_lines", "entry_id", entryIds, "*", "Load journal lines", { sort: "line_no" }),
        directusByIds("mm_job_close_runs", "close_run_id", closeRunIds, "close_run_id,close_no", "Load close runs"),
        directusByIds("manufacturing_job_orders", "job_order_id", joIds, "job_order_id,job_order_no,product_id,branch_id", "Load job orders"),
        directusByIds("user", "user_id", userIds, "user_id,user_fname,user_lname", "Load users"),
    ]);

    const prodIds = josRaw.map((j) => posId(j.product_id, ["product_id", "id"])).filter((n): n is number => n !== null);
    const productsRaw = await directusByIds("products", "product_id", prodIds, "product_id,description", "Load products");

    const coaMap = new Map<number, string>();
    for (const c of coaRaw) {
        const id = posId(c.coa_id, ["coa_id", "id"]);
        const gl = str(c.gl_code);
        if (id && gl) coaMap.set(id, gl);
    }
    const branchMap = new Map<number, string>();
    for (const b of branchesRaw) {
        if (!toBool(b.isActive, false)) continue;
        const id = posId(b.id, ["id"]);
        const name = str(b.branch_name);
        if (id && name) branchMap.set(id, name);
    }
    const closeNoMap = new Map<number, string>();
    for (const c of closeRunsRaw) {
        const id = posId(c.close_run_id, ["close_run_id", "id"]);
        if (id) closeNoMap.set(id, strOrDash(c.close_no));
    }
    const prodMap = new Map<number, string>();
    for (const p of productsRaw) {
        const id = posId(p.product_id, ["product_id", "id"]);
        if (id) prodMap.set(id, strOrDash(p.description));
    }
    const joMap = new Map<number, Row>();
    for (const j of josRaw) {
        const id = posId(j.job_order_id, ["job_order_id", "id"]);
        if (id) joMap.set(id, j);
    }
    const userMap = new Map<number, string>();
    for (const u of usersRaw) {
        const id = posId(u.user_id, ["user_id", "id"]);
        const name = [str(u.user_fname), str(u.user_lname)].filter(Boolean).join(" ");
        if (id && name) userMap.set(id, name);
    }
    const linesByEntry = new Map<number, JournalLinePreview[]>();
    for (const l of linesRaw) {
        const eid = posId(l.entry_id, ["entry_id", "id"]);
        if (!eid) continue;
        const accId = posId(l.account_id, ["coa_id", "id"]);
        const arr = linesByEntry.get(eid) ?? [];
        arr.push({
            lineNo: num(l.line_no, 1),
            lineCode: str(l.line_code),
            costCategory: (str(l.cost_category) as JournalLinePreview["costCategory"]) || "WIP",
            accountId: accId,
            glCode: accId ? coaMap.get(accId) ?? null : null,
            accountLabel: strOrDash(l.account_label),
            debit: num(l.debit),
            credit: num(l.credit),
            remarks: str(l.remarks),
        });
        linesByEntry.set(eid, arr);
    }

    const entries: CostingJournalEntryRecord[] = entryList.map((e) => {
        const eid = posId(e.entry_id, ["entry_id", "id"]) ?? 0;
        const crId = posId(e.close_run_id, ["close_run_id", "id"]) ?? 0;
        const joId = posId(e.job_order_id, ["job_order_id", "id"]) ?? 0;
        const jo = joMap.get(joId);
        const prodId = posId(jo?.product_id, ["product_id", "id"]) ?? 0;
        const brId = posId(jo?.branch_id, ["id"]) ?? 0;
        const postedBy = posId(e.posted_by, ["user_id", "id"]);
        return {
            entryId: eid,
            entryNo: strOrDash(e.entry_no),
            closeRunId: crId,
            closeNo: closeNoMap.get(crId) || "-",
            jobOrderId: joId,
            jobOrderNo: strOrDash(jo?.job_order_no),
            productDescription: prodMap.get(prodId) || "-",
            branchName: branchMap.get(brId) || "-",
            entryType: str(e.entry_type).toUpperCase() === "REVERSAL" ? "REVERSAL" : "ORIGINAL",
            status: str(e.status).toUpperCase() === "REVERSED" ? "REVERSED" : "POSTED",
            reversalOfEntryId: posId(e.reversal_of_entry_id, ["entry_id", "id"]),
            postingDate: str(e.posting_date).slice(0, 10) || "-",
            totalDebit: num(e.total_debit),
            totalCredit: num(e.total_credit),
            remarks: str(e.remarks) || null,
            postedByName: postedBy ? userMap.get(postedBy) || `User #${postedBy}` : "-",
            postedAt: str(e.posted_at),
            lines: (linesByEntry.get(eid) ?? []).sort((a, b) => a.lineNo - b.lineNo),
        };
    });

    return {
        entries,
        canReverse: actor.canReverse,
        timeZone,
        todayInZone: todayInZone(timeZone),
    };
}

export async function loadCostingJournalBootstrap(): Promise<{
    data: CostingJournalResponse | null;
    error: string | null;
}> {
    try {
        const actor = await requireProductionCostingAccess();
        const data = await loadCostingJournal({}, actor);
        return { data, error: null };
    } catch (err) {
        return {
            data: null,
            error: err instanceof Error ? err.message : "Failed to load Costing Journal.",
        };
    }
}

export async function loadCloseOutHistory(params: {
    dateFrom?: string;
    dateTo?: string;
}): Promise<CloseOutHistoryResponse> {
    const runQs = new URLSearchParams({
        fields: "*",
        sort: "-closed_at,-close_run_id",
        limit: "-1",
    });
    if (params.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(params.dateFrom)) {
        runQs.set("filter[posting_date][_gte]", params.dateFrom);
    }
    if (params.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(params.dateTo)) {
        runQs.set("filter[posting_date][_lte]", params.dateTo);
    }

    const histQs = new URLSearchParams({
        fields: "history_id,job_order_id,old_status,new_status,workflow_action,changed_by,changed_at,remarks",
        "filter[workflow_action][_in]": CLOSE_HISTORY_ACTIONS.join(","),
        sort: "-changed_at,-history_id",
        limit: "400",
    });

    const [runsRaw, eventsRaw, branchesRaw, unitsRaw, timeZone] = await Promise.all([
        directusReq<Row[]>(`/items/mm_job_close_runs?${runQs.toString()}`, {}, "Load close-out runs"),
        directusReq<Row[]>(
            `/items/manufacturing_job_order_status_history?${histQs.toString()}`,
            {},
            "Load close-out status history"
        ),
        directusReq<Row[]>("/items/branches?fields=id,branch_name,isActive&filter[isActive][_eq]=1&limit=-1", {}, "Load active branches"),
        directusReq<Row[]>("/items/units?fields=unit_id,unit_shortcut,unit_name&limit=-1", {}, "Load units"),
        fetchConfiguredTimeZone(),
    ]);

    const runList = Array.isArray(runsRaw) ? runsRaw : [];
    const eventList = Array.isArray(eventsRaw) ? eventsRaw : [];

    const joIds = [
        ...runList.map((r) => posId(r.job_order_id, ["job_order_id", "id"])),
        ...eventList.map((e) => posId(e.job_order_id, ["job_order_id", "id"])),
    ].filter((n): n is number => n !== null);
    const userIds = [
        ...runList.map((r) => posId(r.closed_by, ["user_id", "id"])),
        ...runList.map((r) => posId(r.reversed_by, ["user_id", "id"])),
        ...eventList.map((e) => posId(e.changed_by, ["user_id", "id"])),
    ].filter((n): n is number => n !== null);

    const [josRaw, usersRaw] = await Promise.all([
        directusByIds("manufacturing_job_orders", "job_order_id", joIds, "job_order_id,job_order_no,product_id,branch_id,uom_id", "Load job orders"),
        directusByIds("user", "user_id", userIds, "user_id,user_fname,user_lname", "Load users"),
    ]);

    const prodIds = [
        ...runList.map((r) => posId(r.product_id, ["product_id", "id"])),
        ...josRaw.map((j) => posId(j.product_id, ["product_id", "id"])),
    ].filter((n): n is number => n !== null);
    const productsRaw = await directusByIds("products", "product_id", prodIds, "product_id,description,product_code,unit_of_measurement", "Load products");

    const branchMap = new Map<number, string>();
    for (const b of branchesRaw) {
        if (!toBool(b.isActive, false)) continue;
        const id = posId(b.id, ["id"]);
        const name = str(b.branch_name);
        if (id && name) branchMap.set(id, name);
    }
    const unitMap = new Map<number, string>();
    for (const u of unitsRaw) {
        const id = posId(u.unit_id, ["unit_id", "id"]);
        const label = str(u.unit_shortcut) || str(u.unit_name);
        if (id && label) unitMap.set(id, label);
    }
    const joMap = new Map<number, Row>();
    for (const j of josRaw) {
        const id = posId(j.job_order_id, ["job_order_id", "id"]);
        if (id) joMap.set(id, j);
    }
    const prodMap = new Map<number, Row>();
    for (const p of productsRaw) {
        const id = posId(p.product_id, ["product_id", "id"]);
        if (id) prodMap.set(id, p);
    }
    const userMap = new Map<number, string>();
    for (const u of usersRaw) {
        const id = posId(u.user_id, ["user_id", "id"]);
        const name = [str(u.user_fname), str(u.user_lname)].filter(Boolean).join(" ");
        if (id && name) userMap.set(id, name);
    }
    const closeRunIdByCloseNo = new Map<string, number>();
    const latestRunByJo = new Map<number, { closeRunId: number; closeNo: string }>();
    for (const r of runList) {
        const id = posId(r.close_run_id, ["close_run_id", "id"]);
        const joId = posId(r.job_order_id, ["job_order_id", "id"]);
        const cNo = strOrDash(r.close_no);
        if (id && cNo !== "-") closeRunIdByCloseNo.set(cNo, id);
        if (id && joId && !latestRunByJo.has(joId)) {
            latestRunByJo.set(joId, { closeRunId: id, closeNo: cNo });
        }
    }

    const actionToEventType: Record<string, string> = {
        close: "CLOSED",
        "reverse-close": "REVERSED",
        "close-failed": "FAILED",
        "material-return": "WIP_RETURNED",
    };

    const closedRuns = runList.map((r) => normalizeCloseRun(r, joMap, prodMap, unitMap, branchMap, userMap));
    const auditEvents: CloseAuditEventRecord[] = eventList.map((e) => {
        const joId = posId(e.job_order_id, ["job_order_id", "id"]) ?? 0;
        const actorId = posId(e.changed_by, ["user_id", "id"]);
        const remarks = str(e.remarks) || null;
        const matchedCloseNo = remarks?.match(/\bJC-\d{4}-\d{4,}\b/)?.[0] ?? null;
        const fallbackRun = latestRunByJo.get(joId);
        const closeNo = matchedCloseNo ?? (fallbackRun?.closeNo !== "-" ? fallbackRun?.closeNo ?? null : null);
        const closeRunId = (matchedCloseNo ? closeRunIdByCloseNo.get(matchedCloseNo) : undefined) ?? fallbackRun?.closeRunId ?? null;
        const action = str(e.workflow_action);
        return {
            eventId: posId(e.history_id, ["history_id", "id"]) ?? 0,
            source: "status_history",
            closeRunId,
            closeNo,
            jobOrderId: joId,
            jobOrderNo: strOrDash(joMap.get(joId)?.job_order_no),
            eventType: actionToEventType[action] || (action ? action.toUpperCase() : "-"),
            actorName: actorId ? userMap.get(actorId) || `User #${actorId}` : "-",
            occurredAt: str(e.changed_at),
            remarks,
        };
    });

    const branches: FilterLookupOption[] = [...branchMap.entries()]
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name));

    return {
        closedRuns,
        auditEvents,
        branches,
        timeZone,
        todayInZone: todayInZone(timeZone),
    };
}

export async function loadCloseOutHistoryBootstrap(): Promise<{
    data: CloseOutHistoryResponse | null;
    error: string | null;
}> {
    try {
        await requireProductionCostingAccess();
        const data = await loadCloseOutHistory({});
        return { data, error: null };
    } catch (err) {
        return {
            data: null,
            error: err instanceof Error ? err.message : "Failed to load Close-Out History.",
        };
    }
}
