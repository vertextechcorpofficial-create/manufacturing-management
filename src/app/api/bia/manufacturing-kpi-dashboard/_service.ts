import { nowUtcSql, parseUtc } from "@/lib/datetime";
import {
    JOB_ORDER_STATUS,
    normalizeJobOrderStatus,
    type CanonicalJobOrderStatus,
} from "@/modules/manufacturing-management/job-order-status";
import {
    fetchConfiguredTimeZone,
    fetchDirectusByIds,
    fetchDirectusCollection,
    loadKpiConfigBundle,
    numberOrNull,
    parseBitBoolean,
    relationId,
    safeNumber,
    textOrNull,
    type DirectusRecord,
    type LoadedKpiConfigBundle,
} from "@/modules/shared/kpi/engine/directus-client";
import {
    buildDateRangeBounds,
    buildTrendBuckets,
    evaluateDueDateCohortItem,
    isValidYmd,
    sumClippedHours,
    zonedWallClockToUtcSql,
    type DateRangeBounds,
    type TimeIntervalMs,
} from "@/modules/shared/kpi/engine/datetime-window";
import { getRegistryByDashboard, getRegistryEntry } from "@/modules/shared/kpi/engine/kpi-registry";
import { getCachedSummary, setCachedSummary } from "@/modules/shared/kpi/engine/server-cache";
import {
    attachSteppedTargetsToTrend,
    buildKpiCardResult,
    resolveApprovedTargetAsOf,
    summarizeKpiHealth,
} from "@/modules/shared/kpi/engine/target-evaluator";
import type {
    CompareMode,
    KpiCardResult,
    KpiDrilldownPayload,
    KpiFilterDimension,
    KpiSectionError,
    KpiSubMetric,
    KpiTrendPoint,
    PeriodPreset,
} from "@/modules/shared/kpi/types";
import type {
    ManufacturingDepartmentScore,
    ManufacturingExceptionRow,
    ManufacturingFilterCatalog,
    ManufacturingKpiFilters,
    ManufacturingKpiPayload,
    ManufacturingOutputComparisonPoint,
    ManufacturingParetoItem,
    ManufacturingScorecardRow,
    ManufacturingTabKey,
    PppaCohortScope,
} from "@/modules/business-intelligence-and-analytics/manufacturing-kpi-dashboard/types";

const COMPLETED_STATUSES = new Set<CanonicalJobOrderStatus>([
    JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
    JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
    JOB_ORDER_STATUS.CLOSED,
]);

const EXCLUDED_PRE_PROD_STATUSES = new Set<CanonicalJobOrderStatus>([
    JOB_ORDER_STATUS.DRAFT,
    JOB_ORDER_STATUS.FOR_PICKING,
    JOB_ORDER_STATUS.PICKED,
    JOB_ORDER_STATUS.CANCELLED,
]);

const PLANNED_MAINTENANCE_CATEGORIES = new Set([
    "planned maintenance",
    "preventive maintenance",
    "pm",
    "scheduled maintenance",
]);

const YIELD_GRACE_WINDOW_MS = 15 * 60 * 1000;
const EPSILON = 1e-6;

function roundNum(value: number, places: number = 4): number {
    if (!Number.isFinite(value)) return 0;
    const factor = 10 ** places;
    return Math.round(value * factor) / factor;
}

function isCommittedYieldRow(row: DirectusRecord): boolean {
    const status = String(row.commit_status ?? "").trim().toUpperCase();
    return !status || status === "COMMITTED";
}

function isUnplannedBreakdown(row: DirectusRecord): boolean {
    const cat = String(row.breakdown_category ?? "").trim().toLowerCase();
    if (!cat) return true;
    return !PLANNED_MAINTENANCE_CATEGORIES.has(cat);
}

function activeNonDateFiltersFrom(filters: ManufacturingKpiFilters): KpiFilterDimension[] {
    const dims: KpiFilterDimension[] = [];
    if (filters.branchId && filters.branchId !== "all") dims.push("branch");
    if (filters.productionLineId && filters.productionLineId !== "all") dims.push("productionLine");
    if (filters.workCenterId && filters.workCenterId !== "all") dims.push("workCenter");
    if (filters.productId && filters.productId !== "all") dims.push("product");
    if (filters.shift && filters.shift !== "all") dims.push("shift");
    return dims;
}

function parseFilters(
    searchParams: URLSearchParams,
    timeZone: string | null
): { filters: ManufacturingKpiFilters; bounds: DateRangeBounds; section: ManufacturingTabKey; bypassCache: boolean } {
    const rawPreset = (searchParams.get("periodPreset") || "monthly") as PeriodPreset;
    const periodPreset: PeriodPreset = (
        ["daily", "weekly", "monthly", "quarterly", "ytd", "custom"] as const
    ).includes(rawPreset)
        ? rawPreset
        : "monthly";

    const bounds = buildDateRangeBounds(
        searchParams.get("dateFrom"),
        searchParams.get("dateTo"),
        periodPreset,
        timeZone
    );

    const rawCompare = (searchParams.get("compareMode") || "previous_period") as CompareMode;
    const compareMode: CompareMode = (["previous_period", "baseline", "none"] as const).includes(
        rawCompare
    )
        ? rawCompare
        : "previous_period";

    const rawScope = (searchParams.get("pppaScope") || "completed") as PppaCohortScope;
    const pppaScope: PppaCohortScope = rawScope === "all_active" ? "all_active" : "completed";

    const rawSection = (searchParams.get("section") || "summary") as ManufacturingTabKey;
    const section: ManufacturingTabKey = (
        ["summary", "production", "engineering", "admin", "warehouse", "trends", "exceptions"] as const
    ).includes(rawSection)
        ? rawSection
        : "summary";

    return {
        filters: {
            periodPreset,
            dateFrom: bounds.dateFrom,
            dateTo: bounds.dateTo,
            compareMode,
            branchId: searchParams.get("branchId") || "all",
            productionLineId: searchParams.get("productionLineId") || "all",
            workCenterId: searchParams.get("workCenterId") || "all",
            productId: searchParams.get("productId") || "all",
            shift: searchParams.get("shift") || "all",
            pppaScope,
        },
        bounds,
        section,
        bypassCache: searchParams.get("refresh") === "1",
    };
}

interface InternalMfgComputeResult {
    payload: ManufacturingKpiPayload;
    detailData: {
        jobOrderRows: Array<Record<string, string | number | boolean | null>>;
        downtimeRows: Array<Record<string, string | number | boolean | null>>;
        yieldCommitRows: Array<Record<string, string | number | boolean | null>>;
        lotTransferRows: Array<Record<string, string | number | boolean | null>>;
        timelinessRows: Array<Record<string, string | number | boolean | null>>;
        piLineRows: Array<Record<string, string | number | boolean | null>>;
        materialVarRows: Array<Record<string, string | number | boolean | null>>;
        pickingRows: Array<Record<string, string | number | boolean | null>>;
        stockingRows: Array<Record<string, string | number | boolean | null>>;
        receivingRows: Array<Record<string, string | number | boolean | null>>;
        loadingReadinessRows: Array<Record<string, string | number | boolean | null>>;
        trendsByKey: Map<string, KpiTrendPoint[]>;
        exclusionsByKey: Map<string, Array<{ reason: string; count: number }>>;
    };
}

interface ProductUnitInfo {
    name: string;
    code: string;
    multiplier: number;
    parentId: number;
}

function buildProductMultiplierMap(productRows: DirectusRecord[]): Map<number, ProductUnitInfo> {
    const highestByFamily = new Map<number, number>();
    const parentMeta = new Map<number, { name: string; code: string }>();

    for (const p of productRows) {
        const pid = relationId(p.product_id, ["product_id", "id"]);
        if (!pid) continue;
        const parentId = relationId(p.parent_id, ["product_id", "id"]);
        const familyId = parentId && parentId !== pid ? parentId : pid;
        const cnt = Math.max(1, safeNumber(p.unit_of_measurement_count, 1));
        const cur = highestByFamily.get(familyId) ?? 0;
        if (cnt > cur) highestByFamily.set(familyId, cnt);
        if (!parentId || parentId === pid) {
            parentMeta.set(pid, {
                name: textOrNull(p.product_name) || `Product #${pid}`,
                code: textOrNull(p.product_code) || "",
            });
        }
    }

    const map = new Map<number, ProductUnitInfo>();
    for (const p of productRows) {
        const pid = relationId(p.product_id, ["product_id", "id"]);
        if (!pid) continue;
        const parentId = relationId(p.parent_id, ["product_id", "id"]);
        const familyId = parentId && parentId !== pid ? parentId : pid;
        const cnt = Math.max(1, safeNumber(p.unit_of_measurement_count, 1));
        const highest = highestByFamily.get(familyId) || 1;
        const meta = parentMeta.get(familyId);
        map.set(pid, {
            name: meta?.name || textOrNull(p.product_name) || `Product #${pid}`,
            code: meta?.code || textOrNull(p.product_code) || "",
            multiplier: cnt / highest,
            parentId: familyId,
        });
    }
    return map;
}

function buildPareto(
    counts: Map<string, { count: number; value: number }>
): ManufacturingParetoItem[] {
    const sorted = [...counts.entries()]
        .map(([category, stats]) => ({
            category,
            count: stats.count,
            hoursOrQty: roundNum(stats.value, 2),
        }))
        .filter((item) => item.hoursOrQty > 0 || item.count > 0)
        .sort((a, b) => b.hoursOrQty - a.hoursOrQty || b.count - a.count)
        .slice(0, 10);

    const total = sorted.reduce((acc, row) => acc + (row.hoursOrQty > 0 ? row.hoursOrQty : row.count), 0);
    let running = 0;
    return sorted.map((row) => {
        const weight = row.hoursOrQty > 0 ? row.hoursOrQty : row.count;
        running += weight;
        return {
            ...row,
            cumulativePct: total > 0 ? roundNum((running / total) * 100, 1) : 0,
        };
    });
}

async function computeManufacturingInternal(
    filters: ManufacturingKpiFilters,
    bounds: DateRangeBounds,
    section: ManufacturingTabKey,
    timeZone: string | null,
    signal?: AbortSignal
): Promise<InternalMfgComputeResult> {
    const dataFreshnessUtc = nowUtcSql();
    const activeNonDateFilters = activeNonDateFiltersFrom(filters);
    const sectionErrors: KpiSectionError[] = [];

    const configBundle: LoadedKpiConfigBundle = await loadKpiConfigBundle(signal);

    // Fetch core lookup and operational collections with Promise.allSettled for per-section error isolation
    const [
        wcRes,
        linesRes,
        productsRes,
        joRes,
        yieldRes,
        routesRes,
        routeOpsRes,
        consumageRes,
        genealogyRes,
        maintRes,
        mmEquipRes,
        stockAdjRes,
        lotTransfersRes,
        piHeadersRes,
        piDetailsRes,
        rejectionReasonsRes,
        qaLogsRes,
        versionOverheadsRes,
        consolidatorRes,
        salesOrdersRes,
        poReceivingRes,
    ] = await Promise.allSettled([
        fetchDirectusCollection(
            "manufacturing_work_centers",
            "work_center_id,work_center_name,asset_id,production_line_id,overhead_cost_per_hour,capacity_per_hour,is_active",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_production_lines",
            "production_line_id,line_name,is_active",
            {},
            signal
        ),
        fetchDirectusCollection(
            "products",
            "product_id,parent_id,product_name,product_code,unit_of_measurement_count",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_job_orders",
            "job_order_id,job_order_no,branch_id,product_id,version_id,target_quantity,actual_quantity_produced,completed_quantity,rejected_quantity,status,start_date,end_date,shift_option,primary_work_center_id,created_at,production_started_at,production_completed_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_job_order_yield_ledger",
            "ledger_id,job_order_id,shift_name,yield_quantity,scrap_quantity,rejected_quantity,qa_status,qa_accepted_quantity,qa_rejected_quantity,commit_status,recovery_error,logged_at,work_center_id,jo_route_id,lot_number,mm_lot_id",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_job_order_routes",
            "jo_route_id,job_order_id,work_center_id,planned_run_hours,actual_run_hours,actual_labor_cost,status,completed_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_job_order_route_operators",
            "jo_route_operator_id,jo_route_id,operator_id,logged_hours,hourly_rate,started_at,stopped_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_job_order_yield_ledger_bom_consumage",
            "consumage_id,ledger_id,product_id,quantity_consumed,theoretical_quantity,variance_quantity,variance_reason",
            {},
            signal
        ),
        fetchDirectusCollection(
            "jo_material_genealogy",
            "genealogy_id,job_order_id,component_product_id,component_inventory_lot_id,consumed_quantity,created_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_asset_maintenance_history",
            "id,asset_id,started_at,ended_at,source_type,source_job_order_id,source_route_id,breakdown_category,root_cause,technician_name,recorded_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "mm_equipment",
            "id,asset_id,equipment_code,equipment_name,status,branch_id,production_line_id,work_center_id",
            {},
            signal
        ),
        fetchDirectusCollection(
            "mm_stock_adjustment_header",
            "id,doc_no,branch_id,isPosted,created_at,postedAt,is_delete",
            {},
            signal
        ),
        fetchDirectusCollection(
            "mm_lot_transfers",
            "lot_transfer_id,request_no,status,branch_id,product_id,submitted_at,posted_at,created_at,posting_error,reconciliation_required,reversal_of_id",
            {},
            signal
        ),
        fetchDirectusCollection(
            "mm_physical_inventory",
            "physical_inventory_id,pi_no,branch_id,status,isCommitted,isCancelled,date_encoded,committed_at,total_variance",
            {},
            signal
        ),
        fetchDirectusCollection(
            "mm_physical_inventory_details",
            "physical_inventory_detail_id,physical_inventory_id,product_id,batch_no,system_count,physical_count,variance",
            {},
            signal
        ),
        fetchDirectusCollection(
            "qa_rejection_reasons",
            "id,reason_code,reason_name,category",
            {},
            signal
        ),
        fetchDirectusCollection(
            "qa_jo_inspection_logs",
            "id,job_order_id,inspected_quantity,passed_quantity,rejected_quantity,rejection_reason_id,inspected_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "product_version_overheads",
            "id,version_id,cost,allocation_basis,is_active",
            {},
            signal
        ),
        fetchDirectusCollection(
            "consolidator",
            "id,consolidator_no,branch_id,status,is_delete,checked_by,created_at,updated_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "sales_order",
            "order_id,order_no,branch_id,order_date,created_date,order_status",
            {},
            signal
        ),
        fetchDirectusCollection(
            "purchase_order_receiving",
            "purchase_order_product_id,purchase_order_id,purchase_order_line_id,product_id,branch_id,receipt_no,receipt_date,received_date,received_quantity,is_reverted,is_unlisted",
            {},
            signal
        ),
    ]);

    const unpack = (
        res: PromiseSettledResult<DirectusRecord[]>,
        sectionName: string,
        collection: string
    ): { rows: DirectusRecord[]; error: string | null } => {
        if (res.status === "fulfilled") {
            return { rows: res.value, error: null };
        }
        const msg = res.reason instanceof Error ? res.reason.message : `Failed to load ${collection}.`;
        sectionErrors.push({ section: sectionName, collection, message: msg });
        return { rows: [], error: msg };
    };

    const workCenters = unpack(wcRes, "production", "manufacturing_work_centers");
    const prodLines = unpack(linesRes, "production", "manufacturing_production_lines");
    const products = unpack(productsRes, "production", "products");
    const jobOrders = unpack(joRes, "production", "manufacturing_job_orders");
    const yieldLedger = unpack(yieldRes, "production", "manufacturing_job_order_yield_ledger");
    const routes = unpack(routesRes, "production", "manufacturing_job_order_routes");
    const routeOps = unpack(routeOpsRes, "production", "manufacturing_job_order_route_operators");
    const bomConsumage = unpack(
        consumageRes,
        "production",
        "manufacturing_job_order_yield_ledger_bom_consumage"
    );
    const genealogy = unpack(genealogyRes, "production", "jo_material_genealogy");
    const maintenance = unpack(maintRes, "engineering", "manufacturing_asset_maintenance_history");
    const mmEquipment = unpack(mmEquipRes, "engineering", "mm_equipment");
    const stockAdj = unpack(stockAdjRes, "admin", "mm_stock_adjustment_header");
    const lotTransfers = unpack(lotTransfersRes, "admin", "mm_lot_transfers");
    const piHeaders = unpack(piHeadersRes, "admin", "mm_physical_inventory");
    const piDetails = unpack(piDetailsRes, "admin", "mm_physical_inventory_details");
    const rejectionReasons = unpack(rejectionReasonsRes, "production", "qa_rejection_reasons");
    const qaLogs = unpack(qaLogsRes, "production", "qa_jo_inspection_logs");
    const versionOverheads = unpack(versionOverheadsRes, "production", "product_version_overheads");
    const consolidators = unpack(consolidatorRes, "warehouse", "consolidator");
    const salesOrders = unpack(salesOrdersRes, "warehouse", "sales_order");
    const poReceiving = unpack(poReceivingRes, "warehouse", "purchase_order_receiving");

    // Scope heavy warehouse/fulfillment detail & parent fetches strictly to active + comparison period IDs
    const parseScopedMs = (raw: unknown): number | undefined => {
        const s = textOrNull(raw);
        if (!s) return undefined;
        if (isValidYmd(s)) {
            return parseUtc(zonedWallClockToUtcSql(s, "12:00:00", timeZone))?.getTime();
        }
        return parseUtc(s)?.getTime();
    };
    const scopedStartMs = Math.min(bounds.startMs, bounds.prevStartMs);
    const scopedEndMs = Math.max(bounds.endMs, bounds.prevEndMs);
    const inScopedWindow = (ms: number | undefined): boolean =>
        ms !== undefined && ms >= scopedStartMs && ms <= scopedEndMs;

    const consolidatorIdsInWindow = consolidators.rows
        .filter((c) => {
            if (parseBitBoolean(c.is_delete)) return false;
            const refMs = parseScopedMs(c.updated_at) ?? parseScopedMs(c.created_at);
            return inScopedWindow(refMs) || inScopedWindow(parseScopedMs(c.created_at));
        })
        .map((c) => relationId(c.id, ["id", "consolidator_id"]))
        .filter((id): id is number => id !== null);

    const salesOrderIdsInWindow = salesOrders.rows
        .filter((so) => {
            const st = String(so.order_status ?? "").trim().toLowerCase();
            if (st === "cancelled" || st === "canceled") return false;
            const refMs = parseScopedMs(so.order_date) ?? parseScopedMs(so.created_date);
            return inScopedWindow(refMs);
        })
        .map((so) => relationId(so.order_id, ["order_id", "id"]))
        .filter((id): id is number => id !== null);

    const receivingPoIdsInWindow = poReceiving.rows
        .filter((r) => {
            if (parseBitBoolean(r.is_reverted)) return false;
            const refMs = parseScopedMs(r.receipt_date) ?? parseScopedMs(r.received_date);
            return refMs === undefined || inScopedWindow(refMs);
        })
        .map((r) => relationId(r.purchase_order_id, ["purchase_order_id", "id"]))
        .filter((id): id is number => id !== null);

    const [consolidatorDetailsRes, salesOrderDetailsRes, purchaseOrdersRes, poProductsRes] =
        await Promise.allSettled([
            fetchDirectusByIds(
                "consolidator_details",
                "consolidator_id",
                consolidatorIdsInWindow,
                "id,consolidator_id,product_id,ordered_quantity,picked_quantity,applied_quantity",
                signal
            ),
            fetchDirectusByIds(
                "sales_order_details",
                "order_id",
                salesOrderIdsInWindow,
                "detail_id,order_id,product_id,ordered_quantity,allocated_quantity",
                signal
            ),
            fetchDirectusByIds(
                "purchase_order",
                "purchase_order_id",
                receivingPoIdsInWindow,
                "purchase_order_id,purchase_order_no,branch_id,date_encoded,warehouse_receiving_at",
                signal
            ),
            fetchDirectusByIds(
                "purchase_order_products",
                "purchase_order_id",
                receivingPoIdsInWindow,
                "purchase_order_product_id,purchase_order_id,product_id,branch_id,ordered_quantity,received,is_unlisted",
                signal
            ),
        ]);

    const consolidatorDetails = unpack(consolidatorDetailsRes, "warehouse", "consolidator_details");
    const salesOrderDetails = unpack(salesOrderDetailsRes, "warehouse", "sales_order_details");
    const purchaseOrders = unpack(purchaseOrdersRes, "warehouse", "purchase_order");
    const poProducts = unpack(poProductsRes, "warehouse", "purchase_order_products");

    // Fetch actual unit_cost for consumed inventory lots (actual cost basis only)
    const consumedLotIds = genealogy.rows
        .map((g) => relationId(g.component_inventory_lot_id, ["inventory_lot_id", "id"]))
        .filter((id): id is number => id !== null);
    let lotCostMap = new Map<number, number>();
    let lotCostError: string | null = null;
    if (consumedLotIds.length > 0) {
        try {
            const invLots = await fetchDirectusByIds(
                "mm_inventory_lots",
                "inventory_lot_id",
                consumedLotIds,
                "inventory_lot_id,unit_cost",
                signal
            );
            lotCostMap = new Map();
            for (const lot of invLots) {
                const lid = relationId(lot.inventory_lot_id, ["inventory_lot_id", "id"]);
                const cost = numberOrNull(lot.unit_cost);
                if (lid && cost !== null && cost >= 0) lotCostMap.set(lid, cost);
            }
        } catch (err) {
            lotCostError =
                err instanceof Error ? err.message : "Failed to load mm_inventory_lots unit costs.";
            sectionErrors.push({
                section: "production",
                collection: "mm_inventory_lots",
                message: lotCostError,
            });
        }
    }

    // Build lookup maps
    const productMap = buildProductMultiplierMap(products.rows);
    const lineNameMap = new Map<number, string>();
    for (const l of prodLines.rows) {
        const lid = relationId(l.production_line_id, ["production_line_id", "id"]);
        if (lid) lineNameMap.set(lid, textOrNull(l.line_name) || `Line #${lid}`);
    }

    interface WcMeta {
        id: number;
        name: string;
        assetId: number | null;
        lineId: number | null;
        overheadPerHour: number;
        capacityPerHour: number | null;
    }
    const wcMap = new Map<number, WcMeta>();
    const wcIdsByAsset = new Map<number, number[]>();
    for (const wc of workCenters.rows) {
        const wcid = relationId(wc.work_center_id, ["work_center_id", "id"]);
        if (!wcid) continue;
        const assetId = relationId(wc.asset_id, ["id", "asset_id"]);
        const lineId = relationId(wc.production_line_id, ["production_line_id", "id"]);
        const cap = numberOrNull(wc.capacity_per_hour);
        wcMap.set(wcid, {
            id: wcid,
            name: textOrNull(wc.work_center_name) || `Work Center #${wcid}`,
            assetId,
            lineId,
            overheadPerHour: Math.max(0, safeNumber(wc.overhead_cost_per_hour, 0)),
            capacityPerHour: cap !== null && cap > 0 ? cap : null,
        });
        if (assetId) {
            const arr = wcIdsByAsset.get(assetId) ?? [];
            arr.push(wcid);
            wcIdsByAsset.set(assetId, arr);
        }
    }

    const reasonNameMap = new Map<number, string>();
    for (const r of rejectionReasons.rows) {
        const rid = relationId(r.id, ["id"]);
        if (rid) reasonNameMap.set(rid, textOrNull(r.reason_name) || textOrNull(r.reason_code) || `Reason #${rid}`);
    }

    const branchFilterId = filters.branchId !== "all" ? Number(filters.branchId) : null;
    const lineFilterId = filters.productionLineId !== "all" ? Number(filters.productionLineId) : null;
    const wcFilterId = filters.workCenterId !== "all" ? Number(filters.workCenterId) : null;
    const productFilterId = filters.productId !== "all" ? Number(filters.productId) : null;
    const shiftFilter = filters.shift !== "all" ? filters.shift.trim().toLowerCase() : null;

    // Filter job orders by structural dimension filters
    const matchesJoDimensions = (jo: DirectusRecord): boolean => {
        if (branchFilterId && relationId(jo.branch_id, ["id", "branch_id"]) !== branchFilterId) {
            return false;
        }
        const pid = relationId(jo.product_id, ["product_id", "id"]);
        if (productFilterId) {
            const pInfo = pid ? productMap.get(pid) : null;
            if (pid !== productFilterId && pInfo?.parentId !== productFilterId) return false;
        }
        const wcid = relationId(jo.primary_work_center_id, ["work_center_id", "id"]);
        if (wcFilterId && wcid !== wcFilterId) return false;
        if (lineFilterId) {
            const wc = wcid ? wcMap.get(wcid) : null;
            if (!wc || wc.lineId !== lineFilterId) return false;
        }
        if (shiftFilter) {
            const joShift = String(jo.shift_option ?? "").trim().toLowerCase();
            if (joShift !== shiftFilter) return false;
        }
        return true;
    };

    const filterCohortJobOrders = (startMs: number, endMs: number, dateFrom: string, dateTo: string) => {
        return jobOrders.rows.filter((jo) => {
            if (!matchesJoDimensions(jo)) return false;
            const canon = normalizeJobOrderStatus(jo.status);
            if (!canon || EXCLUDED_PRE_PROD_STATUSES.has(canon)) return false;

            if (filters.pppaScope === "completed") {
                if (!COMPLETED_STATUSES.has(canon)) return false;
                const compMs = parseUtc(jo.production_completed_at)?.getTime();
                if (compMs === undefined) return false;
                return compMs >= startMs && compMs <= endMs;
            }

            // all_active mode (PPR reconciliation mode: start_date or created_at)
            const startDateStr = textOrNull(jo.start_date)?.slice(0, 10);
            if (startDateStr) {
                return startDateStr >= dateFrom && startDateStr <= dateTo;
            }
            const createdMs = parseUtc(jo.created_at)?.getTime();
            return createdMs !== undefined && createdMs >= startMs && createdMs <= endMs;
        });
    };

    const currentCohortJos = filterCohortJobOrders(
        bounds.startMs,
        bounds.endMs,
        bounds.dateFrom,
        bounds.dateTo
    );
    const prevCohortJos = filterCohortJobOrders(
        bounds.prevStartMs,
        bounds.prevEndMs,
        bounds.prevDateFrom,
        bounds.prevDateTo
    );

    // Pre-index yield ledger by job_order_id (committed rows only for production output)
    const committedYieldByJo = new Map<number, DirectusRecord[]>();
    for (const yr of yieldLedger.rows) {
        if (!isCommittedYieldRow(yr)) continue;
        const jid = relationId(yr.job_order_id, ["job_order_id", "id"]);
        if (!jid) continue;
        const list = committedYieldByJo.get(jid) ?? [];
        list.push(yr);
        committedYieldByJo.set(jid, list);
    }

    // Pre-index routes & operators
    const routesByJo = new Map<number, DirectusRecord[]>();
    const routeToJo = new Map<number, number>();
    for (const r of routes.rows) {
        const jid = relationId(r.job_order_id, ["job_order_id", "id"]);
        const rid = relationId(r.jo_route_id, ["jo_route_id", "id"]);
        if (jid) {
            const list = routesByJo.get(jid) ?? [];
            list.push(r);
            routesByJo.set(jid, list);
        }
        if (rid && jid) routeToJo.set(rid, jid);
    }

    const opsByJo = new Map<number, DirectusRecord[]>();
    for (const op of routeOps.rows) {
        const rid = relationId(op.jo_route_id, ["jo_route_id", "id"]);
        const jid = rid ? routeToJo.get(rid) : null;
        if (!jid) continue;
        const list = opsByJo.get(jid) ?? [];
        list.push(op);
        opsByJo.set(jid, list);
    }

    const genealogyByJo = new Map<number, DirectusRecord[]>();
    for (const g of genealogy.rows) {
        const jid = relationId(g.job_order_id, ["job_order_id", "id"]);
        if (!jid) continue;
        const list = genealogyByJo.get(jid) ?? [];
        list.push(g);
        genealogyByJo.set(jid, list);
    }

    const overheadsByVersion = new Map<number, DirectusRecord[]>();
    for (const ov of versionOverheads.rows) {
        if (!parseBitBoolean(ov.is_active)) continue;
        const vid = relationId(ov.version_id, ["version_id", "id"]);
        if (!vid) continue;
        const list = overheadsByVersion.get(vid) ?? [];
        list.push(ov);
        overheadsByVersion.set(vid, list);
    }

    const exceptions: ManufacturingExceptionRow[] = [];
    const exclusionsByKey = new Map<string, Array<{ reason: string; count: number }>>();
    const addExclusion = (key: string, reason: string, count: number) => {
        if (count <= 0) return;
        const list = exclusionsByKey.get(key) ?? [];
        list.push({ reason, count });
        exclusionsByKey.set(key, list);
    };

    // Helper: compute Production metrics for any JO cohort + period bounds
    const computeProductionStats = (
        cohort: DirectusRecord[],
        periodStartMs: number,
        periodEndMs: number,
        recordExceptions: boolean
    ) => {
        let totalPlannedBase = 0;
        let totalPppaGoodBase = 0;
        let totalGoodPassedBase = 0;
        let totalRejectedBase = 0;
        let totalScrapBase = 0;
        let totalLaborHours = 0;
        let missingYieldJoCount = 0;
        let unvalidatedTargetJoCount = 0;
        let incompleteCostJoCount = 0;
        let totalCompleteCost = 0;
        let totalCompleteCostGoodUnits = 0;

        const jobOrderRows: Array<Record<string, string | number | boolean | null>> = [];
        const assetWindows = new Map<number, TimeIntervalMs[]>();
        const plannedHoursByAsset = new Map<number, number>();
        let totalPlannedRunHours = 0;
        let totalTheoreticalOutput = 0;
        let totalOeeActualOutput = 0;
        let oeeHasAllCapacity = true;

        // Gather unplanned downtime intervals per asset
        const unplannedDowntimeByAsset = new Map<number, TimeIntervalMs[]>();
        for (const m of maintenance.rows) {
            if (!isUnplannedBreakdown(m)) continue;
            const aid = relationId(m.asset_id, ["id", "asset_id"]);
            const sMs = parseUtc(m.started_at)?.getTime();
            const eMs = parseUtc(m.ended_at)?.getTime() ?? Math.min(Date.now(), periodEndMs);
            if (!aid || sMs === undefined || eMs <= sMs) continue;
            const arr = unplannedDowntimeByAsset.get(aid) ?? [];
            arr.push({ startMs: sMs, endMs: eMs });
            unplannedDowntimeByAsset.set(aid, arr);
        }

        for (const jo of cohort) {
            const jid = relationId(jo.job_order_id, ["job_order_id", "id"]);
            if (!jid) continue;
            const pid = relationId(jo.product_id, ["product_id", "id"]);
            const pInfo = pid ? productMap.get(pid) : null;
            const mult = pInfo?.multiplier ?? 1;
            const rawTargetQty = Math.max(0, safeNumber(jo.target_quantity, 0));
            const targetBase = rawTargetQty * mult;

            const yields = committedYieldByJo.get(jid) ?? [];
            let joGoodBase = 0;
            let joRejBase = 0;
            let joScrapBase = 0;

            if (yields.length === 0) {
                missingYieldJoCount += 1;
                if (recordExceptions) {
                    exceptions.push({
                        id: `missing-yield-${jid}`,
                        category: "Missing Yield Ledger",
                        kpiCode: "PPPA",
                        referenceNo: String(jo.job_order_no ?? `JO-${jid}`),
                        description:
                            "Completed job order has no committed yield ledger rows; excluded from silently mixing header quantity.",
                        severity: "Warning",
                        occurredAt: textOrNull(jo.production_completed_at) || textOrNull(jo.created_at),
                        status: String(jo.status ?? "-"),
                    });
                }
            } else {
                for (const yr of yields) {
                    const qaStatus = String(yr.qa_status ?? "").trim().toUpperCase();
                    const qaAcc = numberOrNull(yr.qa_accepted_quantity);
                    const qaRej = numberOrNull(yr.qa_rejected_quantity);

                    // Strict v5 contract: ONLY qa_status === "PASSED" counts as good output
                    const rawGood =
                        qaStatus === "PASSED"
                            ? Math.max(0, qaAcc !== null ? qaAcc : safeNumber(yr.yield_quantity, 0))
                            : 0;
                    const rawScrap = Math.max(0, safeNumber(yr.scrap_quantity, 0));
                    const rawRej =
                        qaStatus === "PASSED" && qaRej !== null
                            ? Math.max(0, qaRej)
                            : Math.max(0, safeNumber(yr.rejected_quantity, 0));

                    joGoodBase += rawGood * mult;
                    joRejBase += rawRej * mult;
                    joScrapBase += rawScrap * mult;
                }
            }

            const rawJoGood = mult > 0 ? joGoodBase / mult : joGoodBase;
            const rawAttainmentPct =
                targetBase > 0 && joGoodBase > 0 ? (joGoodBase / targetBase) * 100 : null;
            const isUnvalidatedTarget =
                (rawTargetQty > 0 && rawTargetQty <= 1 && rawJoGood > 5) ||
                (rawAttainmentPct !== null && rawAttainmentPct > 200);

            if (isUnvalidatedTarget) {
                unvalidatedTargetJoCount += 1;
                if (recordExceptions) {
                    exceptions.push({
                        id: `unvalidated-target-${jid}`,
                        category: "Unvalidated Target Qty",
                        kpiCode: "PPPA",
                        referenceNo: String(jo.job_order_no ?? `JO-${jid}`),
                        description: `Excluded from PPPA: target qty (${roundNum(targetBase, 2)}) vs output (${roundNum(joGoodBase, 2)}) exceeds 200% or uses <=1 batch target.`,
                        severity: "Warning",
                        occurredAt: textOrNull(jo.production_completed_at) || textOrNull(jo.created_at),
                        status: String(jo.status ?? "-"),
                    });
                }
            } else {
                totalPlannedBase += targetBase;
                totalPppaGoodBase += joGoodBase;
            }

            totalGoodPassedBase += joGoodBase;
            totalRejectedBase += joRejBase;
            totalScrapBase += joScrapBase;

            // Labor hours & actual labor cost
            const joOps = opsByJo.get(jid) ?? [];
            let joLaborHrs = 0;
            let joLaborCost = 0;
            for (const op of joOps) {
                const hrs = Math.max(0, safeNumber(op.logged_hours, 0));
                const rate = Math.max(0, safeNumber(op.hourly_rate, 0));
                joLaborHrs += hrs;
                joLaborCost += hrs * rate;
            }
            totalLaborHours += joLaborHrs;

            // Routes: planned hours, overhead cost, asset window for downtime clipping
            const joRoutes = routesByJo.get(jid) ?? [];
            const joStartMs =
                parseUtc(jo.production_started_at)?.getTime() ?? periodStartMs;
            const joEndMs =
                parseUtc(jo.production_completed_at)?.getTime() ??
                Math.min(Date.now(), periodEndMs);
            const clippedJoWindow: TimeIntervalMs | null =
                joEndMs > joStartMs
                    ? {
                        startMs: Math.max(joStartMs, periodStartMs),
                        endMs: Math.min(joEndMs, periodEndMs),
                    }
                    : null;

            let joPlannedRunHrs = 0;
            let joOverheadCost = 0;
            let joCapacityWeightedSum = 0;
            let joCapacityHours = 0;

            for (const rt of joRoutes) {
                const wcid = relationId(rt.work_center_id, ["work_center_id", "id"]);
                const wc = wcid ? wcMap.get(wcid) : null;
                const pHrs = Math.max(0, safeNumber(rt.planned_run_hours, 0));
                const aHrs = Math.max(0, safeNumber(rt.actual_run_hours, 0));
                joPlannedRunHrs += pHrs;
                totalPlannedRunHours += pHrs;

                if (wc) {
                    joOverheadCost += wc.overheadPerHour * (aHrs > 0 ? aHrs : pHrs);
                    if (wc.capacityPerHour !== null && pHrs > 0) {
                        joCapacityWeightedSum += wc.capacityPerHour * pHrs;
                        joCapacityHours += pHrs;
                    } else if (pHrs > 0) {
                        oeeHasAllCapacity = false;
                    }
                    if (wc.assetId) {
                        plannedHoursByAsset.set(
                            wc.assetId,
                            (plannedHoursByAsset.get(wc.assetId) ?? 0) + pHrs
                        );
                        if (clippedJoWindow && clippedJoWindow.endMs > clippedJoWindow.startMs) {
                            const wins = assetWindows.get(wc.assetId) ?? [];
                            wins.push(clippedJoWindow);
                            assetWindows.set(wc.assetId, wins);
                        }
                    }
                } else if (pHrs > 0) {
                    oeeHasAllCapacity = false;
                }
            }

            // Version fixed/per-unit overheads
            const vid = relationId(jo.version_id, ["version_id", "id"]);
            const vOvs = vid ? (overheadsByVersion.get(vid) ?? []) : [];
            for (const ov of vOvs) {
                const basis = String(ov.allocation_basis ?? "per_unit");
                const cost = Math.max(0, safeNumber(ov.cost, 0));
                if (basis === "per_unit") joOverheadCost += cost * joGoodBase;
                else if (basis === "per_batch") joOverheadCost += cost;
                else if (basis === "percentage_of_labor") joOverheadCost += (cost / 100) * joLaborCost;
            }

            // Actual material cost strictly from mm_inventory_lots.unit_cost via jo_material_genealogy
            const joGen = genealogyByJo.get(jid) ?? [];
            let joActualMatCost = 0;
            let joCostComplete = joGen.length > 0 && joGoodBase > 0 && !lotCostError;
            for (const g of joGen) {
                const qty = Math.max(0, safeNumber(g.consumed_quantity, 0));
                const ilid = relationId(g.component_inventory_lot_id, ["inventory_lot_id", "id"]);
                const uCost = ilid ? lotCostMap.get(ilid) : undefined;
                if (uCost === undefined) {
                    joCostComplete = false;
                    break;
                }
                joActualMatCost += qty * uCost;
            }

            const joTotalCost = joActualMatCost + joLaborCost + joOverheadCost;
            if (joCostComplete && joGoodBase > 0) {
                totalCompleteCost += joTotalCost;
                totalCompleteCostGoodUnits += joGoodBase;
            } else if (joGoodBase > 0) {
                incompleteCostJoCount += 1;
            }

            const joTotalOutput = joGoodBase + joRejBase + joScrapBase;
            totalOeeActualOutput += joTotalOutput;
            if (joCapacityHours > 0) {
                const avgCap = joCapacityWeightedSum / joCapacityHours;
                // Will scale with unified Run Time below; accumulate weighted capacity
                totalTheoreticalOutput += avgCap * joPlannedRunHrs;
            }

            const wcid = relationId(jo.primary_work_center_id, ["work_center_id", "id"]);
            const wcMeta = wcid ? wcMap.get(wcid) : null;
            const attainmentPct =
                !isUnvalidatedTarget && targetBase > 0
                    ? roundNum((joGoodBase / targetBase) * 100, 2)
                    : null;
            const yieldPct =
                joTotalOutput > 0 ? roundNum((joGoodBase / joTotalOutput) * 100, 2) : null;

            if (recordExceptions) {
                jobOrderRows.push({
                    jobOrderNo: String(jo.job_order_no ?? `JO-${jid}`),
                    productName: pInfo?.name || `Product #${pid ?? "-"}`,
                    workCenter: wcMeta?.name || "-",
                    shift: textOrNull(jo.shift_option) || "-",
                    status: String(jo.status ?? "-"),
                    plannedQty: roundNum(targetBase, 3),
                    goodQty: roundNum(joGoodBase, 3),
                    rejectedQty: roundNum(joRejBase + joScrapBase, 3),
                    attainmentPct,
                    yieldPct,
                    laborHours: roundNum(joLaborHrs, 2),
                    unitCost: joCostComplete && joGoodBase > 0 ? roundNum(joTotalCost / joGoodBase, 2) : null,
                    completedAt: textOrNull(jo.production_completed_at),
                });
            }
        }

        // Compute merged & clipped unplanned downtime across cohort assets
        let totalMergedClippedDowntimeHrs = 0;
        for (const [assetId, plannedHrs] of plannedHoursByAsset.entries()) {
            const rawDowntimes = unplannedDowntimeByAsset.get(assetId) ?? [];
            const windows = assetWindows.get(assetId) ?? [{ startMs: periodStartMs, endMs: periodEndMs }];
            const clipped = sumClippedHours(rawDowntimes, windows);
            totalMergedClippedDowntimeHrs += Math.min(plannedHrs, clipped);
        }

        // Unified OEE Run Time = MAX(0, Planned Run Hours - Merged Clipped Downtime)
        const unifiedRunHours = Math.max(0, totalPlannedRunHours - totalMergedClippedDowntimeHrs);
        const availabilityRatio =
            totalPlannedRunHours > 0
                ? Math.max(0, Math.min(1, unifiedRunHours / totalPlannedRunHours))
                : null;

        // Scale theoretical output from planned hours to unified run hours (same run-time basis)
        const theoreticalDuringRun =
            totalPlannedRunHours > 0 && oeeHasAllCapacity && totalTheoreticalOutput > 0
                ? (totalTheoreticalOutput / totalPlannedRunHours) * unifiedRunHours
                : 0;
        const performanceRatio =
            theoreticalDuringRun > 0 && unifiedRunHours > 0
                ? Math.max(0, Math.min(1.5, totalOeeActualOutput / theoreticalDuringRun))
                : null;

        const totalProducedBase = totalGoodPassedBase + totalRejectedBase + totalScrapBase;
        const qualityRatio =
            totalProducedBase > 0 ? Math.max(0, Math.min(1, totalGoodPassedBase / totalProducedBase)) : null;

        const oeePct =
            availabilityRatio !== null && performanceRatio !== null && qualityRatio !== null
                ? roundNum(availabilityRatio * Math.min(1, performanceRatio) * qualityRatio * 100, 2)
                : null;

        const pppaPct =
            totalPlannedBase > 0 ? roundNum((totalPppaGoodBase / totalPlannedBase) * 100, 2) : null;
        const yieldPct =
            totalProducedBase > 0 ? roundNum((totalGoodPassedBase / totalProducedBase) * 100, 2) : null;
        const laborProd =
            totalLaborHours > 0 ? roundNum(totalGoodPassedBase / totalLaborHours, 2) : null;
        const rejectionPct =
            totalProducedBase > 0
                ? roundNum(((totalRejectedBase + totalScrapBase) / totalProducedBase) * 100, 2)
                : null;
        const costPerUnit =
            totalCompleteCostGoodUnits > 0
                ? roundNum(totalCompleteCost / totalCompleteCostGoodUnits, 2)
                : null;

        return {
            totalPlannedBase,
            totalPppaGoodBase,
            totalGoodPassedBase,
            totalProducedBase,
            totalRejectedAndScrap: totalRejectedBase + totalScrapBase,
            totalLaborHours,
            totalPlannedRunHours,
            totalMergedClippedDowntimeHrs,
            unifiedRunHours,
            availabilityRatio,
            performanceRatio,
            qualityRatio,
            pppaPct,
            oeePct,
            yieldPct,
            laborProd,
            rejectionPct,
            costPerUnit,
            totalCompleteCost,
            totalCompleteCostGoodUnits,
            missingYieldJoCount,
            unvalidatedTargetJoCount,
            incompleteCostJoCount,
            jobOrderRows,
        };
    };

    const prodCur = computeProductionStats(currentCohortJos, bounds.startMs, bounds.endMs, true);
    const prodPrev = computeProductionStats(prevCohortJos, bounds.prevStartMs, bounds.prevEndMs, false);

    addExclusion("mfg_pppa", "Completed JOs missing committed yield ledger", prodCur.missingYieldJoCount);
    addExclusion(
        "mfg_pppa",
        "Orders with unvalidated target qty (>200% or <=1 batch target)",
        prodCur.unvalidatedTargetJoCount
    );

    // =========================================================================
    // Material Consumption Variance (Net + Gross Absolute on theoretical_quantity)
    // =========================================================================
    const ledgerById = new Map<number, DirectusRecord>();
    for (const yr of yieldLedger.rows) {
        const lid = relationId(yr.ledger_id, ["ledger_id", "id"]);
        if (lid) ledgerById.set(lid, yr);
    }
    const joById = new Map<number, DirectusRecord>();
    for (const jo of jobOrders.rows) {
        const jid = relationId(jo.job_order_id, ["job_order_id", "id"]);
        if (jid) joById.set(jid, jo);
    }

    const computeMaterialVariance = (startMs: number, endMs: number, captureRows: boolean) => {
        let totalTheoretical = 0;
        let totalSignedDiff = 0;
        let totalAbsDiff = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const c of bomConsumage.rows) {
            const lid = relationId(c.ledger_id, ["ledger_id", "id"]);
            const ledger = lid ? ledgerById.get(lid) : null;
            if (!ledger || !isCommittedYieldRow(ledger)) continue;
            const loggedMs = parseUtc(ledger.logged_at)?.getTime();
            if (loggedMs === undefined || loggedMs < startMs || loggedMs > endMs) continue;

            const jid = relationId(ledger.job_order_id, ["job_order_id", "id"]);
            const jo = jid ? joById.get(jid) : null;
            if (branchFilterId && jo && relationId(jo.branch_id, ["id", "branch_id"]) !== branchFilterId) {
                continue;
            }
            const compPid = relationId(c.product_id, ["product_id", "id"]);
            if (productFilterId && jo) {
                const fgPid = relationId(jo.product_id, ["product_id", "id"]);
                const fgInfo = fgPid ? productMap.get(fgPid) : null;
                if (fgPid !== productFilterId && fgInfo?.parentId !== productFilterId) continue;
            }

            const theoretical = Math.max(0, safeNumber(c.theoretical_quantity, 0));
            const consumed = Math.max(0, safeNumber(c.quantity_consumed, 0));
            if (theoretical <= 0) continue;

            const diff = consumed - theoretical;
            totalTheoretical += theoretical;
            totalSignedDiff += diff;
            totalAbsDiff += Math.abs(diff);

            if (captureRows) {
                const compInfo = compPid ? productMap.get(compPid) : null;
                rows.push({
                    jobOrderNo: jo ? String(jo.job_order_no ?? `JO-${jid}`) : "-",
                    materialName: compInfo?.name || `Material #${compPid ?? "-"}`,
                    theoreticalQty: roundNum(theoretical, 4),
                    consumedQty: roundNum(consumed, 4),
                    signedVariance: roundNum(diff, 4),
                    variancePct: roundNum((diff / theoretical) * 100, 2),
                    reason: textOrNull(c.variance_reason) || "-",
                    loggedAt: textOrNull(ledger.logged_at),
                });
            }
        }

        const grossPct =
            totalTheoretical > 0 ? roundNum((totalAbsDiff / totalTheoretical) * 100, 2) : null;
        const netPct =
            totalTheoretical > 0 ? roundNum((totalSignedDiff / totalTheoretical) * 100, 2) : null;

        return { totalTheoretical, totalAbsDiff, totalSignedDiff, grossPct, netPct, rows };
    };

    const matVarCur = computeMaterialVariance(bounds.startMs, bounds.endMs, true);
    const matVarPrev = computeMaterialVariance(bounds.prevStartMs, bounds.prevEndMs, false);

    // =========================================================================
    // Engineering & Maintenance KPIs
    // =========================================================================
    const matchesEquipFilters = (eq: DirectusRecord): boolean => {
        if (branchFilterId && relationId(eq.branch_id, ["id", "branch_id"]) !== branchFilterId) {
            return false;
        }
        if (lineFilterId && relationId(eq.production_line_id, ["production_line_id", "id"]) !== lineFilterId) {
            return false;
        }
        if (wcFilterId && relationId(eq.work_center_id, ["work_center_id", "id"]) !== wcFilterId) {
            return false;
        }
        return true;
    };

    const filteredEquipment = mmEquipment.rows.filter(matchesEquipFilters);
    const allowedAssetIds = new Set<number>();
    const equipNameByAssetId = new Map<number, string>();

    for (const eq of filteredEquipment) {
        const eid = relationId(eq.id, ["id"]);
        const aid = relationId(eq.asset_id, ["id", "asset_id"]);
        const name = textOrNull(eq.equipment_name) || textOrNull(eq.equipment_code) || `Equipment #${eid}`;
        if (aid) {
            allowedAssetIds.add(aid);
            equipNameByAssetId.set(aid, name);
        }
    }
    for (const wc of wcMap.values()) {
        if (wcFilterId && wc.id !== wcFilterId) continue;
        if (lineFilterId && wc.lineId !== lineFilterId) continue;
        if (wc.assetId) {
            allowedAssetIds.add(wc.assetId);
            if (!equipNameByAssetId.has(wc.assetId)) equipNameByAssetId.set(wc.assetId, wc.name);
        }
    }

    // 1. Equipment Availability & Unplanned Downtime Rate (using prodCur merged clipped downtime)
    const equipAvailPct =
        prodCur.availabilityRatio !== null ? roundNum(prodCur.availabilityRatio * 100, 2) : null;
    const equipAvailPrevPct =
        prodPrev.availabilityRatio !== null ? roundNum(prodPrev.availabilityRatio * 100, 2) : null;

    const downtimeRatePct =
        prodCur.totalPlannedRunHours > 0
            ? roundNum((prodCur.totalMergedClippedDowntimeHrs / prodCur.totalPlannedRunHours) * 100, 2)
            : null;
    const downtimeRatePrevPct =
        prodPrev.totalPlannedRunHours > 0
            ? roundNum(
                (prodPrev.totalMergedClippedDowntimeHrs / prodPrev.totalPlannedRunHours) * 100,
                2
            )
            : null;

    // 2. MTBF & MTTR (Separate cards — strictly unplanned breakdowns, zero fallback repair hours)
    const computeReliability = (startMs: number, endMs: number, captureDetails: boolean) => {
        let failureCount = 0;
        let closedRepairCount = 0;
        let totalClosedRepairHrs = 0;
        let openEpisodeCount = 0;
        const downtimeParetoMap = new Map<string, { count: number; value: number }>();
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const m of maintenance.rows) {
            if (!isUnplannedBreakdown(m)) continue;
            const aid = relationId(m.asset_id, ["id", "asset_id"]);
            if ((lineFilterId || wcFilterId || branchFilterId) && aid && allowedAssetIds.size > 0 && !allowedAssetIds.has(aid)) {
                continue;
            }
            const sMs = parseUtc(m.started_at)?.getTime();
            if (sMs === undefined || sMs < startMs || sMs > endMs) continue;
            failureCount += 1;

            const eMs = parseUtc(m.ended_at)?.getTime() ?? null;
            let repairHrs: number | null = null;
            if (eMs !== null && eMs > sMs) {
                repairHrs = (eMs - sMs) / 3_600_000;
                closedRepairCount += 1;
                totalClosedRepairHrs += repairHrs;
            } else {
                openEpisodeCount += 1;
            }

            const cat = textOrNull(m.breakdown_category) || "Uncategorized Breakdown";
            if (captureDetails) {
                const cur = downtimeParetoMap.get(cat) ?? { count: 0, value: 0 };
                cur.count += 1;
                cur.value += repairHrs ?? 0;
                downtimeParetoMap.set(cat, cur);

                rows.push({
                    episodeId: String(m.id ?? "-"),
                    assetName: (aid ? equipNameByAssetId.get(aid) : null) || `Asset #${aid ?? "-"}`,
                    breakdownCategory: cat,
                    rootCause: textOrNull(m.root_cause) || "-",
                    technician: textOrNull(m.technician_name) || "-",
                    startedAt: textOrNull(m.started_at),
                    endedAt: textOrNull(m.ended_at),
                    repairHours: repairHrs !== null ? roundNum(repairHrs, 2) : null,
                    status: repairHrs !== null ? "Closed" : "Open",
                });
            }
        }

        // Operating hours from routes in period
        let operatingHours = 0;
        for (const r of routes.rows) {
            const compMs = parseUtc(r.completed_at)?.getTime();
            if (compMs === undefined || compMs < startMs || compMs > endMs) continue;
            const wcid = relationId(r.work_center_id, ["work_center_id", "id"]);
            if (wcFilterId && wcid !== wcFilterId) continue;
            if (lineFilterId) {
                const wc = wcid ? wcMap.get(wcid) : null;
                if (!wc || wc.lineId !== lineFilterId) continue;
            }
            operatingHours += Math.max(0, safeNumber(r.actual_run_hours, 0));
        }

        const mtbf =
            failureCount > 0 && operatingHours > 0 ? roundNum(operatingHours / failureCount, 2) : null;
        const mttr =
            closedRepairCount > 0 ? roundNum(totalClosedRepairHrs / closedRepairCount, 2) : null;

        return {
            failureCount,
            closedRepairCount,
            totalClosedRepairHrs,
            openEpisodeCount,
            operatingHours,
            mtbf,
            mttr,
            downtimePareto: buildPareto(downtimeParetoMap),
            rows,
        };
    };

    const relCur = computeReliability(bounds.startMs, bounds.endMs, true);
    const relPrev = computeReliability(bounds.prevStartMs, bounds.prevEndMs, false);
    addExclusion("mfg_mttr", "Open episodes without ended_at excluded", relCur.openEpisodeCount);

    // =========================================================================
    // Manufacturing Admin KPIs (Split Units + Due-Date Cohorting + Detail ABS Variance)
    // =========================================================================
    const nowMs = Date.now();

    // 1. Yield Ledger Clean Commit Rate (15-min grace window; recovery_error always not clean)
    const computeYieldCommitRate = (startMs: number, endMs: number, captureRows: boolean) => {
        let total = 0;
        let clean = 0;
        let graceExcluded = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const yr of yieldLedger.rows) {
            const loggedMs = parseUtc(yr.logged_at)?.getTime();
            if (loggedMs === undefined || loggedMs < startMs || loggedMs > endMs) continue;
            const jid = relationId(yr.job_order_id, ["job_order_id", "id"]);
            const jo = jid ? joById.get(jid) : null;
            if (branchFilterId && jo && relationId(jo.branch_id, ["id", "branch_id"]) !== branchFilterId) {
                continue;
            }
            if (productFilterId && jo) {
                const pid = relationId(jo.product_id, ["product_id", "id"]);
                const pInfo = pid ? productMap.get(pid) : null;
                if (pid !== productFilterId && pInfo?.parentId !== productFilterId) continue;
            }

            const commitStatus = String(yr.commit_status ?? "").trim().toUpperCase();
            const isCommitted = !commitStatus || commitStatus === "COMMITTED";
            const hasRecoveryError = yr.recovery_error !== null && yr.recovery_error !== undefined && String(yr.recovery_error).trim() !== "" && String(yr.recovery_error).trim() !== "null";

            if (!isCommitted && nowMs - loggedMs <= YIELD_GRACE_WINDOW_MS) {
                graceExcluded += 1;
                continue;
            }

            total += 1;
            const isClean = isCommitted && !hasRecoveryError;
            if (isClean) clean += 1;
            else if (captureRows) {
                exceptions.push({
                    id: `yield-commit-${yr.ledger_id}`,
                    category: "Yield Commit Incident",
                    kpiCode: "YIELD-COMMIT",
                    referenceNo: jo ? String(jo.job_order_no ?? `JO-${jid}`) : `LEDGER-${yr.ledger_id}`,
                    description: hasRecoveryError
                        ? "Yield ledger recorded a recovery error during commit."
                        : `Yield ledger remains uncommitted (${commitStatus || "PENDING"}) past 15-minute grace window.`,
                    severity: "Critical",
                    occurredAt: textOrNull(yr.logged_at),
                    status: hasRecoveryError ? "Recovery Error" : "Uncommitted",
                });
            }

            if (captureRows) {
                rows.push({
                    ledgerId: String(yr.ledger_id ?? "-"),
                    jobOrderNo: jo ? String(jo.job_order_no ?? `JO-${jid}`) : "-",
                    commitStatus: commitStatus || "COMMITTED",
                    hasRecoveryError: hasRecoveryError ? "Yes" : "No",
                    loggedAt: textOrNull(yr.logged_at),
                    status: isClean ? "Clean" : "Not Clean",
                });
            }
        }

        return {
            total,
            clean,
            graceExcluded,
            pct: total > 0 ? roundNum((clean / total) * 100, 2) : null,
            rows,
        };
    };

    const yieldCommitCur = computeYieldCommitRate(bounds.startMs, bounds.endMs, true);
    const yieldCommitPrev = computeYieldCommitRate(bounds.prevStartMs, bounds.prevEndMs, false);
    addExclusion("mfg_yield_clean_commit_rate", "In-flight PENDING rows within 15m grace window", yieldCommitCur.graceExcluded);

    // 2. Lot Transfer Clean Posting Rate (exclude drafts & reversal rows; reversed originals = not clean)
    const reversedOriginalIds = new Set<number>();
    for (const lt of lotTransfers.rows) {
        const revOf = relationId(lt.reversal_of_id, ["lot_transfer_id", "id"]);
        if (revOf) reversedOriginalIds.add(revOf);
    }

    const computeLotTransferCleanRate = (startMs: number, endMs: number, captureRows: boolean) => {
        let total = 0;
        let clean = 0;
        let reversalRowsExcluded = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const lt of lotTransfers.rows) {
            if (branchFilterId && relationId(lt.branch_id, ["id", "branch_id"]) !== branchFilterId) {
                continue;
            }
            if (productFilterId) {
                const pid = relationId(lt.product_id, ["product_id", "id"]);
                const pInfo = pid ? productMap.get(pid) : null;
                if (pid !== productFilterId && pInfo?.parentId !== productFilterId) continue;
            }

            const statusStr = String(lt.status ?? "").trim().toUpperCase();
            if (statusStr === "DRAFT" || statusStr === "CANCELLED") continue;

            const revOf = relationId(lt.reversal_of_id, ["lot_transfer_id", "id"]);
            if (revOf) {
                reversalRowsExcluded += 1;
                continue;
            }

            const eventMs = parseUtc(lt.posted_at ?? lt.submitted_at)?.getTime();
            if (eventMs === undefined || eventMs < startMs || eventMs > endMs) continue;

            const ltid = relationId(lt.lot_transfer_id, ["lot_transfer_id", "id"]);
            const hasPostingError = Boolean(textOrNull(lt.posting_error));
            const needsRecon = parseBitBoolean(lt.reconciliation_required);
            const wasReversed = ltid !== null && reversedOriginalIds.has(ltid);

            total += 1;
            const isClean = !hasPostingError && !needsRecon && !wasReversed;
            if (isClean) clean += 1;
            else if (captureRows) {
                exceptions.push({
                    id: `lt-clean-${ltid}`,
                    category: "Lot Transfer Posting Issue",
                    kpiCode: "LT-POST",
                    referenceNo: String(lt.request_no ?? `LT-${ltid}`),
                    description: wasReversed
                        ? "Posted lot transfer was subsequently reversed."
                        : needsRecon
                            ? "Lot transfer failed mid-posting and requires manual reconciliation."
                            : `Posting error: ${String(lt.posting_error ?? "Unknown error")}`,
                    severity: needsRecon || hasPostingError ? "Critical" : "Warning",
                    occurredAt: textOrNull(lt.posted_at) || textOrNull(lt.submitted_at),
                    status: wasReversed ? "Reversed" : needsRecon ? "Reconciliation Required" : "Error",
                });
            }

            if (captureRows) {
                rows.push({
                    requestNo: String(lt.request_no ?? "-"),
                    transferStatus: String(lt.status ?? "-"),
                    postingError: textOrNull(lt.posting_error) || "-",
                    reconciliationRequired: needsRecon ? "Yes" : "No",
                    wasReversed: wasReversed ? "Yes" : "No",
                    postedAt: textOrNull(lt.posted_at),
                    status: isClean ? "Clean" : "Not Clean",
                });
            }
        }

        return {
            total,
            clean,
            reversalRowsExcluded,
            pct: total > 0 ? roundNum((clean / total) * 100, 2) : null,
            rows,
        };
    };

    const ltCleanCur = computeLotTransferCleanRate(bounds.startMs, bounds.endMs, true);
    const ltCleanPrev = computeLotTransferCleanRate(bounds.prevStartMs, bounds.prevEndMs, false);
    addExclusion("mfg_lot_transfer_clean_posting_rate", "Reversal rows excluded from denominator", ltCleanCur.reversalRowsExcluded);

    // 3. Posting Timeliness (Due-Date Cohorting + Per-Document Wall-Clock SLA)
    const postTimeVersions = configBundle.versionsByKey.get("mfg_posting_timeliness") ?? [];
    const postTimeTarget = resolveApprovedTargetAsOf(postTimeVersions, bounds.dateTo);
    const postSlaParams = postTimeTarget?.parametersJson;
    const stockAdjSla = numberOrNull(postSlaParams?.stock_adjustment_sla_hours);
    const lotTransferSla = numberOrNull(postSlaParams?.lot_transfer_sla_hours);
    const piSla = numberOrNull(postSlaParams?.physical_inventory_sla_hours);
    const anyPostSlaConfigured =
        (stockAdjSla !== null && stockAdjSla > 0) ||
        (lotTransferSla !== null && lotTransferSla > 0) ||
        (piSla !== null && piSla > 0);

    const computePostingTimeliness = (startMs: number, endMs: number, captureRows: boolean) => {
        let totalDue = 0;
        let totalOnTime = 0;
        let adjDue = 0;
        let adjOnTime = 0;
        let ltDue = 0;
        let ltOnTime = 0;
        let piDue = 0;
        let piOnTime = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        if (stockAdjSla !== null && stockAdjSla > 0) {
            for (const row of stockAdj.rows) {
                if (parseBitBoolean(row.is_delete)) continue;
                if (branchFilterId && relationId(row.branch_id, ["id", "branch_id"]) !== branchFilterId) {
                    continue;
                }
                const sMs = parseUtc(row.created_at)?.getTime() ?? null;
                const cMs = parseBitBoolean(row.isPosted)
                    ? (parseUtc(row.postedAt)?.getTime() ?? null)
                    : null;
                const ev = evaluateDueDateCohortItem({
                    startMs: sMs,
                    completedMs: cMs,
                    slaHours: stockAdjSla,
                    periodStartMs: startMs,
                    periodEndMs: endMs,
                });
                if (!ev.inCohort) continue;
                adjDue += 1;
                totalDue += 1;
                if (ev.onTime) {
                    adjOnTime += 1;
                    totalOnTime += 1;
                }
                if (captureRows) {
                    rows.push({
                        docType: "Stock Adjustment",
                        docNo: String(row.doc_no ?? `SA-${row.id}`),
                        startAt: textOrNull(row.created_at),
                        completedAt: textOrNull(row.postedAt),
                        slaHours: stockAdjSla,
                        elapsedHours: ev.elapsedHours !== null ? roundNum(ev.elapsedHours, 2) : null,
                        status: ev.onTime ? "On Time" : cMs === null ? "Open Overdue" : "Late",
                    });
                }
            }
        }

        if (lotTransferSla !== null && lotTransferSla > 0) {
            for (const lt of lotTransfers.rows) {
                const st = String(lt.status ?? "").trim().toUpperCase();
                if (st === "DRAFT" || st === "CANCELLED" || st === "REJECTED") continue;
                if (branchFilterId && relationId(lt.branch_id, ["id", "branch_id"]) !== branchFilterId) {
                    continue;
                }
                // Single start event: submitted_at only (no fallback mixing)
                const sMs = parseUtc(lt.submitted_at)?.getTime() ?? null;
                const cMs = parseUtc(lt.posted_at)?.getTime() ?? null;
                const ev = evaluateDueDateCohortItem({
                    startMs: sMs,
                    completedMs: cMs,
                    slaHours: lotTransferSla,
                    periodStartMs: startMs,
                    periodEndMs: endMs,
                });
                if (!ev.inCohort) continue;
                ltDue += 1;
                totalDue += 1;
                if (ev.onTime) {
                    ltOnTime += 1;
                    totalOnTime += 1;
                }
                if (captureRows) {
                    rows.push({
                        docType: "Lot Transfer",
                        docNo: String(lt.request_no ?? `LT-${lt.lot_transfer_id}`),
                        startAt: textOrNull(lt.submitted_at),
                        completedAt: textOrNull(lt.posted_at),
                        slaHours: lotTransferSla,
                        elapsedHours: ev.elapsedHours !== null ? roundNum(ev.elapsedHours, 2) : null,
                        status: ev.onTime ? "On Time" : cMs === null ? "Open Overdue" : "Late",
                    });
                }
            }
        }

        if (piSla !== null && piSla > 0) {
            for (const pi of piHeaders.rows) {
                if (parseBitBoolean(pi.isCancelled) || String(pi.status ?? "").toUpperCase() === "CANCELLED") {
                    continue;
                }
                if (branchFilterId && relationId(pi.branch_id, ["id", "branch_id"]) !== branchFilterId) {
                    continue;
                }
                const sMs = parseUtc(pi.date_encoded)?.getTime() ?? null;
                const cMs = parseBitBoolean(pi.isCommitted)
                    ? (parseUtc(pi.committed_at)?.getTime() ?? null)
                    : null;
                const ev = evaluateDueDateCohortItem({
                    startMs: sMs,
                    completedMs: cMs,
                    slaHours: piSla,
                    periodStartMs: startMs,
                    periodEndMs: endMs,
                });
                if (!ev.inCohort) continue;
                piDue += 1;
                totalDue += 1;
                if (ev.onTime) {
                    piOnTime += 1;
                    totalOnTime += 1;
                }
                if (captureRows) {
                    rows.push({
                        docType: "Physical Inventory",
                        docNo: String(pi.pi_no ?? `PI-${pi.physical_inventory_id}`),
                        startAt: textOrNull(pi.date_encoded),
                        completedAt: textOrNull(pi.committed_at),
                        slaHours: piSla,
                        elapsedHours: ev.elapsedHours !== null ? roundNum(ev.elapsedHours, 2) : null,
                        status: ev.onTime ? "On Time" : cMs === null ? "Open Overdue" : "Late",
                    });
                }
            }
        }

        const subMetrics: KpiSubMetric[] = [
            {
                label: "Stock Adjustments",
                value: adjDue > 0 ? roundNum((adjOnTime / adjDue) * 100, 1) : null,
                formattedValue:
                    stockAdjSla === null
                        ? "SLA Not Set"
                        : adjDue > 0
                            ? `${roundNum((adjOnTime / adjDue) * 100, 1)}% (${adjOnTime}/${adjDue})`
                            : "-",
            },
            {
                label: "Lot Transfers",
                value: ltDue > 0 ? roundNum((ltOnTime / ltDue) * 100, 1) : null,
                formattedValue:
                    lotTransferSla === null
                        ? "SLA Not Set"
                        : ltDue > 0
                            ? `${roundNum((ltOnTime / ltDue) * 100, 1)}% (${ltOnTime}/${ltDue})`
                            : "-",
            },
            {
                label: "Physical Inventory",
                value: piDue > 0 ? roundNum((piOnTime / piDue) * 100, 1) : null,
                formattedValue:
                    piSla === null
                        ? "SLA Not Set"
                        : piDue > 0
                            ? `${roundNum((piOnTime / piDue) * 100, 1)}% (${piOnTime}/${piDue})`
                            : "-",
            },
        ];

        return {
            totalDue,
            totalOnTime,
            pct: totalDue > 0 ? roundNum((totalOnTime / totalDue) * 100, 2) : null,
            subMetrics,
            rows,
        };
    };

    const postTimeCur = computePostingTimeliness(bounds.startMs, bounds.endMs, true);
    const postTimePrev = computePostingTimeliness(bounds.prevStartMs, bounds.prevEndMs, false);

    // 4. Physical Inventory Count Accuracy (Detail-line ABS(variance) <= EPSILON)
    const piById = new Map<number, DirectusRecord>();
    for (const pi of piHeaders.rows) {
        const id = relationId(pi.physical_inventory_id, ["physical_inventory_id", "id"]);
        if (id) piById.set(id, pi);
    }

    const computePiAccuracy = (startMs: number, endMs: number, captureRows: boolean) => {
        let totalLines = 0;
        let matchedLines = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const d of piDetails.rows) {
            const piId = relationId(d.physical_inventory_id, ["physical_inventory_id", "id"]);
            const header = piId ? piById.get(piId) : null;
            if (!header) continue;
            if (!parseBitBoolean(header.isCommitted) || parseBitBoolean(header.isCancelled)) continue;
            if (branchFilterId && relationId(header.branch_id, ["id", "branch_id"]) !== branchFilterId) {
                continue;
            }
            const compMs = parseUtc(header.committed_at)?.getTime();
            if (compMs === undefined || compMs < startMs || compMs > endMs) continue;

            const pid = relationId(d.product_id, ["product_id", "id"]);
            if (productFilterId) {
                const pInfo = pid ? productMap.get(pid) : null;
                if (pid !== productFilterId && pInfo?.parentId !== productFilterId) continue;
            }

            const sys = safeNumber(d.system_count, 0);
            const phy = safeNumber(d.physical_count, 0);
            const variance = numberOrNull(d.variance) ?? phy - sys;
            const isMatch = Math.abs(variance) <= EPSILON;

            totalLines += 1;
            if (isMatch) matchedLines += 1;

            if (captureRows) {
                const pInfo = pid ? productMap.get(pid) : null;
                rows.push({
                    piNo: String(header.pi_no ?? `PI-${piId}`),
                    productName: pInfo?.name || `Product #${pid ?? "-"}`,
                    batchNo: String(d.batch_no ?? "-"),
                    systemCount: roundNum(sys, 4),
                    physicalCount: roundNum(phy, 4),
                    variance: roundNum(variance, 4),
                    committedAt: textOrNull(header.committed_at),
                    status: isMatch ? "Matched" : "Variance",
                });
            }
        }

        return {
            totalLines,
            matchedLines,
            pct: totalLines > 0 ? roundNum((matchedLines / totalLines) * 100, 2) : null,
            rows,
        };
    };

    const piAccCur = computePiAccuracy(bounds.startMs, bounds.endMs, true);
    const piAccPrev = computePiAccuracy(bounds.prevStartMs, bounds.prevEndMs, false);

    // =========================================================================
    // Warehouse & Fulfillment KPIs (Picking, Stocking Level, Receiving, Loading Readiness)
    // =========================================================================
    const parseRecordMs = (raw: unknown): number | undefined => {
        const s = textOrNull(raw);
        if (!s) return undefined;
        if (isValidYmd(s)) {
            return parseUtc(zonedWallClockToUtcSql(s, "12:00:00", timeZone))?.getTime();
        }
        return parseUtc(s)?.getTime();
    };

    const consolidatorById = new Map<number, DirectusRecord>();
    for (const c of consolidators.rows) {
        const id = relationId(c.id, ["id", "consolidator_id"]);
        if (id) consolidatorById.set(id, c);
    }

    const PICKED_CONSOLIDATOR_STATUSES = new Set(["picked", "audited", "approved", "dispatched", "completed"]);
    const AUDITED_CONSOLIDATOR_STATUSES = new Set(["audited", "approved", "dispatched", "completed"]);

    const computePickingAccuracy = (startMs: number, endMs: number, captureRows: boolean) => {
        let totalLines = 0;
        let accurateLines = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const d of consolidatorDetails.rows) {
            const cid = relationId(d.consolidator_id, ["id", "consolidator_id"]);
            const header = cid ? consolidatorById.get(cid) : null;
            if (!header) continue;
            if (parseBitBoolean(header.is_delete)) continue;
            const statusNorm = String(header.status ?? "").trim().toLowerCase();
            if (!PICKED_CONSOLIDATOR_STATUSES.has(statusNorm)) continue;

            if (branchFilterId && relationId(header.branch_id, ["id", "branch_id"]) !== branchFilterId) {
                continue;
            }
            const refMs = parseRecordMs(header.updated_at) ?? parseRecordMs(header.created_at);
            if (refMs === undefined || refMs < startMs || refMs > endMs) continue;

            const pid = relationId(d.product_id, ["product_id", "id"]);
            if (productFilterId) {
                const pInfo = pid ? productMap.get(pid) : null;
                if (pid !== productFilterId && pInfo?.parentId !== productFilterId) continue;
            }

            const ordered = Math.max(0, safeNumber(d.ordered_quantity, 0));
            if (ordered <= 0) continue;
            const picked = Math.max(0, safeNumber(d.picked_quantity, 0));
            const variance = picked - ordered;
            const isAccurate = Math.abs(variance) <= 1e-4;

            totalLines += 1;
            if (isAccurate) accurateLines += 1;

            if (captureRows) {
                const pInfo = pid ? productMap.get(pid) : null;
                rows.push({
                    consolidatorNo: String(header.consolidator_no ?? `CON-${cid}`),
                    productName: pInfo?.name || `Product #${pid ?? "-"}`,
                    orderedQty: roundNum(ordered, 4),
                    pickedQty: roundNum(picked, 4),
                    variance: roundNum(variance, 4),
                    batchStatus: String(header.status ?? "-"),
                    status: isAccurate ? "Accurate" : "Discrepancy",
                });
            }
        }

        return {
            totalLines,
            accurateLines,
            pct: totalLines > 0 ? roundNum((accurateLines / totalLines) * 100, 2) : null,
            rows,
        };
    };

    const pickingCur = computePickingAccuracy(bounds.startMs, bounds.endMs, true);
    const pickingPrev = computePickingAccuracy(bounds.prevStartMs, bounds.prevEndMs, false);

    const salesOrderById = new Map<number, DirectusRecord>();
    for (const so of salesOrders.rows) {
        const id = relationId(so.order_id, ["order_id", "id"]);
        if (id) salesOrderById.set(id, so);
    }

    const computeStockingLevelAccuracy = (startMs: number, endMs: number, captureRows: boolean) => {
        let totalLines = 0;
        let accurateLines = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const d of salesOrderDetails.rows) {
            const oid = relationId(d.order_id, ["order_id", "id"]);
            const order = oid ? salesOrderById.get(oid) : null;
            if (!order) continue;
            const statusNorm = String(order.order_status ?? "").trim().toLowerCase();
            if (statusNorm === "cancelled" || statusNorm === "canceled") continue;

            if (branchFilterId && relationId(order.branch_id, ["id", "branch_id"]) !== branchFilterId) {
                continue;
            }
            const refMs = parseRecordMs(order.order_date) ?? parseRecordMs(order.created_date);
            if (refMs === undefined || refMs < startMs || refMs > endMs) continue;

            const pid = relationId(d.product_id, ["product_id", "id"]);
            if (productFilterId) {
                const pInfo = pid ? productMap.get(pid) : null;
                if (pid !== productFilterId && pInfo?.parentId !== productFilterId) continue;
            }

            const ordered = Math.max(0, safeNumber(d.ordered_quantity, 0));
            if (ordered <= 0) continue;
            const allocated = Math.max(0, safeNumber(d.allocated_quantity, 0));
            const shortfall = Math.max(0, ordered - allocated);
            const isMet = allocated >= ordered - 1e-4;

            totalLines += 1;
            if (isMet) accurateLines += 1;

            if (captureRows) {
                const pInfo = pid ? productMap.get(pid) : null;
                rows.push({
                    orderNo: String(order.order_no ?? `SO-${oid}`),
                    orderDate: textOrNull(order.order_date) || textOrNull(order.created_date),
                    orderStatus: String(order.order_status ?? "-"),
                    productName: pInfo?.name || `Product #${pid ?? "-"}`,
                    orderedQty: roundNum(ordered, 4),
                    allocatedQty: roundNum(allocated, 4),
                    shortfall: roundNum(shortfall, 4),
                    status: isMet ? "In Stock / Met" : "Shortfall",
                });
            }
        }

        return {
            totalLines,
            accurateLines,
            pct: totalLines > 0 ? roundNum((accurateLines / totalLines) * 100, 2) : null,
            rows,
        };
    };

    const stockingCur = computeStockingLevelAccuracy(bounds.startMs, bounds.endMs, true);
    const stockingPrev = computeStockingLevelAccuracy(bounds.prevStartMs, bounds.prevEndMs, false);

    const poById = new Map<number, DirectusRecord>();
    for (const po of purchaseOrders.rows) {
        const id = relationId(po.purchase_order_id, ["purchase_order_id", "id"]);
        if (id) poById.set(id, po);
    }

    const poLineById = new Map<number, DirectusRecord>();
    const poLineByPoAndProduct = new Map<string, DirectusRecord>();
    for (const line of poProducts.rows) {
        const lineId = relationId(line.purchase_order_product_id, ["purchase_order_product_id", "id"]);
        const poId = relationId(line.purchase_order_id, ["purchase_order_id", "id"]);
        const pid = relationId(line.product_id, ["product_id", "id"]);
        if (lineId) poLineById.set(lineId, line);
        if (poId && pid) poLineByPoAndProduct.set(`${poId}:${pid}`, line);
    }

    const computeReceivingAccuracy = (startMs: number, endMs: number, captureRows: boolean) => {
        const grouped = new Map<
            string,
            {
                poId: number;
                poNo: string;
                productId: number | null;
                orderedQty: number;
                receivedQty: number;
                isUnlisted: boolean;
                latestReceiptDate: string | null;
            }
        >();

        for (const r of poReceiving.rows) {
            if (parseBitBoolean(r.is_reverted)) continue;
            const poId = relationId(r.purchase_order_id, ["purchase_order_id", "id"]);
            if (!poId) continue;
            const po = poById.get(poId);
            const branchId =
                relationId(r.branch_id, ["id", "branch_id"]) ??
                (po ? relationId(po.branch_id, ["id", "branch_id"]) : null);
            if (branchFilterId && branchId !== branchFilterId) continue;

            const refRaw =
                textOrNull(r.receipt_date) ||
                textOrNull(r.received_date) ||
                (po ? textOrNull(po.warehouse_receiving_at) || textOrNull(po.date_encoded) : null);
            const refMs = parseRecordMs(refRaw);
            if (refMs === undefined || refMs < startMs || refMs > endMs) continue;

            const pid = relationId(r.product_id, ["product_id", "id"]);
            if (productFilterId) {
                const pInfo = pid ? productMap.get(pid) : null;
                if (pid !== productFilterId && pInfo?.parentId !== productFilterId) continue;
            }

            const lineId =
                relationId(r.purchase_order_line_id, ["purchase_order_product_id", "id"]) ??
                relationId(r.purchase_order_product_id, ["purchase_order_product_id", "id"]);
            const matchedLine =
                (lineId ? poLineById.get(lineId) : null) ??
                (pid ? poLineByPoAndProduct.get(`${poId}:${pid}`) : null) ??
                null;

            const isUnlisted =
                parseBitBoolean(r.is_unlisted) ||
                (matchedLine ? parseBitBoolean(matchedLine.is_unlisted) : false) ||
                !matchedLine;
            const orderedQty = matchedLine ? Math.max(0, safeNumber(matchedLine.ordered_quantity, 0)) : 0;
            const recvQty = Math.max(0, safeNumber(r.received_quantity, 0));

            const key = matchedLine
                ? `line:${relationId(matchedLine.purchase_order_product_id, ["purchase_order_product_id", "id"]) ?? `${poId}:${pid}`}`
                : `unlisted:${poId}:${pid ?? r.purchase_order_product_id}`;

            const cur = grouped.get(key);
            if (cur) {
                cur.receivedQty += recvQty;
                if (isUnlisted) cur.isUnlisted = true;
                if (refRaw && (!cur.latestReceiptDate || refRaw > cur.latestReceiptDate)) {
                    cur.latestReceiptDate = refRaw;
                }
            } else {
                grouped.set(key, {
                    poId,
                    poNo: po ? String(po.purchase_order_no ?? `PO-${poId}`) : `PO-${poId}`,
                    productId: pid,
                    orderedQty,
                    receivedQty: recvQty,
                    isUnlisted,
                    latestReceiptDate: refRaw,
                });
            }
        }

        let totalLines = 0;
        let accurateLines = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const item of grouped.values()) {
            if (!item.isUnlisted && item.orderedQty <= 0 && item.receivedQty <= 0) continue;
            const variance = item.receivedQty - item.orderedQty;
            const isAccurate = !item.isUnlisted && item.orderedQty > 0 && Math.abs(variance) <= 1e-4;
            totalLines += 1;
            if (isAccurate) accurateLines += 1;

            if (captureRows) {
                const pInfo = item.productId ? productMap.get(item.productId) : null;
                rows.push({
                    poNo: item.poNo,
                    receiptDate: item.latestReceiptDate,
                    productName: pInfo?.name || `Product #${item.productId ?? "-"}`,
                    orderedQty: roundNum(item.orderedQty, 4),
                    receivedQty: roundNum(item.receivedQty, 4),
                    variance: roundNum(variance, 4),
                    status: item.isUnlisted
                        ? "Unlisted Item"
                        : isAccurate
                          ? "Accurate"
                          : variance < 0
                            ? "Short Received"
                            : "Over Received",
                });
            }
        }

        return {
            totalLines,
            accurateLines,
            pct: totalLines > 0 ? roundNum((accurateLines / totalLines) * 100, 2) : null,
            rows,
        };
    };

    const receivingCur = computeReceivingAccuracy(bounds.startMs, bounds.endMs, true);
    const receivingPrev = computeReceivingAccuracy(bounds.prevStartMs, bounds.prevEndMs, false);

    const loadReadyTarget = resolveApprovedTargetAsOf(
        configBundle.versionsByKey.get("mfg_loading_readiness") ?? [],
        bounds.dateTo
    );
    const loadReadySlaHours =
        loadReadyTarget?.slaHours !== null &&
        loadReadyTarget?.slaHours !== undefined &&
        loadReadyTarget.slaHours > 0
            ? loadReadyTarget.slaHours
            : null;

    const computeLoadingReadiness = (startMs: number, endMs: number, captureRows: boolean) => {
        let totalBatches = 0;
        let validTimedBatches = 0;
        let onTimeBatches = 0;
        let missingAuditedTime = 0;
        let outOfOrderTimestamps = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const c of consolidators.rows) {
            if (parseBitBoolean(c.is_delete)) continue;
            if (branchFilterId && relationId(c.branch_id, ["id", "branch_id"]) !== branchFilterId) {
                continue;
            }
            const createdMs = parseRecordMs(c.created_at);
            if (createdMs === undefined || createdMs < startMs || createdMs > endMs) continue;

            totalBatches += 1;
            const statusNorm = String(c.status ?? "").trim().toLowerCase();
            const isAudited = AUDITED_CONSOLIDATOR_STATUSES.has(statusNorm);
            const auditedMs = isAudited ? parseRecordMs(c.updated_at) : undefined;

            let rowStatus = "Pending Audit";
            let elapsedHrs: number | null = null;

            if (!isAudited || auditedMs === undefined) {
                missingAuditedTime += 1;
                rowStatus = "Missing Audited Time";
            } else if (auditedMs < createdMs) {
                outOfOrderTimestamps += 1;
                rowStatus = "Out-of-Order Timestamps";
            } else {
                validTimedBatches += 1;
                elapsedHrs = roundNum((auditedMs - createdMs) / 3_600_000, 2);
                if (loadReadySlaHours !== null) {
                    if (elapsedHrs <= loadReadySlaHours) {
                        onTimeBatches += 1;
                        rowStatus = "On Time";
                    } else {
                        rowStatus = "Late";
                    }
                } else {
                    rowStatus = "SLA Not Set";
                }
            }

            if (captureRows) {
                rows.push({
                    consolidatorNo: String(c.consolidator_no ?? `CON-${c.id}`),
                    batchStatus: String(c.status ?? "-"),
                    createdAt: textOrNull(c.created_at),
                    auditedAt: isAudited ? textOrNull(c.updated_at) : null,
                    slaHours: loadReadySlaHours,
                    elapsedHours: elapsedHrs,
                    status: rowStatus,
                });
            }
        }

        const pct =
            loadReadySlaHours !== null && validTimedBatches > 0
                ? roundNum((onTimeBatches / validTimedBatches) * 100, 2)
                : null;

        return {
            totalBatches,
            validTimedBatches,
            onTimeBatches,
            missingAuditedTime,
            outOfOrderTimestamps,
            pct,
            rows,
            subMetrics: [
                {
                    label: "Validly Timed Batches",
                    value: validTimedBatches,
                    formattedValue: `${validTimedBatches} of ${totalBatches}`,
                },
                {
                    label: "Missing Audited Time",
                    value: missingAuditedTime,
                    formattedValue: String(missingAuditedTime),
                },
                {
                    label: "Out-of-Order Timestamps",
                    value: outOfOrderTimestamps,
                    formattedValue: String(outOfOrderTimestamps),
                },
            ],
        };
    };

    const loadReadyCur = computeLoadingReadiness(bounds.startMs, bounds.endMs, true);
    const loadReadyPrev = computeLoadingReadiness(bounds.prevStartMs, bounds.prevEndMs, false);
    addExclusion(
        "mfg_loading_readiness",
        "Batches missing audited timestamp",
        loadReadyCur.missingAuditedTime
    );
    addExclusion(
        "mfg_loading_readiness",
        "Batches with out-of-order timestamps",
        loadReadyCur.outOfOrderTimestamps
    );

    // =========================================================================
    // Trends & Pareto Series (Per-KPI Bucketed Trends + Stepped Targets)
    // =========================================================================
    const buckets = buildTrendBuckets(bounds.dateFrom, bounds.dateTo, timeZone);
    const outputComparison: ManufacturingOutputComparisonPoint[] = [];

    const bucketProdStats = buckets.map((bucket) => {
        const bCohort = filterCohortJobOrders(
            bucket.startMs,
            bucket.endMs,
            bucket.startDate,
            bucket.endDate
        );
        const bStats = computeProductionStats(bCohort, bucket.startMs, bucket.endMs, false);
        outputComparison.push({
            label: bucket.label,
            plannedQty: roundNum(bStats.totalPlannedBase, 2),
            goodQty: roundNum(bStats.totalGoodPassedBase, 2),
            rejectedQty: roundNum(bStats.totalRejectedAndScrap, 2),
        });
        return { bucket, bStats };
    });

    const buildMfgTrend = (
        calculationKey: string,
        evaluator: (
            bucket: (typeof buckets)[number],
            bStats: (typeof bucketProdStats)[number]["bStats"]
        ) => { actual: number | null; numerator?: number | null; denominator?: number | null }
    ): KpiTrendPoint[] => {
        const reg = getRegistryEntry(calculationKey);
        const versions = configBundle.versionsByKey.get(calculationKey) ?? [];
        const rawPoints = bucketProdStats.map(({ bucket, bStats }) => {
            const s = evaluator(bucket, bStats);
            return {
                bucketKey: bucket.bucketKey,
                label: bucket.label,
                bucketEndDate: bucket.endDate,
                actual: s.actual,
                numerator: s.numerator ?? null,
                denominator: s.denominator ?? null,
            };
        });
        return attachSteppedTargetsToTrend(
            rawPoints,
            versions,
            reg?.targetType ?? "NUMERIC_MIN"
        );
    };

    const trendsByKey = new Map<string, KpiTrendPoint[]>();

    const pppaTrend = buildMfgTrend("mfg_pppa", (_b, bStats) => ({
        actual: bStats.pppaPct,
        numerator: roundNum(bStats.totalPppaGoodBase, 2),
        denominator: roundNum(bStats.totalPlannedBase, 2),
    }));
    trendsByKey.set("mfg_pppa", pppaTrend);
    trendsByKey.set(
        "mfg_oee",
        buildMfgTrend("mfg_oee", (_b, bStats) => ({ actual: bStats.oeePct }))
    );
    trendsByKey.set(
        "mfg_production_yield",
        buildMfgTrend("mfg_production_yield", (_b, bStats) => ({
            actual: bStats.yieldPct,
            numerator: roundNum(bStats.totalGoodPassedBase, 2),
            denominator: roundNum(bStats.totalProducedBase, 2),
        }))
    );
    trendsByKey.set(
        "mfg_labor_productivity",
        buildMfgTrend("mfg_labor_productivity", (_b, bStats) => ({
            actual: bStats.laborProd,
            numerator: roundNum(bStats.totalGoodPassedBase, 2),
            denominator: roundNum(bStats.totalLaborHours, 2),
        }))
    );
    trendsByKey.set(
        "mfg_material_variance",
        buildMfgTrend("mfg_material_variance", (b) => {
            const s = computeMaterialVariance(b.startMs, b.endMs, false);
            return {
                actual: s.grossPct,
                numerator: roundNum(s.totalAbsDiff, 2),
                denominator: roundNum(s.totalTheoretical, 2),
            };
        })
    );
    trendsByKey.set(
        "mfg_rejection_rate",
        buildMfgTrend("mfg_rejection_rate", (_b, bStats) => ({
            actual: bStats.rejectionPct,
            numerator: roundNum(bStats.totalRejectedAndScrap, 2),
            denominator: roundNum(bStats.totalProducedBase, 2),
        }))
    );
    trendsByKey.set(
        "mfg_equipment_availability",
        buildMfgTrend("mfg_equipment_availability", (_b, bStats) => ({
            actual:
                bStats.availabilityRatio !== null ? roundNum(bStats.availabilityRatio * 100, 2) : null,
            numerator: roundNum(bStats.unifiedRunHours, 2),
            denominator: roundNum(bStats.totalPlannedRunHours, 2),
        }))
    );
    trendsByKey.set(
        "mfg_unplanned_downtime_rate",
        buildMfgTrend("mfg_unplanned_downtime_rate", (_b, bStats) => ({
            actual:
                bStats.totalPlannedRunHours > 0
                    ? roundNum(
                        (bStats.totalMergedClippedDowntimeHrs / bStats.totalPlannedRunHours) * 100,
                        2
                    )
                    : null,
            numerator: roundNum(bStats.totalMergedClippedDowntimeHrs, 2),
            denominator: roundNum(bStats.totalPlannedRunHours, 2),
        }))
    );
    trendsByKey.set(
        "mfg_mtbf",
        buildMfgTrend("mfg_mtbf", (b) => {
            const s = computeReliability(b.startMs, b.endMs, false);
            return { actual: s.mtbf, denominator: s.failureCount };
        })
    );
    trendsByKey.set(
        "mfg_mttr",
        buildMfgTrend("mfg_mttr", (b) => {
            const s = computeReliability(b.startMs, b.endMs, false);
            return {
                actual: s.mttr,
                numerator: roundNum(s.totalClosedRepairHrs, 2),
                denominator: s.closedRepairCount,
            };
        })
    );
    trendsByKey.set(
        "mfg_yield_clean_commit_rate",
        buildMfgTrend("mfg_yield_clean_commit_rate", (b) => {
            const s = computeYieldCommitRate(b.startMs, b.endMs, false);
            return { actual: s.pct, numerator: s.clean, denominator: s.total };
        })
    );
    trendsByKey.set(
        "mfg_lot_transfer_clean_posting_rate",
        buildMfgTrend("mfg_lot_transfer_clean_posting_rate", (b) => {
            const s = computeLotTransferCleanRate(b.startMs, b.endMs, false);
            return { actual: s.pct, numerator: s.clean, denominator: s.total };
        })
    );
    trendsByKey.set(
        "mfg_posting_timeliness",
        buildMfgTrend("mfg_posting_timeliness", (b) => {
            const s = computePostingTimeliness(b.startMs, b.endMs, false);
            return { actual: s.pct, numerator: s.totalOnTime, denominator: s.totalDue };
        })
    );
    trendsByKey.set(
        "mfg_pi_count_accuracy",
        buildMfgTrend("mfg_pi_count_accuracy", (b) => {
            const s = computePiAccuracy(b.startMs, b.endMs, false);
            return { actual: s.pct, numerator: s.matchedLines, denominator: s.totalLines };
        })
    );
    trendsByKey.set(
        "mfg_picking_accuracy",
        buildMfgTrend("mfg_picking_accuracy", (b) => {
            const s = computePickingAccuracy(b.startMs, b.endMs, false);
            return { actual: s.pct, numerator: s.accurateLines, denominator: s.totalLines };
        })
    );
    trendsByKey.set(
        "mfg_stocking_level_accuracy",
        buildMfgTrend("mfg_stocking_level_accuracy", (b) => {
            const s = computeStockingLevelAccuracy(b.startMs, b.endMs, false);
            return { actual: s.pct, numerator: s.accurateLines, denominator: s.totalLines };
        })
    );
    trendsByKey.set(
        "mfg_receiving_accuracy",
        buildMfgTrend("mfg_receiving_accuracy", (b) => {
            const s = computeReceivingAccuracy(b.startMs, b.endMs, false);
            return { actual: s.pct, numerator: s.accurateLines, denominator: s.totalLines };
        })
    );
    trendsByKey.set(
        "mfg_loading_readiness",
        buildMfgTrend("mfg_loading_readiness", (b) => {
            const s = computeLoadingReadiness(b.startMs, b.endMs, false);
            return { actual: s.pct, numerator: s.onTimeBatches, denominator: s.validTimedBatches };
        })
    );

    // Rejection Pareto from qa_jo_inspection_logs
    const rejParetoMap = new Map<string, { count: number; value: number }>();
    for (const log of qaLogs.rows) {
        const ms = parseUtc(log.inspected_at)?.getTime();
        if (ms === undefined || ms < bounds.startMs || ms > bounds.endMs) continue;
        const rejQty = Math.max(0, safeNumber(log.rejected_quantity, 0));
        if (rejQty <= 0) continue;
        const jid = relationId(log.job_order_id, ["job_order_id", "id"]);
        const jo = jid ? joById.get(jid) : null;
        if (jo && !matchesJoDimensions(jo)) continue;
        const rid = relationId(log.rejection_reason_id, ["id", "rejection_reason_id"]);
        const label = (rid ? reasonNameMap.get(rid) : null) || "Unspecified Rejection";
        const cur = rejParetoMap.get(label) ?? { count: 0, value: 0 };
        cur.count += 1;
        cur.value += rejQty;
        rejParetoMap.set(label, cur);
    }
    const rejectionPareto = buildPareto(rejParetoMap);

    // =========================================================================
    // Assemble All 18 KPI Cards via Registry + Approved DB Target Overlay
    // =========================================================================
    const makeCard = (
        calculationKey: string,
        opts: {
            actualValue: number | null;
            previousValue: number | null;
            numerator: number | null;
            denominator: number | null;
            numeratorLabel: string | null;
            denominatorLabel: string | null;
            dataError?: string | null;
            missingRuleLabel?: string | null;
            subMetrics?: KpiSubMetric[];
            unitOverride?: string | null;
        }
    ): KpiCardResult => {
        const reg = getRegistryEntry(calculationKey)!;
        const def = configBundle.definitionsByKey.get(calculationKey) ?? null;
        const versions = configBundle.versionsByKey.get(calculationKey) ?? [];
        const activeTarget = resolveApprovedTargetAsOf(versions, bounds.dateTo);
        return buildKpiCardResult({
            registry: reg,
            definition: def,
            targetVersion: activeTarget,
            compareMode: filters.compareMode,
            activeNonDateFilters,
            dataFreshnessUtc,
            exclusionsCount: (exclusionsByKey.get(calculationKey) ?? []).reduce(
                (acc, x) => acc + x.count,
                0
            ),
            ...opts,
        });
    };

    const prodError = jobOrders.error || yieldLedger.error;
    const engError = maintenance.error || routes.error;

    const pppaCard = makeCard("mfg_pppa", {
        actualValue: prodError ? null : prodCur.pppaPct,
        previousValue: prodError ? null : prodPrev.pppaPct,
        numerator: prodError ? null : roundNum(prodCur.totalPppaGoodBase, 2),
        denominator: prodError ? null : roundNum(prodCur.totalPlannedBase, 2),
        numeratorLabel: "QA-Passed Good Output",
        denominatorLabel: "Planned Target Quantity",
        dataError: prodError,
    });

    const productionCards: KpiCardResult[] = [
        pppaCard,
        makeCard("mfg_oee", {
            actualValue: prodError || routes.error || workCenters.error ? null : prodCur.oeePct,
            previousValue: prodError || routes.error || workCenters.error ? null : prodPrev.oeePct,
            numerator: prodError ? null : roundNum(prodCur.unifiedRunHours, 2),
            denominator: prodError ? null : roundNum(prodCur.totalPlannedRunHours, 2),
            numeratorLabel: "Unified Run Hours",
            denominatorLabel: "Planned Run Hours",
            dataError: prodError || routes.error || workCenters.error,
            subMetrics: [
                {
                    label: "Availability",
                    value: prodCur.availabilityRatio !== null ? roundNum(prodCur.availabilityRatio * 100, 1) : null,
                    formattedValue:
                        prodCur.availabilityRatio !== null
                            ? `${roundNum(prodCur.availabilityRatio * 100, 1)}%`
                            : "-",
                },
                {
                    label: "Performance",
                    value: prodCur.performanceRatio !== null ? roundNum(prodCur.performanceRatio * 100, 1) : null,
                    formattedValue:
                        prodCur.performanceRatio !== null
                            ? `${roundNum(prodCur.performanceRatio * 100, 1)}%`
                            : "-",
                },
                {
                    label: "Quality",
                    value: prodCur.qualityRatio !== null ? roundNum(prodCur.qualityRatio * 100, 1) : null,
                    formattedValue:
                        prodCur.qualityRatio !== null
                            ? `${roundNum(prodCur.qualityRatio * 100, 1)}%`
                            : "-",
                },
            ],
        }),
        makeCard("mfg_production_yield", {
            actualValue: prodError ? null : prodCur.yieldPct,
            previousValue: prodError ? null : prodPrev.yieldPct,
            numerator: prodError ? null : roundNum(prodCur.totalGoodPassedBase, 2),
            denominator: prodError ? null : roundNum(prodCur.totalProducedBase, 2),
            numeratorLabel: "Good Output",
            denominatorLabel: "Total Output (Good + Reject + Scrap)",
            dataError: prodError,
        }),
        makeCard("mfg_labor_productivity", {
            actualValue: prodError || routeOps.error ? null : prodCur.laborProd,
            previousValue: prodError || routeOps.error ? null : prodPrev.laborProd,
            numerator: prodError ? null : roundNum(prodCur.totalGoodPassedBase, 2),
            denominator: routeOps.error ? null : roundNum(prodCur.totalLaborHours, 2),
            numeratorLabel: "Good Output",
            denominatorLabel: "Direct Labor Hours",
            dataError: prodError || routeOps.error,
        }),
        makeCard("mfg_material_variance", {
            actualValue: bomConsumage.error || yieldLedger.error ? null : matVarCur.grossPct,
            previousValue: bomConsumage.error || yieldLedger.error ? null : matVarPrev.grossPct,
            numerator: bomConsumage.error ? null : roundNum(matVarCur.totalAbsDiff, 3),
            denominator: bomConsumage.error ? null : roundNum(matVarCur.totalTheoretical, 3),
            numeratorLabel: "Gross Absolute Variance",
            denominatorLabel: "Theoretical BOM Quantity",
            dataError: bomConsumage.error || yieldLedger.error,
            subMetrics: [
                {
                    label: "Net Signed Variance",
                    value: matVarCur.netPct,
                    formattedValue:
                        matVarCur.netPct !== null
                            ? `${matVarCur.netPct > 0 ? "+" : ""}${matVarCur.netPct.toFixed(2)}%`
                            : "-",
                },
            ],
        }),
        makeCard("mfg_rejection_rate", {
            actualValue: prodError ? null : prodCur.rejectionPct,
            previousValue: prodError ? null : prodPrev.rejectionPct,
            numerator: prodError ? null : roundNum(prodCur.totalRejectedAndScrap, 2),
            denominator: prodError ? null : roundNum(prodCur.totalProducedBase, 2),
            numeratorLabel: "Rejected + Scrap Quantity",
            denominatorLabel: "Total Produced Quantity",
            dataError: prodError,
        }),
    ];

    const engineeringCards: KpiCardResult[] = [
        makeCard("mfg_equipment_availability", {
            actualValue: engError ? null : equipAvailPct,
            previousValue: engError ? null : equipAvailPrevPct,
            numerator: engError ? null : roundNum(prodCur.unifiedRunHours, 2),
            denominator: engError ? null : roundNum(prodCur.totalPlannedRunHours, 2),
            numeratorLabel: "Available Run Hours",
            denominatorLabel: "Scheduled Run Hours",
            dataError: engError,
        }),
        makeCard("mfg_unplanned_downtime_rate", {
            actualValue: engError ? null : downtimeRatePct,
            previousValue: engError ? null : downtimeRatePrevPct,
            numerator: engError ? null : roundNum(prodCur.totalMergedClippedDowntimeHrs, 2),
            denominator: engError ? null : roundNum(prodCur.totalPlannedRunHours, 2),
            numeratorLabel: "Merged Unplanned Downtime (hrs)",
            denominatorLabel: "Scheduled Production Hours",
            dataError: engError,
        }),
        makeCard("mfg_mtbf", {
            actualValue: engError ? null : relCur.mtbf,
            previousValue: engError ? null : relPrev.mtbf,
            numerator: engError ? null : roundNum(relCur.operatingHours, 2),
            denominator: engError ? null : relCur.failureCount,
            numeratorLabel: "Operating Run Hours",
            denominatorLabel: "Unplanned Failure Count",
            dataError: engError,
        }),
        makeCard("mfg_mttr", {
            actualValue: maintenance.error ? null : relCur.mttr,
            previousValue: maintenance.error ? null : relPrev.mttr,
            numerator: maintenance.error ? null : roundNum(relCur.totalClosedRepairHrs, 2),
            denominator: maintenance.error ? null : relCur.closedRepairCount,
            numeratorLabel: "Total Closed Repair Hours",
            denominatorLabel: "Completed Unplanned Repairs",
            dataError: maintenance.error,
        }),
    ];

    const adminCards: KpiCardResult[] = [
        makeCard("mfg_yield_clean_commit_rate", {
            actualValue: yieldLedger.error ? null : yieldCommitCur.pct,
            previousValue: yieldLedger.error ? null : yieldCommitPrev.pct,
            numerator: yieldLedger.error ? null : yieldCommitCur.clean,
            denominator: yieldLedger.error ? null : yieldCommitCur.total,
            numeratorLabel: "Clean Committed Yield Rows",
            denominatorLabel: "Attempted Yield Commits",
            dataError: yieldLedger.error,
        }),
        makeCard("mfg_lot_transfer_clean_posting_rate", {
            actualValue: lotTransfers.error ? null : ltCleanCur.pct,
            previousValue: lotTransfers.error ? null : ltCleanPrev.pct,
            numerator: lotTransfers.error ? null : ltCleanCur.clean,
            denominator: lotTransfers.error ? null : ltCleanCur.total,
            numeratorLabel: "Clean Posted Lot Transfers",
            denominatorLabel: "Submitted / Posted Transfers (Excl. Reversals)",
            dataError: lotTransfers.error,
        }),
        makeCard("mfg_posting_timeliness", {
            actualValue:
                !anyPostSlaConfigured || (stockAdj.error && lotTransfers.error && piHeaders.error)
                    ? null
                    : postTimeCur.pct,
            previousValue: !anyPostSlaConfigured ? null : postTimePrev.pct,
            numerator: anyPostSlaConfigured ? postTimeCur.totalOnTime : null,
            denominator: anyPostSlaConfigured ? postTimeCur.totalDue : null,
            numeratorLabel: "Documents Posted Within SLA",
            denominatorLabel: "Documents Due in Period (Incl. Open Overdue)",
            missingRuleLabel: !anyPostSlaConfigured ? "SLA Not Configured" : null,
            subMetrics: postTimeCur.subMetrics,
            dataError: stockAdj.error && lotTransfers.error && piHeaders.error ? stockAdj.error : null,
        }),
        makeCard("mfg_pi_count_accuracy", {
            actualValue: piHeaders.error || piDetails.error ? null : piAccCur.pct,
            previousValue: piHeaders.error || piDetails.error ? null : piAccPrev.pct,
            numerator: piHeaders.error || piDetails.error ? null : piAccCur.matchedLines,
            denominator: piHeaders.error || piDetails.error ? null : piAccCur.totalLines,
            numeratorLabel: "Zero-Variance Detail Lines",
            denominatorLabel: "Total Counted Detail Lines",
            dataError: piHeaders.error || piDetails.error,
        }),
    ];

    const warehouseCards: KpiCardResult[] = [
        makeCard("mfg_picking_accuracy", {
            actualValue: consolidators.error || consolidatorDetails.error ? null : pickingCur.pct,
            previousValue: consolidators.error || consolidatorDetails.error ? null : pickingPrev.pct,
            numerator: consolidators.error || consolidatorDetails.error ? null : pickingCur.accurateLines,
            denominator: consolidators.error || consolidatorDetails.error ? null : pickingCur.totalLines,
            numeratorLabel: "Accurate Picked SKU Lines",
            denominatorLabel: "Total Picked SKU Lines",
            dataError: consolidators.error || consolidatorDetails.error,
        }),
        makeCard("mfg_stocking_level_accuracy", {
            actualValue: salesOrders.error || salesOrderDetails.error ? null : stockingCur.pct,
            previousValue: salesOrders.error || salesOrderDetails.error ? null : stockingPrev.pct,
            numerator: salesOrders.error || salesOrderDetails.error ? null : stockingCur.accurateLines,
            denominator: salesOrders.error || salesOrderDetails.error ? null : stockingCur.totalLines,
            numeratorLabel: "Fully Allocated Order SKU Lines",
            denominatorLabel: "Total Order SKU Lines",
            dataError: salesOrders.error || salesOrderDetails.error,
        }),
        makeCard("mfg_receiving_accuracy", {
            actualValue:
                purchaseOrders.error || poProducts.error || poReceiving.error
                    ? null
                    : receivingCur.pct,
            previousValue:
                purchaseOrders.error || poProducts.error || poReceiving.error
                    ? null
                    : receivingPrev.pct,
            numerator:
                purchaseOrders.error || poProducts.error || poReceiving.error
                    ? null
                    : receivingCur.accurateLines,
            denominator:
                purchaseOrders.error || poProducts.error || poReceiving.error
                    ? null
                    : receivingCur.totalLines,
            numeratorLabel: "Accurate Received PO Lines",
            denominatorLabel: "Total Received PO Lines",
            dataError: purchaseOrders.error || poProducts.error || poReceiving.error,
        }),
        makeCard("mfg_loading_readiness", {
            actualValue: consolidators.error ? null : loadReadyCur.pct,
            previousValue: consolidators.error ? null : loadReadyPrev.pct,
            numerator: consolidators.error ? null : loadReadyCur.onTimeBatches,
            denominator: consolidators.error ? null : loadReadyCur.validTimedBatches,
            numeratorLabel: "On-Time Audited Batches",
            denominatorLabel: "Validly Timed Audited Batches",
            missingRuleLabel:
                loadReadySlaHours === null ? "Loading Readiness SLA Hours not configured" : null,
            subMetrics: loadReadyCur.subMetrics,
            dataError: consolidators.error,
        }),
    ];

    const allCards = [...productionCards, ...engineeringCards, ...adminCards, ...warehouseCards];
    const healthSummary = summarizeKpiHealth(allCards);

    const buildDeptScore = (department: string, groupCards: KpiCardResult[]): ManufacturingDepartmentScore => {
        const s = summarizeKpiHealth(groupCards);
        return {
            department,
            achieved: s.achieved,
            warning: s.warning,
            missed: s.missed,
            notConfigured: s.notConfigured,
            noData: s.noData,
            total: s.totalKpis,
        };
    };

    const departmentScores: ManufacturingDepartmentScore[] = [
        buildDeptScore("Production", productionCards),
        buildDeptScore("Engineering & Maintenance", engineeringCards),
        buildDeptScore("Manufacturing Admin", adminCards),
        buildDeptScore("Warehouse & Fulfillment", warehouseCards),
    ];

    // Add threshold-breach alerts into Exceptions
    for (const card of allCards) {
        if (card.status === "missed") {
            exceptions.push({
                id: `breach-${card.calculationKey}`,
                category: "Target Missed",
                kpiCode: card.kpiCode,
                referenceNo: card.displayName,
                description: `Actual ${card.formattedActual} missed approved target ${card.formattedTarget} (variance ${card.formattedVariance}).`,
                severity: "Critical",
                occurredAt: dataFreshnessUtc,
                status: "Missed Target",
            });
        }
    }

    const scorecardRows: ManufacturingScorecardRow[] = allCards.map((c) => ({
        calculationKey: c.calculationKey,
        kpiCode: c.kpiCode,
        displayName: c.displayName,
        departmentGroup: c.departmentGroup,
        actualValue: c.actualValue,
        formattedActual: c.formattedActual,
        targetValue: c.targetValue,
        formattedTarget: c.formattedTarget,
        varianceValue: c.varianceValue,
        formattedVariance: c.formattedVariance,
        previousValue: c.previousValue,
        formattedPrevious: c.formattedPrevious,
        status: c.status,
        statusLabel: c.statusLabel,
        ownerName: c.ownerName || "-",
        frequency: c.frequency,
        scopeNote: c.scopeNote || "All active filters",
    }));

    const payload: ManufacturingKpiPayload = {
        section,
        filters,
        timeZone,
        dataFreshnessUtc,
        configError: configBundle.configError,
        sectionErrors,
        motherKpi: pppaCard,
        healthSummary,
        departmentScores,
        cards: allCards,
        productionCards,
        engineeringCards,
        adminCards,
        warehouseCards,
        pppaTrend,
        outputComparison,
        downtimePareto: relCur.downtimePareto,
        rejectionPareto,
        exceptions,
        scorecardRows,
    };

    return {
        payload,
        detailData: {
            jobOrderRows: prodCur.jobOrderRows,
            downtimeRows: relCur.rows,
            yieldCommitRows: yieldCommitCur.rows,
            lotTransferRows: ltCleanCur.rows,
            timelinessRows: postTimeCur.rows,
            piLineRows: piAccCur.rows,
            materialVarRows: matVarCur.rows,
            pickingRows: pickingCur.rows,
            stockingRows: stockingCur.rows,
            receivingRows: receivingCur.rows,
            loadingReadinessRows: loadReadyCur.rows,
            trendsByKey,
            exclusionsByKey,
        },
    };
}

export async function buildManufacturingKpiReport(
    searchParams: URLSearchParams,
    signal?: AbortSignal
): Promise<ManufacturingKpiPayload> {
    const timeZone = await fetchConfiguredTimeZone();
    const { filters, bounds, section, bypassCache } = parseFilters(searchParams, timeZone);

    const cacheKey = `mfg:${JSON.stringify({ filters, timeZone })}`;
    if (!bypassCache) {
        const cached = getCachedSummary<InternalMfgComputeResult>(cacheKey);
        if (cached) {
            return { ...cached.payload, section };
        }
    }

    const computed = await computeManufacturingInternal(filters, bounds, section, timeZone, signal);
    setCachedSummary(cacheKey, computed, 30_000);
    return computed.payload;
}

export async function buildManufacturingKpiDetail(
    calculationKey: string,
    searchParams: URLSearchParams,
    signal?: AbortSignal
): Promise<KpiDrilldownPayload> {
    const entry = getRegistryEntry(calculationKey);
    if (!entry || entry.dashboardType !== "MANUFACTURING") {
        throw new Error(`Unknown Manufacturing KPI key: ${calculationKey}`);
    }

    const timeZone = await fetchConfiguredTimeZone();
    const { filters, bounds, bypassCache } = parseFilters(searchParams, timeZone);
    const cacheKey = `mfg:${JSON.stringify({ filters, timeZone })}`;

    let computed = !bypassCache ? getCachedSummary<InternalMfgComputeResult>(cacheKey) : null;
    if (!computed) {
        computed = await computeManufacturingInternal(filters, bounds, "summary", timeZone, signal);
        setCachedSummary(cacheKey, computed, 30_000);
    }

    const kpi = computed.payload.cards.find((c) => c.calculationKey === calculationKey);
    if (!kpi) {
        throw new Error(`KPI result not found for ${calculationKey}`);
    }

    const { detailData } = computed;
    const trend = detailData.trendsByKey.get(calculationKey) ?? [];
    const exclusions = detailData.exclusionsByKey.get(calculationKey) ?? [];

    switch (calculationKey) {
        case "mfg_material_variance":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Top Material Consumption Variances",
                breakdown: detailData.materialVarRows.slice(0, 10).map((r) => ({
                    label: String(r.materialName ?? "-"),
                    actual: numberOrNull(r.variancePct),
                    formattedActual: r.variancePct !== null ? `${r.variancePct}%` : "-",
                    numerator: numberOrNull(r.signedVariance),
                    denominator: numberOrNull(r.theoreticalQty),
                })),
                columns: [
                    { key: "jobOrderNo", label: "Job Order", type: "text" },
                    { key: "materialName", label: "Material", type: "text" },
                    { key: "theoreticalQty", label: "Theoretical Qty", type: "number" },
                    { key: "consumedQty", label: "Actual Consumed", type: "number" },
                    { key: "signedVariance", label: "Variance Qty", type: "number" },
                    { key: "variancePct", label: "Variance %", type: "percent" },
                    { key: "reason", label: "Reason", type: "text" },
                    { key: "loggedAt", label: "Logged At", type: "datetime" },
                ],
                rows: detailData.materialVarRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "mfg_unplanned_downtime_rate":
        case "mfg_mtbf":
        case "mfg_mttr":
        case "mfg_equipment_availability":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Unplanned Downtime by Category (hrs)",
                breakdown: computed.payload.downtimePareto.map((p) => ({
                    label: p.category,
                    actual: p.hoursOrQty,
                    formattedActual: `${p.hoursOrQty} hrs`,
                    numerator: p.count,
                    denominator: null,
                })),
                columns: [
                    { key: "episodeId", label: "Episode", type: "text" },
                    { key: "assetName", label: "Equipment / Asset", type: "text" },
                    { key: "breakdownCategory", label: "Category", type: "text" },
                    { key: "rootCause", label: "Root Cause", type: "text" },
                    { key: "technician", label: "Technician", type: "text" },
                    { key: "startedAt", label: "Started At", type: "datetime" },
                    { key: "endedAt", label: "Ended At", type: "datetime" },
                    { key: "repairHours", label: "Repair (hrs)", type: "number" },
                    { key: "status", label: "Status", type: "status" },
                ],
                rows: detailData.downtimeRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "mfg_yield_clean_commit_rate":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Yield Ledger Commit Integrity",
                breakdown: [
                    {
                        label: "Clean",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Not Clean",
                        actual:
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0,
                        formattedActual: String(
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0
                        ),
                        numerator: null,
                        denominator: null,
                    },
                ],
                columns: [
                    { key: "ledgerId", label: "Ledger ID", type: "text" },
                    { key: "jobOrderNo", label: "Job Order", type: "text" },
                    { key: "commitStatus", label: "Commit Status", type: "text" },
                    { key: "hasRecoveryError", label: "Recovery Error", type: "text" },
                    { key: "loggedAt", label: "Logged At", type: "datetime" },
                    { key: "status", label: "Result", type: "status" },
                ],
                rows: detailData.yieldCommitRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "mfg_lot_transfer_clean_posting_rate":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Lot Transfer Posting Integrity",
                breakdown: [
                    {
                        label: "Clean",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Not Clean",
                        actual:
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0,
                        formattedActual: String(
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0
                        ),
                        numerator: null,
                        denominator: null,
                    },
                ],
                columns: [
                    { key: "requestNo", label: "Transfer No", type: "text" },
                    { key: "transferStatus", label: "Transfer Status", type: "text" },
                    { key: "postingError", label: "Posting Error", type: "text" },
                    { key: "reconciliationRequired", label: "Recon Flag", type: "text" },
                    { key: "wasReversed", label: "Reversed", type: "text" },
                    { key: "postedAt", label: "Posted At", type: "datetime" },
                    { key: "status", label: "Result", type: "status" },
                ],
                rows: detailData.lotTransferRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "mfg_posting_timeliness":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "On-Time Rate by Document Type",
                breakdown: (kpi.subMetrics ?? []).map((sm) => ({
                    label: sm.label,
                    actual: sm.value,
                    formattedActual: sm.formattedValue,
                    numerator: null,
                    denominator: null,
                })),
                columns: [
                    { key: "docType", label: "Document Type", type: "text" },
                    { key: "docNo", label: "Document No", type: "text" },
                    { key: "startAt", label: "Start Time", type: "datetime" },
                    { key: "completedAt", label: "Posted / Committed", type: "datetime" },
                    { key: "slaHours", label: "SLA (hrs)", type: "number" },
                    { key: "elapsedHours", label: "Elapsed (hrs)", type: "number" },
                    { key: "status", label: "Timeliness", type: "status" },
                ],
                rows: detailData.timelinessRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "mfg_pi_count_accuracy":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Physical Inventory Line Accuracy",
                breakdown: [
                    {
                        label: "Matched Lines",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Variance Lines",
                        actual:
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0,
                        formattedActual: String(
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0
                        ),
                        numerator: null,
                        denominator: null,
                    },
                ],
                columns: [
                    { key: "piNo", label: "PI Sheet", type: "text" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "batchNo", label: "Batch", type: "text" },
                    { key: "systemCount", label: "System Count", type: "number" },
                    { key: "physicalCount", label: "Physical Count", type: "number" },
                    { key: "variance", label: "Variance", type: "number" },
                    { key: "committedAt", label: "Committed At", type: "datetime" },
                    { key: "status", label: "Accuracy", type: "status" },
                ],
                rows: detailData.piLineRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "mfg_picking_accuracy":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Picking SKU Line Accuracy",
                breakdown: [
                    {
                        label: "Accurate Lines",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Discrepancy Lines",
                        actual:
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0,
                        formattedActual: String(
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0
                        ),
                        numerator: null,
                        denominator: null,
                    },
                ],
                columns: [
                    { key: "consolidatorNo", label: "Consolidator No", type: "text" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "orderedQty", label: "Ordered Qty", type: "number" },
                    { key: "pickedQty", label: "Picked Qty", type: "number" },
                    { key: "variance", label: "Variance", type: "number" },
                    { key: "batchStatus", label: "Batch Status", type: "text" },
                    { key: "status", label: "Accuracy", type: "status" },
                ],
                rows: detailData.pickingRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "mfg_stocking_level_accuracy":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Order Line Stock Allocation",
                breakdown: [
                    {
                        label: "Fully Allocated",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Shortfall Lines",
                        actual:
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0,
                        formattedActual: String(
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0
                        ),
                        numerator: null,
                        denominator: null,
                    },
                ],
                columns: [
                    { key: "orderNo", label: "Sales Order", type: "text" },
                    { key: "orderDate", label: "Order Date", type: "date" },
                    { key: "orderStatus", label: "Order Status", type: "text" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "orderedQty", label: "Ordered Qty", type: "number" },
                    { key: "allocatedQty", label: "Allocated Qty", type: "number" },
                    { key: "shortfall", label: "Shortfall", type: "number" },
                    { key: "status", label: "Stock Level", type: "status" },
                ],
                rows: detailData.stockingRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "mfg_receiving_accuracy":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Purchase Order Receiving Accuracy",
                breakdown: [
                    {
                        label: "Accurate PO Lines",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Discrepancy / Unlisted",
                        actual:
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0,
                        formattedActual: String(
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0
                        ),
                        numerator: null,
                        denominator: null,
                    },
                ],
                columns: [
                    { key: "poNo", label: "PO No", type: "text" },
                    { key: "receiptDate", label: "Receipt Date", type: "date" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "orderedQty", label: "Ordered Qty", type: "number" },
                    { key: "receivedQty", label: "Received Qty", type: "number" },
                    { key: "variance", label: "Variance", type: "number" },
                    { key: "status", label: "Accuracy", type: "status" },
                ],
                rows: detailData.receivingRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "mfg_loading_readiness":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Consolidation Batch Audit Timeliness",
                breakdown: [
                    {
                        label: "On Time",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Late",
                        actual:
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0,
                        formattedActual: String(
                            kpi.denominator !== null && kpi.numerator !== null
                                ? kpi.denominator - kpi.numerator
                                : 0
                        ),
                        numerator: null,
                        denominator: null,
                    },
                ],
                columns: [
                    { key: "consolidatorNo", label: "Consolidator No", type: "text" },
                    { key: "batchStatus", label: "Batch Status", type: "text" },
                    { key: "createdAt", label: "Created At", type: "datetime" },
                    { key: "auditedAt", label: "Audited At", type: "datetime" },
                    { key: "slaHours", label: "SLA (hrs)", type: "number" },
                    { key: "elapsedHours", label: "Elapsed (hrs)", type: "number" },
                    { key: "status", label: "Readiness", type: "status" },
                ],
                rows: detailData.loadingReadinessRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        default:
            // PPPA, OEE, Yield, Labor Productivity, Rejection Rate
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Job Order Performance Breakdown",
                breakdown: detailData.jobOrderRows.slice(0, 10).map((r) => ({
                    label: String(r.jobOrderNo ?? "-"),
                    actual:
                        calculationKey === "mfg_production_yield"
                            ? numberOrNull(r.yieldPct)
                            : numberOrNull(r.attainmentPct),
                    formattedActual:
                        calculationKey === "mfg_production_yield"
                            ? r.yieldPct !== null
                                ? `${r.yieldPct}%`
                                : "-"
                            : r.attainmentPct !== null
                              ? `${r.attainmentPct}%`
                              : "-",
                    numerator: numberOrNull(r.goodQty),
                    denominator: numberOrNull(r.plannedQty),
                })),
                columns: [
                    { key: "jobOrderNo", label: "Job Order", type: "text" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "workCenter", label: "Work Center", type: "text" },
                    { key: "shift", label: "Shift", type: "text" },
                    { key: "status", label: "Status", type: "status" },
                    { key: "plannedQty", label: "Planned Qty", type: "number" },
                    { key: "goodQty", label: "Good Qty", type: "number" },
                    { key: "rejectedQty", label: "Rejected / Scrap", type: "number" },
                    { key: "attainmentPct", label: "Attainment %", type: "percent" },
                    { key: "yieldPct", label: "Yield %", type: "percent" },
                    { key: "laborHours", label: "Labor (hrs)", type: "number" },
                    { key: "unitCost", label: "Unit Cost", type: "currency" },
                    { key: "completedAt", label: "Completed At", type: "datetime" },
                ],
                rows: detailData.jobOrderRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };
    }
}

export async function buildManufacturingFilterCatalog(
    signal?: AbortSignal
): Promise<ManufacturingFilterCatalog> {
    const [branchesRes, linesRes, wcsRes, productsRes, shiftsRes] = await Promise.allSettled([
        fetchDirectusCollection(
            "branches",
            "id,branch_name,branch_code,isActive",
            { sort: "branch_name", "filter[isActive][_eq]": "1" },
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_production_lines",
            "production_line_id,line_name",
            { sort: "line_name" },
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_work_centers",
            "work_center_id,work_center_name",
            { sort: "work_center_name" },
            signal
        ),
        fetchDirectusCollection(
            "products",
            "product_id,parent_id,product_name,product_code,isActive",
            { sort: "product_name" },
            signal
        ),
        fetchDirectusCollection("manufacturing_job_orders", "shift_option", {}, signal),
    ]);

    const branches =
        branchesRes.status === "fulfilled"
            ? branchesRes.value
                .filter((b) => parseBitBoolean(b.isActive))
                .map((b) => {
                    const id = relationId(b.id, ["id"]);
                    if (!id) return null;
                    return {
                        value: String(id),
                        label: textOrNull(b.branch_name) || `Branch #${id}`,
                        subtitle: textOrNull(b.branch_code) || undefined,
                    };
                })
                .filter((x): x is NonNullable<typeof x> => x !== null)
            : [];

    const productionLines =
        linesRes.status === "fulfilled"
            ? linesRes.value
                .map((l) => {
                    const id = relationId(l.production_line_id, ["production_line_id", "id"]);
                    if (!id) return null;
                    return {
                        value: String(id),
                        label: textOrNull(l.line_name) || `Line #${id}`,
                    };
                })
                .filter((x): x is NonNullable<typeof x> => x !== null)
            : [];

    const workCenters =
        wcsRes.status === "fulfilled"
            ? wcsRes.value
                .map((w) => {
                    const id = relationId(w.work_center_id, ["work_center_id", "id"]);
                    if (!id) return null;
                    return {
                        value: String(id),
                        label: textOrNull(w.work_center_name) || `Work Center #${id}`,
                    };
                })
                .filter((x): x is NonNullable<typeof x> => x !== null)
            : [];

    const products =
        productsRes.status === "fulfilled"
            ? productsRes.value
                .filter((p) => !relationId(p.parent_id, ["product_id", "id"]))
                .map((p) => {
                    const id = relationId(p.product_id, ["product_id", "id"]);
                    if (!id) return null;
                    return {
                        value: String(id),
                        label: textOrNull(p.product_name) || `Product #${id}`,
                        subtitle: textOrNull(p.product_code) || undefined,
                    };
                })
                .filter((x): x is NonNullable<typeof x> => x !== null)
            : [];

    const shiftSet = new Set<string>();
    if (shiftsRes.status === "fulfilled") {
        for (const row of shiftsRes.value) {
            const s = textOrNull(row.shift_option);
            if (s) shiftSet.add(s);
        }
    }
    const shifts = [...shiftSet].sort().map((s) => ({ value: s, label: `${s}h Shift` }));

    return { branches, productionLines, workCenters, products, shifts };
}

export function getManufacturingRegistryCount(): number {
    return getRegistryByDashboard("MANUFACTURING").length;
}
