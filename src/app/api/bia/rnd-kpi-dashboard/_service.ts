import { nowUtcSql, parseUtc } from "@/lib/datetime";
import {
    JOB_ORDER_STATUS,
    normalizeJobOrderStatus,
    type CanonicalJobOrderStatus,
} from "@/modules/manufacturing-management/job-order-status";
import {
    fetchConfiguredTimeZone,
    fetchDirectusCollection,
    formatUserName,
    loadKpiConfigBundle,
    numberOrNull,
    parseBitBoolean,
    relationId,
    safeNumber,
    textOrNull,
    type DirectusRecord,
} from "@/modules/shared/kpi/engine/directus-client";
import {
    buildDateRangeBounds,
    buildTrendBuckets,
    evaluateDueDateCohortItem,
    type DateRangeBounds,
} from "@/modules/shared/kpi/engine/datetime-window";
import { getRegistryEntry } from "@/modules/shared/kpi/engine/kpi-registry";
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
    RndDefectParetoItem,
    RndExceptionRow,
    RndFilterCatalog,
    RndGroupScore,
    RndKpiFilters,
    RndKpiPayload,
    RndLabStatusSummary,
    RndPassStageComparison,
    RndScorecardRow,
    RndTabKey,
} from "@/modules/business-intelligence-and-analytics/rnd-kpi-dashboard/types";

const COMPLETED_JO_STATUSES = new Set<CanonicalJobOrderStatus>([
    JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
    JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
    JOB_ORDER_STATUS.CLOSED,
]);

function roundNum(val: number, places: number = 2): number {
    if (!Number.isFinite(val)) return 0;
    const f = 10 ** places;
    return Math.round(val * f) / f;
}

function isReworkJobOrder(jo: DirectusRecord): boolean {
    if (relationId(jo.parent_job_order_id, ["job_order_id", "id"]) !== null) return true;
    const no = String(jo.job_order_no ?? "").trim();
    return /^JO-RWK-/i.test(no);
}

function activeNonDateFiltersFrom(filters: RndKpiFilters): KpiFilterDimension[] {
    const dims: KpiFilterDimension[] = [];
    if (filters.branchId && filters.branchId !== "all") dims.push("branch");
    if (filters.productId && filters.productId !== "all") dims.push("product");
    if (filters.supplierId && filters.supplierId !== "all") dims.push("supplier");
    return dims;
}

function parseFilters(
    searchParams: URLSearchParams,
    timeZone: string | null
): { filters: RndKpiFilters; bounds: DateRangeBounds; section: RndTabKey; bypassCache: boolean } {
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

    const rawSection = (searchParams.get("section") || "summary") as RndTabKey;
    const section: RndTabKey = (["summary", "qa", "qc", "trends", "exceptions"] as const).includes(
        rawSection
    )
        ? rawSection
        : "summary";

    return {
        filters: {
            periodPreset,
            dateFrom: bounds.dateFrom,
            dateTo: bounds.dateTo,
            compareMode,
            branchId: searchParams.get("branchId") || "all",
            productId: searchParams.get("productId") || "all",
            supplierId: searchParams.get("supplierId") || "all",
        },
        bounds,
        section,
        bypassCache: searchParams.get("refresh") === "1",
    };
}

interface InternalRndComputeResult {
    payload: RndKpiPayload;
    detailData: {
        fpbrRows: Array<Record<string, string | number | boolean | null>>;
        ncRows: Array<Record<string, string | number | boolean | null>>;
        traceRows: Array<Record<string, string | number | boolean | null>>;
        rmRows: Array<Record<string, string | number | boolean | null>>;
        inProcRows: Array<Record<string, string | number | boolean | null>>;
        dailyQaRows: Array<Record<string, string | number | boolean | null>>;
        inspCompRows: Array<Record<string, string | number | boolean | null>>;
        releaseTimeRows: Array<Record<string, string | number | boolean | null>>;
        trendsByKey: Map<string, KpiTrendPoint[]>;
        exclusionsByKey: Map<string, Array<{ reason: string; count: number }>>;
    };
}

async function computeRndInternal(
    filters: RndKpiFilters,
    bounds: DateRangeBounds,
    section: RndTabKey,
    timeZone: string | null,
    signal?: AbortSignal
): Promise<InternalRndComputeResult> {
    const dataFreshnessUtc = nowUtcSql();
    const activeNonDateFilters = activeNonDateFiltersFrom(filters);
    const sectionErrors: KpiSectionError[] = [];

    const configBundle = await loadKpiConfigBundle(signal);

    const [
        productsRes,
        suppliersRes,
        poRes,
        joRes,
        yieldRes,
        joMatsRes,
        genealogyRes,
        finalQaRes,
        dailyQaRes,
        qaRecordsRes,
        qaLogsRes,
        rejReasonsRes,
        qaDisposRes,
        routesRes,
        qaParamsRes,
        poRecvRes,
        poRecvQaRes,
        poQuarRes,
        usersRes,
    ] = await Promise.allSettled([
        fetchDirectusCollection("products", "product_id,parent_id,product_name,product_code", {}, signal),
        fetchDirectusCollection("suppliers", "id,supplier_name", {}, signal),
        fetchDirectusCollection("purchase_order", "purchase_order_id,supplier_name", {}, signal),
        fetchDirectusCollection(
            "manufacturing_job_orders",
            "job_order_id,parent_job_order_id,job_order_no,branch_id,product_id,status,production_completed_at,qa_started_at,closed_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_job_order_yield_ledger",
            "ledger_id,job_order_id,lot_number,mm_lot_id,commit_status,qa_status,qa_revoked_at,qa_revoke_reason,logged_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_job_order_materials",
            "jo_material_id,job_order_id,product_id,allocated_quantity",
            {},
            signal
        ),
        fetchDirectusCollection(
            "jo_material_genealogy",
            "genealogy_id,job_order_id,component_product_id,component_batch_no,component_mm_lot_id",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_final_qa_releases",
            "final_release_id,job_order_id,lot_id,mm_lot_id,inspected_quantity,defect_quantity,microbiological_status,packaging_seal_passed,label_compliance_passed,overall_disposition,approved_by,approved_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_daily_qa_inspections",
            "daily_qa_id,job_order_id,ledger_id,inspector_id,sensory_status,weight_check_passed,lab_status,action_taken,inspected_at,jo_route_id",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_job_order_qa_records",
            "qa_record_id,job_order_id,jo_route_id,parameter_id,is_passed,inspected_by,inspected_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "qa_jo_inspection_logs",
            "id,job_order_id,inspected_quantity,passed_quantity,rejected_quantity,rejection_reason_id,rework_job_order_id,inspected_by,inspected_at",
            {},
            signal
        ),
        fetchDirectusCollection("qa_rejection_reasons", "id,reason_code,reason_name,category", {}, signal),
        fetchDirectusCollection(
            "manufacturing_qa_dispositions",
            "id,job_order_id,jo_id,product_id,product_name,station_name,disposition_status,decision,recorded_at,resolved_at",
            {},
            signal
        ),
        fetchDirectusCollection(
            "manufacturing_job_order_routes",
            "jo_route_id,job_order_id,status,completed_at,qa_template_id,requires_qa",
            {},
            signal
        ),
        fetchDirectusCollection(
            "quality_inspection_parameters",
            "parameter_id,template_id,test_name,is_critical",
            {},
            signal
        ),
        fetchDirectusCollection(
            "purchase_order_receiving",
            "purchase_order_product_id,purchase_order_id,product_id,batch_no,branch_id,received_date,receipt_date,qa_status,is_replacement,is_reverted,quarantine_disposition_id,rejection_reason,receiving_method",
            {},
            signal
        ),
        fetchDirectusCollection(
            "purchase_order_receiving_qa_results",
            "result_id,receiving_line_id,spec_id,actual_reading,is_passed",
            {},
            signal
        ),
        fetchDirectusCollection(
            "purchase_order_quarantine_dispositions",
            "id,source_receiving_id,purchase_order_id,product_id,supplier_id,branch_id,batch_no,reason,status,created_at",
            {},
            signal
        ),
        fetchDirectusCollection("user", "user_id,user_fname,user_lname,user_email", {}, signal),
    ]);

    const unpack = (
        res: PromiseSettledResult<DirectusRecord[]>,
        sec: string,
        collection: string
    ): { rows: DirectusRecord[]; error: string | null } => {
        if (res.status === "fulfilled") return { rows: res.value, error: null };
        const msg = res.reason instanceof Error ? res.reason.message : `Failed to load ${collection}.`;
        sectionErrors.push({ section: sec, collection, message: msg });
        return { rows: [], error: msg };
    };

    const products = unpack(productsRes, "summary", "products");
    const suppliers = unpack(suppliersRes, "qc", "suppliers");
    const pos = unpack(poRes, "qc", "purchase_order");
    const jobOrders = unpack(joRes, "summary", "manufacturing_job_orders");
    const yieldLedger = unpack(yieldRes, "qa", "manufacturing_job_order_yield_ledger");
    const joMaterials = unpack(joMatsRes, "qa", "manufacturing_job_order_materials");
    const genealogy = unpack(genealogyRes, "qa", "jo_material_genealogy");
    const finalQa = unpack(finalQaRes, "qc", "manufacturing_final_qa_releases");
    const dailyQa = unpack(dailyQaRes, "qc", "manufacturing_daily_qa_inspections");
    const qaRecords = unpack(qaRecordsRes, "qc", "manufacturing_job_order_qa_records");
    const qaLogs = unpack(qaLogsRes, "qa", "qa_jo_inspection_logs");
    const rejReasons = unpack(rejReasonsRes, "qa", "qa_rejection_reasons");
    const qaDispos = unpack(qaDisposRes, "qa", "manufacturing_qa_dispositions");
    const routes = unpack(routesRes, "qc", "manufacturing_job_order_routes");
    const qaParams = unpack(qaParamsRes, "qc", "quality_inspection_parameters");
    const poRecv = unpack(poRecvRes, "qc", "purchase_order_receiving");
    const poRecvQa = unpack(poRecvQaRes, "qc", "purchase_order_receiving_qa_results");
    const poQuar = unpack(poQuarRes, "qc", "purchase_order_quarantine_dispositions");
    const users = unpack(usersRes, "summary", "user");

    // Lookup maps
    const productNameMap = new Map<number, { name: string; parentId: number }>();
    for (const p of products.rows) {
        const pid = relationId(p.product_id, ["product_id", "id"]);
        if (!pid) continue;
        const parentId = relationId(p.parent_id, ["product_id", "id"]);
        productNameMap.set(pid, {
            name: textOrNull(p.product_name) || `Product #${pid}`,
            parentId: parentId && parentId !== pid ? parentId : pid,
        });
    }
    const supplierNameMap = new Map<number, string>();
    for (const s of suppliers.rows) {
        const sid = relationId(s.id, ["id"]);
        if (sid) supplierNameMap.set(sid, textOrNull(s.supplier_name) || `Supplier #${sid}`);
    }
    const poSupplierMap = new Map<number, number>();
    for (const po of pos.rows) {
        const poid = relationId(po.purchase_order_id, ["purchase_order_id", "id"]);
        const sid = relationId(po.supplier_name ?? po.supplier_id, ["id", "supplier_id"]);
        if (poid && sid) poSupplierMap.set(poid, sid);
    }
    const joMap = new Map<number, DirectusRecord>();
    for (const jo of jobOrders.rows) {
        const jid = relationId(jo.job_order_id, ["job_order_id", "id"]);
        if (jid) joMap.set(jid, jo);
    }
    const reasonMap = new Map<number, string>();
    for (const r of rejReasons.rows) {
        const rid = relationId(r.id, ["id"]);
        if (rid) reasonMap.set(rid, textOrNull(r.reason_name) || textOrNull(r.reason_code) || `Reason #${rid}`);
    }
    const userNameMap = new Map<number, string>();
    for (const u of users.rows) {
        const uid = relationId(u.user_id, ["user_id", "id"]);
        const nm = formatUserName(u);
        if (uid && nm) userNameMap.set(uid, nm);
    }

    const branchFilterId = filters.branchId !== "all" ? Number(filters.branchId) : null;
    const productFilterId = filters.productId !== "all" ? Number(filters.productId) : null;
    const supplierFilterId = filters.supplierId !== "all" ? Number(filters.supplierId) : null;

    const matchesProduct = (pid: number | null): boolean => {
        if (!productFilterId) return true;
        if (!pid) return false;
        const info = productNameMap.get(pid);
        return pid === productFilterId || info?.parentId === productFilterId;
    };

    const matchesJoScope = (jo: DirectusRecord | undefined): boolean => {
        if (!jo) return !branchFilterId && !productFilterId;
        if (branchFilterId && relationId(jo.branch_id, ["id", "branch_id"]) !== branchFilterId) {
            return false;
        }
        return matchesProduct(relationId(jo.product_id, ["product_id", "id"]));
    };

    const exceptions: RndExceptionRow[] = [];
    const exclusionsByKey = new Map<string, Array<{ reason: string; count: number }>>();
    const addExclusion = (key: string, reason: string, count: number) => {
        if (count <= 0) return;
        const list = exclusionsByKey.get(key) ?? [];
        list.push({ reason, count });
        exclusionsByKey.set(key, list);
    };

    // =========================================================================
    // 1. FPBR (Mother KPI — Rework JOs excluded, earliest release per batch, approved_at cohort)
    // =========================================================================
    const reworkJoIds = new Set<number>();
    for (const jo of jobOrders.rows) {
        const jid = relationId(jo.job_order_id, ["job_order_id", "id"]);
        if (jid && isReworkJobOrder(jo)) reworkJoIds.add(jid);
    }
    const joHasReworkTriggered = new Set<number>();
    for (const log of qaLogs.rows) {
        const jid = relationId(log.job_order_id, ["job_order_id", "id"]);
        const rwId = relationId(log.rework_job_order_id, ["job_order_id", "id"]);
        if (jid && rwId) joHasReworkTriggered.add(jid);
    }

    // Group earliest release per (job_order_id, mm_lot_id || lot_id || final_release_id)
    const earliestReleaseByBatch = new Map<string, DirectusRecord>();
    let reworkReleasesExcluded = 0;

    const sortedFinalReleases = [...finalQa.rows].sort((a, b) => {
        const aMs = parseUtc(a.approved_at)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const bMs = parseUtc(b.approved_at)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        if (aMs !== bMs) return aMs - bMs;
        return safeNumber(a.final_release_id, 0) - safeNumber(b.final_release_id, 0);
    });

    for (const rel of sortedFinalReleases) {
        const jid = relationId(rel.job_order_id, ["job_order_id", "id"]);
        if (!jid) continue;
        if (reworkJoIds.has(jid)) {
            reworkReleasesExcluded += 1;
            continue;
        }
        const lotKey =
            relationId(rel.mm_lot_id, ["lot_id", "id"]) ??
            relationId(rel.lot_id, ["lot_id", "id"]) ??
            relationId(rel.final_release_id, ["final_release_id", "id"]);
        const batchKey = `${jid}:${lotKey}`;
        if (!earliestReleaseByBatch.has(batchKey)) {
            earliestReleaseByBatch.set(batchKey, rel);
        }
    }
    addExclusion("rnd_fpbr", "Rework job order releases excluded from first-pass population", reworkReleasesExcluded);

    const computeFpbr = (startMs: number, endMs: number, captureRows: boolean) => {
        let total = 0;
        let passed = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const rel of earliestReleaseByBatch.values()) {
            const appMs = parseUtc(rel.approved_at)?.getTime();
            if (appMs === undefined || appMs < startMs || appMs > endMs) continue;
            const jid = relationId(rel.job_order_id, ["job_order_id", "id"])!;
            const jo = joMap.get(jid);
            if (!matchesJoScope(jo)) continue;
            const approverId = relationId(rel.approved_by, ["user_id", "id"]);

            const disp = String(rel.overall_disposition ?? "").trim().toUpperCase();
            const defects = Math.max(0, safeNumber(rel.defect_quantity, 0));
            const sealOk = parseBitBoolean(rel.packaging_seal_passed);
            const labelOk = parseBitBoolean(rel.label_compliance_passed);
            const microStatus = String(rel.microbiological_status ?? "").trim().toUpperCase();
            const microOk = microStatus !== "FAILED" && microStatus !== "REJECTED";
            const triggeredRework = joHasReworkTriggered.has(jid);

            const isFirstPass =
                (disp === "RELEASED" || disp === "PASSED" || disp === "APPROVED") &&
                defects === 0 &&
                sealOk &&
                labelOk &&
                microOk &&
                !triggeredRework;

            total += 1;
            if (isFirstPass) passed += 1;

            if (captureRows) {
                const pid = jo ? relationId(jo.product_id, ["product_id", "id"]) : null;
                rows.push({
                    jobOrderNo: jo ? String(jo.job_order_no ?? `JO-${jid}`) : `JO-${jid}`,
                    productName: (pid ? productNameMap.get(pid)?.name : null) || "-",
                    inspectedQty: roundNum(safeNumber(rel.inspected_quantity, 0), 2),
                    defectQty: roundNum(defects, 2),
                    disposition: String(rel.overall_disposition ?? "-"),
                    microStatus: String(rel.microbiological_status ?? "-"),
                    officer: (approverId ? userNameMap.get(approverId) : null) || "-",
                    approvedAt: textOrNull(rel.approved_at),
                    status: isFirstPass ? "First-Pass" : "Failed / Rework",
                });
            }
        }

        return {
            total,
            passed,
            pct: total > 0 ? roundNum((passed / total) * 100, 2) : null,
            rows,
        };
    };

    const fpbrCur = computeFpbr(bounds.startMs, bounds.endMs, true);
    const fpbrPrev = computeFpbr(bounds.prevStartMs, bounds.prevEndMs, false);

    // =========================================================================
    // 2. Recurring Nonconformity Rate (strictly qa_jo_inspection_logs + approved min_recurrence_count)
    // =========================================================================
    const ncVersions = configBundle.versionsByKey.get("rnd_recurring_nonconformity") ?? [];
    const ncTarget = resolveApprovedTargetAsOf(ncVersions, bounds.dateTo);
    const minRecurrenceCount = numberOrNull(ncTarget?.parametersJson?.min_recurrence_count);
    const hasRecurrenceRule = minRecurrenceCount !== null && minRecurrenceCount >= 2;

    const computeRecurringNc = (startMs: number, endMs: number, captureRows: boolean) => {
        const eligible: Array<{
            log: DirectusRecord;
            key: string;
            reasonLabel: string;
            productName: string;
            jobOrderNo: string;
            rejectedQty: number;
            officerName: string;
        }> = [];
        const keyCounts = new Map<string, number>();
        const paretoMap = new Map<string, { occurrences: number; rejectedQty: number }>();

        for (const log of qaLogs.rows) {
            const rejQty = Math.max(0, safeNumber(log.rejected_quantity, 0));
            if (rejQty <= 0) continue;
            const ms = parseUtc(log.inspected_at)?.getTime();
            if (ms === undefined || ms < startMs || ms > endMs) continue;
            const jid = relationId(log.job_order_id, ["job_order_id", "id"]);
            const jo = jid ? joMap.get(jid) : undefined;
            if (!matchesJoScope(jo)) continue;
            const inspId = relationId(log.inspected_by, ["user_id", "id"]);

            const pid = jo ? relationId(jo.product_id, ["product_id", "id"]) : null;
            const rid = relationId(log.rejection_reason_id, ["id", "rejection_reason_id"]);
            const key = `${pid ?? 0}:${rid ?? 0}`;
            keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);

            const reasonLabel = (rid ? reasonMap.get(rid) : null) || "Unspecified Defect";
            const productName = (pid ? productNameMap.get(pid)?.name : null) || "-";
            const jobOrderNo = jo ? String(jo.job_order_no ?? `JO-${jid}`) : "-";
            const officerName = (inspId ? userNameMap.get(inspId) : null) || "-";

            eligible.push({
                log,
                key,
                reasonLabel,
                productName,
                jobOrderNo,
                rejectedQty: rejQty,
                officerName,
            });

            if (captureRows) {
                const p = paretoMap.get(reasonLabel) ?? { occurrences: 0, rejectedQty: 0 };
                p.occurrences += 1;
                p.rejectedQty += rejQty;
                paretoMap.set(reasonLabel, p);
            }
        }

        let recurringCount = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];
        for (const item of eligible) {
            const cnt = keyCounts.get(item.key) ?? 0;
            const isRecurring = hasRecurrenceRule && cnt >= (minRecurrenceCount as number);
            if (isRecurring) recurringCount += 1;
            if (captureRows) {
                rows.push({
                    jobOrderNo: item.jobOrderNo,
                    productName: item.productName,
                    reason: item.reasonLabel,
                    rejectedQty: roundNum(item.rejectedQty, 2),
                    keyOccurrences: cnt,
                    officer: item.officerName,
                    inspectedAt: textOrNull(item.log.inspected_at),
                    status: !hasRecurrenceRule
                        ? "Rule Not Set"
                        : isRecurring
                          ? "Recurring"
                          : "Isolated",
                });
            }
        }

        const paretoSorted = [...paretoMap.entries()]
            .map(([reason, s]) => ({
                reason,
                occurrences: s.occurrences,
                rejectedQty: roundNum(s.rejectedQty, 2),
            }))
            .sort((a, b) => b.occurrences - a.occurrences || b.rejectedQty - a.rejectedQty)
            .slice(0, 10);
        const totalOcc = paretoSorted.reduce((acc, x) => acc + x.occurrences, 0);
        let runOcc = 0;
        const defectPareto: RndDefectParetoItem[] = paretoSorted.map((x) => {
            runOcc += x.occurrences;
            return {
                ...x,
                cumulativePct: totalOcc > 0 ? roundNum((runOcc / totalOcc) * 100, 1) : 0,
            };
        });

        return {
            total: eligible.length,
            recurringCount,
            pct:
                hasRecurrenceRule && eligible.length > 0
                    ? roundNum((recurringCount / eligible.length) * 100, 2)
                    : null,
            rows,
            defectPareto,
        };
    };

    const ncCur = computeRecurringNc(bounds.startMs, bounds.endMs, true);
    const ncPrev = computeRecurringNc(bounds.prevStartMs, bounds.prevEndMs, false);

    // =========================================================================
    // 3. Product Traceability Compliance (BOM component count check + output mm_lot_id)
    // =========================================================================
    const requiredBomByJo = new Map<number, Set<number>>();
    for (const m of joMaterials.rows) {
        const jid = relationId(m.job_order_id, ["job_order_id", "id"]);
        const pid = relationId(m.product_id, ["product_id", "id"]);
        const alloc = safeNumber(m.allocated_quantity, 0);
        if (!jid || !pid || alloc <= 0) continue;
        const set = requiredBomByJo.get(jid) ?? new Set<number>();
        set.add(pid);
        requiredBomByJo.set(jid, set);
    }
    const tracedCompByJo = new Map<number, Set<number>>();
    for (const g of genealogy.rows) {
        const jid = relationId(g.job_order_id, ["job_order_id", "id"]);
        const cpid = relationId(g.component_product_id, ["product_id", "id"]);
        if (!jid || !cpid) continue;
        const set = tracedCompByJo.get(jid) ?? new Set<number>();
        set.add(cpid);
        tracedCompByJo.set(jid, set);
    }
    const outputLotCountByJo = new Map<number, number>();
    for (const yr of yieldLedger.rows) {
        const jid = relationId(yr.job_order_id, ["job_order_id", "id"]);
        const mlid = relationId(yr.mm_lot_id, ["lot_id", "id"]);
        if (jid && mlid) {
            outputLotCountByJo.set(jid, (outputLotCountByJo.get(jid) ?? 0) + 1);
        }
    }

    const computeTraceability = (startMs: number, endMs: number, captureRows: boolean) => {
        let total = 0;
        let compliant = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const jo of jobOrders.rows) {
            if (!matchesJoScope(jo)) continue;
            const canon = normalizeJobOrderStatus(jo.status);
            if (!canon || !COMPLETED_JO_STATUSES.has(canon)) continue;
            const compMs = parseUtc(jo.production_completed_at)?.getTime();
            if (compMs === undefined || compMs < startMs || compMs > endMs) continue;

            const jid = relationId(jo.job_order_id, ["job_order_id", "id"])!;
            const reqSet = requiredBomByJo.get(jid);
            const reqCount = reqSet?.size ?? 0;
            if (reqCount === 0) continue;

            const tracedSet = tracedCompByJo.get(jid) ?? new Set<number>();
            let matchedComponents = 0;
            for (const cpid of reqSet!) {
                if (tracedSet.has(cpid)) matchedComponents += 1;
            }
            const hasOutputLot = (outputLotCountByJo.get(jid) ?? 0) > 0;
            const isCompliant = hasOutputLot && matchedComponents >= reqCount;

            total += 1;
            if (isCompliant) compliant += 1;

            if (captureRows) {
                const pid = relationId(jo.product_id, ["product_id", "id"]);
                rows.push({
                    jobOrderNo: String(jo.job_order_no ?? `JO-${jid}`),
                    productName: (pid ? productNameMap.get(pid)?.name : null) || "-",
                    requiredComponents: reqCount,
                    tracedComponents: matchedComponents,
                    hasOutputLot: hasOutputLot ? "Yes" : "No",
                    completedAt: textOrNull(jo.production_completed_at),
                    status: isCompliant ? "Compliant" : "Incomplete Trace",
                });
            }
        }

        return {
            total,
            compliant,
            pct: total > 0 ? roundNum((compliant / total) * 100, 2) : null,
            rows,
        };
    };

    const traceCur = computeTraceability(bounds.startMs, bounds.endMs, true);
    const tracePrev = computeTraceability(bounds.prevStartMs, bounds.prevEndMs, false);

    // =========================================================================
    // 4. Raw Material First-Pass Acceptance
    // =========================================================================
    const failedRecvLines = new Set<number>();
    const inspectedRecvLines = new Set<number>();
    for (const qr of poRecvQa.rows) {
        const lineId = relationId(qr.receiving_line_id, ["purchase_order_product_id", "id"]);
        if (!lineId) continue;
        inspectedRecvLines.add(lineId);
        if (!parseBitBoolean(qr.is_passed)) failedRecvLines.add(lineId);
    }
    const quarantinedRecvIds = new Set<number>();
    for (const qd of poQuar.rows) {
        const rid = relationId(qd.source_receiving_id, ["purchase_order_product_id", "id"]);
        if (rid) quarantinedRecvIds.add(rid);
    }

    const computeRmFirstPass = (startMs: number, endMs: number, captureRows: boolean) => {
        let total = 0;
        let passed = 0;
        let pendingExcluded = 0;
        let revertedExcluded = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        const PENDING_QA_STATUSES = new Set(["", "PENDING", "FOR INSPECTION", "FOR QA"]);
        const PASSED_QA_STATUSES = new Set(["GOOD", "PASSED", "APPROVED", "ACCEPTED"]);

        for (const rec of poRecv.rows) {
            if (branchFilterId && relationId(rec.branch_id, ["id", "branch_id"]) !== branchFilterId) {
                continue;
            }
            const pid = relationId(rec.product_id, ["product_id", "id"]);
            if (!matchesProduct(pid)) continue;
            const poid = relationId(rec.purchase_order_id, ["purchase_order_id", "id"]);
            const sid = poid ? (poSupplierMap.get(poid) ?? null) : null;
            if (supplierFilterId && sid !== supplierFilterId) continue;

            const recMs = parseUtc(rec.received_date ?? rec.receipt_date)?.getTime();
            if (recMs === undefined || recMs < startMs || recMs > endMs) continue;

            if (parseBitBoolean(rec.is_reverted)) {
                revertedExcluded += 1;
                continue;
            }

            const lineId = relationId(rec.purchase_order_product_id, ["purchase_order_product_id", "id"])!;
            const qaSt = String(rec.qa_status ?? "").trim().toUpperCase();
            const hasQaParamRows = inspectedRecvLines.has(lineId);
            if (PENDING_QA_STATUSES.has(qaSt) && !hasQaParamRows) {
                pendingExcluded += 1;
                continue;
            }

            const isReplacement = parseBitBoolean(rec.is_replacement);
            const hasQuarantine =
                relationId(rec.quarantine_disposition_id, ["id"]) !== null ||
                quarantinedRecvIds.has(lineId);
            const hasFailedParam = failedRecvLines.has(lineId);

            const isFirstPass =
                !isReplacement &&
                (PASSED_QA_STATUSES.has(qaSt) || (PENDING_QA_STATUSES.has(qaSt) && hasQaParamRows && !hasFailedParam)) &&
                !hasFailedParam &&
                !hasQuarantine;

            total += 1;
            if (isFirstPass) passed += 1;

            if (captureRows) {
                const outcomeLabel = isFirstPass
                    ? "First-Pass"
                    : isReplacement
                      ? "Replacement Delivery"
                      : hasQuarantine
                        ? "Quarantined"
                        : "Failed";
                rows.push({
                    batchNo: textOrNull(rec.batch_no) || `REC-${lineId}`,
                    productName: (pid ? productNameMap.get(pid)?.name : null) || "-",
                    supplierName: (sid ? supplierNameMap.get(sid) : null) || "-",
                    qaStatus: textOrNull(rec.qa_status) || "-",
                    isReplacement: isReplacement ? "Yes" : "No",
                    receivedAt: textOrNull(rec.received_date) || textOrNull(rec.receipt_date),
                    status: outcomeLabel,
                });
            }
        }

        return {
            total,
            passed,
            pendingExcluded,
            revertedExcluded,
            pct: total > 0 ? roundNum((passed / total) * 100, 2) : null,
            rows,
        };
    };

    const rmCur = computeRmFirstPass(bounds.startMs, bounds.endMs, true);
    const rmPrev = computeRmFirstPass(bounds.prevStartMs, bounds.prevEndMs, false);
    addExclusion("rnd_rm_first_pass", "Pending / uninspected receipts excluded", rmCur.pendingExcluded);
    addExclusion("rnd_rm_first_pass", "Reverted receipts excluded", rmCur.revertedExcluded);

    // =========================================================================
    // 5. In-Process Parameter Pass Rate (uniform parameter-check unit)
    // =========================================================================
    const paramNameMap = new Map<number, string>();
    const templateParamCountMap = new Map<number, number>();
    for (const p of qaParams.rows) {
        const pid = relationId(p.parameter_id, ["parameter_id", "id"]);
        const tid = relationId(p.template_id, ["template_id", "id"]);
        if (pid) paramNameMap.set(pid, textOrNull(p.test_name) || `Param #${pid}`);
        if (tid) templateParamCountMap.set(tid, (templateParamCountMap.get(tid) ?? 0) + 1);
    }

    const computeInProcParams = (startMs: number, endMs: number, captureRows: boolean) => {
        let total = 0;
        let passed = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const rec of qaRecords.rows) {
            const ms = parseUtc(rec.inspected_at)?.getTime();
            if (ms === undefined || ms < startMs || ms > endMs) continue;
            const jid = relationId(rec.job_order_id, ["job_order_id", "id"]);
            const jo = jid ? joMap.get(jid) : undefined;
            if (!matchesJoScope(jo)) continue;
            const inspId = relationId(rec.inspected_by, ["user_id", "id"]);

            const isPass = parseBitBoolean(rec.is_passed);
            total += 1;
            if (isPass) passed += 1;

            if (captureRows) {
                const pid = jo ? relationId(jo.product_id, ["product_id", "id"]) : null;
                const paramId = relationId(rec.parameter_id, ["parameter_id", "id"]);
                rows.push({
                    jobOrderNo: jo ? String(jo.job_order_no ?? `JO-${jid}`) : "-",
                    productName: (pid ? productNameMap.get(pid)?.name : null) || "-",
                    parameter: (paramId ? paramNameMap.get(paramId) : null) || `Param #${paramId ?? "-"}`,
                    officer: (inspId ? userNameMap.get(inspId) : null) || "-",
                    inspectedAt: textOrNull(rec.inspected_at),
                    status: isPass ? "Passed" : "Failed",
                });
            }
        }

        return {
            total,
            passed,
            pct: total > 0 ? roundNum((passed / total) * 100, 2) : null,
            rows,
        };
    };

    const inProcCur = computeInProcParams(bounds.startMs, bounds.endMs, true);
    const inProcPrev = computeInProcParams(bounds.prevStartMs, bounds.prevEndMs, false);

    // =========================================================================
    // 6. Daily QA Inspection Pass Rate (uniform inspection-record unit)
    // =========================================================================
    const computeDailyQa = (startMs: number, endMs: number, captureRows: boolean) => {
        let total = 0;
        let passed = 0;
        let labPending = 0;
        let labCompleted = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const rec of dailyQa.rows) {
            const ms = parseUtc(rec.inspected_at)?.getTime();
            if (ms === undefined || ms < startMs || ms > endMs) continue;
            const jid = relationId(rec.job_order_id, ["job_order_id", "id"]);
            const jo = jid ? joMap.get(jid) : undefined;
            if (!matchesJoScope(jo)) continue;
            const inspId = relationId(rec.inspector_id, ["user_id", "id"]);

            const sensory = String(rec.sensory_status ?? "").trim().toUpperCase();
            const weightOk = parseBitBoolean(rec.weight_check_passed);
            const action = String(rec.action_taken ?? "").trim().toUpperCase();
            const labSt = String(rec.lab_status ?? "").trim().toUpperCase();
            if (labSt === "PENDING") labPending += 1;
            else if (labSt) labCompleted += 1;

            const isPass =
                (sensory === "PASSED" || sensory === "OK") &&
                weightOk &&
                (action === "RELEASED" || action === "PASSED" || action === "APPROVED");

            total += 1;
            if (isPass) passed += 1;

            if (captureRows) {
                const pid = jo ? relationId(jo.product_id, ["product_id", "id"]) : null;
                rows.push({
                    jobOrderNo: jo ? String(jo.job_order_no ?? `JO-${jid}`) : "-",
                    productName: (pid ? productNameMap.get(pid)?.name : null) || "-",
                    sensoryStatus: String(rec.sensory_status ?? "-"),
                    weightCheck: weightOk ? "Passed" : "Failed",
                    labStatus: String(rec.lab_status ?? "-"),
                    actionTaken: String(rec.action_taken ?? "-"),
                    officer: (inspId ? userNameMap.get(inspId) : null) || "-",
                    inspectedAt: textOrNull(rec.inspected_at),
                    status: isPass ? "Passed" : "Failed / Hold",
                });
            }
        }

        return {
            total,
            passed,
            labPending,
            labCompleted,
            pct: total > 0 ? roundNum((passed / total) * 100, 2) : null,
            rows,
        };
    };

    const dailyQaCur = computeDailyQa(bounds.startMs, bounds.endMs, true);
    const dailyQaPrev = computeDailyQa(bounds.prevStartMs, bounds.prevEndMs, false);

    // =========================================================================
    // 7. Quality Inspection Compliance (Parameter coverage on requires_qa routes)
    // =========================================================================
    const recordedParamsByRoute = new Map<number, Set<number>>();
    for (const rec of qaRecords.rows) {
        const rid = relationId(rec.jo_route_id, ["jo_route_id", "id"]);
        const paramId = relationId(rec.parameter_id, ["parameter_id", "id"]);
        if (!rid || !paramId) continue;
        const set = recordedParamsByRoute.get(rid) ?? new Set<number>();
        set.add(paramId);
        recordedParamsByRoute.set(rid, set);
    }

    const computeInspectionCompliance = (startMs: number, endMs: number, captureRows: boolean) => {
        let total = 0;
        let compliant = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const rt of routes.rows) {
            if (!parseBitBoolean(rt.requires_qa)) continue;
            if (String(rt.status ?? "").trim().toUpperCase() !== "COMPLETED") continue;
            const compMs = parseUtc(rt.completed_at)?.getTime();
            if (compMs === undefined || compMs < startMs || compMs > endMs) continue;
            const jid = relationId(rt.job_order_id, ["job_order_id", "id"]);
            const jo = jid ? joMap.get(jid) : undefined;
            if (!matchesJoScope(jo)) continue;

            const rid = relationId(rt.jo_route_id, ["jo_route_id", "id"])!;
            const tid = relationId(rt.qa_template_id, ["template_id", "id"]);
            const requiredParams = tid ? (templateParamCountMap.get(tid) ?? 0) : 1;
            const recordedParams = recordedParamsByRoute.get(rid)?.size ?? 0;
            const isCompliant = requiredParams > 0 && recordedParams >= requiredParams;

            total += 1;
            if (isCompliant) compliant += 1;

            if (captureRows) {
                const pid = jo ? relationId(jo.product_id, ["product_id", "id"]) : null;
                rows.push({
                    jobOrderNo: jo ? String(jo.job_order_no ?? `JO-${jid}`) : "-",
                    productName: (pid ? productNameMap.get(pid)?.name : null) || "-",
                    routeId: String(rid),
                    requiredParams,
                    recordedParams,
                    completedAt: textOrNull(rt.completed_at),
                    status: isCompliant ? "Compliant" : "Incomplete Coverage",
                });
            }
        }

        return {
            total,
            compliant,
            pct: total > 0 ? roundNum((compliant / total) * 100, 2) : null,
            rows,
        };
    };

    const inspCompCur = computeInspectionCompliance(bounds.startMs, bounds.endMs, true);
    const inspCompPrev = computeInspectionCompliance(bounds.prevStartMs, bounds.prevEndMs, false);

    // =========================================================================
    // 8. Batch Release Timeliness (Due-Date Cohorting + Wall-Clock SLA + Open Overdue)
    // =========================================================================
    const releaseVersions = configBundle.versionsByKey.get("rnd_batch_release_timeliness") ?? [];
    const releaseTarget = resolveApprovedTargetAsOf(releaseVersions, bounds.dateTo);
    const releaseSlaHours = releaseTarget?.slaHours ?? null;
    const hasReleaseSla = releaseSlaHours !== null && releaseSlaHours > 0;

    // Map earliest release per job_order_id
    const earliestReleaseByJo = new Map<number, DirectusRecord>();
    for (const rel of sortedFinalReleases) {
        const jid = relationId(rel.job_order_id, ["job_order_id", "id"]);
        if (jid && !earliestReleaseByJo.has(jid)) {
            earliestReleaseByJo.set(jid, rel);
        }
    }

    const computeBatchReleaseTimeliness = (startMs: number, endMs: number, captureRows: boolean) => {
        let totalDue = 0;
        let onTime = 0;
        let elapsedSum = 0;
        let elapsedCount = 0;
        const rows: Array<Record<string, string | number | boolean | null>> = [];

        for (const jo of jobOrders.rows) {
            if (!matchesJoScope(jo)) continue;
            const canon = normalizeJobOrderStatus(jo.status);
            if (!canon || !COMPLETED_JO_STATUSES.has(canon)) continue;
            const prodEndMs = parseUtc(jo.production_completed_at)?.getTime() ?? null;
            if (prodEndMs === null) continue;

            const jid = relationId(jo.job_order_id, ["job_order_id", "id"])!;
            const rel = earliestReleaseByJo.get(jid) ?? null;
            const approverId = rel ? relationId(rel.approved_by, ["user_id", "id"]) : null;

            const relMs = rel ? (parseUtc(rel.approved_at)?.getTime() ?? null) : null;

            // Track average release hours for batches released within period regardless of SLA
            if (relMs !== null && relMs >= startMs && relMs <= endMs && relMs >= prodEndMs) {
                elapsedSum += (relMs - prodEndMs) / 3_600_000;
                elapsedCount += 1;
            }

            if (!hasReleaseSla) continue;

            const ev = evaluateDueDateCohortItem({
                startMs: prodEndMs,
                completedMs: relMs,
                slaHours: releaseSlaHours,
                periodStartMs: startMs,
                periodEndMs: endMs,
            });
            if (!ev.inCohort) continue;

            totalDue += 1;
            if (ev.onTime) onTime += 1;
            else if (captureRows && relMs === null) {
                exceptions.push({
                    id: `overdue-release-${jid}`,
                    source: "Batch Release",
                    kpiCode: "QC-BATCH-REL",
                    referenceNo: String(jo.job_order_no ?? `JO-${jid}`),
                    description: `Completed batch is still unreleased past ${releaseSlaHours}h wall-clock release SLA.`,
                    severity: "Critical",
                    occurredAt: textOrNull(jo.production_completed_at),
                    status: "Open Overdue",
                });
            }

            if (captureRows) {
                const pid = relationId(jo.product_id, ["product_id", "id"]);
                rows.push({
                    jobOrderNo: String(jo.job_order_no ?? `JO-${jid}`),
                    productName: (pid ? productNameMap.get(pid)?.name : null) || "-",
                    productionCompletedAt: textOrNull(jo.production_completed_at),
                    releasedAt: rel ? textOrNull(rel.approved_at) : null,
                    slaHours: releaseSlaHours,
                    elapsedHours: ev.elapsedHours !== null ? roundNum(ev.elapsedHours, 2) : null,
                    officer: (approverId ? userNameMap.get(approverId) : null) || "-",
                    status: ev.onTime ? "On Time" : relMs === null ? "Open Overdue" : "Late",
                });
            }
        }

        return {
            totalDue,
            onTime,
            avgReleaseHours: elapsedCount > 0 ? roundNum(elapsedSum / elapsedCount, 2) : null,
            pct: hasReleaseSla && totalDue > 0 ? roundNum((onTime / totalDue) * 100, 2) : null,
            rows,
        };
    };

    const relTimeCur = computeBatchReleaseTimeliness(bounds.startMs, bounds.endMs, true);
    const relTimePrev = computeBatchReleaseTimeliness(bounds.prevStartMs, bounds.prevEndMs, false);

    // =========================================================================
    // Supporting QA/QC Exceptions (Dispositions, QA Revocations, PO Quarantine, Lab Counts)
    // =========================================================================
    for (const d of qaDispos.rows) {
        const ms = parseUtc(d.recorded_at)?.getTime();
        if (ms === undefined || ms < bounds.startMs || ms > bounds.endMs) continue;
        const st = String(d.disposition_status ?? "Pending");
        if (st.toUpperCase() === "PENDING") {
            exceptions.push({
                id: `qa-dispo-${d.id}`,
                source: "QA Dispositions",
                kpiCode: "QA-RECUR-NC",
                referenceNo: String(d.jo_id ?? d.id),
                description: `Pending QA disposition for ${String(d.product_name ?? "Product")} at ${String(d.station_name ?? "Station")}.`,
                severity: "Warning",
                occurredAt: textOrNull(d.recorded_at),
                status: st,
            });
        }
    }

    for (const yr of yieldLedger.rows) {
        const revMs = parseUtc(yr.qa_revoked_at)?.getTime();
        if (revMs === undefined || revMs < bounds.startMs || revMs > bounds.endMs) continue;
        const jid = relationId(yr.job_order_id, ["job_order_id", "id"]);
        const jo = jid ? joMap.get(jid) : undefined;
        if (!matchesJoScope(jo)) continue;
        exceptions.push({
            id: `qa-revoke-${yr.ledger_id}`,
            source: "Yield QA Revocation",
            kpiCode: "FPBR",
            referenceNo: jo ? String(jo.job_order_no ?? `JO-${jid}`) : `LEDGER-${yr.ledger_id}`,
            description: textOrNull(yr.qa_revoke_reason) || "Yield QA acceptance was revoked for re-inspection.",
            severity: "Warning",
            occurredAt: textOrNull(yr.qa_revoked_at),
            status: "Revoked",
        });
    }

    for (const q of poQuar.rows) {
        const ms = parseUtc(q.created_at)?.getTime();
        if (ms === undefined || ms < bounds.startMs || ms > bounds.endMs) continue;
        if (branchFilterId && relationId(q.branch_id, ["id", "branch_id"]) !== branchFilterId) continue;
        exceptions.push({
            id: `po-quar-${q.id}`,
            source: "Incoming Quarantine",
            kpiCode: "QC-RM-FPA",
            referenceNo: String(q.batch_no ?? `QUAR-${q.id}`),
            description: textOrNull(q.reason) || "Incoming raw-material lot placed under quarantine disposition.",
            severity: "Warning",
            occurredAt: textOrNull(q.created_at),
            status: String(q.status ?? "Quarantined"),
        });
    }

    let finalMicroPending = 0;
    let finalMicroCompleted = 0;
    for (const rel of finalQa.rows) {
        const ms = parseUtc(rel.approved_at)?.getTime();
        if (ms !== undefined && (ms < bounds.startMs || ms > bounds.endMs)) continue;
        const micro = String(rel.microbiological_status ?? "").trim().toUpperCase();
        if (micro === "PENDING") finalMicroPending += 1;
        else if (micro) finalMicroCompleted += 1;
    }

    const labStatusSummary: RndLabStatusSummary = {
        dailyLabPending: dailyQaCur.labPending,
        dailyLabCompleted: dailyQaCur.labCompleted,
        finalMicroPending,
        finalMicroCompleted,
    };

    // =========================================================================
    // Trends & Stage Comparison (Per-KPI Bucketed Trends + Stepped Targets)
    // =========================================================================
    const buckets = buildTrendBuckets(bounds.dateFrom, bounds.dateTo, timeZone);

    const buildRndTrend = (
        calculationKey: string,
        evaluator: (
            startMs: number,
            endMs: number
        ) => { actual: number | null; numerator?: number | null; denominator?: number | null }
    ): KpiTrendPoint[] => {
        const reg = getRegistryEntry(calculationKey);
        const versions = configBundle.versionsByKey.get(calculationKey) ?? [];
        const rawPoints = buckets.map((b) => {
            const s = evaluator(b.startMs, b.endMs);
            return {
                bucketKey: b.bucketKey,
                label: b.label,
                bucketEndDate: b.endDate,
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

    const fpbrTrend = buildRndTrend("rnd_fpbr", (sMs, eMs) => {
        const s = computeFpbr(sMs, eMs, false);
        return { actual: s.pct, numerator: s.passed, denominator: s.total };
    });
    trendsByKey.set("rnd_fpbr", fpbrTrend);

    trendsByKey.set(
        "rnd_recurring_nonconformity",
        buildRndTrend("rnd_recurring_nonconformity", (sMs, eMs) => {
            if (!hasRecurrenceRule) return { actual: null };
            const s = computeRecurringNc(sMs, eMs, false);
            return { actual: s.pct, numerator: s.recurringCount, denominator: s.total };
        })
    );
    trendsByKey.set(
        "rnd_product_traceability",
        buildRndTrend("rnd_product_traceability", (sMs, eMs) => {
            const s = computeTraceability(sMs, eMs, false);
            return { actual: s.pct, numerator: s.compliant, denominator: s.total };
        })
    );
    trendsByKey.set(
        "rnd_rm_first_pass",
        buildRndTrend("rnd_rm_first_pass", (sMs, eMs) => {
            const s = computeRmFirstPass(sMs, eMs, false);
            return { actual: s.pct, numerator: s.passed, denominator: s.total };
        })
    );
    trendsByKey.set(
        "rnd_in_process_param_pass",
        buildRndTrend("rnd_in_process_param_pass", (sMs, eMs) => {
            const s = computeInProcParams(sMs, eMs, false);
            return { actual: s.pct, numerator: s.passed, denominator: s.total };
        })
    );
    trendsByKey.set(
        "rnd_daily_qa_pass",
        buildRndTrend("rnd_daily_qa_pass", (sMs, eMs) => {
            const s = computeDailyQa(sMs, eMs, false);
            return { actual: s.pct, numerator: s.passed, denominator: s.total };
        })
    );
    trendsByKey.set(
        "rnd_inspection_compliance",
        buildRndTrend("rnd_inspection_compliance", (sMs, eMs) => {
            const s = computeInspectionCompliance(sMs, eMs, false);
            return { actual: s.pct, numerator: s.compliant, denominator: s.total };
        })
    );
    trendsByKey.set(
        "rnd_batch_release_timeliness",
        buildRndTrend("rnd_batch_release_timeliness", (sMs, eMs) => {
            if (!hasReleaseSla) return { actual: null };
            const s = computeBatchReleaseTimeliness(sMs, eMs, false);
            return { actual: s.pct, numerator: s.onTime, denominator: s.totalDue };
        })
    );

    const passStageComparison: RndPassStageComparison[] = [
        {
            stage: "Raw Material Receiving",
            passRatePct: rmCur.pct,
            passedCount: rmCur.passed,
            totalCount: rmCur.total,
        },
        {
            stage: "In-Process Parameters",
            passRatePct: inProcCur.pct,
            passedCount: inProcCur.passed,
            totalCount: inProcCur.total,
        },
        {
            stage: "Daily QA Inspections",
            passRatePct: dailyQaCur.pct,
            passedCount: dailyQaCur.passed,
            totalCount: dailyQaCur.total,
        },
        {
            stage: "Finished Product (FPBR)",
            passRatePct: fpbrCur.pct,
            passedCount: fpbrCur.passed,
            totalCount: fpbrCur.total,
        },
    ];

    // =========================================================================
    // Assemble All 9 Active R&D KPI Cards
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

    const fpbrCard = makeCard("rnd_fpbr", {
        actualValue: finalQa.error || jobOrders.error ? null : fpbrCur.pct,
        previousValue: finalQa.error || jobOrders.error ? null : fpbrPrev.pct,
        numerator: finalQa.error ? null : fpbrCur.passed,
        denominator: finalQa.error ? null : fpbrCur.total,
        numeratorLabel: "First-Pass Released Batches",
        denominatorLabel: "Total First-Inspection Batches",
        dataError: finalQa.error || jobOrders.error,
    });

    const qaCards: KpiCardResult[] = [
        makeCard("rnd_recurring_nonconformity", {
            actualValue: qaLogs.error || !hasRecurrenceRule ? null : ncCur.pct,
            previousValue: qaLogs.error || !hasRecurrenceRule ? null : ncPrev.pct,
            numerator: hasRecurrenceRule ? ncCur.recurringCount : null,
            denominator: hasRecurrenceRule ? ncCur.total : null,
            numeratorLabel: "Recurring Nonconformity Logs",
            denominatorLabel: "Total Rejection Logs",
            missingRuleLabel: !hasRecurrenceRule ? "Rule Not Configured" : null,
            dataError: qaLogs.error,
        }),
        makeCard("rnd_product_traceability", {
            actualValue: genealogy.error || joMaterials.error ? null : traceCur.pct,
            previousValue: genealogy.error || joMaterials.error ? null : tracePrev.pct,
            numerator: genealogy.error ? null : traceCur.compliant,
            denominator: genealogy.error ? null : traceCur.total,
            numeratorLabel: "Fully Traced Batches (BOM Complete)",
            denominatorLabel: "Completed Batches with BOM",
            dataError: genealogy.error || joMaterials.error,
        }),
    ];

    const qcCards: KpiCardResult[] = [
        fpbrCard,
        makeCard("rnd_rm_first_pass", {
            actualValue: poRecv.error ? null : rmCur.pct,
            previousValue: poRecv.error ? null : rmPrev.pct,
            numerator: poRecv.error ? null : rmCur.passed,
            denominator: poRecv.error ? null : rmCur.total,
            numeratorLabel: "First-Pass Accepted RM Lots",
            denominatorLabel: "Total Inspected RM Lots",
            dataError: poRecv.error,
        }),
        makeCard("rnd_in_process_param_pass", {
            actualValue: qaRecords.error ? null : inProcCur.pct,
            previousValue: qaRecords.error ? null : inProcPrev.pct,
            numerator: qaRecords.error ? null : inProcCur.passed,
            denominator: qaRecords.error ? null : inProcCur.total,
            numeratorLabel: "Passed Parameter Checks",
            denominatorLabel: "Total Parameter Checks",
            dataError: qaRecords.error,
        }),
        makeCard("rnd_daily_qa_pass", {
            actualValue: dailyQa.error ? null : dailyQaCur.pct,
            previousValue: dailyQa.error ? null : dailyQaPrev.pct,
            numerator: dailyQa.error ? null : dailyQaCur.passed,
            denominator: dailyQa.error ? null : dailyQaCur.total,
            numeratorLabel: "Passed Daily QA Inspections",
            denominatorLabel: "Total Daily QA Inspections",
            dataError: dailyQa.error,
        }),
        makeCard("rnd_inspection_compliance", {
            actualValue: routes.error || qaRecords.error ? null : inspCompCur.pct,
            previousValue: routes.error || qaRecords.error ? null : inspCompPrev.pct,
            numerator: routes.error ? null : inspCompCur.compliant,
            denominator: routes.error ? null : inspCompCur.total,
            numeratorLabel: "Routes with Full Parameter Coverage",
            denominatorLabel: "Completed QA-Required Routes",
            dataError: routes.error || qaRecords.error,
        }),
        makeCard("rnd_batch_release_timeliness", {
            actualValue: finalQa.error || !hasReleaseSla ? null : relTimeCur.pct,
            previousValue: finalQa.error || !hasReleaseSla ? null : relTimePrev.pct,
            numerator: hasReleaseSla ? relTimeCur.onTime : null,
            denominator: hasReleaseSla ? relTimeCur.totalDue : null,
            numeratorLabel: "Batches Released Within SLA",
            denominatorLabel: "Batches Due for Release (Incl. Overdue)",
            missingRuleLabel: !hasReleaseSla ? "SLA Not Configured" : null,
            subMetrics: [
                {
                    label: "Avg Release Lead Time",
                    value: relTimeCur.avgReleaseHours,
                    formattedValue:
                        relTimeCur.avgReleaseHours !== null
                            ? `${relTimeCur.avgReleaseHours.toFixed(2)} hrs`
                            : "-",
                },
            ],
            dataError: finalQa.error || jobOrders.error,
        }),
    ];

    const allCards = [...qaCards, ...qcCards];
    const healthSummary = summarizeKpiHealth(allCards);

    const buildGroupScore = (group: string, items: KpiCardResult[]): RndGroupScore => {
        const s = summarizeKpiHealth(items);
        return {
            group,
            achieved: s.achieved,
            warning: s.warning,
            missed: s.missed,
            notConfigured: s.notConfigured,
            noData: s.noData,
            total: s.totalKpis,
        };
    };

    const groupScores: RndGroupScore[] = [
        buildGroupScore("QA & R&D (Prevention)", qaCards),
        buildGroupScore("QC & R&D (Verification)", qcCards),
    ];

    for (const c of allCards) {
        if (c.status === "missed") {
            exceptions.push({
                id: `breach-${c.calculationKey}`,
                source: "Target Breach",
                kpiCode: c.kpiCode,
                referenceNo: c.displayName,
                description: `Actual ${c.formattedActual} missed approved target ${c.formattedTarget} (variance ${c.formattedVariance}).`,
                severity: "Critical",
                occurredAt: dataFreshnessUtc,
                status: "Missed Target",
            });
        }
    }

    const scorecardRows: RndScorecardRow[] = allCards.map((c) => ({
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

    return {
        payload: {
            section,
            filters,
            timeZone,
            dataFreshnessUtc,
            configError: configBundle.configError,
            sectionErrors,
            motherKpi: fpbrCard,
            healthSummary,
            groupScores,
            cards: allCards,
            qaCards,
            qcCards,
            fpbrTrend,
            passStageComparison,
            defectPareto: ncCur.defectPareto,
            labStatusSummary,
            exceptions,
            scorecardRows,
        },
        detailData: {
            fpbrRows: fpbrCur.rows,
            ncRows: ncCur.rows,
            traceRows: traceCur.rows,
            rmRows: rmCur.rows,
            inProcRows: inProcCur.rows,
            dailyQaRows: dailyQaCur.rows,
            inspCompRows: inspCompCur.rows,
            releaseTimeRows: relTimeCur.rows,
            trendsByKey,
            exclusionsByKey,
        },
    };
}

export async function buildRndKpiReport(
    searchParams: URLSearchParams,
    signal?: AbortSignal
): Promise<RndKpiPayload> {
    const timeZone = await fetchConfiguredTimeZone();
    const { filters, bounds, section, bypassCache } = parseFilters(searchParams, timeZone);

    const cacheKey = `rnd:${JSON.stringify({ filters, timeZone })}`;
    if (!bypassCache) {
        const cached = getCachedSummary<InternalRndComputeResult>(cacheKey);
        if (cached) {
            return { ...cached.payload, section };
        }
    }

    const computed = await computeRndInternal(filters, bounds, section, timeZone, signal);
    setCachedSummary(cacheKey, computed, 30_000);
    return computed.payload;
}

export async function buildRndKpiDetail(
    calculationKey: string,
    searchParams: URLSearchParams,
    signal?: AbortSignal
): Promise<KpiDrilldownPayload> {
    const entry = getRegistryEntry(calculationKey);
    if (!entry || entry.dashboardType !== "RND") {
        throw new Error(`Unknown R&D KPI key: ${calculationKey}`);
    }

    const timeZone = await fetchConfiguredTimeZone();
    const { filters, bounds, bypassCache } = parseFilters(searchParams, timeZone);
    const cacheKey = `rnd:${JSON.stringify({ filters, timeZone })}`;

    let computed = !bypassCache ? getCachedSummary<InternalRndComputeResult>(cacheKey) : null;
    if (!computed) {
        computed = await computeRndInternal(filters, bounds, "summary", timeZone, signal);
        setCachedSummary(cacheKey, computed, 30_000);
    }

    const kpi = computed.payload.cards.find((c) => c.calculationKey === calculationKey);
    if (!kpi) throw new Error(`KPI result not found for ${calculationKey}`);

    const { detailData } = computed;
    const trend = detailData.trendsByKey.get(calculationKey) ?? [];
    const exclusions = detailData.exclusionsByKey.get(calculationKey) ?? [];

    switch (calculationKey) {
        case "rnd_recurring_nonconformity":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Top Defect / Rejection Reasons",
                breakdown: computed.payload.defectPareto.map((p) => ({
                    label: p.reason,
                    actual: p.occurrences,
                    formattedActual: `${p.occurrences} logs`,
                    numerator: p.occurrences,
                    denominator: null,
                })),
                columns: [
                    { key: "jobOrderNo", label: "Job Order", type: "text" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "reason", label: "Defect Reason", type: "text" },
                    { key: "rejectedQty", label: "Rejected Qty", type: "number" },
                    { key: "keyOccurrences", label: "Occurrences in Period", type: "number" },
                    { key: "officer", label: "Inspector", type: "text" },
                    { key: "inspectedAt", label: "Inspected At", type: "datetime" },
                    { key: "status", label: "Recurrence", type: "status" },
                ],
                rows: detailData.ncRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "rnd_product_traceability":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Batch BOM Traceability Status",
                breakdown: [
                    {
                        label: "Compliant",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Incomplete Trace",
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
                    { key: "jobOrderNo", label: "Job Order", type: "text" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "requiredComponents", label: "Required BOM Components", type: "number" },
                    { key: "tracedComponents", label: "Traced Components", type: "number" },
                    { key: "hasOutputLot", label: "Output Lot Linked", type: "text" },
                    { key: "completedAt", label: "Completed At", type: "datetime" },
                    { key: "status", label: "Compliance", type: "status" },
                ],
                rows: detailData.traceRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "rnd_rm_first_pass":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Incoming Raw Material First-Pass Outcome",
                breakdown: [
                    {
                        label: "First-Pass Accepted",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Failed / Quarantined",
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
                    { key: "batchNo", label: "Batch / Receipt", type: "text" },
                    { key: "productName", label: "Material", type: "text" },
                    { key: "supplierName", label: "Supplier", type: "text" },
                    { key: "qaStatus", label: "QA Status", type: "text" },
                    { key: "isReplacement", label: "Replacement", type: "text" },
                    { key: "receivedAt", label: "Received At", type: "datetime" },
                    { key: "status", label: "Outcome", type: "status" },
                ],
                rows: detailData.rmRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "rnd_in_process_param_pass":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "In-Process Parameter Checks",
                breakdown: [
                    {
                        label: "Passed",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Failed",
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
                    { key: "jobOrderNo", label: "Job Order", type: "text" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "parameter", label: "QA Parameter", type: "text" },
                    { key: "officer", label: "Inspector", type: "text" },
                    { key: "inspectedAt", label: "Inspected At", type: "datetime" },
                    { key: "status", label: "Result", type: "status" },
                ],
                rows: detailData.inProcRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "rnd_daily_qa_pass":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Daily QA Inspections",
                breakdown: [
                    {
                        label: "Passed",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Failed / Hold",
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
                    { key: "jobOrderNo", label: "Job Order", type: "text" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "sensoryStatus", label: "Sensory", type: "text" },
                    { key: "weightCheck", label: "Weight Check", type: "text" },
                    { key: "labStatus", label: "Lab Status", type: "text" },
                    { key: "actionTaken", label: "Action", type: "text" },
                    { key: "officer", label: "Inspector", type: "text" },
                    { key: "inspectedAt", label: "Inspected At", type: "datetime" },
                    { key: "status", label: "Outcome", type: "status" },
                ],
                rows: detailData.dailyQaRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "rnd_inspection_compliance":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Route Parameter Coverage",
                breakdown: [
                    {
                        label: "Full Coverage",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Incomplete Coverage",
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
                    { key: "jobOrderNo", label: "Job Order", type: "text" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "routeId", label: "Route ID", type: "text" },
                    { key: "requiredParams", label: "Template Parameters", type: "number" },
                    { key: "recordedParams", label: "Recorded Parameters", type: "number" },
                    { key: "completedAt", label: "Completed At", type: "datetime" },
                    { key: "status", label: "Coverage", type: "status" },
                ],
                rows: detailData.inspCompRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        case "rnd_batch_release_timeliness":
            return {
                kpi,
                exclusions,
                trend,
                breakdownTitle: "Batch Release Timeliness",
                breakdown: [
                    {
                        label: "On Time",
                        actual: kpi.numerator,
                        formattedActual: String(kpi.numerator ?? 0),
                        numerator: kpi.numerator,
                        denominator: kpi.denominator,
                    },
                    {
                        label: "Late / Open Overdue",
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
                    { key: "jobOrderNo", label: "Job Order", type: "text" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "productionCompletedAt", label: "Production Completed", type: "datetime" },
                    { key: "releasedAt", label: "Final Release Approved", type: "datetime" },
                    { key: "slaHours", label: "SLA (hrs)", type: "number" },
                    { key: "elapsedHours", label: "Elapsed (hrs)", type: "number" },
                    { key: "officer", label: "Release Officer", type: "text" },
                    { key: "status", label: "Timeliness", type: "status" },
                ],
                rows: detailData.releaseTimeRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };

        default:
            // FPBR
            return {
                kpi,
                exclusions,
                trend: computed.payload.fpbrTrend,
                breakdownTitle: "Quality Pass Rates by Stage (%)",
                breakdown: computed.payload.passStageComparison.map((s) => ({
                    label: s.stage,
                    actual: s.passRatePct,
                    formattedActual: s.passRatePct !== null ? `${s.passRatePct}%` : "-",
                    numerator: s.passedCount,
                    denominator: s.totalCount,
                })),
                columns: [
                    { key: "jobOrderNo", label: "Job Order", type: "text" },
                    { key: "productName", label: "Product", type: "text" },
                    { key: "inspectedQty", label: "Inspected Qty", type: "number" },
                    { key: "defectQty", label: "Defect Qty", type: "number" },
                    { key: "disposition", label: "Disposition", type: "text" },
                    { key: "microStatus", label: "Micro Status", type: "text" },
                    { key: "officer", label: "Approved By", type: "text" },
                    { key: "approvedAt", label: "Approved At", type: "datetime" },
                    { key: "status", label: "First-Pass Result", type: "status" },
                ],
                rows: detailData.fpbrRows,
                dataFreshnessUtc: computed.payload.dataFreshnessUtc,
                timeZone,
            };
    }
}

export async function buildRndFilterCatalog(signal?: AbortSignal): Promise<RndFilterCatalog> {
    const [branchesRes, productsRes, suppliersRes] = await Promise.allSettled([
        fetchDirectusCollection(
            "branches",
            "id,branch_name,branch_code,isActive",
            { sort: "branch_name", "filter[isActive][_eq]": "1" },
            signal
        ),
        fetchDirectusCollection("products", "product_id,parent_id,product_name,product_code", { sort: "product_name" }, signal),
        fetchDirectusCollection("suppliers", "id,supplier_name", { sort: "supplier_name" }, signal),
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

    const suppliers =
        suppliersRes.status === "fulfilled"
            ? suppliersRes.value
                  .map((s) => {
                      const id = relationId(s.id, ["id"]);
                      if (!id) return null;
                      return {
                          value: String(id),
                          label: textOrNull(s.supplier_name) || `Supplier #${id}`,
                      };
                  })
                  .filter((x): x is NonNullable<typeof x> => x !== null)
            : [];

    return { branches, products, suppliers };
}
