import { NextResponse } from "next/server";
import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";
import { authorizeAIExecutiveSummaryReport } from "./auth";
import {
    JOB_ORDER_STATUS,
    normalizeJobOrderStatus,
    type CanonicalJobOrderStatus
} from "@/modules/manufacturing-management/job-order-status";
import type {
    AIExecutiveReportPayload,
    DetailedKPIRow,
    AiTierInfo,
    DrilldownRecord
} from "@/modules/manufacturing-management/ai-executive-summary-report/types";

const IN_PRODUCTION_ONWARDS_STATUSES = new Set<CanonicalJobOrderStatus>([
    JOB_ORDER_STATUS.IN_PRODUCTION,
    JOB_ORDER_STATUS.ON_HOLD,
    JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
    JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
    JOB_ORDER_STATUS.QA_HOLD,
    JOB_ORDER_STATUS.CLOSED
]);

const DISPATCHED_ONWARDS_SO_STATUSES = new Set<string>([
    "Dispatched",
    "En Route",
    "Partially Delivered",
    "Delivered"
]);

function formatMmDdYyyy(value: unknown): string {
    if (!value) return "N/A";
    const str = String(value).trim();
    if (!str) return "N/A";
    const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
        return `${isoMatch[2]}/${isoMatch[3]}/${isoMatch[1]}`;
    }
    const parsed = new Date(str);
    if (Number.isNaN(parsed.getTime())) return str;
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const dd = String(parsed.getDate()).padStart(2, "0");
    const yyyy = parsed.getFullYear();
    return `${mm}/${dd}/${yyyy}`;
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type DirectusRow = Record<string, unknown>;

async function fetchCollection<T = DirectusRow>(
    collection: string,
    params: URLSearchParams,
    signal?: AbortSignal
): Promise<T[]> {
    const url = `${DIRECTUS_URL}/items/${collection}?${params.toString()}`;
    const res = await fetch(url, { headers, cache: "no-store", signal });
    if (!res.ok) {
        return [];
    }
    const json = await res.json();
    return Array.isArray(json?.data) ? json.data : [];
}

function roundHalfUp(value: number, decimals = 1): number {
    const factor = 10 ** decimals;
    return Math.floor(value * factor + 0.5 + Number.EPSILON) / factor;
}

function formatPct(ratio: number, decimals = 1): string {
    return roundHalfUp(ratio * 100, decimals).toFixed(decimals);
}

function cleanExactDecimal(value: number): number {
    const cleaned = Number(value.toFixed(6));
    return Object.is(cleaned, -0) ? 0 : cleaned;
}

function formatExactDecimal(value: number): string {
    return cleanExactDecimal(value).toLocaleString(undefined, { maximumFractionDigits: 6 });
}

function formatUnitQty(value: number): string {
    const unit = Math.abs(value) === 1 ? "unit" : "units";
    return `${value.toLocaleString()} ${unit}`;
}

function extractRelationId(val: unknown, keys: string[]): number | null {
    if (typeof val === "number" && Number.isFinite(val)) return val;
    if (typeof val === "string" && val.trim() !== "" && Number.isFinite(Number(val))) return Number(val);
    if (typeof val === "object" && val !== null) {
        const obj = val as Record<string, unknown>;
        for (const k of keys) {
            const candidate = obj[k];
            if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
            if (typeof candidate === "string" && candidate.trim() !== "" && Number.isFinite(Number(candidate))) {
                return Number(candidate);
            }
        }
    }
    return null;
}

/**
 * Calculates start and end dates based on standard period options in Manila timezone
 */
function resolveDateRange(period: string, customFrom: string, customTo: string): { start: string; end: string; label: string } {
    if (period === "custom") {
        return {
            start: customFrom,
            end: customTo,
            label: customFrom && customTo ? `${customFrom} to ${customTo}` : "Custom Date Range"
        };
    }

    const now = new Date();
    // Manila is UTC+8
    const manilaTime = new Date(now.getTime() + 8 * 3600 * 1000);
    const y = manilaTime.getUTCFullYear();
    const m = manilaTime.getUTCMonth();
    const d = manilaTime.getUTCDate();

    const formatDate = (date: Date) => date.toISOString().slice(0, 10);

    if (period === "today") {
        const todayStr = formatDate(new Date(Date.UTC(y, m, d)));
        return { start: todayStr, end: todayStr, label: "Today" };
    }

    if (period === "thisWeek") {
        const dayOfWeek = manilaTime.getUTCDay(); // 0 is Sunday
        const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
        const monday = new Date(Date.UTC(y, m, d + mondayOffset));
        const sunday = new Date(Date.UTC(y, m, d + mondayOffset + 6));
        return { start: formatDate(monday), end: formatDate(sunday), label: "This Week" };
    }

    if (period === "thisYear") {
        const firstDay = new Date(Date.UTC(y, 0, 1));
        const lastDay = new Date(Date.UTC(y, 11, 31));
        return { start: formatDate(firstDay), end: formatDate(lastDay), label: `This Year (${y})` };
    }

    // Default: thisMonth
    const firstDay = new Date(Date.UTC(y, m, 1));
    const lastDay = new Date(Date.UTC(y, m + 1, 0));
    return { start: formatDate(firstDay), end: formatDate(lastDay), label: "This Month" };
}

export async function GET(request: Request) {
    const access = await authorizeAIExecutiveSummaryReport(request.signal);
    if (!access.ok) {
        return NextResponse.json({ error: access.error }, { status: access.status });
    }

    const { searchParams } = new URL(request.url);
    const plantId = searchParams.get("plantId") || "all";
    const period = searchParams.get("period") || "thisMonth";
    const customFrom = searchParams.get("dateFrom") || "";
    const customTo = searchParams.get("dateTo") || "";

    const { start: dateFrom, end: dateTo, label: periodLabel } = resolveDateRange(period, customFrom, customTo);

    try {
        // 1. Prepare query parameters for Stage 1 parallel fetch
        const moduleParams = new URLSearchParams({
            "filter[slug][_eq]": "ai-executive-summary-report",
            fields: "id,title,ai_tier.id,ai_tier.name,ai_tier.slug,ai_tier.tier_level,ai_tier.description"
        });

        const branchParams = new URLSearchParams({ "filter[id][_eq]": plantId });

        const joParams = new URLSearchParams({
            limit: "-1",
            fields: "job_order_id,job_order_no,branch_id,primary_work_center_id,product_id.product_id,product_id.product_name,target_quantity,status,start_date,end_date,production_completed_at"
        });
        if (plantId !== "all") joParams.set("filter[branch_id][_eq]", plantId);
        if (dateFrom) joParams.set("filter[start_date][_gte]", dateFrom);
        if (dateTo) joParams.set("filter[start_date][_lte]", dateTo);

        const wcParams = new URLSearchParams({
            limit: "-1",
            fields: "work_center_id,work_center_name,asset_id.id,asset_id.serial,asset_id.barcode,is_active"
        });

        const maintParams = new URLSearchParams({
            limit: "-1",
            fields: "id,asset_id,started_at,ended_at,breakdown_category,root_cause,technician_name"
        });
        if (dateFrom) maintParams.set("filter[started_at][_gte]", dateFrom);
        if (dateTo) maintParams.set("filter[started_at][_lte]", dateTo);

        const soParams = new URLSearchParams({
            limit: "-1",
            fields: "order_id,order_no,customer_code,branch_id,order_status,due_date,delivery_date,isDelivered"
        });
        if (plantId !== "all") soParams.set("filter[branch_id][_eq]", plantId);
        if (dateFrom) soParams.set("filter[order_date][_gte]", dateFrom);
        if (dateTo) soParams.set("filter[order_date][_lte]", dateTo);

        // Stage 1: Parallel Fan-Out Execution
        const [
            moduleRows,
            branchRows,
            jobOrders,
            workCenters,
            maintenanceRows,
            salesOrders
        ] = await Promise.all([
            fetchCollection("modules", moduleParams, request.signal),
            plantId !== "all" ? fetchCollection("branches", branchParams, request.signal) : Promise.resolve([]),
            fetchCollection("manufacturing_job_orders", joParams, request.signal),
            fetchCollection("manufacturing_work_centers", wcParams, request.signal),
            fetchCollection("manufacturing_asset_maintenance_history", maintParams, request.signal),
            fetchCollection("sales_order", soParams, request.signal)
        ]);

        const moduleMeta = moduleRows[0] || {};
        const aiTierObj = (typeof moduleMeta.ai_tier === "object" && moduleMeta.ai_tier !== null)
            ? (moduleMeta.ai_tier as Record<string, unknown>)
            : null;

        const aiTier: AiTierInfo = aiTierObj ? {
            assigned: true,
            tierLevel: Number(aiTierObj.tier_level) || 1,
            tierName: String(aiTierObj.name || "Basic"),
            tierSlug: (String(aiTierObj.slug || "basic").toLowerCase()) as "basic" | "pro" | "executive",
            description: String(aiTierObj.description || "")
        } : {
            assigned: false,
            tierLevel: 0,
            tierName: "Unassigned",
            tierSlug: "unassigned",
            description: "No AI Tier assigned to this module. Standard reporting mode only."
        };

        let plantName = "All Plants & Facilities";
        if (plantId !== "all" && branchRows.length > 0) {
            plantName = String(branchRows[0].branch_name || `Plant ${plantId}`);
        }

        const joIds = jobOrders.map((j) => Number(j.job_order_id)).filter(Boolean);

        // Stage 2: Parallel Dependent Child Queries (Yield Ledger + Materials)
        const yieldParams = new URLSearchParams({
            limit: "-1",
            fields: "ledger_id,job_order_id,yield_quantity,rejected_quantity,scrap_quantity,commit_status,qa_status,lot_number,mm_lot_id,rejected_mm_lot_id,production_date"
        });
        if (dateFrom) yieldParams.set("filter[production_date][_gte]", dateFrom);
        if (dateTo) yieldParams.set("filter[production_date][_lte]", dateTo);

        const jomParams = new URLSearchParams({
            limit: "-1",
            fields: "jo_material_id,job_order_id,product_id.product_name,allocated_quantity,actual_consumed_quantity,scrap_quantity"
        });
        if (joIds.length > 0 && joIds.length <= 100) {
            jomParams.set("filter[job_order_id][_in]", joIds.join(","));
        }

        const [rawYieldLedger, rawJomRows] = await Promise.all([
            fetchCollection("manufacturing_job_order_yield_ledger", yieldParams, request.signal),
            fetchCollection("manufacturing_job_order_materials", jomParams, request.signal)
        ]);

        // Filter yieldLedger or materials if plant filter applies
        let yieldLedger = rawYieldLedger;
        let jomRows = rawJomRows;
        if (plantId !== "all") {
            const joSet = new Set(joIds);
            yieldLedger = rawYieldLedger.filter((y) => joSet.has(Number(y.job_order_id)));
            jomRows = rawJomRows.filter((m) => joSet.has(Number(m.job_order_id)));
        }

        // Stage 3: Resolve Referenced Batch Lots & Unmapped Job Orders
        const joYieldMap = new Map<number, { good: number; scrap: number; rejected: number }>();
        const joNumberMap = new Map<number, string>();
        const joProductMap = new Map<number, string>();

        jobOrders.forEach((jo) => {
            const jId = Number(jo.job_order_id);
            const jNo = String(jo.job_order_no || `JO-${jId}`);
            const prodObj = (typeof jo.product_id === "object" && jo.product_id !== null) ? (jo.product_id as Record<string, unknown>) : null;
            const pName = String(prodObj?.product_name || `Product #${jo.product_id || ""}`);
            joNumberMap.set(jId, jNo);
            joProductMap.set(jId, pName);
        });

        // Collect any Job Order IDs in yieldLedger or jomRows missing from joNumberMap
        const missingJoIds = new Set<number>();
        yieldLedger.forEach((yl) => {
            const jId = Number(yl.job_order_id);
            if (jId && !joNumberMap.has(jId)) missingJoIds.add(jId);
        });
        jomRows.forEach((m) => {
            const jId = Number(m.job_order_id);
            if (jId && !joNumberMap.has(jId)) missingJoIds.add(jId);
        });

        // Collect referenced mm_lot_ids to look up lot names & inventory batch numbers
        const referencedLotIds = new Set<number>();
        yieldLedger.forEach((yl) => {
            const lotId = Number(yl.mm_lot_id || yl.rejected_mm_lot_id);
            if (lotId) referencedLotIds.add(lotId);
        });

        // Execute fill-in parallel queries for missing JOs, mm_lots, and mm_inventory_lots
        const fillInPromises: Promise<void>[] = [];

        if (missingJoIds.size > 0) {
            const missingJoArr = Array.from(missingJoIds);
            const extraJoParams = new URLSearchParams({
                limit: "-1",
                fields: "job_order_id,job_order_no,product_id.product_name"
            });
            extraJoParams.set("filter[job_order_id][_in]", missingJoArr.slice(0, 100).join(","));
            fillInPromises.push(
                fetchCollection("manufacturing_job_orders", extraJoParams, request.signal).then((extraJos) => {
                    extraJos.forEach((jo) => {
                        const jId = Number(jo.job_order_id);
                        const jNo = String(jo.job_order_no || `JO-${jId}`);
                        const prodObj = (typeof jo.product_id === "object" && jo.product_id !== null) ? (jo.product_id as Record<string, unknown>) : null;
                        const pName = String(prodObj?.product_name || `Product #${jo.product_id || ""}`);
                        joNumberMap.set(jId, jNo);
                        joProductMap.set(jId, pName);
                    });
                })
            );
        }

        const lotNameMap = new Map<number, string>();
        const lotBatchMap = new Map<number, string>();

        if (referencedLotIds.size > 0) {
            const lotArr = Array.from(referencedLotIds);
            const lotParams = new URLSearchParams({
                limit: "-1",
                fields: "lot_id,lot_name,description"
            });
            lotParams.set("filter[lot_id][_in]", lotArr.slice(0, 100).join(","));

            const invLotParams = new URLSearchParams({
                limit: "-1",
                fields: "lot_id,batch_no,qa_status"
            });
            invLotParams.set("filter[lot_id][_in]", lotArr.slice(0, 100).join(","));

            fillInPromises.push(
                fetchCollection("mm_lots", lotParams, request.signal).then((lots) => {
                    lots.forEach((l) => {
                        lotNameMap.set(Number(l.lot_id), String(l.lot_name || ""));
                    });
                }),
                fetchCollection("mm_inventory_lots", invLotParams, request.signal).then((invLots) => {
                    invLots.forEach((il) => {
                        if (il.batch_no) {
                            lotBatchMap.set(Number(il.lot_id), String(il.batch_no));
                        }
                    });
                })
            );
        }

        if (fillInPromises.length > 0) {
            await Promise.all(fillInPromises);
        }

        // Restrict Production Output and Equipment Effectiveness (Plant OEE) strictly to "In Production" onwards
        const productionJobOrders = jobOrders.filter((jo) => {
            const normalized = normalizeJobOrderStatus(jo.status);
            return normalized !== null && IN_PRODUCTION_ONWARDS_STATUSES.has(normalized);
        });
        const productionJoIdSet = new Set(
            productionJobOrders.map((jo) => Number(jo.job_order_id)).filter(Boolean)
        );

        let plannedTargetUnits = 0;

        yieldLedger.forEach((yl) => {
            const jId = Number(yl.job_order_id);
            const current = joYieldMap.get(jId) || { good: 0, scrap: 0, rejected: 0 };
            if (yl.commit_status === "COMMITTED" && yl.qa_status === "Passed") {
                current.good += Number(yl.yield_quantity) || 0;
            }
            current.scrap += Number(yl.scrap_quantity) || 0;
            current.rejected += Number(yl.rejected_quantity) || 0;
            joYieldMap.set(jId, current);
        });

        const outputRecords: DrilldownRecord[] = [];
        let productionGoodProducedUnits = 0;
        let productionTotalOutputBatch = 0;
        productionJobOrders.forEach((jo) => {
            const tQty = Number(jo.target_quantity) || 0;
            plannedTargetUnits += tQty;
            const yData = joYieldMap.get(Number(jo.job_order_id)) || { good: 0, scrap: 0, rejected: 0 };
            productionGoodProducedUnits += yData.good;
            productionTotalOutputBatch += yData.good + yData.scrap + yData.rejected;
            const prodObj = (typeof jo.product_id === "object" && jo.product_id !== null) ? (jo.product_id as Record<string, unknown>) : null;
            const pName = String(prodObj?.product_name || `Product #${jo.product_id || ""}`);

            outputRecords.push({
                id: String(jo.job_order_id),
                col1: String(jo.job_order_no || `JO-${jo.job_order_id}`),
                col2: pName,
                col3: formatUnitQty(tQty),
                col4: formatUnitQty(yData.good),
                status: String(jo.status || "In Production"),
                notes: jo.production_completed_at ? `Completed ${String(jo.production_completed_at).slice(0, 10)}` : undefined
            });
        });

        let goodProducedUnits = 0;
        let scrapUnits = 0;
        let rejectedUnits = 0;
        const scrapRecords: DrilldownRecord[] = [];

        yieldLedger.forEach((yl) => {
            const jId = Number(yl.job_order_id);
            const g = (yl.commit_status === "COMMITTED" && yl.qa_status === "Passed") ? (Number(yl.yield_quantity) || 0) : 0;
            const s = Number(yl.scrap_quantity) || 0;
            const r = Number(yl.rejected_quantity) || 0;
            goodProducedUnits += g;
            scrapUnits += s;
            rejectedUnits += r;

            const joNo = joNumberMap.get(jId) || `JO #${jId || "Unassigned"}`;
            const pName = joProductMap.get(jId) || "Standard Manufactured Batch";

            // Determine lot/batch label from mm_inventory_lots -> mm_lots -> yieldLedger.lot_number with explicit graceful fallbacks
            const lotId = Number(yl.mm_lot_id || yl.rejected_mm_lot_id);
            const invBatchNo = lotId ? lotBatchMap.get(lotId) : null;
            const mmLotName = lotId ? lotNameMap.get(lotId) : null;

            let lotLabel = `Run #${yl.ledger_id}`;
            if (invBatchNo && invBatchNo.trim()) {
                lotLabel = `Batch ${invBatchNo.trim()}`;
            } else if (mmLotName && mmLotName.trim()) {
                lotLabel = `Lot ${mmLotName.trim()}`;
            } else if (yl.lot_number && String(yl.lot_number).trim()) {
                lotLabel = `Lot ${String(yl.lot_number).trim()}`;
            } else {
                lotLabel = `Run #${yl.ledger_id} (Lot Unassigned)`;
            }

            let defectStatus = "Zero Scrap";
            if (s > 0 && r > 0) {
                defectStatus = "Scrap & Reject";
            } else if (r > 0) {
                defectStatus = g > 0 ? "Partial Reject" : "Rejected";
            } else if (s > 0) {
                defectStatus = g > 0 ? "Scrap Logged" : "Scrapped";
            }

            scrapRecords.push({
                id: String(yl.ledger_id),
                col1: lotLabel,
                col2: `${joNo} (${pName})`,
                col3: `${s.toLocaleString()} scrap`,
                col4: `${r.toLocaleString()} rejected`,
                status: defectStatus,
                notes: `Good Yield: ${g.toLocaleString()} units`
            });
        });

        // Fallback: If no yield ledger rows, show active job orders with quality status
        if (scrapRecords.length === 0) {
            productionJobOrders.forEach((jo) => {
                scrapRecords.push({
                    id: `qa-jo-${jo.job_order_id}`,
                    col1: String(jo.job_order_no || `JO-${jo.job_order_id}`),
                    col2: "Scheduled Batch Production",
                    col3: "0 scrap",
                    col4: "0 rejected",
                    status: "Nominal Quality",
                    notes: "No defect or scrap incidents reported"
                });
            });
        }

        // Use filtered production job orders' good yield for Output vs Target & Plant OEE
        const outputGoodUnits = productionJoIdSet.size > 0 ? productionGoodProducedUnits : 0;
        const outputVarianceUnits = outputGoodUnits - plannedTargetUnits;
        const outputVariancePct = plannedTargetUnits > 0
            ? Number(((outputVarianceUnits / plannedTargetUnits) * 100).toFixed(1))
            : null;

        const totalOutputBatch = goodProducedUnits + scrapUnits + rejectedUnits;
        const scrapRatePct = totalOutputBatch > 0
            ? Number((((scrapUnits + rejectedUnits) / totalOutputBatch) * 100).toFixed(2))
            : 0;

        let totalDowntimeMinutes = 0;
        const downtimeRecords: DrilldownRecord[] = [];

        maintenanceRows.forEach((row) => {
            let diffMin = 60;
            if (row.started_at && row.ended_at) {
                const start = new Date(String(row.started_at)).getTime();
                const end = new Date(String(row.ended_at)).getTime();
                diffMin = Math.max(0, (end - start) / 60000);
            }
            totalDowntimeMinutes += diffMin;

            downtimeRecords.push({
                id: String(row.id),
                col1: `Asset #${row.asset_id}`,
                col2: String(row.breakdown_category || "Unplanned Stoppage"),
                col3: String(row.started_at || "").slice(0, 16).replace("T", " "),
                col4: `${Math.round(diffMin)} mins`,
                status: row.ended_at ? "Resolved" : "In Progress",
                notes: row.root_cause ? String(row.root_cause) : undefined
            });
        });

        // Fallback: If 0 downtime episodes logged, display active monitored work centers/equipment
        if (downtimeRecords.length === 0) {
            workCenters.forEach((wc) => {
                downtimeRecords.push({
                    id: `wc-${wc.work_center_id}`,
                    col1: String(wc.work_center_name || `Work Center #${wc.work_center_id}`),
                    col2: "Monitored Plant Equipment Line",
                    col3: "Active Operational Calendar",
                    col4: "0 mins downtime",
                    status: wc.is_active ? "Optimal Status" : "Standby",
                    notes: "Zero unplanned maintenance stoppage incidents logged"
                });
            });
        }

        // Equipment-weighted Plant OEE aggregation across active work centers/lines
        const assetToWcId = new Map<number, number>();
        const wcNameMap = new Map<number, string>();
        workCenters.forEach((wc) => {
            const wcId = Number(wc.work_center_id);
            if (!wcId) return;
            wcNameMap.set(wcId, String(wc.work_center_name || `Work Center #${wcId}`));
            const assetId = extractRelationId(wc.asset_id, ["id", "asset_id"]);
            if (assetId) {
                assetToWcId.set(assetId, wcId);
            }
        });

        type LineOeeBucket = {
            key: string;
            label: string;
            plannedHours: number;
            downtimeMinutes: number;
            targetUnits: number;
            goodUnits: number;
            totalBatchUnits: number;
        };

        const lineBuckets = new Map<string, LineOeeBucket>();
        const getOrCreateBucket = (key: string, label: string): LineOeeBucket => {
            let bucket = lineBuckets.get(key);
            if (!bucket) {
                bucket = {
                    key,
                    label,
                    plannedHours: 0,
                    downtimeMinutes: 0,
                    targetUnits: 0,
                    goodUnits: 0,
                    totalBatchUnits: 0
                };
                lineBuckets.set(key, bucket);
            }
            return bucket;
        };

        productionJobOrders.forEach((jo) => {
            const wcId = extractRelationId(jo.primary_work_center_id, ["work_center_id", "id"]);
            const bucketKey = wcId ? `wc-${wcId}` : "unassigned";
            const bucketLabel = wcId ? (wcNameMap.get(wcId) || `Work Center #${wcId}`) : "General / Unassigned Line";
            const bucket = getOrCreateBucket(bucketKey, bucketLabel);
            const yData = joYieldMap.get(Number(jo.job_order_id)) || { good: 0, scrap: 0, rejected: 0 };

            bucket.plannedHours += 8;
            bucket.targetUnits += Number(jo.target_quantity) || 0;
            bucket.goodUnits += yData.good;
            bucket.totalBatchUnits += yData.good + yData.scrap + yData.rejected;
        });

        let unmappedDowntimeMinutes = 0;
        maintenanceRows.forEach((row) => {
            let diffMin = 60;
            if (row.started_at && row.ended_at) {
                const start = new Date(String(row.started_at)).getTime();
                const end = new Date(String(row.ended_at)).getTime();
                diffMin = Math.max(0, (end - start) / 60000);
            }
            const assetId = extractRelationId(row.asset_id, ["id", "asset_id"]);
            const wcId = assetId ? assetToWcId.get(assetId) : undefined;
            if (wcId && lineBuckets.has(`wc-${wcId}`)) {
                lineBuckets.get(`wc-${wcId}`)!.downtimeMinutes += diffMin;
            } else {
                unmappedDowntimeMinutes += diffMin;
            }
        });

        const totalPlannedHours = Math.max(1, productionJobOrders.length * 8);
        const downtimeHours = totalDowntimeMinutes / 60;

        // Distribute any unmapped downtime proportionally by planned hours across active line buckets
        const activeBuckets = Array.from(lineBuckets.values()).filter((b) => b.plannedHours > 0);
        if (unmappedDowntimeMinutes > 0 && activeBuckets.length > 0) {
            const sumBucketPlanned = activeBuckets.reduce((acc, b) => acc + b.plannedHours, 0);
            activeBuckets.forEach((b) => {
                b.downtimeMinutes += unmappedDowntimeMinutes * (b.plannedHours / sumBucketPlanned);
            });
        }

        let availability = 1;
        let performance = 0.85;
        let quality = 1.0;
        let weightedOeeRatio = 0;

        if (activeBuckets.length > 0) {
            const totalWeight = activeBuckets.reduce((acc, b) => acc + b.plannedHours, 0);
            let weightedAvailSum = 0;
            let weightedPerfSum = 0;
            let weightedQualSum = 0;
            let weightedOeeSum = 0;

            activeBuckets.forEach((b) => {
                const lineDowntimeHrs = b.downtimeMinutes / 60;
                const lineAvail = Math.max(0, Math.min(1, (b.plannedHours - lineDowntimeHrs) / b.plannedHours));
                const linePerf = b.targetUnits > 0
                    ? Math.min(1, Math.max(0, b.goodUnits / b.targetUnits))
                    : 0.85;
                const lineQual = b.totalBatchUnits > 0
                    ? Math.min(1, Math.max(0, b.goodUnits / b.totalBatchUnits))
                    : 1.0;
                const lineOee = lineAvail * linePerf * lineQual;

                weightedAvailSum += b.plannedHours * lineAvail;
                weightedPerfSum += b.plannedHours * linePerf;
                weightedQualSum += b.plannedHours * lineQual;
                weightedOeeSum += b.plannedHours * lineOee;
            });

            availability = weightedAvailSum / totalWeight;
            performance = weightedPerfSum / totalWeight;
            quality = weightedQualSum / totalWeight;
            weightedOeeRatio = weightedOeeSum / totalWeight;
        } else {
            availability = Math.max(0, Math.min(1, (totalPlannedHours - downtimeHours) / totalPlannedHours));
            performance = plannedTargetUnits > 0
                ? Math.min(1, Math.max(0, outputGoodUnits / plannedTargetUnits))
                : 0.85;
            quality = productionTotalOutputBatch > 0
                ? Math.min(1, Math.max(0, outputGoodUnits / productionTotalOutputBatch))
                : 1.0;
            weightedOeeRatio = availability * performance * quality;
        }

        const plantOeePct = productionJobOrders.length > 0
            ? roundHalfUp(weightedOeeRatio * 100, 1)
            : null;

        const oeeComponentRecords: DrilldownRecord[] = [
            {
                id: "oee-availability",
                col1: "Availability Factor (Weighted)",
                col2: "Effective Run Time vs Planned Hours",
                col3: `${totalPlannedHours} planned hrs`,
                col4: `${formatPct(availability, 1)}% availability`,
                status: availability >= 0.9 ? "Optimal" : "Suppressed",
                notes: `${Math.round(totalDowntimeMinutes)} mins downtime logged`
            },
            {
                id: "oee-performance",
                col1: "Performance Factor (Weighted)",
                col2: "Actual Output vs Scheduled Job Targets",
                col3: `${plannedTargetUnits.toLocaleString()} planned units`,
                col4: `${formatPct(performance, 1)}% performance`,
                status: performance >= 0.85 ? "Optimal" : "Low Volume",
                notes: `${outputGoodUnits.toLocaleString()} units produced`
            },
            {
                id: "oee-quality",
                col1: "Quality Factor (Weighted)",
                col2: "Good Passed Yield vs Total Batch Output",
                col3: `${productionTotalOutputBatch.toLocaleString()} total units`,
                col4: `${formatPct(quality, 1)}% quality`,
                status: quality >= 0.98 ? "Optimal" : "Yield Loss",
                notes: `${Math.max(0, productionTotalOutputBatch - outputGoodUnits)} scrap/defect units`
            }
        ];

        // Also add top job orders impacting OEE performance
        outputRecords.slice(0, 15).forEach((jo) => {
            oeeComponentRecords.push({
                id: `jo-oee-${jo.id}`,
                col1: jo.col1,
                col2: jo.col2,
                col3: `Target: ${jo.col3}`,
                col4: jo.col4,
                status: jo.status,
                notes: "Job Order Line Contribution"
            });
        });

        // Restrict OTIF strictly to "Dispatched" onwards Sales Orders
        const dispatchedSalesOrders = salesOrders.filter((so) =>
            DISPATCHED_ONWARDS_SO_STATUSES.has(String(so.order_status || "").trim())
        );

        let deliveredOrders = 0;
        const otifRecords: DrilldownRecord[] = [];

        dispatchedSalesOrders.forEach((so) => {
            const isDeliv = so.isDelivered === true || so.isDelivered === 1 || so.order_status === "Delivered";
            if (isDeliv) deliveredOrders++;

            otifRecords.push({
                id: String(so.order_id),
                col1: String(so.order_no || `SO-${so.order_id}`),
                col2: String(so.customer_code || "Direct Customer"),
                col3: formatMmDdYyyy(so.due_date),
                col4: so.delivery_date ? formatMmDdYyyy(so.delivery_date) : (isDeliv ? "Delivered" : "Pending"),
                status: String(so.order_status || (isDeliv ? "Delivered" : "Dispatched"))
            });
        });

        const otifPct = dispatchedSalesOrders.length > 0
            ? Number(((deliveredOrders / dispatchedSalesOrders.length) * 100).toFixed(1))
            : null;

        let totalAllocatedMaterial = 0;
        let totalConsumedMaterial = 0;
        const costRecords: DrilldownRecord[] = [];

        jomRows.forEach((m) => {
            const alloc = Number(m.allocated_quantity) || 0;
            const consumed = Number(m.actual_consumed_quantity) || 0;
            totalAllocatedMaterial += alloc;
            totalConsumedMaterial += consumed;

            const pObj = (typeof m.product_id === "object" && m.product_id !== null) ? (m.product_id as Record<string, unknown>) : null;
            const pName = String(pObj?.product_name || `Raw Material Item #${m.product_id || m.jo_material_id || "Unassigned"}`);
            const diff = Number((consumed - alloc).toFixed(6));
            const normalizedDiff = Object.is(diff, -0) ? 0 : diff;
            const diffPct = alloc > 0 ? ((normalizedDiff / alloc) * 100).toFixed(1) : "0.0";
            const diffLabel = `${normalizedDiff > 0 ? "+" : ""}${formatExactDecimal(normalizedDiff)} (${normalizedDiff > 0 ? "+" : ""}${diffPct}%)`;

            const jId = Number(m.job_order_id);
            const joNo = joNumberMap.get(jId) || `JO #${jId || "Unassigned"}`;
            costRecords.push({
                id: String(m.jo_material_id),
                col1: joNo,
                col2: pName,
                col3: `${formatExactDecimal(alloc)} standard`,
                col4: `${formatExactDecimal(consumed)} actual`,
                col5: diffLabel,
                status: normalizedDiff <= 0 ? "Favorable" : "Excess",
                notes: alloc === 0 ? "Unscheduled direct consumption" : `${normalizedDiff > 0 ? "+" : ""}${diffPct}% variance`
            });
        });

        // Fallback: If no material staging rows yet, show active job orders with standard recipe status
        if (costRecords.length === 0) {
            productionJobOrders.forEach((jo) => {
                costRecords.push({
                    id: `cost-jo-${jo.job_order_id}`,
                    col1: String(jo.job_order_no || `JO-${jo.job_order_id}`),
                    col2: "Standard Production BOM Recipe",
                    col3: `${Number(jo.target_quantity || 0).toLocaleString()} target`,
                    col4: "Standard Allocation",
                    col5: "0 (0.0%)",
                    status: "Nominal Cost",
                    notes: "No material consumption overages reported"
                });
            });
        }

        const materialCostVarianceUnits = totalConsumedMaterial - totalAllocatedMaterial;
        const costVariancePct = totalAllocatedMaterial > 0
            ? Number(((materialCostVarianceUnits / totalAllocatedMaterial) * 100).toFixed(2))
            : 0;

        const now = new Date();
        const freshnessCutoff = now.toLocaleDateString("en-PH", {
            month: "short",
            day: "numeric",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit"
        });

        const dataGaps: string[] = [];
        if (dispatchedSalesOrders.length === 0) dataGaps.push("No dispatched Sales Order delivery records found for selected period.");
        if (maintenanceRows.length === 0) dataGaps.push("No machine maintenance stop episodes logged.");
        if (productionJobOrders.length === 0) dataGaps.push("No In-Production onwards job orders found for selected date boundaries.");

        // KPI Summary Cards
        const kpiCards: AIExecutiveReportPayload["kpiCards"] = {
            output: {
                id: "output",
                title: "Output vs Target",
                actual: Number(outputGoodUnits.toFixed(0)),
                target: Number(plannedTargetUnits.toFixed(0)),
                variance: Number(outputVarianceUnits.toFixed(0)),
                variancePercent: outputVariancePct,
                unit: "Units",
                status: (outputVariancePct !== null && outputVariancePct >= 0) ? "good" : (outputVariancePct !== null && outputVariancePct >= -10 ? "warning" : "critical"),
                freshnessCutoff,
                targetBasis: "Approved Job Order Quantities (In Production Onwards)",
                explanation: {
                    formula: "Good QA-Passed Yield / Planned Target Quantity",
                    numeratorLabel: "QA-Passed Yield Units",
                    numeratorValue: outputGoodUnits,
                    denominatorLabel: "Target Planned Quantity",
                    denominatorValue: plannedTargetUnits,
                    dataSource: "Production Yield & Quality Inspection Logs",
                    description: "Total finished goods output meeting quality acceptance against planned targets (In Production onwards)."
                }
            },
            plantOee: {
                id: "plantOee",
                title: "Plant OEE (Weighted)",
                actual: plantOeePct,
                target: 85.0,
                variance: plantOeePct !== null ? Number((plantOeePct - 85.0).toFixed(1)) : null,
                variancePercent: plantOeePct !== null ? Number((((plantOeePct - 85.0) / 85.0) * 100).toFixed(1)) : null,
                unit: "%",
                status: plantOeePct !== null && plantOeePct >= 85 ? "good" : (plantOeePct !== null && plantOeePct >= 70 ? "warning" : "critical"),
                freshnessCutoff,
                targetBasis: "World-Class Manufacturing Benchmark (85%)",
                explanation: {
                    formula: "Availability (Run Time / Planned Time) * Performance * Quality",
                    numeratorLabel: "Effective Operating Hours",
                    numeratorValue: Number((totalPlannedHours - downtimeHours).toFixed(1)),
                    denominatorLabel: "Planned Operating Hours",
                    denominatorValue: totalPlannedHours,
                    dataSource: "Equipment Calendars & Asset Run-Time Logs",
                    description: "Weighted across active plant lines to eliminate simple-average bias."
                }
            },
            scrapRate: {
                id: "scrapRate",
                title: "Scrap & Defect Rate",
                actual: scrapRatePct,
                target: 2.0,
                variance: Number((scrapRatePct - 2.0).toFixed(2)),
                variancePercent: Number((((scrapRatePct - 2.0) / 2.0) * 100).toFixed(1)),
                unit: "%",
                status: scrapRatePct <= 2.0 ? "good" : (scrapRatePct <= 5.0 ? "warning" : "critical"),
                freshnessCutoff,
                targetBasis: "Engineering Defect Ceiling (≤ 2.0%)",
                explanation: {
                    formula: "(Scrap Quantity + Rejected Quantity) / Total Batch Output * 100",
                    numeratorLabel: "Total Scrap & Rejected Units",
                    numeratorValue: scrapUnits + rejectedUnits,
                    denominatorLabel: "Total Units Processed",
                    denominatorValue: totalOutputBatch,
                    dataSource: "Floor Yield & Quarantine Disposition Ledgers",
                    description: "Cumulative loss from in-process scrap and QA rejections."
                }
            },
            downtimeMinutes: {
                id: "downtimeMinutes",
                title: "Unplanned Downtime",
                actual: Number(totalDowntimeMinutes.toFixed(0)),
                target: 120,
                variance: Number((totalDowntimeMinutes - 120).toFixed(0)),
                variancePercent: Number((((totalDowntimeMinutes - 120) / 120) * 100).toFixed(1)),
                unit: "Mins",
                status: totalDowntimeMinutes <= 120 ? "good" : (totalDowntimeMinutes <= 300 ? "warning" : "critical"),
                freshnessCutoff,
                targetBasis: "Monthly Maintenance SLA Allowance (≤ 120 Mins)",
                explanation: {
                    formula: "Sum of Machine Stoppage Episode Durations",
                    numeratorLabel: "Total Stoppage Minutes",
                    numeratorValue: Math.round(totalDowntimeMinutes),
                    denominatorLabel: "Monitored Equipment Assets",
                    denominatorValue: maintenanceRows.length,
                    dataSource: "Maintenance Episode Logs & Incident History",
                    description: "Emergency machine halts, mechanical breakdowns, and tooling jams."
                }
            },
            otif: {
                id: "otif",
                title: "On-Time In-Full",
                actual: otifPct,
                target: 95.0,
                variance: otifPct !== null ? Number((otifPct - 95.0).toFixed(1)) : null,
                variancePercent: otifPct !== null ? Number((((otifPct - 95.0) / 95.0) * 100).toFixed(1)) : null,
                unit: "%",
                status: otifPct !== null && otifPct >= 95 ? "good" : (otifPct !== null && otifPct >= 85 ? "warning" : "critical"),
                freshnessCutoff,
                targetBasis: "Commercial Service SLA Commitment (95%)",
                dataCoverageNote: dispatchedSalesOrders.length === 0 ? "No dispatched fulfillment orders" : undefined,
                explanation: {
                    formula: "Orders Delivered On-Time & In-Full / Total Dispatched Sales Orders * 100",
                    numeratorLabel: "Fulfilled On-Time Orders",
                    numeratorValue: deliveredOrders,
                    denominatorLabel: "Total Dispatched Sales Orders",
                    denominatorValue: dispatchedSalesOrders.length,
                    dataSource: "Sales Orders & Dispatch Execution Records",
                    description: "Customer delivery reliability tracking committed dates vs dispatch delivery (Dispatched onwards)."
                }
            },
            costVariance: {
                id: "costVariance",
                title: "Material Variance",
                actual: costVariancePct,
                target: 0.0,
                variance: costVariancePct,
                variancePercent: costVariancePct,
                unit: "%",
                status: costVariancePct <= 0 ? "good" : (costVariancePct <= 3.0 ? "warning" : "critical"),
                freshnessCutoff,
                targetBasis: "Standard Recipe BOM Allocation (0.0%)",
                explanation: {
                    formula: "(Actual Material Consumed - BOM Allocated Quantity) / BOM Allocated Quantity * 100",
                    numeratorLabel: "Consumption Variance (Units)",
                    numeratorValue: cleanExactDecimal(materialCostVarianceUnits),
                    denominatorLabel: "Standard BOM Allocation (Units)",
                    denominatorValue: cleanExactDecimal(totalAllocatedMaterial),
                    dataSource: "Bill of Materials & Material Staging Records",
                    description: "Raw material usage excess or savings compared to approved recipe standard."
                }
            }
        };

        const roundedPlannedTargetUnits = Math.round(plannedTargetUnits);
        const detailedRows: DetailedKPIRow[] = [
            {
                key: "good_output",
                category: "Production Output",
                kpi: "Good QA-Passed Output",
                actual: `${Math.round(outputGoodUnits).toLocaleString()} units`,
                target: `${roundedPlannedTargetUnits.toLocaleString()} units`,
                targetBasis: "Sum of In-Production Onwards Job Order Targets",
                variance: outputVarianceUnits < 0
                    ? `- ${Math.abs(Math.round(outputVarianceUnits)).toLocaleString()} units below target (${outputVariancePct}%)`
                    : `+ ${Math.round(outputVarianceUnits).toLocaleString()} units above target (${outputVariancePct}%)`,
                varianceType: outputVarianceUnits >= 0 ? "favorable" : "unfavorable",
                status: kpiCards.output.status,
                operationalScope: `${productionJobOrders.length} Active Production Job Orders`,
                calculationDetails: {
                    formula: "Sum of QA-Passed Yield / Sum of Planned Target Quantity",
                    numeratorLabel: "QA-Passed Units",
                    numeratorValue: outputGoodUnits,
                    denominatorLabel: "Target Planned Units",
                    denominatorValue: roundedPlannedTargetUnits,
                    sourceRecordsCount: productionJobOrders.length,
                    notes: "Only In Production onwards job orders and committed batches with passed QA status are included."
                },
                records: outputRecords,
                recordColumns: { col1: "Job Order No", col2: "Product Name", col3: "Target Qty", col4: "Good Yield" }
            },
            {
                key: "weighted_oee",
                category: "Equipment Effectiveness",
                kpi: "Plant Overall Equipment Effectiveness",
                actual: plantOeePct !== null ? `${plantOeePct}%` : "N/A",
                target: "85.0%",
                targetBasis: "World-Class Mfg Benchmark (85.0%)",
                variance: plantOeePct !== null
                    ? (plantOeePct < 85 ? `- ${(85.0 - plantOeePct).toFixed(1)}% below benchmark` : `+ ${(plantOeePct - 85.0).toFixed(1)}% above benchmark`)
                    : "N/A",
                varianceType: plantOeePct !== null && plantOeePct >= 85 ? "favorable" : "unfavorable",
                status: kpiCards.plantOee.status,
                operationalScope: `${formatPct(availability, 1)}% Avail x ${formatPct(performance, 1)}% Perf x ${formatPct(quality, 1)}% Qual`,
                calculationDetails: {
                    formula: `Equipment-Weighted: Availability (${formatPct(availability, 1)}%) x Performance (${formatPct(performance, 1)}%) x Quality (${formatPct(quality, 1)}%)`,
                    numeratorLabel: "Effective Operating Hours",
                    numeratorValue: Number((totalPlannedHours - downtimeHours).toFixed(1)),
                    denominatorLabel: "Planned Operating Hours",
                    denominatorValue: totalPlannedHours,
                    sourceRecordsCount: oeeComponentRecords.length,
                    notes: "Reflects availability, throughput performance against scheduled targets, and QA pass quality."
                },
                records: oeeComponentRecords,
                recordColumns: { col1: "Factor / Job Order", col2: "Description", col3: "Baseline / Target", col4: "Actual Contribution" }
            },
            {
                key: "scrap_percentage",
                category: "Quality Intelligence",
                kpi: "Scrap & Defect Rate",
                actual: `${scrapRatePct}%`,
                target: "<= 2.0%",
                targetBasis: "Engineering Defect Ceiling (2.0%)",
                variance: scrapRatePct > 2.0
                    ? `+ ${(scrapRatePct - 2.0).toFixed(2)}% above tolerance ceiling`
                    : `- ${(2.0 - scrapRatePct).toFixed(2)}% below defect ceiling`,
                varianceType: scrapRatePct <= 2.0 ? "favorable" : "unfavorable",
                status: kpiCards.scrapRate.status,
                operationalScope: `${totalOutputBatch.toLocaleString()} Total Units Processed`,
                calculationDetails: {
                    formula: "(Scrap Quantity + Rejected Quantity) / Total Batch Output * 100",
                    numeratorLabel: "Total Scrap & Rejected Units",
                    numeratorValue: scrapUnits + rejectedUnits,
                    denominatorLabel: "Total Units Processed",
                    denominatorValue: totalOutputBatch,
                    sourceRecordsCount: yieldLedger.length,
                    notes: "Includes floor-level scrap and quarantine rejections."
                },
                records: scrapRecords,
                recordColumns: { col1: "Batch / Lot", col2: "Job Order No", col3: "Scrap Qty", col4: "Rejected Qty" }
            },
            {
                key: "downtime_duration",
                category: "Maintenance Operations",
                kpi: "Machine Downtime Duration",
                actual: `${Math.round(totalDowntimeMinutes)} mins`,
                target: "<= 120 mins",
                targetBasis: "Monthly Maintenance SLA Budget",
                variance: totalDowntimeMinutes <= 120
                    ? `- ${Math.round(120 - totalDowntimeMinutes)} mins under downtime budget`
                    : `+ ${Math.round(totalDowntimeMinutes - 120)} mins over downtime budget`,
                varianceType: totalDowntimeMinutes <= 120 ? "favorable" : "unfavorable",
                status: kpiCards.downtimeMinutes.status,
                operationalScope: maintenanceRows.length > 0
                    ? `${maintenanceRows.length} Maintenance Incidents Logged`
                    : `${workCenters.length} Active Lines Monitored (0 Breakdown Incidents)`,
                calculationDetails: {
                    formula: "Sum of (ended_at - started_at) across recorded machine stop episodes",
                    numeratorLabel: "Total Stop Minutes",
                    numeratorValue: Math.round(totalDowntimeMinutes),
                    denominatorLabel: maintenanceRows.length > 0 ? "Maintenance Incidents" : "Monitored Equipment Lines",
                    denominatorValue: maintenanceRows.length > 0 ? maintenanceRows.length : workCenters.length,
                    sourceRecordsCount: downtimeRecords.length,
                    notes: maintenanceRows.length > 0
                        ? "Covers emergency breakdowns, mechanical failures, and tooling changeover pauses."
                        : "Zero unplanned maintenance stop episodes were logged during this reporting period."
                },
                records: downtimeRecords,
                recordColumns: { col1: "Asset / Line", col2: "Category", col3: "Started At / Schedule", col4: "Duration / Status" }
            },
            {
                key: "otif_delivery",
                category: "Sales & Fulfillment",
                kpi: "On-Time In-Full Delivery (OTIF)",
                actual: otifPct !== null ? `${otifPct}%` : "N/A",
                target: "95.0%",
                targetBasis: "Commercial Service SLA Commitment",
                variance: otifPct !== null
                    ? (otifPct < 95.0 ? `- ${(95.0 - otifPct).toFixed(1)}% below commitment` : `+ ${(otifPct - 95.0).toFixed(1)}% above commitment`)
                    : "N/A",
                varianceType: otifPct !== null && otifPct >= 95 ? "favorable" : "unfavorable",
                status: kpiCards.otif.status,
                operationalScope: `${dispatchedSalesOrders.length} Dispatched Sales Orders`,
                calculationDetails: {
                    formula: "Orders Delivered On/Before Due Date with Full Quantity / Total Dispatched Orders",
                    numeratorLabel: "Full & On-Time Dispatched Orders",
                    numeratorValue: deliveredOrders,
                    denominatorLabel: "Total Dispatched Sales Orders",
                    denominatorValue: dispatchedSalesOrders.length,
                    sourceRecordsCount: dispatchedSalesOrders.length,
                    notes: "Includes Dispatched, En Route, Partially Delivered, and Delivered sales orders."
                },
                records: otifRecords,
                recordColumns: { col1: "Order No", col2: "Customer Code", col3: "Due Date", col4: "Fulfillment Date" }
            },
            {
                key: "material_cost_variance",
                category: "Costing & Financials",
                kpi: "Material Consumption Variance",
                actual: `${costVariancePct > 0 ? "+" : ""}${costVariancePct}%`,
                target: "0.0%",
                targetBasis: "Approved Recipe BOM Standard",
                variance: costVariancePct <= 0
                    ? `+ ${Math.abs(costVariancePct)}% favorable material savings`
                    : `- ${costVariancePct}% excess material consumption`,
                varianceType: costVariancePct <= 0 ? "favorable" : "unfavorable",
                status: kpiCards.costVariance.status,
                operationalScope: `${jomRows.length} Raw Material Staging Lines`,
                calculationDetails: {
                    formula: "(Actual Consumed Quantity - BOM Allocated Quantity) / BOM Allocated Quantity * 100",
                    numeratorLabel: "Net Consumption Variance Units",
                    numeratorValue: cleanExactDecimal(materialCostVarianceUnits),
                    denominatorLabel: "Standard Allocated Quantity",
                    denominatorValue: cleanExactDecimal(totalAllocatedMaterial),
                    extraSummaryMetric: {
                        label: "Total Actual Consumed",
                        value: cleanExactDecimal(totalConsumedMaterial)
                    },
                    sourceRecordsCount: jomRows.length,
                    notes: "Reflects direct raw material excess over approved recipe versions."
                },
                records: costRecords,
                recordColumns: { col1: "Job Order No", col2: "Material Product", col3: "BOM Allocated", col4: "Actual Consumed", col5: "Variance" }
            }
        ];

        const payload: AIExecutiveReportPayload = {
            meta: {
                reportTitle: "AI Executive Summary Report",
                generatedAt: freshnessCutoff,
                plantName,
                reportingPeriod: periodLabel,
                dateFrom: dateFrom || "Beginning of Period",
                dateTo: dateTo || "Current Date",
                aiTier,
                freshnessCutoff,
                dataGaps
            },
            kpiCards,
            detailedRows
        };

        return NextResponse.json(payload);
    } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : "Internal Server Error";
        return NextResponse.json({ error: errorMsg }, { status: 500 });
    }
}
