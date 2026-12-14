import { DIRECTUS_URL, getGeneralSetting, headers } from "@/app/api/manufacturing/directus-api";
import { formatInZone, isValidTimeZone, nowUtcSql, parseUtc } from "@/lib/datetime";
import {
    JOB_ORDER_STATUS,
    displayJobOrderStatus,
    isCancelledJobOrderStatus,
    normalizeJobOrderStatus,
    type CanonicalJobOrderStatus
} from "@/modules/manufacturing-management/job-order-status";
import type {
    AiTierInfo,
    PPRDefectParetoRow,
    PPRDowntimeEvent,
    PPRFilterCatalogPayload,
    PPRFilterProductOption,
    PPRJobOrderDetail,
    PPRJobOrderRow,
    PPRKpiMetrics,
    PPRLossDriver,
    PPRQaParameterRow,
    PPRRouteHeatmapCell,
    PPRTrendPoint,
    PPRUnitMode,
    PPRWorkCenterRow,
    ProductionPerformanceFilters,
    ProductionPerformanceReportPayload
} from "@/modules/manufacturing-management/production-performance-report/types";

type DirectusRecord = Record<string, unknown>;

function isRecord(value: unknown): value is DirectusRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nestedRecord(value: unknown): DirectusRecord | null {
    return isRecord(value) ? value : null;
}

/**
 * Rows written before the canonical status contract landed still carry legacy
 * spellings, so an equality filter on one canonical value under-counts.
 * Mirrors STATUS_BY_KEY in job-order-status.ts in the stored->canonical direction.
 */
const STORED_STATUS_VARIANTS: Record<CanonicalJobOrderStatus, string[]> = {
    [JOB_ORDER_STATUS.DRAFT]: ["Draft", "Planned", "Planning", "Shortage"],
    [JOB_ORDER_STATUS.FOR_PICKING]: ["For Picking", "Released", "Proceed"],
    [JOB_ORDER_STATUS.PICKED]: ["Picked", "Reserved"],
    [JOB_ORDER_STATUS.IN_PRODUCTION]: ["In Production", "Ongoing", "In Progress"],
    [JOB_ORDER_STATUS.ON_HOLD]: ["On Hold"],
    [JOB_ORDER_STATUS.QA_HOLD]: ["QA Hold"],
    [JOB_ORDER_STATUS.PRODUCTION_COMPLETED]: ["Production Completed", "Finished"],
    [JOB_ORDER_STATUS.FOR_QA_RECONCILIATION]: ["For QA and Reconciliation", "Completed"],
    [JOB_ORDER_STATUS.FOR_CLOSING]: ["For Closing"],
    [JOB_ORDER_STATUS.CLOSED]: ["Closed"],
    [JOB_ORDER_STATUS.CANCELLED]: ["Cancelled", "Canceled"]
};

/** Pre-production and cancelled statuses excluded from Production Performance reporting. */
const EXCLUDED_REPORT_STATUSES: CanonicalJobOrderStatus[] = [
    JOB_ORDER_STATUS.DRAFT,
    JOB_ORDER_STATUS.FOR_PICKING,
    JOB_ORDER_STATUS.PICKED,
    JOB_ORDER_STATUS.CANCELLED
];

const EXCLUDED_STORED_STATUS_VARIANTS: string[] = EXCLUDED_REPORT_STATUSES.flatMap(
    (s) => STORED_STATUS_VARIANTS[s]
);

function isExcludedReportStatus(value: unknown): boolean {
    const canonical = normalizeJobOrderStatus(value);
    return canonical !== null && EXCLUDED_REPORT_STATUSES.includes(canonical);
}

/** Job Orders that finished producing units, regardless of later QA/closing steps. */
function isCompletedJobOrderStatus(value: unknown): boolean {
    const canonical = normalizeJobOrderStatus(value);
    return (
        canonical === JOB_ORDER_STATUS.CLOSED ||
        canonical === JOB_ORDER_STATUS.FOR_CLOSING ||
        canonical === JOB_ORDER_STATUS.PRODUCTION_COMPLETED ||
        canonical === JOB_ORDER_STATUS.FOR_QA_RECONCILIATION
    );
}

function safeNumber(val: unknown, fallback: number = 0): number {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
}

function safeNumberOrNull(val: unknown): number | null {
    if (val === null || val === undefined || val === "") return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
}

function roundQty(val: number): number {
    if (!Number.isFinite(val)) return 0;
    return Math.round(val * 1000) / 1000;
}

function parsePositiveMultiplier(val: unknown): number {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? n : 1;
}

/**
 * Mirrors production-output.ts in the Job Order module:
 * only committed yield ledger rows (empty or "COMMITTED") contribute to output.
 */
function isCommittedYieldLedgerRow(row: DirectusRecord): boolean {
    const status = String(row.commit_status ?? "").trim().toUpperCase();
    return !status || status === "COMMITTED";
}

/**
 * Mirrors goodOutputAggregateFallback in production-output.ts:
 * prefers actual_quantity_produced when > 0, otherwise falls back to completed_quantity.
 */
function goodOutputAggregateFallback(actualValue: unknown, completedValue: unknown): number {
    const actual = Number(actualValue ?? 0);
    const completed = Number(completedValue ?? 0);
    if (Number.isFinite(actual) && actual > 0) return actual;
    return Number.isFinite(completed) ? Math.max(0, completed) : 0;
}

/**
 * These relation columns carry no FOREIGN KEY in MySQL, so whether Directus hands back a
 * scalar id or a nested object depends only on its field metadata. Both shapes are
 * reduced to an id here so the report never depends on that.
 */
function relationId(value: unknown, idKeys: string[]): number | null {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "object") {
        for (const key of idKeys) {
            const id = Number((value as DirectusRecord)[key]);
            if (Number.isSafeInteger(id) && id > 0) return id;
        }
        return null;
    }
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Normalizes boolean or MySQL bit(1) values returned through Directus / mysql2.
 * In mysql2 / Directus, bit(1) is returned as a Buffer or serialized JSON { type: "Buffer", data: [1] }.
 */
function parseBitBoolean(val: unknown): boolean {
    if (val === true || val === 1 || val === "1" || val === "true") return true;
    if (val === false || val === 0 || val === "0" || val === "false" || val === null || val === undefined) return false;
    if (typeof Buffer !== "undefined" && Buffer.isBuffer(val)) {
        return val.length > 0 && val[0] === 1;
    }
    if (typeof val === "object" && val !== null) {
        const obj = val as { type?: string; data?: unknown };
        if (Array.isArray(obj.data) && obj.data.length > 0) {
            return Number(obj.data[0]) === 1;
        }
        if (typeof obj.data === "number") {
            return obj.data === 1;
        }
    }
    if (typeof val === "string") {
        const trimmed = val.trim().toLowerCase();
        if (trimmed === "1" || trimmed === "true" || trimmed === "b'1'") return true;
        if (trimmed === "0" || trimmed === "false" || trimmed === "b'0'") return false;
        if (val.length > 0) {
            if (val.charCodeAt(0) === 1) return true;
            if (val.charCodeAt(0) === 0) return false;
        }
    }
    return Boolean(val);
}

/** Shown to plant stakeholders, so the reporting clock stays in 24-hour Manila time. */
function manilaTimestamp(date: Date): string {
    return nowUtcSql(date);
}

/** Directus returns UTC timestamps; parse explicitly as UTC without host timezone drift. */
function manilaTimestampOrDash(value: unknown): string {
    if (value === null || value === undefined || value === "") return "-";
    const date = parseUtc(value);
    return date ? manilaTimestamp(date) : "-";
}

function zonedWallClockToUtcSql(
    ymd: string,
    hms: string,
    timeZone: string | null | undefined
): string {
    if (!timeZone || !isValidTimeZone(timeZone)) return `${ymd} ${hms}`;
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
    const tm = /^(\d{2}):(\d{2}):(\d{2})$/.exec(hms.trim());
    if (!dm || !tm) return `${ymd} ${hms}`;
    const targetAsUtc = Date.UTC(
        Number(dm[1]),
        Number(dm[2]) - 1,
        Number(dm[3]),
        Number(tm[1]),
        Number(tm[2]),
        Number(tm[3])
    );
    const toOffsetMs = (utcMs: number): number | null => {
        const zonedStr = formatInZone(new Date(utcMs), timeZone);
        const zm = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(zonedStr);
        if (!zm) return null;
        const zonedAsUtc = Date.UTC(
            Number(zm[1]),
            Number(zm[2]) - 1,
            Number(zm[3]),
            Number(zm[4]),
            Number(zm[5]),
            Number(zm[6])
        );
        return zonedAsUtc - utcMs;
    };
    const offset1 = toOffsetMs(targetAsUtc);
    if (offset1 === null) return `${ymd} ${hms}`;
    let candidateMs = targetAsUtc - offset1;
    const offset2 = toOffsetMs(candidateMs);
    if (offset2 !== null && offset2 !== offset1) {
        candidateMs = targetAsUtc - offset2;
    }
    return nowUtcSql(new Date(candidateMs)) || `${ymd} ${hms}`;
}

/** Extracts YYYY-MM-DD in UTC, or null when missing/invalid. */
function manilaDateOrNull(value: unknown): string | null {
    if (value === null || value === undefined || value === "") return null;
    const raw = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const date = parseUtc(raw);
    if (!date) return null;
    return manilaTimestamp(date).slice(0, 10);
}

/**
 * A rejected Directus query must not look like an empty table: an unresolvable field,
 * a bad filter or an outage all throw so the caller surfaces an error state.
 */
async function fetchDirectus(
    url: string,
    collection: string,
    signal?: AbortSignal
): Promise<DirectusRecord | null> {
    let res: Response;
    try {
        res = await fetch(url, { headers, signal, cache: "no-store" });
    } catch (err) {
        if (signal?.aborted) throw err;
        throw new Error(`Could not reach Directus for ${collection}.`);
    }
    if (!res.ok) {
        const payload = await res.json().catch(() => null);
        const reason =
            payload?.errors?.[0]?.message ?? payload?.error?.message ?? `HTTP ${res.status}`;
        throw new Error(`Directus query failed for ${collection}: ${reason}`);
    }
    const payload = await res.json().catch(() => null);
    if (!payload || !("data" in payload)) {
        throw new Error(`Directus returned no data envelope for ${collection}.`);
    }
    return payload.data as DirectusRecord | null;
}

async function fetchDirectusRows(
    url: string,
    collection: string,
    signal?: AbortSignal
): Promise<DirectusRecord[]> {
    const data = await fetchDirectus(url, collection, signal);
    if (!Array.isArray(data)) {
        throw new Error(`Directus returned a non-list response for ${collection}.`);
    }
    return data as DirectusRecord[];
}

const FINISHED_GOODS_PRODUCT_TYPE_ID = 388;

interface ProductFamilyEntry {
    productId: number;
    parentId: number;
    isChild: boolean;
    parentName: string;
    highestName: string;
    lowestName: string;
    parentCode: string;
    productTypeId: number | null;
    isFinishedGood: boolean;
    unitId: number | null;
    unitLabel: string;
    baseUnitLabel: string;
    highestUnitLabel: string;
    lowestUnitLabel: string;
    multiplier: number;
    sourceUnitLabel: string | null;
    isActive: boolean;
}

function formatProductLabelWithUnit(
    description: string,
    fallbackName: string,
    unitLabel: string
): string {
    const cleanDesc = description.trim();
    if (cleanDesc) return cleanDesc;
    const cleanName = fallbackName.trim();
    const cleanUnit = unitLabel.trim();
    if (!cleanUnit) return cleanName;
    const escaped = cleanUnit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(?:\\(${escaped}\\)|\\b${escaped})$`, "i").test(cleanName)) {
        return cleanName;
    }
    return `${cleanName} (${cleanUnit})`;
}

interface ProductFamilyRegistry {
    byProductId: Map<number, ProductFamilyEntry>;
    familyMemberIdsByParentId: Map<number, number[]>;
    uomMultiplierByFamilyAndUnit: Map<number, Map<number, number>>;
    parentProducts: ProductFamilyEntry[];
}

function buildProductFamilyRegistry(
    productRows: DirectusRecord[],
    unitRows: DirectusRecord[],
    unitMode: PPRUnitMode = "highest"
): ProductFamilyRegistry {
    const unitMap = new Map<number, string>();
    for (const u of unitRows) {
        const id = relationId(u.unit_id, ["unit_id", "id"]);
        if (id !== null) {
            const label = String(u.unit_shortcut || u.unit_name || "").trim();
            if (label) unitMap.set(id, label);
        }
    }

    const parentRawById = new Map<
        number,
        {
            name: string;
            description: string;
            code: string;
            productTypeId: number | null;
        }
    >();
    type FamilyUomCandidate = { count: number; label: string; description: string };
    const highestActiveUomByFamily = new Map<number, FamilyUomCandidate>();
    const highestAnyUomByFamily = new Map<number, FamilyUomCandidate>();
    const lowestActiveUomByFamily = new Map<number, FamilyUomCandidate>();
    const lowestAnyUomByFamily = new Map<number, FamilyUomCandidate>();

    // Pass 1: Parent/root products define the authoritative base metadata and product type;
    // simultaneously identify the highest and lowest UOM (by unit_of_measurement_count) and their descriptions per family.
    for (const p of productRows) {
        const pid = relationId(p.product_id, ["product_id", "id"]);
        if (pid === null) continue;
        const parentId = relationId(p.parent_id, ["product_id", "id"]);
        const isChild = parentId !== null && parentId !== pid;
        const familyId = isChild ? parentId : pid;

        const unitId = relationId(p.unit_of_measurement, ["unit_id", "id"]);
        const unitLabel = (unitId !== null ? unitMap.get(unitId) : null) || "";
        const piecesPerUnit = parsePositiveMultiplier(p.unit_of_measurement_count);
        const rowDescription = String(p.description || "").trim();
        const isActive =
            p.isActive === undefined || p.isActive === null ? true : parseBitBoolean(p.isActive);

        const curAnyHigh = highestAnyUomByFamily.get(familyId);
        if (
            !curAnyHigh ||
            piecesPerUnit > curAnyHigh.count ||
            (piecesPerUnit === curAnyHigh.count && !curAnyHigh.description && Boolean(rowDescription))
        ) {
            highestAnyUomByFamily.set(familyId, {
                count: piecesPerUnit,
                label: unitLabel,
                description: rowDescription
            });
        }
        const curAnyLow = lowestAnyUomByFamily.get(familyId);
        if (
            !curAnyLow ||
            piecesPerUnit < curAnyLow.count ||
            (piecesPerUnit === curAnyLow.count && !curAnyLow.description && Boolean(rowDescription))
        ) {
            lowestAnyUomByFamily.set(familyId, {
                count: piecesPerUnit,
                label: unitLabel,
                description: rowDescription
            });
        }
        if (isActive) {
            const curActiveHigh = highestActiveUomByFamily.get(familyId);
            if (
                !curActiveHigh ||
                piecesPerUnit > curActiveHigh.count ||
                (piecesPerUnit === curActiveHigh.count &&
                    !curActiveHigh.description &&
                    Boolean(rowDescription))
            ) {
                highestActiveUomByFamily.set(familyId, {
                    count: piecesPerUnit,
                    label: unitLabel,
                    description: rowDescription
                });
            }
            const curActiveLow = lowestActiveUomByFamily.get(familyId);
            if (
                !curActiveLow ||
                piecesPerUnit < curActiveLow.count ||
                (piecesPerUnit === curActiveLow.count &&
                    !curActiveLow.description &&
                    Boolean(rowDescription))
            ) {
                lowestActiveUomByFamily.set(familyId, {
                    count: piecesPerUnit,
                    label: unitLabel,
                    description: rowDescription
                });
            }
        }

        if (!isChild) {
            parentRawById.set(pid, {
                name: String(p.product_name || `Product #${pid}`).trim(),
                description: rowDescription,
                code: String(p.product_code || "").trim(),
                productTypeId: relationId(p.product_type, ["id", "product_type"])
            });
        }
    }

    const byProductId = new Map<number, ProductFamilyEntry>();
    const familyMemberIdsByParentId = new Map<number, number[]>();
    const uomMultiplierByFamilyAndUnit = new Map<number, Map<number, number>>();
    const parentProducts: ProductFamilyEntry[] = [];

    // Pass 2: Register all parent and child products with their conversion factor to selected family target UOM
    for (const p of productRows) {
        const pid = relationId(p.product_id, ["product_id", "id"]);
        if (pid === null) continue;

        const rawParentId = relationId(p.parent_id, ["product_id", "id"]);
        const isChild = rawParentId !== null && rawParentId !== pid;
        const familyId = isChild ? rawParentId : pid;

        const unitId = relationId(p.unit_of_measurement, ["unit_id", "id"]);
        const unitLabel = (unitId !== null ? unitMap.get(unitId) : null) || "";
        const piecesPerUnit = parsePositiveMultiplier(p.unit_of_measurement_count);
        const rowDescription = String(p.description || "").trim();
        const familyHighest =
            highestActiveUomByFamily.get(familyId) ||
            highestAnyUomByFamily.get(familyId) || {
                count: piecesPerUnit,
                label: unitLabel,
                description: rowDescription
            };
        const familyLowest =
            lowestActiveUomByFamily.get(familyId) ||
            lowestAnyUomByFamily.get(familyId) || {
                count: piecesPerUnit,
                label: unitLabel,
                description: rowDescription
            };
        const familyTarget = unitMode === "lowest" ? familyLowest : familyHighest;
        const multiplier = piecesPerUnit / familyTarget.count;

        const parentMeta = parentRawById.get(familyId);
        const fallbackBaseName = parentMeta?.name || String(p.product_name || `Product #${pid}`).trim();
        const highestUnitLabel = familyHighest.label || unitLabel;
        const lowestUnitLabel = familyLowest.label || unitLabel;
        const highestName = formatProductLabelWithUnit(
            familyHighest.description,
            fallbackBaseName,
            highestUnitLabel
        );
        const lowestName = formatProductLabelWithUnit(
            familyLowest.description,
            fallbackBaseName,
            lowestUnitLabel
        );
        const parentName = unitMode === "lowest" ? lowestName : highestName;
        const parentCode = parentMeta?.code || String(p.product_code || "").trim();
        const ownProductTypeId = relationId(p.product_type, ["id", "product_type"]);
        const productTypeId = parentMeta?.productTypeId ?? ownProductTypeId;
        const isFinishedGood = productTypeId === FINISHED_GOODS_PRODUCT_TYPE_ID;
        const baseUnitLabel = familyTarget.label || unitLabel;

        const hasConversion =
            Math.abs(multiplier - 1) > 1e-6 && Boolean(unitLabel) && unitLabel !== baseUnitLabel;
        const sourceUnitLabel = hasConversion
            ? multiplier < 1
                ? baseUnitLabel
                    ? `${unitLabel} (${Number((1 / multiplier).toFixed(2))} ${unitLabel}=1 ${baseUnitLabel})`
                    : `${unitLabel} (÷${Number((1 / multiplier).toFixed(2))})`
                : baseUnitLabel
                ? `${unitLabel} (1=${Number(multiplier.toFixed(2))} ${baseUnitLabel})`
                : `${unitLabel} (×${Number(multiplier.toFixed(2))})`
            : null;

        const isActive =
            p.isActive === undefined || p.isActive === null ? true : parseBitBoolean(p.isActive);

        const entry: ProductFamilyEntry = {
            productId: pid,
            parentId: familyId,
            isChild,
            parentName,
            highestName,
            lowestName,
            parentCode,
            productTypeId,
            isFinishedGood,
            unitId,
            unitLabel,
            baseUnitLabel,
            highestUnitLabel,
            lowestUnitLabel,
            multiplier,
            sourceUnitLabel,
            isActive
        };

        byProductId.set(pid, entry);

        const members = familyMemberIdsByParentId.get(familyId) || [];
        members.push(pid);
        familyMemberIdsByParentId.set(familyId, members);

        if (unitId !== null) {
            const unitMultMap = uomMultiplierByFamilyAndUnit.get(familyId) || new Map<number, number>();
            unitMultMap.set(unitId, multiplier);
            uomMultiplierByFamilyAndUnit.set(familyId, unitMultMap);
        }

        if (!isChild) {
            parentProducts.push(entry);
        }
    }

    return {
        byProductId,
        familyMemberIdsByParentId,
        uomMultiplierByFamilyAndUnit,
        parentProducts
    };
}

/**
 * Resolves the AI Tier assigned to this module from Directus `modules` table.
 * Strictly returns Unassigned when no AI tier is configured (no silent fallback).
 */
export async function resolveServerAiTier(signal?: AbortSignal): Promise<AiTierInfo> {
    const unassigned: AiTierInfo = {
        assigned: false,
        tierLevel: 0,
        tierName: "Unassigned",
        tierSlug: "unassigned",
        description: "No AI Tier is assigned to this report module."
    };

    const directusBase = DIRECTUS_URL?.replace(/\/+$/, "");
    if (!directusBase) {
        return unassigned;
    }

    try {
        const params = new URLSearchParams({
            "filter[base_path][_eq]": "/mm/reports/production-performance-report",
            fields: "id,title,ai_tier.id,ai_tier.name,ai_tier.slug,ai_tier.tier_level,ai_tier.description",
            limit: "1"
        });
        const url = `${directusBase}/items/modules?${params.toString()}`;
        const rows = await fetchDirectusRows(url, "modules", signal);
        const mod = rows[0];
        const tierObj =
            mod && typeof mod.ai_tier === "object" && mod.ai_tier !== null
                ? (mod.ai_tier as Record<string, unknown>)
                : null;

        if (tierObj) {
            const slugRaw = String(tierObj.slug || "basic").toLowerCase();
            const slug =
                slugRaw === "executive" || slugRaw === "pro" || slugRaw === "basic"
                    ? slugRaw
                    : "basic";
            return {
                assigned: true,
                tierLevel: Number(tierObj.tier_level) || 1,
                tierName: String(tierObj.name || "Basic"),
                tierSlug: slug,
                description: String(tierObj.description || "")
            };
        }
    } catch (err) {
        console.warn("[Production Performance Report] Failed to resolve AI tier from modules:", err);
    }

    return unassigned;
}

export async function fetchProductionFilterCatalog(
    signal?: AbortSignal
): Promise<PPRFilterCatalogPayload> {
    const directusBase = DIRECTUS_URL?.replace(/\/+$/, "");
    if (!directusBase) {
        throw new Error("Directus API URL is not configured.");
    }

    const [productRows, unitRows, wcRows] = await Promise.all([
        fetchDirectusRows(
            `${directusBase}/items/products?fields=product_id,parent_id,product_name,description,product_code,product_type,unit_of_measurement,unit_of_measurement_count,isActive&filter[isActive][_eq]=1&sort=description&limit=-1`,
            "products",
            signal
        ),
        fetchDirectusRows(
            `${directusBase}/items/units?fields=unit_id,unit_shortcut,unit_name&limit=-1`,
            "units",
            signal
        ),
        fetchDirectusRows(
            `${directusBase}/items/manufacturing_work_centers?fields=work_center_id,work_center_name&filter[is_active][_eq]=1&limit=-1`,
            "manufacturing_work_centers",
            signal
        )
    ]);

    const registry = buildProductFamilyRegistry(productRows, unitRows, "highest");

    // Consolidate Product dropdown to Finished Goods parent products only, providing both highest and lowest UOM descriptions/labels
    const products: PPRFilterProductOption[] = registry.parentProducts
        .filter((parent) => parent.isActive && parent.isFinishedGood)
        .map((parent) => ({
            id: parent.productId,
            code: parent.parentCode,
            name: parent.highestName,
            rawName: parent.highestName,
            highestName: parent.highestName,
            lowestName: parent.lowestName,
            baseUnitLabel: parent.highestUnitLabel || undefined,
            highestUnitLabel: parent.highestUnitLabel || undefined,
            lowestUnitLabel: parent.lowestUnitLabel || undefined
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

    return {
        products,
        workCenters: wcRows
            .map((wc: DirectusRecord) => ({
                id: Number(wc.work_center_id),
                name: String(wc.work_center_name || "Unnamed Work Center")
            }))
            .sort((a, b) => a.name.localeCompare(b.name))
    };
}

export const fetchQualityFilterCatalog = fetchProductionFilterCatalog;

export async function buildProductionPerformanceReport(params: {
    filters: ProductionPerformanceFilters;
    accessToken: string;
    signal?: AbortSignal;
}): Promise<ProductionPerformanceReportPayload> {
    const { filters, signal } = params;
    const directusBase = DIRECTUS_URL?.replace(/\/+$/, "");
    if (!directusBase) {
        throw new Error("Directus API URL is not configured.");
    }

    // Load product family hierarchy and units so Parent Product filters expand
    // to all child UOM variants cleanly and convert quantities into family highest UOM.
    const [allProductRows, unitRows, configuredTimeZone] = await Promise.all([
        fetchDirectusRows(
            `${directusBase}/items/products?fields=product_id,parent_id,product_name,description,product_code,product_type,unit_of_measurement,unit_of_measurement_count,isActive&limit=-1`,
            "products",
            signal
        ),
        fetchDirectusRows(
            `${directusBase}/items/units?fields=unit_id,unit_shortcut,unit_name&limit=-1`,
            "units",
            signal
        ),
        getGeneralSetting("time_zone").catch(() => null)
    ]);

    const unitMode: PPRUnitMode = filters.unitMode === "lowest" ? "lowest" : "highest";
    const registry = buildProductFamilyRegistry(allProductRows, unitRows, unitMode);

    // Resolve product_id filter list across the selected Parent Product family
    let allowedProductIds: number[] | null = null;

    if (filters.productId && filters.productId !== "all") {
        const selectedPid = Number(filters.productId);
        const selectedEntry = Number.isSafeInteger(selectedPid)
            ? registry.byProductId.get(selectedPid)
            : undefined;
        const familyId = selectedEntry ? selectedEntry.parentId : selectedPid;
        const familyMembers = Number.isSafeInteger(familyId)
            ? registry.familyMemberIdsByParentId.get(familyId) || [familyId]
            : [];
        allowedProductIds = [...familyMembers];
    }

    // Build filter for job orders
    const joFilter: Record<string, unknown> = {};
    const dateFromUtc = filters.dateFrom
        ? zonedWallClockToUtcSql(filters.dateFrom, "00:00:00", configuredTimeZone)
        : null;
    const dateToUtc = filters.dateTo
        ? zonedWallClockToUtcSql(filters.dateTo, "23:59:59", configuredTimeZone)
        : null;

    if (filters.dateFrom && filters.dateTo && dateFromUtc && dateToUtc) {
        joFilter._or = [
            { start_date: { _between: [filters.dateFrom, filters.dateTo] } },
            { created_at: { _between: [dateFromUtc, dateToUtc] } }
        ];
    } else if (filters.dateFrom) {
        joFilter.start_date = { _gte: filters.dateFrom };
    } else if (filters.dateTo) {
        joFilter.start_date = { _lte: filters.dateTo };
    }

    if (allowedProductIds !== null && allowedProductIds.length > 0) {
        joFilter.product_id = { _in: allowedProductIds };
    }

    if (filters.workCenterId && filters.workCenterId !== "all") {
        joFilter.primary_work_center_id = { _eq: Number(filters.workCenterId) };
    }

    let forceEmptyFromExcludedStatus = false;
    if (filters.status && filters.status !== "all") {
        const canonical = normalizeJobOrderStatus(filters.status);
        if (canonical && EXCLUDED_REPORT_STATUSES.includes(canonical)) {
            forceEmptyFromExcludedStatus = true;
        } else {
            const variants = canonical ? STORED_STATUS_VARIANTS[canonical] : [String(filters.status)];
            joFilter.status = { _in: variants };
        }
    } else {
        joFilter.status = { _nin: EXCLUDED_STORED_STATUS_VARIANTS };
    }

    const joQuery = new URLSearchParams({
        filter: JSON.stringify(joFilter),
        fields: "job_order_id,job_order_no,product_id,product_id.product_id,product_id.product_name,product_id.description,product_id.product_code,version_id,status,target_quantity,actual_quantity_produced,completed_quantity,rejected_quantity,start_date,end_date,created_at,production_started_at,production_completed_at,primary_work_center_id,primary_work_center_id.work_center_id,primary_work_center_id.work_center_name",
        sort: "-created_at",
        limit: "-1"
    });

    const rawJobOrders =
        forceEmptyFromExcludedStatus || (allowedProductIds !== null && allowedProductIds.length === 0)
            ? []
            : (
                  await fetchDirectusRows(
                      `${directusBase}/items/manufacturing_job_orders?${joQuery.toString()}`,
                      "manufacturing_job_orders",
                      signal
                  )
              ).filter((jo) => {
                  if (isExcludedReportStatus(jo.status)) return false;
                  const pid = relationId(jo.product_id, ["product_id", "id"]);
                  return pid !== null && registry.byProductId.get(pid)?.isFinishedGood === true;
              });

    const jobOrderIds = rawJobOrders
        .map((j) => Number(j.job_order_id))
        .filter((id) => Number.isInteger(id) && id > 0);

    // Build UOM conversion multiplier map and created-date lookup per Job Order
    const joConversionMap = new Map<number, ProductFamilyEntry>();
    const joCreatedDateById = new Map<number, string>();
    for (const jo of rawJobOrders) {
        const jid = Number(jo.job_order_id);
        if (!jid) continue;
        const createdDate = manilaDateOrNull(jo.created_at);
        if (createdDate) {
            joCreatedDateById.set(jid, createdDate);
        }
        const pid = relationId(jo.product_id, ["product_id", "id"]);
        if (pid === null) continue;
        const entry = registry.byProductId.get(pid);
        if (entry) {
            joConversionMap.set(jid, entry);
        }
    }

    const yieldLedgerFilter: Record<string, unknown> =
        jobOrderIds.length > 0 ? { job_order_id: { _in: jobOrderIds } } : {};

    const qaRecordsFilter: Record<string, unknown> =
        jobOrderIds.length > 0 ? { job_order_id: { _in: jobOrderIds } } : {};

    // Maintenance episodes belong to the Job Orders that triggered them, so the
    // same scope plus period applies; unscoped episodes would pin availability at 100%.
    const downtimeFilter: {
        source_job_order_id?: { _in: number[] };
        started_at?: { _gte?: string; _lte?: string };
    } = {};
    if (jobOrderIds.length > 0) {
        downtimeFilter.source_job_order_id = { _in: jobOrderIds };
        const startedAt: { _gte?: string; _lte?: string } = {};
        if (dateFromUtc) startedAt._gte = dateFromUtc;
        if (dateToUtc) startedAt._lte = dateToUtc;
        if (Object.keys(startedAt).length > 0) downtimeFilter.started_at = startedAt;
    }

    const EMPTY_ROWS: DirectusRecord[] = [];
    const scoped = jobOrderIds.length > 0;

    const [
        rawYieldRows,
        qaRecords,
        allWorkCenters,
        rawDowntime,
        allQaParams,
        dispositionRows,
        routeRows,
        operationRows,
        bomVersionRows,
        aiTier
    ] = await Promise.all([
        scoped
            ? fetchDirectusRows(
                  `${directusBase}/items/manufacturing_job_order_yield_ledger?filter=${encodeURIComponent(
                      JSON.stringify(yieldLedgerFilter)
                  )}&fields=ledger_id,job_order_id,shift_name,yield_quantity,scrap_quantity,rejected_quantity,qa_accepted_quantity,qa_rejected_quantity,qa_status,commit_status,logged_at,production_date,work_center_id,work_center_id.work_center_id,work_center_id.work_center_name,jo_route_id&limit=-1`,
                  "manufacturing_job_order_yield_ledger",
                  signal
              )
            : EMPTY_ROWS,

        scoped
            ? fetchDirectusRows(
                  `${directusBase}/items/manufacturing_job_order_qa_records?filter=${encodeURIComponent(
                      JSON.stringify(qaRecordsFilter)
                  )}&fields=qa_record_id,job_order_id,is_passed,parameter_id.parameter_id,parameter_id.test_name,parameter_id.is_critical,inspected_at&limit=-1`,
                  "manufacturing_job_order_qa_records",
                  signal
              )
            : EMPTY_ROWS,

        fetchDirectusRows(
            // No is_active filter: job orders still route through retired stations, and their
            // output has to be attributed somewhere instead of vanishing from the card.
            `${directusBase}/items/manufacturing_work_centers?fields=work_center_id,work_center_name,capacity_per_hour&limit=-1`,
            "manufacturing_work_centers",
            signal
        ),

        scoped
            ? fetchDirectusRows(
                  `${directusBase}/items/manufacturing_asset_maintenance_history?filter=${encodeURIComponent(
                      JSON.stringify(downtimeFilter)
                  )}&fields=id,asset_id.id,asset_id.serial,asset_id.item_id.item_name,started_at,ended_at,breakdown_category,root_cause,corrective_action,technician_name&sort=-started_at&limit=-1`,
                  "manufacturing_asset_maintenance_history",
                  signal
              )
            : EMPTY_ROWS,

        fetchDirectusRows(
            `${directusBase}/items/quality_inspection_parameters?fields=parameter_id,test_name,is_critical&limit=-1`,
            "quality_inspection_parameters",
            signal
        ),

        scoped
            ? fetchDirectusRows(
                  `${directusBase}/items/manufacturing_qa_dispositions?filter=${encodeURIComponent(
                      JSON.stringify({ job_order_id: { _in: jobOrderIds } })
                  )}&fields=id,job_order_id,product_name,task_name,station_name,expected_quantity,actual_quantity,failed_parameters,decision,recorded_at&limit=-1`,
                  "manufacturing_qa_dispositions",
                  signal
              )
            : EMPTY_ROWS,

        scoped
            ? fetchDirectusRows(
                  `${directusBase}/items/manufacturing_job_order_routes?filter=${encodeURIComponent(
                      JSON.stringify({ job_order_id: { _in: jobOrderIds } })
                  )}&fields=jo_route_id,sequence_order,operation_id&limit=-1`,
                  "manufacturing_job_order_routes",
                  signal
              )
            : EMPTY_ROWS,

        fetchDirectusRows(
            `${directusBase}/items/manufacturing_operations?fields=id,operation_name&limit=-1`,
            "manufacturing_operations",
            signal
        ),

        scoped
            ? fetchDirectusRows(
                  `${directusBase}/items/product_manufacturing_version?fields=version_id,product_id,base_quantity,uom_id,expected_yield_percentage,status&limit=-1`,
                  "product_manufacturing_version",
                  signal
              )
            : EMPTY_ROWS,

        resolveServerAiTier(signal)
    ]);

    // Index BOM standard batch quantities (converted to parent base unit) by version_id and product_id
    const bomStandardBaseQtyByVersionId = new Map<number, number>();
    const bomStandardBaseQtyByProductId = new Map<number, number>();
    for (const v of bomVersionRows) {
        const versionId = relationId(v.version_id, ["version_id", "id"]);
        const pid = relationId(v.product_id, ["product_id", "id"]);
        const rawBaseQty = safeNumber(v.base_quantity, 0);
        if (rawBaseQty <= 0) continue;

        const entry = pid !== null ? registry.byProductId.get(pid) : undefined;
        const familyId = entry ? entry.parentId : pid;
        const uomId = relationId(v.uom_id, ["unit_id", "id"]);

        let versionMult = entry?.multiplier ?? 1;
        if (familyId !== null && uomId !== null) {
            const familyUnitMult = registry.uomMultiplierByFamilyAndUnit.get(familyId)?.get(uomId);
            if (familyUnitMult && familyUnitMult > 0) {
                versionMult = familyUnitMult;
            }
        }

        const baseQtyConverted = roundQty(rawBaseQty * versionMult);
        if (versionId !== null) {
            bomStandardBaseQtyByVersionId.set(versionId, baseQtyConverted);
        }
        if (pid !== null) {
            const statusStr = String(v.status || "").trim().toLowerCase();
            const isPreferred = statusStr === "approved" || statusStr === "active";
            if (isPreferred || !bomStandardBaseQtyByProductId.has(pid)) {
                bomStandardBaseQtyByProductId.set(pid, baseQtyConverted);
            }
        }
    }

    const wcNameById = new Map<number, string>();
    for (const wc of allWorkCenters) {
        const id = Number(wc.work_center_id);
        if (Number.isSafeInteger(id) && id > 0) {
            wcNameById.set(id, String(wc.work_center_name || `Work Center #${id}`));
        }
    }

    /** Resolves a work center relation to id + display name without needing Directus metadata. */
    const resolveWorkCenter = (relValue: unknown): { id: number | null; name: string | null } => {
        const id = relationId(relValue, ["work_center_id", "id"]);
        const nestedName =
            relValue && typeof relValue === "object"
                ? String((relValue as DirectusRecord).work_center_name || "") || null
                : null;
        if (id === null) return { id: null, name: nestedName };
        return { id, name: wcNameById.get(id) ?? nestedName ?? `Work Center #${id}` };
    };

    // Only committed yield ledger rows contribute (matching Job Order module contract)
    const committedYieldRows = rawYieldRows.filter(isCommittedYieldLedgerRow);

    interface NormalizedYieldEntry {
        jobOrderId: number;
        goodQty: number;
        lossQty: number;
        legacyScrapQty: number;
        rejectedQty: number;
        workCenterId: unknown;
        joRouteId: unknown;
    }

    // Normalize committed yield ledger rows into parent base units using JO & QA module rules:
    // - QA-verified rows use qa_accepted_quantity / qa_rejected_quantity when present
    // - Otherwise good = yield_quantity and loss = rejected_quantity + legacy scrap_quantity
    const normalizedYieldEntries: NormalizedYieldEntry[] = [];
    const joYieldMap = new Map<
        number,
        { goodQty: number; lossQty: number; legacyScrapQty: number; rejectedQty: number; rowCount: number }
    >();

    for (const yr of committedYieldRows) {
        const jid = relationId(yr.job_order_id, ["job_order_id", "id"]);
        if (jid === null) continue;

        const mult = joConversionMap.get(jid)?.multiplier ?? 1;
        const isQaPassed = String(yr.qa_status ?? "").trim().toUpperCase() === "PASSED";
        const qaAccepted = safeNumberOrNull(yr.qa_accepted_quantity);
        const qaRejected = safeNumberOrNull(yr.qa_rejected_quantity);

        const rawGood =
            isQaPassed && qaAccepted !== null
                ? Math.max(0, qaAccepted)
                : Math.max(0, safeNumber(yr.yield_quantity));
        const rawLegacyScrap = Math.max(0, safeNumber(yr.scrap_quantity));
        const rawRejected = Math.max(0, safeNumber(yr.rejected_quantity));
        const rawLoss =
            isQaPassed && qaRejected !== null
                ? Math.max(0, qaRejected)
                : rawRejected + rawLegacyScrap;

        const goodQty = roundQty(rawGood * mult);
        const lossQty = roundQty(rawLoss * mult);
        const legacyScrapQty = roundQty(rawLegacyScrap * mult);
        const rejectedQty = roundQty(Math.max(0, rawLoss - rawLegacyScrap) * mult);

        normalizedYieldEntries.push({
            jobOrderId: jid,
            goodQty,
            lossQty,
            legacyScrapQty,
            rejectedQty,
            workCenterId: yr.work_center_id,
            joRouteId: yr.jo_route_id
        });

        const cur = joYieldMap.get(jid) || {
            goodQty: 0,
            lossQty: 0,
            legacyScrapQty: 0,
            rejectedQty: 0,
            rowCount: 0
        };
        cur.goodQty = roundQty(cur.goodQty + goodQty);
        cur.lossQty = roundQty(cur.lossQty + lossQty);
        cur.legacyScrapQty = roundQty(cur.legacyScrapQty + legacyScrapQty);
        cur.rejectedQty = roundQty(cur.rejectedQty + rejectedQty);
        cur.rowCount += 1;
        joYieldMap.set(jid, cur);
    }

    // Map QA pass rate per job order
    const joQaMap = new Map<number, { total: number; passed: number }>();
    for (const qr of qaRecords) {
        const jid = relationId(qr.job_order_id, ["job_order_id", "id"]);
        if (jid === null) continue;
        const cur = joQaMap.get(jid) || { total: 0, passed: 0 };
        cur.total += 1;
        if (parseBitBoolean(qr.is_passed)) {
            cur.passed += 1;
        }
        joQaMap.set(jid, cur);
    }

    // Track per-JO scrap vs QA rejection split for KPI and Route Step Matrix reconciliation
    const joLossBreakdownMap = new Map<
        number,
        {
            inProcessScrapQty: number;
            qaRejectedQty: number;
            ledgerLossQty: number;
            extraQaRejectQty: number;
            qaTaskName: string | null;
        }
    >();

    // Transform Job Orders list — single-source Actual Qty & Yield %, base-UOM converted,
    // with Cancelled/Unstarted/BOM-Target-Mismatch exclusion flags
    const allTransformedJobOrders: PPRJobOrderRow[] = rawJobOrders.map((jo) => {
        const id = Number(jo.job_order_id);
        const rawPid = relationId(jo.product_id, ["product_id", "id"]) ?? 0;
        const prodObj = nestedRecord(jo.product_id);
        const prodEntry = registry.byProductId.get(rawPid);
        const mult = prodEntry?.multiplier ?? 1;

        const rawTargetQty = Math.max(0, safeNumber(jo.target_quantity));
        const targetBase = roundQty(rawTargetQty * mult);
        const yInfo = joYieldMap.get(id);
        const qInfo = joQaMap.get(id);

        // Single canonical output source aligned with Job Order module (production-output.ts):
        // committed yield ledger sum when present, else goodOutputAggregateFallback(actual, completed).
        const effectiveGoodBase =
            yInfo && yInfo.rowCount > 0
                ? yInfo.goodQty
                : roundQty(
                      goodOutputAggregateFallback(jo.actual_quantity_produced, jo.completed_quantity) *
                          mult
                  );
        const rawEffectiveGood = mult > 0 ? effectiveGoodBase / mult : effectiveGoodBase;

        // Reconcile loss strictly from authoritative Job Order & Yield Ledger fields:
        // committed yield ledger (qa_rejected_quantity ?? rejected_quantity + legacy scrap_quantity)
        // and manufacturing_job_orders.rejected_quantity.
        const ledgerLegacyScrapBase = yInfo?.legacyScrapQty ?? 0;
        const ledgerLossBase = yInfo?.lossQty ?? 0;
        const joHeaderRejectedBase = roundQty(Math.max(0, safeNumber(jo.rejected_quantity)) * mult);
        const effectiveLossBase = roundQty(Math.max(ledgerLossBase, joHeaderRejectedBase));
        const qaRejectedBase = roundQty(Math.max(0, effectiveLossBase - ledgerLegacyScrapBase));
        const extraQaRejectBase = roundQty(Math.max(0, effectiveLossBase - ledgerLossBase));

        joLossBreakdownMap.set(id, {
            inProcessScrapQty: ledgerLegacyScrapBase,
            qaRejectedQty: qaRejectedBase,
            ledgerLossQty: ledgerLossBase,
            extraQaRejectQty: extraQaRejectBase,
            qaTaskName: null
        });

        const canonicalStatus = normalizeJobOrderStatus(jo.status);
        const displayStatus = displayJobOrderStatus(jo.status);
        const isCancelled = isCancelledJobOrderStatus(canonicalStatus);
        const isUnstarted = effectiveGoodBase <= 0;

        // Resolve BOM standard batch quantity (converted to parent base unit)
        const versionId = relationId(jo.version_id, ["version_id", "id"]);
        const bomStandardQty =
            (versionId !== null ? bomStandardBaseQtyByVersionId.get(versionId) : undefined) ??
            bomStandardBaseQtyByProductId.get(rawPid) ??
            (prodEntry ? bomStandardBaseQtyByProductId.get(prodEntry.parentId) : undefined) ??
            null;

        const rawYieldPct =
            targetBase > 0 && effectiveGoodBase > 0
                ? Number(((effectiveGoodBase / targetBase) * 100).toFixed(1))
                : null;

        let excludedFromAverages = false;
        let exclusionReason: string | null = null;

        if (isCancelled) {
            excludedFromAverages = true;
            exclusionReason = "Cancelled job order";
        } else if (isUnstarted) {
            excludedFromAverages = true;
            exclusionReason = "Unstarted (0 actual output)";
        } else if (
            bomStandardQty !== null &&
            bomStandardQty > 1 &&
            targetBase > 0 &&
            targetBase < bomStandardQty &&
            rawYieldPct !== null &&
            rawYieldPct > 150
        ) {
            excludedFromAverages = true;
            exclusionReason = `Target (${targetBase.toLocaleString()}) below BOM standard (${bomStandardQty.toLocaleString()})`;
        } else if (
            (rawTargetQty > 0 && rawTargetQty <= 1 && rawEffectiveGood > 5) ||
            (rawYieldPct !== null && rawYieldPct > 200)
        ) {
            excludedFromAverages = true;
            exclusionReason = `Unvalidated target qty (${targetBase.toLocaleString()} target vs. ${effectiveGoodBase.toLocaleString()} output)`;
        }

        // Actual Qty and Yield % strictly share the exact same output source (effectiveGoodBase).
        // 0 Actual Qty never produces a non-zero Yield %; cancelled/unstarted/BOM-flagged are excluded.
        const yieldRatePct =
            !excludedFromAverages && targetBase > 0 && effectiveGoodBase > 0
                ? rawYieldPct
                : null;

        const totalProducedWithLoss = effectiveGoodBase + effectiveLossBase;
        const scrapRatePct =
            !isCancelled && !isUnstarted && totalProducedWithLoss > 0
                ? Number(((effectiveLossBase / totalProducedWithLoss) * 100).toFixed(1))
                : null;

        let qaPassRatePct: number | null = null;
        if (qInfo && qInfo.total > 0) {
            qaPassRatePct = Number(((qInfo.passed / qInfo.total) * 100).toFixed(1));
        }

        let cycleTimeHrs: number | null = null;
        if (!isCancelled && jo.production_started_at && jo.production_completed_at) {
            const startMs = parseUtc(jo.production_started_at)?.getTime();
            const endMs = parseUtc(jo.production_completed_at)?.getTime();
            if (startMs !== undefined && endMs !== undefined && endMs > startMs) {
                cycleTimeHrs = Number(((endMs - startMs) / (1000 * 3600)).toFixed(1));
            }
        }

        const station = resolveWorkCenter(jo.primary_work_center_id);
        const parentProductName =
            prodEntry?.parentName ||
            (prodObj
                ? String(prodObj.description || prodObj.product_name || `Product #${rawPid}`)
                : `Product #${rawPid}`);

        return {
            jobOrderId: id,
            jobOrderNo: String(jo.job_order_no || `JO-${id}`),
            productId: rawPid,
            parentProductId: prodEntry?.parentId ?? rawPid,
            productName: parentProductName,
            baseUnitLabel: prodEntry?.baseUnitLabel || undefined,
            sourceUnitLabel: prodEntry?.sourceUnitLabel ?? null,
            conversionFactor: mult,
            status: displayStatus,
            startDate: jo.start_date ? String(jo.start_date) : null,
            endDate: jo.end_date ? String(jo.end_date) : null,
            targetQty: targetBase,
            actualQtyProduced: effectiveGoodBase,
            completedQty: effectiveGoodBase,
            rejectedQty: effectiveLossBase,
            yieldRatePct,
            scrapRatePct,
            qaPassRatePct,
            cycleTimeHrs,
            workCenterId: station.id,
            workCenterName: station.name,
            excludedFromAverages,
            exclusionReason,
            bomStandardQty
        };
    });

    // Exclude Cancelled and unstarted (0 actual output) job orders by default when Status is "all".
    // If the user explicitly filters to a specific status (e.g. Cancelled, For Picking, Picked, Draft),
    // show those rows in the ledger while still keeping them excluded from yield/scrap averages.
    const isExplicitStatusFilter = Boolean(filters.status && filters.status !== "all");
    const jobOrders: PPRJobOrderRow[] = isExplicitStatusFilter
        ? allTransformedJobOrders
        : allTransformedJobOrders.filter(
              (j) => !isCancelledJobOrderStatus(j.status) && (j.actualQtyProduced ?? 0) > 0
          );

    // Separate evaluated active job orders from BOM-flagged or explicitly filtered cancelled/unstarted rows
    const evaluatedJobOrders = jobOrders.filter((j) => !j.excludedFromAverages);
    const activeNonCancelledIds = new Set(
        jobOrders
            .filter((j) => !isCancelledJobOrderStatus(j.status) && (j.actualQtyProduced ?? 0) > 0)
            .map((j) => j.jobOrderId)
    );
    const evaluatedJobOrderIds = new Set(evaluatedJobOrders.map((j) => j.jobOrderId));

    // Compute Overall KPIs (strictly excluding Cancelled, unstarted, and BOM-anomalous batches)
    const evaluatedYieldRates = evaluatedJobOrders
        .map((j) => j.yieldRatePct)
        .filter((y): y is number => y !== null);
    const avgYieldRatePct =
        evaluatedYieldRates.length > 0
            ? Number(
                  (
                      evaluatedYieldRates.reduce((a, b) => a + b, 0) / evaluatedYieldRates.length
                  ).toFixed(1)
              )
            : null;

    // Reconcile Scrap / Reject Rate across all tabs (excludes cancelled & unstarted 0-output JOs)
    let totalGoodForLoss = 0;
    let totalLossQty = 0;
    let totalInProcessScrapQty = 0;
    let totalQaRejectedQty = 0;
    for (const jo of jobOrders) {
        if (!activeNonCancelledIds.has(jo.jobOrderId)) continue;
        const good = jo.actualQtyProduced ?? 0;
        const loss = jo.rejectedQty ?? 0;
        if (good <= 0 && loss <= 0) continue;
        totalGoodForLoss += good;
        totalLossQty += loss;
        const breakdown = joLossBreakdownMap.get(jo.jobOrderId);
        if (breakdown) {
            totalInProcessScrapQty += breakdown.inProcessScrapQty;
            totalQaRejectedQty += breakdown.qaRejectedQty;
        }
    }
    const totalManufacturedWithLoss = totalGoodForLoss + totalLossQty;
    const avgScrapRatePct =
        totalManufacturedWithLoss > 0
            ? Number(((totalLossQty / totalManufacturedWithLoss) * 100).toFixed(1))
            : null;

    const totalEligibleTarget = evaluatedJobOrders.reduce((sum, j) => sum + j.targetQty, 0);
    const totalEligibleActual = evaluatedJobOrders.reduce(
        (sum, j) => sum + (j.actualQtyProduced ?? 0),
        0
    );
    const avgRejectionRatePct =
        totalEligibleTarget > 0
            ? Number(((totalLossQty / totalEligibleTarget) * 100).toFixed(1))
            : avgScrapRatePct;

    let totalQaChecks = 0;
    let passedQaChecks = 0;
    for (const qr of qaRecords) {
        const jid = relationId(qr.job_order_id, ["job_order_id", "id"]);
        if (jid !== null && !activeNonCancelledIds.has(jid)) continue;
        totalQaChecks += 1;
        if (parseBitBoolean(qr.is_passed)) {
            passedQaChecks += 1;
        }
    }
    const qaPassRatePct =
        totalQaChecks > 0 ? Number(((passedQaChecks / totalQaChecks) * 100).toFixed(1)) : null;

    const cycleTimes = evaluatedJobOrders
        .map((j) => j.cycleTimeHrs)
        .filter((c): c is number => c !== null);
    const avgCycleTimeHrs =
        cycleTimes.length > 0
            ? Number((cycleTimes.reduce((a, b) => a + b, 0) / cycleTimes.length).toFixed(1))
            : null;

    // Downtime events
    const downtimeEvents: PPRDowntimeEvent[] = [];
    let totalDowntimeHrs = 0;

    for (const dt of rawDowntime) {
        const start = dt.started_at ? parseUtc(dt.started_at) : null;
        const end = dt.ended_at ? parseUtc(dt.ended_at) : new Date();
        if (!start || !end) continue;

        let durationHrs = 0;
        if (end.getTime() > start.getTime()) {
            durationHrs = Number(((end.getTime() - start.getTime()) / (1000 * 3600)).toFixed(1));
        }

        totalDowntimeHrs += durationHrs;

        const assetObj = nestedRecord(dt.asset_id);
        const itemId = assetObj ? nestedRecord(assetObj.item_id) : null;
        const assetName = assetObj
            ? String(itemId?.item_name || assetObj.serial || `Asset #${assetObj.id}`)
            : "-";

        downtimeEvents.push({
            id: Number(dt.id),
            assetName,
            durationHrs,
            breakdownCategory: dt.breakdown_category ? String(dt.breakdown_category) : null,
            rootCause: dt.root_cause ? String(dt.root_cause) : null,
            startedAt: String(dt.started_at),
            endedAt: dt.ended_at ? String(dt.ended_at) : null,
            technicianName: dt.technician_name ? String(dt.technician_name) : null,
            correctiveAction: dt.corrective_action ? String(dt.corrective_action) : null
        });
    }

    const completedJobOrdersCount = jobOrders.filter((j) =>
        isCompletedJobOrderStatus(j.status)
    ).length;
    const completionRatePct =
        jobOrders.length > 0
            ? Number(((completedJobOrdersCount / jobOrders.length) * 100).toFixed(1))
            : null;

    // OEE Calculation (Availability x Performance x Quality)
    // Derived strictly from measured operating cycle hours + recorded downtime hours (no hardcoded shift hours).
    const totalMeasuredOperatingHrs = cycleTimes.reduce((sum, hrs) => sum + hrs, 0);
    const totalScheduledMeasuredHrs = totalMeasuredOperatingHrs + totalDowntimeHrs;
    const availabilityPct =
        downtimeEvents.length > 0 && totalScheduledMeasuredHrs > 0
            ? Number(
                  Math.min(
                      100,
                      Math.max(0, (totalMeasuredOperatingHrs / totalScheduledMeasuredHrs) * 100)
                  ).toFixed(1)
              )
            : null;

    const performancePct =
        totalEligibleTarget > 0
            ? Number(
                  Math.min(100, Math.max(0, (totalEligibleActual / totalEligibleTarget) * 100)).toFixed(1)
              )
            : avgYieldRatePct !== null
            ? Math.min(100, avgYieldRatePct)
            : null;

    const qualityPct =
        qaPassRatePct !== null
            ? qaPassRatePct
            : avgScrapRatePct !== null
            ? Number(Math.max(0, 100 - avgScrapRatePct).toFixed(1))
            : null;

    const oeePct =
        availabilityPct === null || performancePct === null || qualityPct === null
            ? null
            : Number(
                  (
                      ((availabilityPct / 100) * (performancePct / 100) * (qualityPct / 100)) *
                      100
                  ).toFixed(1)
              );

    const kpis: PPRKpiMetrics = {
        oeePct,
        availabilityPct,
        performancePct,
        qualityPct,
        avgYieldRatePct,
        avgScrapRatePct,
        avgRejectionRatePct,
        qaPassRatePct,
        avgCycleTimeHrs,
        totalDowntimeHrs: totalDowntimeHrs > 0 ? Number(totalDowntimeHrs.toFixed(1)) : null,
        totalJobOrders: jobOrders.length,
        completedJobOrders: completedJobOrdersCount,
        evaluatedJobOrders: evaluatedJobOrders.length,
        excludedJobOrders: jobOrders.length - evaluatedJobOrders.length,
        inProcessScrapQty: roundQty(totalInProcessScrapQty),
        qaRejectedQty: roundQty(totalQaRejectedQty),
        totalRejectedQty: roundQty(totalLossQty),
        completionRatePct
    };

    // Trend Series (grouped by day — strictly excluding cancelled/unstarted/BOM-anomalous batches from rates)
    const trendMap = new Map<
        string,
        {
            date: string;
            yieldSum: number;
            yieldCount: number;
            goodQty: number;
            lossQty: number;
            joCount: number;
            targetQty: number;
            actualQty: number;
        }
    >();

    for (const jo of jobOrders) {
        if (!activeNonCancelledIds.has(jo.jobOrderId)) continue;
        const good = jo.actualQtyProduced ?? 0;
        const loss = jo.rejectedQty ?? 0;
        if (good <= 0 && loss <= 0) continue;

        const d = manilaDateOrNull(jo.startDate) || joCreatedDateById.get(jo.jobOrderId) || null;
        if (!d) continue;
        const cur = trendMap.get(d) || {
            date: d,
            yieldSum: 0,
            yieldCount: 0,
            goodQty: 0,
            lossQty: 0,
            joCount: 0,
            targetQty: 0,
            actualQty: 0
        };

        cur.joCount += 1;
        cur.goodQty += good;
        cur.lossQty += loss;
        cur.actualQty += good;
        if (evaluatedJobOrderIds.has(jo.jobOrderId)) {
            cur.targetQty += jo.targetQty;
            if (jo.yieldRatePct !== null) {
                cur.yieldSum += jo.yieldRatePct;
                cur.yieldCount += 1;
            }
        }
        trendMap.set(d, cur);
    }

    const sortedDates = Array.from(trendMap.keys()).sort();
    const trendSeries: PPRTrendPoint[] = sortedDates.map((dateStr) => {
        const item = trendMap.get(dateStr)!;
        const [, mStr, dStr] = dateStr.split("-");
        const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const mIdx = Number(mStr) - 1;
        const periodLabel = mIdx >= 0 && mIdx < 12 && dStr ? `${monthNames[mIdx]} ${Number(dStr)}` : dateStr;

        const yieldRatePct =
            item.yieldCount > 0 ? Number((item.yieldSum / item.yieldCount).toFixed(1)) : null;
        const totalOut = item.goodQty + item.lossQty;
        const scrapRatePct =
            totalOut > 0 ? Number(((item.lossQty / totalOut) * 100).toFixed(1)) : null;

        return {
            periodLabel,
            date: dateStr,
            yieldRatePct,
            scrapRatePct,
            rejectedQty: item.lossQty > 0 ? Number(item.lossQty.toFixed(1)) : 0,
            jobOrderCount: item.joCount,
            targetQty: roundQty(item.targetQty),
            actualQty: roundQty(item.actualQty)
        };
    });

    // Top Loss Drivers (aggregated by Parent Product & Work Center in parent base units)
    const productLossMap = new Map<string, { label: string; lossQty: number }>();
    for (const jo of jobOrders) {
        if (!activeNonCancelledIds.has(jo.jobOrderId)) continue;
        const loss = jo.rejectedQty ?? 0;
        if (loss > 0) {
            const label = jo.productName;
            const cur = productLossMap.get(label) || { label, lossQty: 0 };
            cur.lossQty += loss;
            productLossMap.set(label, cur);
        }
    }

    const wcLossMap = new Map<string, { label: string; lossQty: number }>();
    for (const yr of normalizedYieldEntries) {
        if (!activeNonCancelledIds.has(yr.jobOrderId)) continue;
        if (yr.lossQty > 0) {
            const wcName = resolveWorkCenter(yr.workCenterId).name || "Unassigned Work Center";
            const cur = wcLossMap.get(wcName) || { label: wcName, lossQty: 0 };
            cur.lossQty += yr.lossQty;
            wcLossMap.set(wcName, cur);
        }
    }
    for (const jo of jobOrders) {
        if (!activeNonCancelledIds.has(jo.jobOrderId)) continue;
        const breakdown = joLossBreakdownMap.get(jo.jobOrderId);
        if (!breakdown || breakdown.extraQaRejectQty <= 0) continue;
        const wcName = jo.workCenterName || "Unassigned Work Center";
        const cur = wcLossMap.get(wcName) || { label: wcName, lossQty: 0 };
        cur.lossQty += breakdown.extraQaRejectQty;
        wcLossMap.set(wcName, cur);
    }

    const totalLossQtyCombined =
        Array.from(productLossMap.values()).reduce((s, p) => s + p.lossQty, 0) || 1;

    const topLossDrivers: PPRLossDriver[] = [
        ...Array.from(productLossMap.values()).map((p, idx) => ({
            id: `prod-${idx}`,
            label: p.label,
            lossQty: Number(p.lossQty.toFixed(1)),
            lossType: "product" as const,
            percentageOfTotal: Number(((p.lossQty / totalLossQtyCombined) * 100).toFixed(1))
        })),
        ...Array.from(wcLossMap.values()).map((w, idx) => ({
            id: `wc-${idx}`,
            label: w.label,
            lossQty: Number(w.lossQty.toFixed(1)),
            lossType: "work_center" as const,
            percentageOfTotal: Number(((w.lossQty / totalLossQtyCombined) * 100).toFixed(1))
        }))
    ]
        .sort((a, b) => b.lossQty - a.lossQty)
        .slice(0, 10);

    // Work Center Throughput (reconciled with JO module good + rejected/NAD output in base units)
    const wcMap = new Map<
        number,
        {
            id: number;
            name: string;
            actualQty: number;
            lossQty: number;
            joCount: number;
            operatingHrs: number;
            capPerHour: number | null;
        }
    >();
    for (const wc of allWorkCenters) {
        const id = Number(wc.work_center_id);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        wcMap.set(id, {
            id,
            name: String(wc.work_center_name || `Work Center #${id}`),
            actualQty: 0,
            lossQty: 0,
            joCount: 0,
            operatingHrs: 0,
            capPerHour: safeNumberOrNull(wc.capacity_per_hour)
        });
    }

    for (const jo of jobOrders) {
        if (!activeNonCancelledIds.has(jo.jobOrderId)) continue;
        if (jo.workCenterId === null) continue;
        const good = jo.actualQtyProduced ?? 0;
        const loss = jo.rejectedQty ?? 0;
        if (good <= 0 && loss <= 0) continue;

        let station = wcMap.get(jo.workCenterId);
        if (!station) {
            station = {
                id: jo.workCenterId,
                name: jo.workCenterName || `Work Center #${jo.workCenterId}`,
                actualQty: 0,
                lossQty: 0,
                joCount: 0,
                operatingHrs: 0,
                capPerHour: null
            };
            wcMap.set(jo.workCenterId, station);
        }
        station.actualQty += good;
        station.lossQty += loss;
        station.joCount += 1;
        if (jo.cycleTimeHrs !== null && jo.cycleTimeHrs > 0) {
            station.operatingHrs += jo.cycleTimeHrs;
        }
    }

    const workCenterThroughput: PPRWorkCenterRow[] = Array.from(wcMap.values())
        .filter((w) => w.actualQty > 0 || w.lossQty > 0 || w.joCount > 0)
        .map((w) => {
            const estimatedCap =
                w.capPerHour !== null && w.operatingHrs > 0
                    ? roundQty(w.capPerHour * w.operatingHrs)
                    : null;
            const util =
                estimatedCap && estimatedCap > 0
                    ? Math.min(100, Number(((w.actualQty / estimatedCap) * 100).toFixed(1)))
                    : null;
            const totalOut = w.actualQty + w.lossQty;
            const scrapRate =
                totalOut > 0 ? Number(((w.lossQty / totalOut) * 100).toFixed(1)) : 0;

            return {
                workCenterId: w.id,
                workCenterName: w.name,
                actualQty: Number(w.actualQty.toFixed(1)),
                capacityQty: estimatedCap,
                utilizationPct: util,
                avgScrapRatePct: scrapRate,
                jobOrderCount: w.joCount
            };
        });

    // Route Step Scrap & Reject Matrix — uses committed yield rows' good + rejected/NAD output
    const operationNameById = new Map<number, string>();
    for (const op of operationRows) {
        const id = Number(op.id);
        if (Number.isSafeInteger(id) && id > 0) {
            operationNameById.set(id, String(op.operation_name || `Operation #${id}`));
        }
    }

    const routeStepById = new Map<
        number,
        { sequenceOrder: number | null; operationId: number | null }
    >();
    for (const r of routeRows) {
        const id = relationId(r.jo_route_id, ["jo_route_id", "id"]);
        if (id === null) continue;
        const seq = Number(r.sequence_order);
        routeStepById.set(id, {
            sequenceOrder: Number.isSafeInteger(seq) && seq > 0 ? seq : null,
            operationId: relationId(r.operation_id, ["operation_id", "id"])
        });
    }

    const routeMap = new Map<
        string,
        {
            operationId: number | null;
            sequenceOrder: number | null;
            operationName: string;
            scrapQty: number;
            rejectedQty: number;
            totalLossQty: number;
            yieldQty: number;
            ledgerRowCount: number;
        }
    >();

    const lastRouteKeyByJo = new Map<number, string>();
    for (const yr of normalizedYieldEntries) {
        if (!activeNonCancelledIds.has(yr.jobOrderId)) continue;
        const stepId = relationId(yr.joRouteId, ["jo_route_id", "id"]);
        const step = stepId === null ? undefined : routeStepById.get(stepId);
        const operationName = step?.operationId
            ? operationNameById.get(step.operationId) ?? `Operation #${step.operationId}`
            : "No route step recorded";
        const sequenceOrder = step?.sequenceOrder ?? null;
        const key = sequenceOrder === null ? operationName : `${sequenceOrder}|${operationName}`;

        const cur = routeMap.get(key) || {
            operationId: step?.operationId ?? null,
            sequenceOrder,
            operationName,
            scrapQty: 0,
            rejectedQty: 0,
            totalLossQty: 0,
            yieldQty: 0,
            ledgerRowCount: 0
        };
        cur.scrapQty += yr.legacyScrapQty;
        cur.rejectedQty += yr.rejectedQty;
        cur.totalLossQty += yr.lossQty;
        cur.yieldQty += yr.goodQty;
        cur.ledgerRowCount += 1;
        routeMap.set(key, cur);
        lastRouteKeyByJo.set(yr.jobOrderId, key);
    }

    // Reconcile ALL active job orders into the Route Step Matrix so total good output,
    // scrap, and QA rejects across the matrix match the top Avg Scrap & Reject KPI 100%:
    // - JOs with shift ledger rows receive any extra JO-header QA rejects on their last route step
    // - Active JOs with no shift ledger rows fall into "No route step recorded" with both good & rejected qty
    for (const jo of jobOrders) {
        if (!activeNonCancelledIds.has(jo.jobOrderId)) continue;
        const breakdown = joLossBreakdownMap.get(jo.jobOrderId);
        const existingKey = lastRouteKeyByJo.get(jo.jobOrderId);

        if (existingKey && routeMap.has(existingKey)) {
            if (breakdown && breakdown.extraQaRejectQty > 0) {
                const cur = routeMap.get(existingKey)!;
                cur.rejectedQty += breakdown.extraQaRejectQty;
                cur.totalLossQty += breakdown.extraQaRejectQty;
            }
        } else {
            const good = jo.actualQtyProduced ?? 0;
            const loss = jo.rejectedQty ?? 0;
            if (good <= 0 && loss <= 0) continue;

            const unmappedName = "No route step recorded";
            const cur = routeMap.get(unmappedName) || {
                operationId: null,
                sequenceOrder: null,
                operationName: unmappedName,
                scrapQty: 0,
                rejectedQty: 0,
                totalLossQty: 0,
                yieldQty: 0,
                ledgerRowCount: 0
            };
            cur.scrapQty += breakdown?.inProcessScrapQty ?? 0;
            cur.rejectedQty += breakdown?.qaRejectedQty ?? loss;
            cur.totalLossQty += loss;
            cur.yieldQty += good;
            cur.ledgerRowCount += 1;
            routeMap.set(unmappedName, cur);
        }
    }

    const routeHeatmap: PPRRouteHeatmapCell[] = Array.from(routeMap.values())
        .sort((a, b) => {
            if (a.sequenceOrder === null) return 1;
            if (b.sequenceOrder === null) return -1;
            return a.sequenceOrder - b.sequenceOrder;
        })
        .map((v) => {
            const total = v.yieldQty + v.totalLossQty;
            return {
                operationId: v.operationId,
                sequenceOrder: v.sequenceOrder,
                operationName: v.operationName,
                scrapRatePct:
                    total > 0 ? Number(((v.totalLossQty / total) * 100).toFixed(1)) : null,
                yieldQty: Number(v.yieldQty.toFixed(1)),
                scrapQty: Number(v.scrapQty.toFixed(1)),
                rejectedQty: Number(v.rejectedQty.toFixed(1)),
                totalLossQty: Number(v.totalLossQty.toFixed(1)),
                ledgerRowCount: v.ledgerRowCount
            };
        });

    // QA Parameter Summary
    const paramStatsMap = new Map<
        number,
        {
            id: number;
            name: string;
            isCrit: boolean;
            total: number;
            passed: number;
            failed: number;
        }
    >();
    for (const p of allQaParams) {
        const pid = Number(p.parameter_id);
        paramStatsMap.set(pid, {
            id: pid,
            name: String(p.test_name || `Param #${pid}`),
            isCrit: parseBitBoolean(p.is_critical),
            total: 0,
            passed: 0,
            failed: 0
        });
    }

    for (const qr of qaRecords) {
        const jid = relationId(qr.job_order_id, ["job_order_id", "id"]);
        if (jid !== null && !activeNonCancelledIds.has(jid)) continue;
        const pObj = nestedRecord(qr.parameter_id);
        const pid = pObj ? Number(pObj.parameter_id) : Number(qr.parameter_id);
        if (!pid) continue;

        const cur = paramStatsMap.get(pid) || {
            id: pid,
            name: String(pObj?.test_name || `Param #${pid}`),
            isCrit: parseBitBoolean(pObj?.is_critical),
            total: 0,
            passed: 0,
            failed: 0
        };

        cur.total += 1;
        if (parseBitBoolean(qr.is_passed)) {
            cur.passed += 1;
        } else {
            cur.failed += 1;
        }
        paramStatsMap.set(pid, cur);
    }

    const qaParameterSummary: PPRQaParameterRow[] = Array.from(paramStatsMap.values())
        .filter((p) => p.total > 0)
        .map((p) => ({
            parameterId: p.id,
            parameterName: p.name,
            passRatePct: p.total > 0 ? Number(((p.passed / p.total) * 100).toFixed(1)) : null,
            totalChecks: p.total,
            passedChecks: p.passed,
            failedChecks: p.failed,
            isCritical: p.isCrit
        }))
        .sort((a, b) => (a.passRatePct ?? 0) - (b.passRatePct ?? 0));

    // Defect Pareto from QA dispositions (converted into parent base units)
    const defectMap = new Map<string, number>();
    for (const d of dispositionRows) {
        const jid = relationId(d.job_order_id, ["job_order_id", "id"]);
        if (jid !== null && !activeNonCancelledIds.has(jid)) continue;

        let failedParams: unknown = d.failed_parameters;
        if (typeof failedParams === "string") {
            try {
                failedParams = JSON.parse(failedParams);
            } catch {
                failedParams = [];
            }
        }
        if (!Array.isArray(failedParams) || failedParams.length === 0) continue;

        const mult = jid !== null ? joConversionMap.get(jid)?.multiplier ?? 1 : 1;
        const failedQty =
            Math.max(0, safeNumber(d.expected_quantity) - safeNumber(d.actual_quantity)) * mult;
        const share = failedQty > 0 ? failedQty / failedParams.length : 1;

        for (const p of failedParams as DirectusRecord[]) {
            const label = String(p?.test_name || "").trim();
            if (!label) continue;
            defectMap.set(label, (defectMap.get(label) || 0) + share);
        }
    }

    const totalDefectSum = Array.from(defectMap.values()).reduce((a, b) => a + b, 0);
    const sortedDefects = Array.from(defectMap.entries()).sort((a, b) => b[1] - a[1]);

    let runningDefectSum = 0;
    const defectPareto: PPRDefectParetoRow[] = sortedDefects.map(([label, qty]) => {
        runningDefectSum += qty;
        const cumulativePct =
            totalDefectSum > 0 ? Number(((runningDefectSum / totalDefectSum) * 100).toFixed(1)) : 100;
        return {
            defectLabel: label,
            quantity: Number(qty.toFixed(1)),
            cumulativePct
        };
    });

    // Metadata labels
    const selectedParentEntry =
        filters.productId && filters.productId !== "all"
            ? registry.byProductId.get(Number(filters.productId))
            : undefined;
    const productLabel =
        filters.productId && filters.productId !== "all"
            ? selectedParentEntry
                ? selectedParentEntry.parentName
                : jobOrders.find((j) => String(j.parentProductId ?? j.productId) === filters.productId)
                      ?.productName || "Specific Product"
            : "All Products";

    const workCenterLabel =
        filters.workCenterId && filters.workCenterId !== "all"
            ? String(
                  allWorkCenters.find((w) => String(w.work_center_id) === filters.workCenterId)
                      ?.work_center_name || "Specific Station"
              )
            : "All Work Centers";

    const statusLabel =
        filters.status && filters.status !== "all"
            ? displayJobOrderStatus(filters.status)
            : "All Statuses";

    return {
        meta: {
            dateLabel: `${filters.dateFrom || "Start"} to ${filters.dateTo || "End"}`,
            productLabel,
            workCenterLabel,
            statusLabel,
            unitMode,
            freshnessCutoff: manilaTimestamp(new Date()),
            totalRecordsEvaluated: evaluatedJobOrders.length,
            aiTier,
            notices: []
        },
        kpis,
        trendSeries,
        topLossDrivers,
        workCenterThroughput,
        routeHeatmap,
        downtimeEvents,
        qaParameterSummary,
        defectPareto,
        jobOrders
    };
}

export const buildQualityIntelligenceReport = buildProductionPerformanceReport;

export async function fetchJobOrderDetail(
    jobOrderId: number,
    signal?: AbortSignal,
    unitMode: PPRUnitMode = "highest"
): Promise<PPRJobOrderDetail> {
    const directusBase = DIRECTUS_URL?.replace(/\/+$/, "");
    if (!directusBase) {
        throw new Error("Directus API URL is not configured.");
    }

    const [joRaw, rawYieldRows, matRows, qaRows, timelineRows, allProductRows, unitRows] =
        await Promise.all([
            fetchDirectus(
                `${directusBase}/items/manufacturing_job_orders/${jobOrderId}?fields=job_order_id,job_order_no,product_id,product_id.product_id,product_id.product_name,product_id.description,status,target_quantity,actual_quantity_produced,completed_quantity`,
                `manufacturing_job_orders/${jobOrderId}`,
                signal
            ),

            fetchDirectusRows(
                `${directusBase}/items/manufacturing_job_order_yield_ledger?filter[job_order_id][_eq]=${jobOrderId}&fields=ledger_id,shift_name,yield_quantity,scrap_quantity,rejected_quantity,qa_accepted_quantity,qa_rejected_quantity,qa_status,commit_status,logged_at,lot_number,work_center_id.work_center_name&sort=-logged_at`,
                "manufacturing_job_order_yield_ledger",
                signal
            ),

            fetchDirectusRows(
                `${directusBase}/items/manufacturing_job_order_materials?filter[job_order_id][_eq]=${jobOrderId}&fields=jo_material_id,product_id.product_name,product_id.description,uom_id.unit_name,allocated_quantity,actual_consumed_quantity,scrap_quantity`,
                "manufacturing_job_order_materials",
                signal
            ),

            fetchDirectusRows(
                `${directusBase}/items/manufacturing_job_order_qa_records?filter[job_order_id][_eq]=${jobOrderId}&fields=qa_record_id,parameter_id.test_name,parameter_id.test_type,parameter_id.is_critical,value_text,value_numeric,value_boolean,is_passed,inspected_at,remarks`,
                "manufacturing_job_order_qa_records",
                signal
            ),

            fetchDirectusRows(
                `${directusBase}/items/manufacturing_job_order_status_history?filter[job_order_id][_eq]=${jobOrderId}&fields=history_id,old_status,new_status,changed_at,changed_by.user_fname,changed_by.user_lname,remarks&sort=changed_at`,
                "manufacturing_job_order_status_history",
                signal
            ),

            fetchDirectusRows(
                `${directusBase}/items/products?fields=product_id,parent_id,product_name,description,product_code,product_type,unit_of_measurement,unit_of_measurement_count,isActive&limit=-1`,
                "products",
                signal
            ),

            fetchDirectusRows(
                `${directusBase}/items/units?fields=unit_id,unit_shortcut,unit_name&limit=-1`,
                "units",
                signal
            )
        ]);

    const jo = joRaw ?? {};
    const registry = buildProductFamilyRegistry(allProductRows, unitRows, unitMode);
    const rawPid = relationId(jo.product_id, ["product_id", "id"]);
    const prodEntry = rawPid !== null ? registry.byProductId.get(rawPid) : undefined;
    const mult = prodEntry?.multiplier ?? 1;

    const committedRows = rawYieldRows.filter(isCommittedYieldLedgerRow);
    const yieldLedger = committedRows.map((yr) => {
        const isQaPassed = String(yr.qa_status ?? "").trim().toUpperCase() === "PASSED";
        const qaAccepted = safeNumberOrNull(yr.qa_accepted_quantity);
        const qaRejected = safeNumberOrNull(yr.qa_rejected_quantity);
        const rawGood =
            isQaPassed && qaAccepted !== null
                ? Math.max(0, qaAccepted)
                : Math.max(0, safeNumber(yr.yield_quantity));
        const rawLegacyScrap = Math.max(0, safeNumber(yr.scrap_quantity));
        const rawRejected = Math.max(0, safeNumber(yr.rejected_quantity));
        const rawLoss =
            isQaPassed && qaRejected !== null
                ? Math.max(0, qaRejected)
                : rawRejected + rawLegacyScrap;

        return {
            ledgerId: Number(yr.ledger_id),
            shiftName: String(yr.shift_name || "-"),
            yieldQty: roundQty(rawGood * mult),
            scrapQty: roundQty(rawLegacyScrap * mult),
            rejectedQty: roundQty(Math.max(0, rawLoss - rawLegacyScrap) * mult),
            qaStatus: String(yr.qa_status || "-"),
            loggedAt: manilaTimestampOrDash(yr.logged_at),
            workCenterName: nestedRecord(yr.work_center_id)?.work_center_name
                ? String(nestedRecord(yr.work_center_id)?.work_center_name)
                : null,
            lotNumber: yr.lot_number ? String(yr.lot_number) : null
        };
    });

    const effectiveGoodBase =
        yieldLedger.length > 0
            ? roundQty(yieldLedger.reduce((sum, r) => sum + r.yieldQty, 0))
            : roundQty(
                  goodOutputAggregateFallback(jo.actual_quantity_produced, jo.completed_quantity) *
                      mult
              );

    return {
        jobOrderId,
        jobOrderNo: String(jo.job_order_no || `JO-${jobOrderId}`),
        productName:
            prodEntry?.parentName ||
            String(
                nestedRecord(jo.product_id)?.description ||
                    nestedRecord(jo.product_id)?.product_name ||
                    "-"
            ),
        baseUnitLabel: prodEntry?.baseUnitLabel || undefined,
        sourceUnitLabel: prodEntry?.sourceUnitLabel ?? null,
        conversionFactor: mult,
        status: displayJobOrderStatus(jo.status),
        targetQty: roundQty(safeNumber(jo.target_quantity) * mult),
        actualQtyProduced: effectiveGoodBase,
        completedQty: effectiveGoodBase,
        yieldLedger,
        bomVariance: matRows.map((mr) => {
            const theo = safeNumberOrNull(mr.allocated_quantity);
            const act = safeNumber(mr.actual_consumed_quantity);
            const varQty = theo !== null ? Number((act - theo).toFixed(4)) : null;
            const varPct =
                theo !== null && theo > 0 ? Number(((varQty! / theo) * 100).toFixed(1)) : null;

            return {
                materialName: String(
                    nestedRecord(mr.product_id)?.description ||
                        nestedRecord(mr.product_id)?.product_name ||
                        "-"
                ),
                theoreticalQty: theo,
                actualConsumedQty: act,
                varianceQty: varQty,
                variancePct: varPct,
                uomLabel: String(nestedRecord(mr.uom_id)?.unit_name || "-")
            };
        }),
        qaRecords: qaRows.map((qr) => {
            const p = nestedRecord(qr.parameter_id) || {};
            let valueLabel = "-";
            if (qr.value_numeric !== null && qr.value_numeric !== undefined) {
                valueLabel = String(qr.value_numeric);
            } else if (qr.value_text) {
                valueLabel = String(qr.value_text);
            } else if (qr.value_boolean !== null && qr.value_boolean !== undefined) {
                valueLabel = parseBitBoolean(qr.value_boolean) ? "Passed" : "Failed";
            }

            return {
                qaRecordId: Number(qr.qa_record_id),
                parameterName: String(p.test_name || "Parameter"),
                testType: String(p.test_type || "Numeric"),
                valueLabel,
                isPassed: parseBitBoolean(qr.is_passed),
                inspectedAt: manilaTimestampOrDash(qr.inspected_at),
                isCritical: parseBitBoolean(p.is_critical),
                remarks: qr.remarks ? String(qr.remarks) : null
            };
        }),
        statusTimeline: timelineRows.map((tr) => {
            const u = nestedRecord(tr.changed_by) || {};
            const name = [u.user_fname, u.user_lname].filter(Boolean).map(String).join(" ");
            return {
                historyId: Number(tr.history_id),
                oldStatus: tr.old_status ? String(tr.old_status) : null,
                newStatus: String(tr.new_status),
                changedAt: manilaTimestampOrDash(tr.changed_at),
                changedByLabel: name || null,
                remarks: tr.remarks ? String(tr.remarks) : null
            };
        })
    };
}
