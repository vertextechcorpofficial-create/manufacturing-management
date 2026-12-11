import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";
import { buildBatchProfitability, buildJobCostCard, WIP_TOLERANCE, roundHalfUp2 } from "./_costing";
import { buildProgressStrip, evaluateCloseReadiness, isReservationBalanced } from "./_readiness";
import { getConfiguredTimeZone } from "./_timezone";
import type {
    CloseHistoryEntry,
    JobCostDetailResponse,
    JobCostRegisterItem,
    MaterialReservationWipRow,
} from "./_types";

type Row = Record<string, unknown>;

function num(value: unknown, fallback = 0): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function posId(value: unknown): number | null {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function str(value: unknown, fallback = ""): string {
    return typeof value === "string" ? value : value == null ? fallback : String(value);
}

function isTruthyFlag(value: unknown): boolean {
    if (value === true || value === 1) return true;
    if (typeof value === "string") {
        const norm = value.trim().toLowerCase();
        return norm === "1" || norm === "true" || norm === "yes";
    }
    return false;
}

function extractStageCode(value: unknown): string {
    if (value && typeof value === "object") {
        return str((value as Row).type_code).trim().toLowerCase();
    }
    return str(value).trim().toLowerCase();
}

function summarizeProductionInspection(
    committedYields: Row[],
    inspectionRuns: Row[],
    jo: Row
): {
    hasManualFinalCheck: boolean;
    pendingQaYieldCount: number;
    unresolvedDispositionCount: number;
    releasedUnits: number;
    rejectedUnits: number;
    producedUnits: number;
} {
    const isClosed = str(jo.status).trim() === "Closed";

    const activeFqcRuns = inspectionRuns
        .filter((r) => {
            if (!isTruthyFlag(r.is_active)) return false;
            if (r.voided_at) return false;
            if (posId(r.superseded_by_run_id)) return false;
            return extractStageCode(r.inspection_type) === "fqc";
        })
        .sort((a, b) => {
            const cmp = str(b.created_at).localeCompare(str(a.created_at));
            if (cmp !== 0) return cmp;
            return (posId(b.run_id) ?? 0) - (posId(a.run_id) ?? 0);
        });

    const latestByLedger = new Map<number, Row>();
    const jobLevelRuns: Row[] = [];
    for (const r of activeFqcRuns) {
        const lid = posId(r.yield_ledger_id);
        if (lid) {
            if (!latestByLedger.has(lid)) latestByLedger.set(lid, r);
        } else {
            jobLevelRuns.push(r);
        }
    }

    const isCompleting = (disp: string) => disp === "Accept" || disp === "Reject";
    const isBlocking = (disp: string) => disp === "Hold" || disp === "Rework and re-inspect";

    let hasManualFinalCheck = false;
    let pendingQaYieldCount = 0;
    let unresolvedDispositionCount = 0;
    let verifiedGood = 0;
    let verifiedBad = 0;
    let completedRunCount = 0;

    if (committedYields.length > 0) {
        for (const y of committedYields) {
            const lid = posId(y.ledger_id);
            const run = lid ? latestByLedger.get(lid) : undefined;
            if (!run) {
                pendingQaYieldCount += 1;
                continue;
            }
            const disp = str(run.disposition).trim();
            if (isCompleting(disp)) {
                completedRunCount += 1;
                verifiedGood += num(run.good_qty);
                verifiedBad += num(run.bad_qty);
            } else {
                pendingQaYieldCount += 1;
                if (isBlocking(disp)) unresolvedDispositionCount += 1;
            }
        }
        for (const r of jobLevelRuns) {
            if (isBlocking(str(r.disposition).trim())) unresolvedDispositionCount += 1;
        }
    } else if (jobLevelRuns.length > 0) {
        const latestJobRun = jobLevelRuns[0];
        const disp = str(latestJobRun.disposition).trim();
        if (isCompleting(disp)) {
            hasManualFinalCheck = true;
            completedRunCount += 1;
            verifiedGood = num(latestJobRun.good_qty);
            verifiedBad = num(latestJobRun.bad_qty);
        } else {
            pendingQaYieldCount = 1;
            if (isBlocking(disp)) unresolvedDispositionCount += 1;
        }
    }

    const useHistoricalClosedFallback = isClosed && completedRunCount === 0;
    const releasedUnits = useHistoricalClosedFallback ? num(jo.actual_quantity_produced) : verifiedGood;
    const rejectedUnits = useHistoricalClosedFallback ? num(jo.rejected_quantity) : verifiedBad;

    const committedYieldTotal = committedYields.reduce(
        (s, y) => s + num(y.yield_quantity) + num(y.rejected_quantity),
        0
    );
    const producedUnits =
        committedYields.length > 0
            ? Math.max(committedYieldTotal, releasedUnits + rejectedUnits)
            : hasManualFinalCheck
              ? releasedUnits + rejectedUnits
              : Math.max(num(jo.completed_quantity), releasedUnits + rejectedUnits);

    return {
        hasManualFinalCheck,
        pendingQaYieldCount,
        unresolvedDispositionCount,
        releasedUnits,
        rejectedUnits,
        producedUnits,
    };
}

async function fetchDirectus<T = Row>(
    collection: string,
    params: Record<string, string>
): Promise<T[]> {
    const qs = new URLSearchParams(params);
    const res = await fetch(`${DIRECTUS_URL}/items/${collection}?${qs.toString()}`, {
        headers,
        cache: "no-store",
    });
    if (!res.ok) {
        throw new Error(`Directus ${collection} failed with HTTP ${res.status}`);
    }
    const json = (await res.json().catch(() => ({}))) as { data?: T[] };
    return Array.isArray(json.data) ? json.data : [];
}

async function fetchByIds<T = Row>(
    collection: string,
    idField: string,
    ids: number[],
    fields: string
): Promise<T[]> {
    const unique = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))];
    if (unique.length === 0) return [];
    return fetchDirectus<T>(collection, {
        limit: "-1",
        fields,
        [`filter[${idField}][_in]`]: unique.join(","),
    });
}

export async function fetchJobCostRegister(params: {
    search?: string;
    readiness?: string;
}): Promise<JobCostRegisterItem[]> {
    const jobOrders = await fetchDirectus("manufacturing_job_orders", {
        limit: "200",
        sort: "-job_order_id",
        fields: "job_order_id,job_order_no,product_id,uom_id,status,target_quantity,actual_quantity_produced,completed_quantity,rejected_quantity,start_date,end_date,closed_at",
    });

    const jobIds = jobOrders.map((j) => posId(j.job_order_id)).filter((id): id is number => id !== null);
    const productIds = jobOrders.map((j) => posId(j.product_id)).filter((id): id is number => id !== null);
    const uomIds = jobOrders.map((j) => posId(j.uom_id)).filter((id): id is number => id !== null);

    const [products, units, yields, materials, inspectionRuns] = await Promise.all([
        fetchByIds("products", "product_id", productIds, "product_id,description,product_code,unit_of_measurement").catch(() => []),
        fetchByIds("units", "unit_id", uomIds, "unit_id,unit_name,unit_shortcut").catch(() => []),
        fetchByIds("manufacturing_job_order_yield_ledger", "job_order_id", jobIds, "ledger_id,job_order_id,yield_quantity,rejected_quantity,commit_status").catch(() => []),
        fetchByIds("manufacturing_job_order_materials", "job_order_id", jobIds, "jo_material_id,job_order_id").catch(() => []),
        fetchByIds("quality_inspection_runs", "job_order_id", jobIds, "run_id,job_order_id,yield_ledger_id,inspection_type,disposition,good_qty,bad_qty,is_active,voided_at,superseded_by_run_id,created_at").catch(() => []),
    ]);

    const joMatIds = materials.map((m) => posId(m.jo_material_id)).filter((id): id is number => id !== null);
    const reservations = await fetchByIds(
        "manufacturing_job_order_materials_reservations",
        "jo_material_id",
        joMatIds,
        "jo_materials_reservation_id,jo_material_id,issued_to_wip_quantity,actual_used_quantity,returned_quantity,remaining_wip_quantity"
    ).catch(() => []);

    const productMap = new Map(products.map((p) => [posId(p.product_id), p]));
    const unitMap = new Map(units.map((u) => [posId(u.unit_id), u]));
    const joMatToJob = new Map(materials.map((m) => [posId(m.jo_material_id), posId(m.job_order_id)]));

    const yieldsByJob = new Map<number, Row[]>();
    for (const y of yields) {
        const jid = posId(y.job_order_id);
        if (!jid) continue;
        const arr = yieldsByJob.get(jid) ?? [];
        arr.push(y);
        yieldsByJob.set(jid, arr);
    }

    const resByJob = new Map<number, Row[]>();
    for (const r of reservations) {
        const jid = joMatToJob.get(posId(r.jo_material_id) ?? -1);
        if (!jid) continue;
        const arr = resByJob.get(jid) ?? [];
        arr.push(r);
        resByJob.set(jid, arr);
    }

    const runsByJob = new Map<number, Row[]>();
    for (const r of inspectionRuns) {
        const jid = posId(r.job_order_id);
        if (!jid) continue;
        const arr = runsByJob.get(jid) ?? [];
        arr.push(r);
        runsByJob.set(jid, arr);
    }

    const items: JobCostRegisterItem[] = jobOrders.map((jo) => {
        const jobOrderId = posId(jo.job_order_id) ?? 0;
        const product = productMap.get(posId(jo.product_id));
        const unit = unitMap.get(posId(jo.uom_id));
        const jobYields = (yieldsByJob.get(jobOrderId) ?? []).filter(
            (y) => str(y.commit_status, "COMMITTED").toUpperCase() === "COMMITTED"
        );
        const qaSummary = summarizeProductionInspection(
            jobYields,
            runsByJob.get(jobOrderId) ?? [],
            jo
        );

        const jobRes = resByJob.get(jobOrderId) ?? [];
        const wipRows: MaterialReservationWipRow[] = jobRes.map((r) => {
            const issued = num(r.issued_to_wip_quantity);
            const consumed = num(r.actual_used_quantity);
            const returned = num(r.returned_quantity);
            const remaining = num(r.remaining_wip_quantity);
            return {
                reservationId: posId(r.jo_materials_reservation_id) ?? 0,
                joMaterialId: posId(r.jo_material_id),
                productId: 0,
                productName: "",
                productCode: "",
                batchNo: "",
                uomName: "",
                issuedQuantity: issued,
                consumedQuantity: consumed,
                returnedQuantity: returned,
                remainingWipQuantity: remaining,
                isBalanced: isReservationBalanced(issued, consumed, returned, remaining),
                needsReturn: remaining > WIP_TOLERANCE,
                branchId: null,
                branchName: "Main Store",
                inventoryLotId: null,
                mmLotId: null,
            };
        });

        const openWipQuantity = roundHalfUp2(
            wipRows.reduce((s, r) => s + r.remainingWipQuantity, 0)
        );

        const targetQuantity = num(jo.target_quantity);
        const readinessResult = evaluateCloseReadiness({
            status: str(jo.status),
            targetQuantity,
            releasedUnits: qaSummary.releasedUnits,
            committedYieldCount: jobYields.length,
            hasManualFinalCheck: qaSummary.hasManualFinalCheck,
            pendingQaYieldCount: qaSummary.pendingQaYieldCount,
            allocationsLookupFailed: false,
            unresolvedDispositionCount: qaSummary.unresolvedDispositionCount,
            wipRows,
        });

        return {
            jobOrderId,
            jobOrderNo: str(jo.job_order_no),
            productId: posId(jo.product_id) ?? 0,
            productName: str(product?.description).trim() || "-",
            productCode: str(product?.product_code),
            uomName: str(unit?.unit_shortcut || unit?.unit_name, "pcs"),
            status: str(jo.status),
            readiness: readinessResult.readiness,
            targetQuantity,
            releasedQuantity: roundHalfUp2(qaSummary.releasedUnits),
            openWipQuantity,
            blockerCount: readinessResult.blockers.length,
            isShortClose: readinessResult.isShortClose,
            startDate: jo.start_date ? str(jo.start_date) : null,
            endDate: jo.end_date ? str(jo.end_date) : null,
            closedAt: jo.closed_at ? str(jo.closed_at) : null,
        };
    });

    const q = (params.search ?? "").trim().toLowerCase();
    const readinessFilter = (params.readiness ?? "").trim().toLowerCase();

    return items.filter((item) => {
        if (q) {
            const match =
                item.jobOrderNo.toLowerCase().includes(q) ||
                item.productName.toLowerCase().includes(q) ||
                item.productCode.toLowerCase().includes(q);
            if (!match) return false;
        }
        if (readinessFilter && readinessFilter !== "all") {
            if (item.readiness.toLowerCase() !== readinessFilter) return false;
        }
        return true;
    });
}

export async function fetchJobCostDetail(jobOrderId: number): Promise<JobCostDetailResponse | null> {
    const jobs = await fetchDirectus("manufacturing_job_orders", {
        limit: "1",
        "filter[job_order_id][_eq]": String(jobOrderId),
        fields: "job_order_id,job_order_no,branch_id,product_id,version_id,uom_id,status,target_quantity,actual_quantity_produced,completed_quantity,rejected_quantity,start_date,end_date,closed_at,closed_by",
    });
    const jo = jobs[0];
    if (!jo) return null;

    const productId = posId(jo.product_id) ?? 0;
    const versionId = posId(jo.version_id) ?? 0;
    const uomId = posId(jo.uom_id);

    let allocationsLookupFailed = false;
    const [
        products,
        units,
        versions,
        versionPositions,
        recipeRoutes,
        joRoutes,
        yields,
        joMaterials,
        inspectionRuns,
        allocations,
        maintenanceRows,
        historyRows,
    ] = await Promise.all([
        fetchByIds("products", "product_id", [productId], "product_id,description,product_code,unit_of_measurement").catch(() => []),
        uomId ? fetchByIds("units", "unit_id", [uomId], "unit_id,unit_name,unit_shortcut").catch(() => []) : Promise.resolve([]),
        fetchByIds("product_manufacturing_version", "version_id", [versionId], "version_id,base_quantity,custom_overhead").catch(() => []),
        fetchByIds("product_version_positions", "version_id", [versionId], "id,version_id,manpower_count,hourly_rate,hours_required,daily_rate,category,ot_hours,include_mandates,sss_amount,phic_amount,hdmf_amount").catch(() => []),
        fetchByIds("manufacturing_routes", "version_id", [versionId], "route_id,work_center_id,setup_time_hours,run_time_hours,expected_labor_cost").catch(() => []),
        fetchByIds("manufacturing_job_order_routes", "job_order_id", [jobOrderId], "jo_route_id,work_center_id,planned_setup_hours,planned_run_hours,actual_setup_hours,actual_run_hours").catch(() => []),
        fetchByIds("manufacturing_job_order_yield_ledger", "job_order_id", [jobOrderId], "ledger_id,job_order_id,yield_quantity,rejected_quantity,scrap_quantity,commit_status").catch(() => []),
        fetchByIds("manufacturing_job_order_materials", "job_order_id", [jobOrderId], "jo_material_id,product_id,uom_id,allocated_quantity,actual_consumed_quantity").catch(() => []),
        fetchByIds("quality_inspection_runs", "job_order_id", [jobOrderId], "run_id,job_order_id,yield_ledger_id,inspection_type,disposition,good_qty,bad_qty,is_active,voided_at,superseded_by_run_id,created_at").catch(() => []),
        fetchByIds("manufacturing_job_order_allocations", "job_order_id", [jobOrderId], "id,sales_order_detail_id,job_order_id,allocated_quantity").catch(() => {
            allocationsLookupFailed = true;
            return [];
        }),
        fetchByIds("manufacturing_asset_maintenance_history", "source_job_order_id", [jobOrderId], "id,asset_id,started_at,ended_at").catch(() => []),
        fetchDirectus("manufacturing_job_order_status_history", {
            limit: "-1",
            sort: "-changed_at",
            "filter[job_order_id][_eq]": String(jobOrderId),
            fields: "history_id,old_status,new_status,workflow_action,changed_by,changed_at,remarks",
        }).catch(() => []),
    ]);

    const recipeRouteIds = recipeRoutes.map((r) => posId(r.route_id)).filter((id): id is number => id !== null);
    const joRouteIds = joRoutes.map((r) => posId(r.jo_route_id)).filter((id): id is number => id !== null);
    const ledgerIds = yields.map((y) => posId(y.ledger_id)).filter((id): id is number => id !== null);
    const joMatIds = joMaterials.map((m) => posId(m.jo_material_id)).filter((id): id is number => id !== null);
    const workCenterIds = [
        ...recipeRoutes.map((r) => posId(r.work_center_id)),
        ...joRoutes.map((r) => posId(r.work_center_id)),
    ].filter((id): id is number => id !== null);

    const [routeBom, routeOperators, consumages, reservations, workCenters] = await Promise.all([
        fetchByIds("manufacturing_routes_bom", "route_id", recipeRouteIds, "id,route_id,product_id,quantity_required,wastage_factor_percentage,cost_per_unit").catch(() => []),
        fetchByIds("manufacturing_job_order_route_operators", "jo_route_id", joRouteIds, "jo_route_operator_id,jo_route_id,operator_id,logged_hours,hourly_rate").catch(() => []),
        fetchByIds("manufacturing_job_order_yield_ledger_bom_consumage", "ledger_id", ledgerIds, "consumage_id,ledger_id,product_id,quantity_consumed,inventory_lot_id,batch_no").catch(() => []),
        fetchByIds("manufacturing_job_order_materials_reservations", "jo_material_id", joMatIds, "jo_materials_reservation_id,jo_material_id,product_id,branch_id,batch_no,uom_id,mm_lot_id,inventory_lot_id,issued_to_wip_quantity,actual_used_quantity,returned_quantity,remaining_wip_quantity").catch(() => []),
        fetchByIds("manufacturing_work_centers", "work_center_id", workCenterIds, "work_center_id,work_center_name,overhead_cost_per_hour").catch(() => []),
    ]);

    const invLotIds = [
        ...consumages.map((c) => posId(c.inventory_lot_id)),
        ...reservations.map((r) => posId(r.inventory_lot_id)),
    ].filter((id): id is number => id !== null);
    const matProductIds = reservations.map((r) => posId(r.product_id)).filter((id): id is number => id !== null);
    const matUomIds = reservations.map((r) => posId(r.uom_id)).filter((id): id is number => id !== null);
    const branchIds = reservations.map((r) => posId(r.branch_id)).filter((id): id is number => id !== null);
    const sodIds = allocations.map((a) => posId(a.sales_order_detail_id)).filter((id): id is number => id !== null);
    const historyUserIds = historyRows.map((h) => posId(h.changed_by)).filter((id): id is number => id !== null);

    const [invLots, matProducts, matUnits, branches, soDetails, users] = await Promise.all([
        fetchByIds("mm_inventory_lots", "inventory_lot_id", invLotIds, "inventory_lot_id,unit_cost,batch_no").catch(() => []),
        fetchByIds("products", "product_id", matProductIds, "product_id,description,product_code").catch(() => []),
        fetchByIds("units", "unit_id", matUomIds, "unit_id,unit_name,unit_shortcut").catch(() => []),
        branchIds.length > 0
            ? fetchDirectus("branches", {
                  limit: "-1",
                  fields: "id,branch_name,isActive",
                  "filter[id][_in]": [...new Set(branchIds)].join(","),
                  "filter[isActive][_eq]": "1",
              }).catch(() => [])
            : Promise.resolve([]),
        fetchByIds("sales_order_details", "detail_id", sodIds, "detail_id,order_id,unit_price,ordered_quantity,net_amount").catch(() => []),
        fetchByIds("user", "user_id", historyUserIds, "user_id,user_fname,user_lname").catch(() => []),
    ]);

    const orderIds = soDetails.map((d) => posId(d.order_id)).filter((id): id is number => id !== null);
    const salesOrders = await fetchByIds("sales_order", "order_id", orderIds, "order_id,order_no,order_status").catch(() => []);

    // Maps
    const wcMap = new Map(workCenters.map((w) => [posId(w.work_center_id), w]));
    const lotCostMap = new Map(invLots.map((l) => [posId(l.inventory_lot_id), num(l.unit_cost, -1)]));
    const matProdMap = new Map(matProducts.map((p) => [posId(p.product_id), p]));
    const matUnitMap = new Map(matUnits.map((u) => [posId(u.unit_id), u]));
    const branchMap = new Map(branches.map((b) => [posId(b.id), b]));
    const sodMap = new Map(soDetails.map((d) => [posId(d.detail_id), d]));
    const soMap = new Map(salesOrders.map((s) => [posId(s.order_id), s]));
    const userMap = new Map(users.map((u) => [posId(u.user_id), `${str(u.user_fname)} ${str(u.user_lname)}`.trim()]));

    // Yield & Production Inspection metrics
    const committedYields = yields.filter(
        (y) => str(y.commit_status, "COMMITTED").toUpperCase() === "COMMITTED"
    );
    const {
        hasManualFinalCheck,
        pendingQaYieldCount,
        unresolvedDispositionCount,
        releasedUnits,
        rejectedUnits,
        producedUnits,
    } = summarizeProductionInspection(committedYields, inspectionRuns, jo);

    // Standard costs per good unit (based on product_manufacturing_version.base_quantity)
    const baseQty = Math.max(1, num(versions[0]?.base_quantity, 1));
    const stdMatPerBatch = routeBom.reduce((sum, b) => {
        const qty = num(b.quantity_required);
        const wastage = 1 + num(b.wastage_factor_percentage) / 100;
        return sum + qty * wastage * num(b.cost_per_unit);
    }, 0);
    const materialsStandardUnitCost = routeBom.length > 0 ? stdMatPerBatch / baseQty : 0;

    const stdLaborPerBatch =
        versionPositions.length > 0
            ? versionPositions
                  .filter((p) => str(p.category, "direct_labor") === "direct_labor")
                  .reduce((sum, p) => {
                      const manpower = num(p.manpower_count, 1);
                      const base = manpower * num(p.hours_required) * num(p.hourly_rate);
                      const ot = manpower * num(p.ot_hours) * num(p.hourly_rate) * 1.25;
                      const mandates =
                          num(p.include_mandates) === 1
                              ? manpower * (num(p.sss_amount) + num(p.phic_amount) + num(p.hdmf_amount))
                              : 0;
                      return sum + base + ot + mandates;
                  }, 0)
            : recipeRoutes.reduce((s, r) => s + num(r.expected_labor_cost), 0);
    const laborStandardUnitCost = stdLaborPerBatch / baseQty;

    const stdOverheadPerBatch =
        num(versions[0]?.custom_overhead) +
        recipeRoutes.reduce((sum, r) => {
            const wc = wcMap.get(posId(r.work_center_id));
            const rate = num(wc?.overhead_cost_per_hour);
            return sum + (num(r.setup_time_hours) + num(r.run_time_hours)) * rate;
        }, 0);
    const overheadStandardUnitCost = stdOverheadPerBatch / baseQty;

    // Actual costs & missing input detection
    const materialsMissingInputs: string[] = [];
    let materialsActualCost = 0;
    for (const c of consumages) {
        const qty = num(c.quantity_consumed);
        if (qty <= 0) continue;
        const lotId = posId(c.inventory_lot_id);
        const unitCost = lotId ? lotCostMap.get(lotId) : undefined;
        if (unitCost === undefined || unitCost <= 0) {
            materialsMissingInputs.push(
                `Missing inventory lot unit cost for batch ${str(c.batch_no, `#${lotId ?? "unlinked"}`)}`
            );
        } else {
            materialsActualCost += qty * unitCost;
        }
    }

    const laborMissingInputs: string[] = [];
    let laborActualCost = 0;
    for (const op of routeOperators) {
        const hrs = num(op.logged_hours);
        const rate = num(op.hourly_rate);
        if (hrs > 0 && rate <= 0) {
            laborMissingInputs.push(`Missing hourly rate for operator #${op.operator_id}`);
        } else {
            laborActualCost += hrs * rate;
        }
    }

    const overheadMissingInputs: string[] = [];
    let overheadActualCost = 0;
    for (const r of joRoutes) {
        const hrs = num(r.actual_setup_hours) + num(r.actual_run_hours);
        const wc = wcMap.get(posId(r.work_center_id));
        const rate = num(wc?.overhead_cost_per_hour);
        if (hrs > 0 && rate <= 0) {
            overheadMissingInputs.push(
                `Missing overhead rate for work center ${str(wc?.work_center_name, `#${r.work_center_id}`)}`
            );
        } else {
            overheadActualCost += hrs * rate;
        }
    }

    // Downtime minutes from maintenance history
    let postedBreakdownMinutes = 0;
    for (const m of maintenanceRows) {
        if (m.started_at && m.ended_at) {
            const diffMs = new Date(str(m.ended_at)).getTime() - new Date(str(m.started_at)).getTime();
            if (diffMs > 0) postedBreakdownMinutes += diffMs / 60000;
        }
    }
    const primaryWcRate =
        workCenters.length > 0 ? num(workCenters[0]?.overhead_cost_per_hour) : null;

    // WIP reservation rows
    const wipRows: MaterialReservationWipRow[] = reservations.map((r) => {
        const issued = num(r.issued_to_wip_quantity);
        const consumed = num(r.actual_used_quantity);
        const returned = num(r.returned_quantity);
        const remaining = num(r.remaining_wip_quantity);
        const prod = matProdMap.get(posId(r.product_id));
        const u = matUnitMap.get(posId(r.uom_id));
        const b = branchMap.get(posId(r.branch_id));
        return {
            reservationId: posId(r.jo_materials_reservation_id) ?? 0,
            joMaterialId: posId(r.jo_material_id),
            productId: posId(r.product_id) ?? 0,
            productName: str(prod?.description).trim() || "-",
            productCode: str(prod?.product_code),
            batchNo: str(r.batch_no, "—"),
            uomName: str(u?.unit_shortcut || u?.unit_name, "unit"),
            issuedQuantity: roundHalfUp2(issued),
            consumedQuantity: roundHalfUp2(consumed),
            returnedQuantity: roundHalfUp2(returned),
            remainingWipQuantity: roundHalfUp2(remaining),
            isBalanced: isReservationBalanced(issued, consumed, returned, remaining),
            needsReturn: remaining > WIP_TOLERANCE,
            branchId: posId(r.branch_id),
            branchName: str(b?.branch_name, "Main Store"),
            inventoryLotId: posId(r.inventory_lot_id),
            mmLotId: posId(r.mm_lot_id),
        };
    });

    const openWipQuantity = roundHalfUp2(
        wipRows.reduce((s, r) => s + r.remainingWipQuantity, 0)
    );
    const targetQuantity = num(jo.target_quantity);

    const costCard = buildJobCostCard({
        targetQuantity,
        producedUnits,
        releasedUnits,
        rejectedUnits,
        openWipQuantity,
        materialsStandardUnitCost,
        materialsActualCost,
        materialsMissingInputs,
        laborStandardUnitCost,
        laborActualCost,
        laborMissingInputs,
        overheadStandardUnitCost,
        overheadActualCost,
        overheadMissingInputs,
        postedBreakdownMinutes,
        stationHourlyRate: primaryWcRate,
        downtimeIncidentsCount: maintenanceRows.length,
    });

    const closeReadiness = evaluateCloseReadiness({
        status: str(jo.status),
        targetQuantity,
        releasedUnits,
        committedYieldCount: committedYields.length,
        hasManualFinalCheck,
        pendingQaYieldCount,
        allocationsLookupFailed,
        unresolvedDispositionCount,
        wipRows,
    });

    const activeAllocations = allocations
        .map((a) => {
            const sod = sodMap.get(posId(a.sales_order_detail_id));
            const so = sod ? soMap.get(posId(sod.order_id)) : undefined;
            if (!sod || !so) return null;
            const statusLower = str(so.order_status).toLowerCase();
            if (statusLower === "cancelled" || statusLower === "not fulfilled") return null;
            const orderedQty = Math.max(1, num(sod.ordered_quantity, 1));
            const netUnitPrice =
                sod.net_amount != null && num(sod.net_amount) > 0
                    ? num(sod.net_amount) / orderedQty
                    : num(sod.unit_price);
            return {
                salesOrderId: posId(so.order_id) ?? 0,
                salesOrderNo: str(so.order_no),
                salesOrderDetailId: posId(sod.detail_id) ?? 0,
                allocatedUnits: num(a.allocated_quantity),
                unitSellingPrice: netUnitPrice,
            };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

    const batchProfitability = buildBatchProfitability(
        releasedUnits,
        rejectedUnits,
        costCard.totalActualCost,
        costCard.isCostComplete,
        activeAllocations
    );

    const closeHistory: CloseHistoryEntry[] = historyRows.map((h) => ({
        historyId: posId(h.history_id) ?? 0,
        oldStatus: h.old_status ? str(h.old_status) : null,
        newStatus: str(h.new_status),
        workflowAction: h.workflow_action ? str(h.workflow_action) : null,
        changedBy: posId(h.changed_by),
        changedByName: userMap.get(posId(h.changed_by)) || (h.changed_by ? `User #${h.changed_by}` : "System"),
        changedAt: h.changed_at ? str(h.changed_at) : null,
        remarks: h.remarks ? str(h.remarks) : null,
    }));

    const product = products[0];
    const unit = units[0];
    const job: JobCostRegisterItem = {
        jobOrderId,
        jobOrderNo: str(jo.job_order_no),
        productId,
        productName: str(product?.description).trim() || "-",
        productCode: str(product?.product_code),
        uomName: str(unit?.unit_shortcut || unit?.unit_name, "pcs"),
        status: str(jo.status),
        readiness: closeReadiness.readiness,
        targetQuantity,
        releasedQuantity: roundHalfUp2(releasedUnits),
        openWipQuantity,
        blockerCount: closeReadiness.blockers.length,
        isShortClose: closeReadiness.isShortClose,
        startDate: jo.start_date ? str(jo.start_date) : null,
        endDate: jo.end_date ? str(jo.end_date) : null,
        closedAt: jo.closed_at ? str(jo.closed_at) : null,
    };

    const progressStrip = buildProgressStrip({
        status: job.status,
        targetQuantity: job.targetQuantity,
        releasedUnits: job.releasedQuantity,
        openWipQuantity: job.openWipQuantity,
        committedYieldCount: committedYields.length,
        pendingQaYieldCount,
        isCostComplete: costCard.isCostComplete,
        readiness: closeReadiness.readiness,
    });

    const timeZone = await getConfiguredTimeZone();

    return {
        timeZone,
        job,
        progressStrip,
        costCard,
        closeReadiness,
        batchProfitability,
        closeHistory,
    };
}
