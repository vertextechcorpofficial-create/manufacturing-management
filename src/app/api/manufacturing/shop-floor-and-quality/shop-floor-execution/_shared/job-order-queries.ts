import {
    JOB_ORDER_STATUS,
    SHOP_FLOOR_QUEUE_STATUS_VALUES,
    normalizeJobOrderStatus,
} from "@/modules/manufacturing-management/shop-floor-and-quality/shop-floor-execution/shared/job-order-status";
import {
    cleanText,
    directusFileUuid,
    directusGetOne,
    directusOptionalRows,
    directusRows,
    fetchActiveRunningOperators,
    fetchBreakdownTickets,
    fetchProductsDescriptionMap,
    fetchRouteManpowerMap,
    fetchSpringBatchOnhand,
    fetchSpringInventoryMovements,
    isActiveFlag,
    isRecord,
    localFileProxyUrl,
    positiveInt,
    round6,
    TerminalApiError,
    type DirectusRow,
} from "./server-helpers";

const QUEUE_JOB_ORDER_FIELDS = [
    "job_order_id",
    "job_order_no",
    "product_id",
    "version_id",
    "target_quantity",
    "actual_quantity_produced",
    "completed_quantity",
    "rejected_quantity",
    "status",
    "branch_id",
    "start_date",
    "end_date",
    "primary_work_center_id",
    "assigned_personnel",
    "shift_option",
    "priority",
    "remarks",
    "created_at",
    "uom_id.unit_shortcut",
].join(",");

const DETAIL_JOB_ORDER_FIELDS = [
    QUEUE_JOB_ORDER_FIELDS,
    "parent_job_order_id",
    "created_by",
    "cancellation_image_id",
    "termination_image_id",
    "cancellation_reason",
].join(",");

const ROUTE_FIELDS = [
    "jo_route_id",
    "job_order_id",
    "routing_id",
    "sequence_order",
    "operation_id",
    "status",
    "planned_setup_hours",
    "planned_run_hours",
    "actual_setup_hours",
    "actual_run_hours",
    "step_batch_size",
    "work_center_id",
    "completed_at",
    "requires_qa",
    "qa_template_id",
].join(",");

const WORK_CENTER_FIELDS = [
    "work_center_id",
    "work_center_name",
    "is_active",
    "production_line_id.production_line_id",
    "production_line_id.line_name",
    "asset_id.id",
    "asset_id.asset_type",
    "asset_id.item_image",
    "asset_id.barcode",
    "asset_id.rfid_code",
    "asset_id.serial",
    "asset_id.condition",
    "asset_id.is_active",
    "asset_id.item_id.id",
    "asset_id.item_id.item_name",
    "department_id.department_id",
    "department_id.department_name",
    "asset_id.department.department_id",
    "asset_id.department.department_name",
].join(",");

export function parseAssignedPersonnel(raw: unknown): Record<string, number[]> {
    let source: unknown = raw;
    if (typeof raw === "string") {
        try {
            source = JSON.parse(raw);
        } catch {
            return {};
        }
    }
    if (!isRecord(source)) return {};
    const out: Record<string, number[]> = {};
    for (const [key, value] of Object.entries(source)) {
        if (!Array.isArray(value)) continue;
        const ids = [...new Set(value.map((v) => positiveInt(v)).filter((id): id is number => id !== null))];
        if (ids.length > 0) out[String(key)] = ids;
    }
    return out;
}

export function normalizeWorkCenterRow(wc: DirectusRow, lineNameById?: Map<number, string>) {
    const wcId = positiveInt(wc.work_center_id) || 0;
    const asset = isRecord(wc.asset_id) ? wc.asset_id : null;
    const assetItem = asset && isRecord(asset.item_id) ? asset.item_id : null;
    const assetDept = asset && isRecord(asset.department) ? asset.department : null;
    const wcDept = isRecord(wc.department_id) ? wc.department_id : null;
    const department = assetDept || wcDept;
    const lineObj = isRecord(wc.production_line_id) ? wc.production_line_id : null;
    const productionLineId = positiveInt(
        lineObj ? lineObj.production_line_id ?? lineObj.id : wc.production_line_id
    );
    const productionLineName =
        cleanText(lineObj?.line_name) ||
        (productionLineId && lineNameById ? lineNameById.get(productionLineId) || null : null);
    const barcode =
        cleanText(asset?.barcode) ||
        cleanText(asset?.rfid_code) ||
        cleanText(asset?.serial) ||
        `WC-${String(wcId).padStart(3, "0")}`;

    return {
        work_center_id: wcId,
        work_center_name: cleanText(wc.work_center_name) || "-",
        production_line_id: productionLineId,
        production_line:
            productionLineId && productionLineName
                ? { production_line_id: productionLineId, line_name: productionLineName }
                : null,
        barcode,
        rfid_code: cleanText(asset?.rfid_code),
        serial: cleanText(asset?.serial),
        is_active: isActiveFlag(wc.is_active),
        asset_id: positiveInt(asset?.id ?? wc.asset_id),
        asset: asset
            ? {
                id: positiveInt(asset.id) || undefined,
                asset_type: cleanText(asset.asset_type),
                item_image: cleanText(asset.item_image),
                barcode: cleanText(asset.barcode),
                rfid_code: cleanText(asset.rfid_code),
                serial: cleanText(asset.serial),
                item_name: cleanText(assetItem?.item_name),
                condition: cleanText(asset.condition),
                is_active: isActiveFlag(asset.is_active),
            }
            : null,
        department: department
            ? {
                department_id: positiveInt(department.department_id ?? department.id) || undefined,
                department_name: cleanText(department.department_name) || undefined,
            }
            : null,
    };
}

function summarizeCommittedOutput(
    yieldRows: DirectusRow[],
    fallbackGood: number,
    fallbackRejected: number
): { good: number; rejected: number } {
    const committed = yieldRows.filter(
        (r) => String(r.commit_status || "COMMITTED").trim().toUpperCase() === "COMMITTED"
    );
    if (committed.length === 0) {
        return { good: round6(Math.max(0, fallbackGood)), rejected: round6(Math.max(0, fallbackRejected)) };
    }
    const good = committed.reduce((sum, r) => sum + Math.max(0, Number(r.yield_quantity || 0)), 0);
    const rejected = committed.reduce((sum, r) => sum + Math.max(0, Number(r.rejected_quantity || 0)), 0);
    return { good: round6(good), rejected: round6(rejected) };
}

export async function loadTerminalQueue() {
    const [joRows, branchesRows, activeOperators, openBreakdowns] = await Promise.all([
        directusRows(
            "manufacturing_job_orders",
            {
                "filter[status][_in]": SHOP_FLOOR_QUEUE_STATUS_VALUES.join(","),
                fields: QUEUE_JOB_ORDER_FIELDS,
                sort: "-created_at,-job_order_id",
            },
            "Load production queue"
        ),
        directusOptionalRows("branches", { fields: "id,branch_name,branch_code" }, "Load branches"),
        fetchActiveRunningOperators(),
        fetchBreakdownTickets({ openOnly: true }),
    ]);

    const joIds = joRows.map((r) => positiveInt(r.job_order_id)).filter((id): id is number => id !== null);
    const productIds = joRows.map((r) => positiveInt(r.product_id)).filter((id): id is number => id !== null);
    const versionIds = joRows.map((r) => positiveInt(r.version_id)).filter((id): id is number => id !== null);

    const [
        productDescMap,
        manpowerMaps,
        routeRows,
        versionRows,
        yieldRows,
        allocRows,
    ] = await Promise.all([
        fetchProductsDescriptionMap(productIds),
        fetchRouteManpowerMap(versionIds),
        joIds.length > 0
            ? directusOptionalRows(
                "manufacturing_job_order_routes",
                {
                    "filter[job_order_id][_in]": joIds.join(","),
                    fields: "jo_route_id,job_order_id,routing_id,sequence_order,operation_id,status,work_center_id",
                    sort: "sequence_order,jo_route_id",
                },
                "Load queue route steps"
            )
            : Promise.resolve([]),
        versionIds.length > 0
            ? directusOptionalRows(
                "product_manufacturing_version",
                {
                    "filter[version_id][_in]": [...new Set(versionIds)].join(","),
                    fields: "version_id,version_number,recipe_code",
                },
                "Load recipe versions"
            )
            : Promise.resolve([]),
        joIds.length > 0
            ? directusOptionalRows(
                "manufacturing_job_order_yield_ledger",
                {
                    "filter[job_order_id][_in]": joIds.join(","),
                    fields: "job_order_id,yield_quantity,rejected_quantity,commit_status",
                },
                "Load queue yield totals"
            )
            : Promise.resolve([]),
        joIds.length > 0
            ? directusOptionalRows(
                "manufacturing_job_order_allocations",
                {
                    "filter[job_order_id][_in]": joIds.join(","),
                    fields: "job_order_id,sales_order_detail_id,allocated_quantity",
                },
                "Load queue sales order allocations"
            )
            : Promise.resolve([]),
    ]);

    const opIds = [...new Set(routeRows.map((r) => positiveInt(r.operation_id)).filter((id): id is number => id !== null))];
    const wcIds = [...new Set(routeRows.map((r) => positiveInt(r.work_center_id)).filter((id): id is number => id !== null))];
    const soDetailIds = [...new Set(allocRows.map((r) => positiveInt(r.sales_order_detail_id)).filter((id): id is number => id !== null))];

    const [opRows, wcRows, soDetailRows] = await Promise.all([
        opIds.length > 0
            ? directusOptionalRows("manufacturing_operations", { "filter[id][_in]": opIds.join(","), fields: "id,operation_name" }, "Load operations")
            : Promise.resolve([]),
        wcIds.length > 0
            ? directusOptionalRows("manufacturing_work_centers", { "filter[work_center_id][_in]": wcIds.join(","), fields: "work_center_id,work_center_name" }, "Load work centers")
            : Promise.resolve([]),
        soDetailIds.length > 0
            ? directusOptionalRows("sales_order_details", { "filter[detail_id][_in]": soDetailIds.join(","), fields: "detail_id,order_id" }, "Load sales order details")
            : Promise.resolve([]),
    ]);

    const soIds = [...new Set(soDetailRows.map((d) => positiveInt(d.order_id)).filter((id): id is number => id !== null))];
    const soRows = soIds.length > 0
        ? await directusOptionalRows(
            "sales_order",
            { "filter[order_id][_in]": soIds.join(","), fields: "order_id,order_no,customer_code,due_date" },
            "Load sales orders"
        )
        : [];

    const customerCodes = [...new Set(soRows.map((s) => cleanText(s.customer_code)).filter((c): c is string => Boolean(c)))];
    const customerRows = customerCodes.length > 0
        ? await directusOptionalRows(
            "customer",
            { "filter[customer_code][_in]": customerCodes.join(","), fields: "customer_code,customer_name,store_name" },
            "Load customer names"
        )
        : [];

    const opNameMap = new Map<number, string>();
    for (const op of opRows) {
        const id = positiveInt(op.id);
        const name = cleanText(op.operation_name);
        if (id && name) opNameMap.set(id, name);
    }

    const wcNameMap = new Map<number, string>();
    for (const wc of wcRows) {
        const id = positiveInt(wc.work_center_id);
        const name = cleanText(wc.work_center_name);
        if (id && name) wcNameMap.set(id, name);
    }

    const versionMap = new Map<number, { versionNo: string | null; recipeCode: string | null }>();
    for (const v of versionRows) {
        const id = positiveInt(v.version_id);
        if (id) {
            versionMap.set(id, {
                versionNo: v.version_number !== undefined && v.version_number !== null ? String(v.version_number) : null,
                recipeCode: cleanText(v.recipe_code),
            });
        }
    }

    const customerNameMap = new Map<string, string>();
    for (const c of customerRows) {
        const code = cleanText(c.customer_code);
        const name = cleanText(c.customer_name) || cleanText(c.store_name);
        if (code && name) customerNameMap.set(code, name);
    }

    const soDetailToOrder = new Map<number, number>();
    for (const d of soDetailRows) {
        const did = positiveInt(d.detail_id);
        const oid = positiveInt(d.order_id);
        if (did && oid) soDetailToOrder.set(did, oid);
    }

    const soMap = new Map<number, { orderNo: string; customerCode: string | null; customerName: string | null; dueDate: string | null }>();
    for (const s of soRows) {
        const id = positiveInt(s.order_id);
        if (!id) continue;
        const code = cleanText(s.customer_code);
        soMap.set(id, {
            orderNo: cleanText(s.order_no) || `SO-${id}`,
            customerCode: code,
            customerName: code ? customerNameMap.get(code) || null : null,
            dueDate: cleanText(s.due_date),
        });
    }

    const routesByJo = new Map<number, DirectusRow[]>();
    for (const rt of routeRows) {
        const jid = positiveInt(rt.job_order_id);
        if (!jid) continue;
        const list = routesByJo.get(jid) || [];
        list.push(rt);
        routesByJo.set(jid, list);
    }

    const yieldsByJo = new Map<number, DirectusRow[]>();
    for (const y of yieldRows) {
        const jid = positiveInt(y.job_order_id);
        if (!jid) continue;
        const list = yieldsByJo.get(jid) || [];
        list.push(y);
        yieldsByJo.set(jid, list);
    }

    const allocsByJo = new Map<number, Array<{ order_no: string; customer_code?: string; customer_name?: string; allocated_quantity: number; due_date?: string | null }>>();
    for (const a of allocRows) {
        const jid = positiveInt(a.job_order_id);
        const did = positiveInt(a.sales_order_detail_id);
        if (!jid || !did) continue;
        const oid = soDetailToOrder.get(did);
        const so = oid ? soMap.get(oid) : null;
        if (!so) continue;
        const list = allocsByJo.get(jid) || [];
        list.push({
            order_no: so.orderNo,
            customer_code: so.customerCode || undefined,
            customer_name: so.customerName || undefined,
            allocated_quantity: Number(a.allocated_quantity || 0),
            due_date: so.dueDate,
        });
        allocsByJo.set(jid, list);
    }

    const openBreakdownsByWc = new Map<number, number>();
    for (const ticket of openBreakdowns) {
        if (ticket.workCenterId) {
            openBreakdownsByWc.set(ticket.workCenterId, (openBreakdownsByWc.get(ticket.workCenterId) || 0) + 1);
        }
    }

    const activeOperatorsByJo = new Map<number, number>();
    for (const op of activeOperators) {
        if (op.jobOrderId) {
            activeOperatorsByJo.set(op.jobOrderId, (activeOperatorsByJo.get(op.jobOrderId) || 0) + 1);
        }
    }

    const queue = joRows.map((jo) => {
        const joId = positiveInt(jo.job_order_id) || 0;
        const prodId = positiveInt(jo.product_id) || 0;
        const versionId = positiveInt(jo.version_id) || 0;
        const prodMeta = productDescMap.get(prodId);
        const vMeta = versionMap.get(versionId);
        const uomObj = isRecord(jo.uom_id) ? jo.uom_id : null;
        const assignedPersonnel = parseAssignedPersonnel(jo.assigned_personnel);
        const tasks = routesByJo.get(joId) || [];

        let requiredCrewTotal = 0;
        let staffedCrewTotal = 0;
        let understaffedSteps = 0;
        let openBreakdownCount = 0;
        const seenWc = new Set<number>();

        const enrichedTasks = tasks.map((rt) => {
            const joRouteId = positiveInt(rt.jo_route_id) || 0;
            const routingId = positiveInt(rt.routing_id);
            const seq = Number(rt.sequence_order || 0);
            const opId = positiveInt(rt.operation_id);
            const wcId = positiveInt(rt.work_center_id);
            const requiredCrew =
                (routingId ? manpowerMaps.byRoutingId.get(routingId) : undefined) ??
                (versionId && seq > 0 ? manpowerMaps.byVersionSequence.get(`${versionId}:${seq}`) : undefined) ??
                1;
            const isDone = ["completed", "done", "closed"].includes(String(rt.status || "").trim().toLowerCase());
            const assignedList =
                assignedPersonnel[String(joRouteId)] ??
                (routingId ? assignedPersonnel[String(routingId)] : undefined) ??
                [];
            const assignedCount = assignedList.length;

            if (!isDone) {
                requiredCrewTotal += requiredCrew;
                staffedCrewTotal += Math.min(assignedCount, requiredCrew);
                if (assignedCount < requiredCrew) understaffedSteps += 1;
            }

            const taskOpenBreakdowns = wcId ? openBreakdownsByWc.get(wcId) || 0 : 0;
            if (wcId && !seenWc.has(wcId)) {
                seenWc.add(wcId);
                openBreakdownCount += taskOpenBreakdowns;
            }

            return {
                id: joRouteId,
                jo_route_id: joRouteId,
                routing_id: routingId || undefined,
                sequence_order: seq,
                name: (opId ? opNameMap.get(opId) : null) || `Step ${seq}`,
                status: cleanText(rt.status) || "Pending",
                work_center_id: wcId,
                work_center_name: wcId ? wcNameMap.get(wcId) || null : null,
                required_crew: requiredCrew,
                assigned_crew_count: assignedCount,
                open_breakdown_count: taskOpenBreakdowns,
            };
        });

        const fallbackGood = Number(jo.actual_quantity_produced || jo.completed_quantity || 0);
        const fallbackRej = Number(jo.rejected_quantity || 0);
        const out = summarizeCommittedOutput(yieldsByJo.get(joId) || [], fallbackGood, fallbackRej);
        const salesOrders = allocsByJo.get(joId) || [];
        const dueDate =
            cleanText(jo.end_date) ||
            salesOrders.map((s) => s.due_date).filter((d): d is string => Boolean(d)).sort()[0] ||
            null;

        return {
            order_id: joId,
            job_order_id: joId,
            jo_id: cleanText(jo.job_order_no) || `JO-${joId}`,
            job_order_no: cleanText(jo.job_order_no) || `JO-${joId}`,
            product_id: prodId,
            product_description: prodMeta?.description ?? null,
            product_code: prodMeta?.productCode ?? null,
            version_id: versionId,
            version_no: vMeta?.versionNo ?? null,
            recipe_code: vMeta?.recipeCode ?? null,
            target_quantity: Number(jo.target_quantity || 0),
            quantity: Number(jo.target_quantity || 0),
            producedQty: out.good,
            completed_quantity: out.good,
            rejected_quantity: out.rejected,
            uom_shortcut: cleanText(uomObj?.unit_shortcut) ?? prodMeta?.unitShortcut ?? null,
            status: normalizeJobOrderStatus(jo.status) || cleanText(jo.status) || JOB_ORDER_STATUS.DRAFT,
            branch_id: positiveInt(jo.branch_id),
            start_date: cleanText(jo.start_date),
            due_date: dueDate,
            created_at: cleanText(jo.created_at),
            shift_option: cleanText(jo.shift_option),
            priority: Number(jo.priority || 0),
            remarks: cleanText(jo.remarks),
            sales_orders: salesOrders,
            routing_tasks: enrichedTasks,
            routingTasks: enrichedTasks,
            crew_summary: {
                required: requiredCrewTotal,
                staffed: staffedCrewTotal,
                understaffedSteps,
            },
            open_breakdown_count: openBreakdownCount,
            active_operator_count: activeOperatorsByJo.get(joId) || 0,
        };
    });

    const branches = branchesRows
        .map((row) => ({
            id: positiveInt(row.id) || 0,
            branch_name: cleanText(row.branch_name) || "-",
            branch_code: cleanText(row.branch_code),
        }))
        .filter((b) => b.id > 0);

    return {
        queue: [...queue].sort((a, b) => {
            const aTime = a.created_at ? Date.parse(a.created_at.replace(" ", "T")) : Number.NaN;
            const bTime = b.created_at ? Date.parse(b.created_at.replace(" ", "T")) : Number.NaN;
            if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
                return bTime - aTime;
            }
            return b.job_order_id - a.job_order_id;
        }),
        branches,
        activeOperatorCount: new Set(activeOperators.map((o) => o.operatorId)).size,
    };
}

export async function loadTerminalJobOrderDetail(jobOrderId: number) {
    const jo = await directusGetOne(
        "manufacturing_job_orders",
        jobOrderId,
        DETAIL_JOB_ORDER_FIELDS,
        "Load Job Order details"
    );
    if (!jo) {
        throw new TerminalApiError(404, "This Job Order is no longer available in Shop Floor Execution.");
    }

    const versionId = positiveInt(jo.version_id) || 0;
    const fgProductId = positiveInt(jo.product_id) || 0;

    const [
        routeRows,
        versionRow,
        yieldRows,
        materialRows,
        allocRows,
        activeRunningOperators,
        users,
        operatorRows,
    ] = await Promise.all([
        directusOptionalRows(
            "manufacturing_job_order_routes",
            { "filter[job_order_id][_eq]": String(jobOrderId), fields: ROUTE_FIELDS, sort: "sequence_order,jo_route_id" },
            "Load job order routes"
        ),
        versionId
            ? directusGetOne("product_manufacturing_version", versionId, "version_id,version_number,recipe_code,base_quantity", "Load recipe version").catch(() => null)
            : Promise.resolve(null),
        directusOptionalRows(
            "manufacturing_job_order_yield_ledger",
            {
                "filter[job_order_id][_eq]": String(jobOrderId),
                fields: "ledger_id,session_key,shift_name,production_date,logged_at,yield_quantity,rejected_quantity,qa_status,commit_status",
                sort: "-logged_at",
            },
            "Load job order yield ledger"
        ),
        directusOptionalRows(
            "manufacturing_job_order_materials",
            {
                "filter[job_order_id][_eq]": String(jobOrderId),
                fields: "jo_material_id,product_id,allocated_quantity,reserved_quantity,actual_consumed_quantity,uom_id",
            },
            "Load job order materials"
        ),
        directusOptionalRows(
            "manufacturing_job_order_allocations",
            { "filter[job_order_id][_eq]": String(jobOrderId), fields: "sales_order_detail_id,allocated_quantity" },
            "Load job order sales order allocations"
        ),
        fetchActiveRunningOperators(),
        loadUsersList(),
        loadRouteOperatorsForJobOrder(jobOrderId),
    ]);

    const joMatIds = materialRows.map((m) => positiveInt(m.jo_material_id)).filter((id): id is number => id !== null);
    const opIds = [...new Set(routeRows.map((r) => positiveInt(r.operation_id)).filter((id): id is number => id !== null))];
    const wcIds = [...new Set(routeRows.map((r) => positiveInt(r.work_center_id)).filter((id): id is number => id !== null))];
    const routingIds = [...new Set(routeRows.map((r) => positiveInt(r.routing_id)).filter((id): id is number => id !== null))];
    const soDetailIds = [...new Set(allocRows.map((a) => positiveInt(a.sales_order_detail_id)).filter((id): id is number => id !== null))];

    const [
        opRows,
        wcRows,
        bomRows,
        reservationRows,
        soDetailRows,
        manpowerMaps,
    ] = await Promise.all([
        opIds.length > 0
            ? directusOptionalRows("manufacturing_operations", { "filter[id][_in]": opIds.join(","), fields: "id,operation_name" }, "Load operation names")
            : Promise.resolve([]),
        wcIds.length > 0
            ? directusOptionalRows("manufacturing_work_centers", { "filter[work_center_id][_in]": wcIds.join(","), fields: WORK_CENTER_FIELDS }, "Load route work centers")
            : Promise.resolve([]),
        routingIds.length > 0
            ? directusOptionalRows(
                "manufacturing_routes_bom",
                { "filter[route_id][_in]": routingIds.join(","), fields: "route_id,product_id,quantity_required,unit_of_measurement" },
                "Load route BOM items"
            )
            : Promise.resolve([]),
        joMatIds.length > 0
            ? directusOptionalRows(
                "manufacturing_job_order_materials_reservations",
                {
                    "filter[jo_material_id][_in]": joMatIds.join(","),
                    fields: "jo_materials_reservation_id,jo_material_id,batch_no,mm_lot_id,inventory_lot_id,reservation_status,reserved_quantity,staged_quantity,issued_to_wip_quantity,actual_used_quantity,returned_quantity,remaining_wip_quantity,source_event_key",
                },
                "Load material reservations"
            )
            : Promise.resolve([]),
        soDetailIds.length > 0
            ? directusOptionalRows("sales_order_details", { "filter[detail_id][_in]": soDetailIds.join(","), fields: "detail_id,order_id" }, "Load sales order details")
            : Promise.resolve([]),
        versionId ? fetchRouteManpowerMap([versionId]) : Promise.resolve({ byRoutingId: new Map(), byVersionSequence: new Map() }),
    ]);

    const topUpRows = reservationRows
        .filter((r) => String(r.source_event_key || "").startsWith("wip-top-up:"))
        .map((r) => ({
            jo_material_id: r.jo_material_id,
            mm_lot_id: r.mm_lot_id,
            batch_no: r.batch_no,
            quantity: Number(r.issued_to_wip_quantity || r.staged_quantity || r.reserved_quantity || 0),
        }));

    const wcNormalizedMap = new Map<number, ReturnType<typeof normalizeWorkCenterRow>>();
    const assetIds: number[] = [];
    for (const row of wcRows) {
        const norm = normalizeWorkCenterRow(row);
        wcNormalizedMap.set(norm.work_center_id, norm);
        if (norm.asset_id) assetIds.push(norm.asset_id);
    }

    const mmLotIds = [...new Set(reservationRows.map((r) => positiveInt(r.mm_lot_id)).filter((id): id is number => id !== null))];
    const soIds = [...new Set(soDetailRows.map((d) => positiveInt(d.order_id)).filter((id): id is number => id !== null))];

    const allProductIds = new Set<number>();
    if (fgProductId) allProductIds.add(fgProductId);
    for (const m of materialRows) {
        const pid = positiveInt(m.product_id);
        if (pid) allProductIds.add(pid);
    }
    for (const b of bomRows) {
        const pid = positiveInt(b.product_id);
        if (pid) allProductIds.add(pid);
    }

    const [productDescMap, breakdownTickets, mmLotRows, soRows] = await Promise.all([
        fetchProductsDescriptionMap([...allProductIds]),
        wcIds.length > 0 || assetIds.length > 0
            ? fetchBreakdownTickets({ workCenterIds: wcIds, assetIds })
            : Promise.resolve([]),
        mmLotIds.length > 0
            ? directusOptionalRows("mm_lots", { "filter[lot_id][_in]": mmLotIds.join(","), fields: "lot_id,lot_name" }, "Load MM lot names")
            : Promise.resolve([]),
        soIds.length > 0
            ? directusOptionalRows("sales_order", { "filter[order_id][_in]": soIds.join(","), fields: "order_id,order_no,due_date" }, "Load sales orders")
            : Promise.resolve([]),
    ]);

    const opNameMap = new Map<number, string>();
    for (const op of opRows) {
        const id = positiveInt(op.id);
        const name = cleanText(op.operation_name);
        if (id && name) opNameMap.set(id, name);
    }

    const mmLotNameMap = new Map<number, string>();
    for (const lot of mmLotRows) {
        const id = positiveInt(lot.lot_id);
        const name = cleanText(lot.lot_name);
        if (id && name) mmLotNameMap.set(id, name);
    }

    const soDetailToOrder = new Map<number, number>();
    for (const d of soDetailRows) {
        const did = positiveInt(d.detail_id);
        const oid = positiveInt(d.order_id);
        if (did && oid) soDetailToOrder.set(did, oid);
    }

    const soMap = new Map<number, { orderNo: string; dueDate: string | null }>();
    for (const s of soRows) {
        const id = positiveInt(s.order_id);
        if (id) soMap.set(id, { orderNo: cleanText(s.order_no) || `SO-${id}`, dueDate: cleanText(s.due_date) });
    }

    const targetQty = Math.max(0, Number(jo.target_quantity || 0));
    const bomByRoute = new Map<number, DirectusRow[]>();
    for (const b of bomRows) {
        const rid = positiveInt(b.route_id);
        if (!rid) continue;
        const list = bomByRoute.get(rid) || [];
        list.push(b);
        bomByRoute.set(rid, list);
    }

    const enrichedTasks = routeRows.map((rt) => {
        const joRouteId = positiveInt(rt.jo_route_id) || 0;
        const routingId = positiveInt(rt.routing_id);
        const seq = Number(rt.sequence_order || 0);
        const opId = positiveInt(rt.operation_id);
        const wcId = positiveInt(rt.work_center_id);
        const wcInfo = wcId ? wcNormalizedMap.get(wcId) || null : null;
        const requiredCrew =
            (routingId ? manpowerMaps.byRoutingId.get(routingId) : undefined) ??
            (versionId && seq > 0 ? manpowerMaps.byVersionSequence.get(`${versionId}:${seq}`) : undefined) ??
            1;
        const stepTickets = breakdownTickets.filter((t) => {
            const matchWc = wcId && t.workCenterId === wcId;
            const matchAsset = wcInfo?.asset_id && t.assetId === wcInfo.asset_id;
            return Boolean(matchWc || matchAsset);
        });
        const baseQty = Math.max(1, Number(versionRow?.base_quantity || 1));
        const stepBom = (routingId ? bomByRoute.get(routingId) || [] : []).map((b) => {
            const pid = positiveInt(b.product_id) || 0;
            const meta = productDescMap.get(pid);
            const rawQty = Number(b.quantity_required ?? b.quantity_per_unit ?? 0);
            const perUnit = round6(rawQty / baseQty);
            return {
                product_id: pid,
                product_description: meta?.description ?? null,
                qty_per_unit: perUnit,
                total_needed: round6(perUnit * targetQty),
                unit_shortcut: meta?.unitShortcut ?? null,
            };
        });

        return {
            id: joRouteId,
            jo_route_id: joRouteId,
            routing_id: routingId || undefined,
            sequence_order: seq,
            name: (opId ? opNameMap.get(opId) : null) || `Step ${seq}`,
            status: cleanText(rt.status) || "Pending",
            work_center_id: wcId,
            work_center_name: wcInfo?.work_center_name ?? null,
            work_center: wcInfo,
            planned_setup_hours: Number(rt.planned_setup_hours || 0),
            planned_run_hours: Number(rt.planned_run_hours || 0),
            actual_setup_hours: Number(rt.actual_setup_hours || 0),
            actual_run_hours: Number(rt.actual_run_hours || 0),
            completed_at: cleanText(rt.completed_at),
            requires_qa: Boolean(Number(rt.requires_qa || 0)),
            required_crew: requiredCrew,
            open_breakdown: stepTickets.find((t) => t.isOpen) || null,
            breakdown_tickets: stepTickets,
            bom_items: stepBom,
        };
    });

    const out = summarizeCommittedOutput(
        yieldRows,
        Number(jo.actual_quantity_produced || jo.completed_quantity || 0),
        Number(jo.rejected_quantity || 0)
    );
    const fgMeta = productDescMap.get(fgProductId);
    const uomObj = isRecord(jo.uom_id) ? jo.uom_id : null;
    const assignedPersonnel = parseAssignedPersonnel(jo.assigned_personnel);

    const salesOrderSummary = allocRows
        .map((a) => {
            const did = positiveInt(a.sales_order_detail_id);
            const oid = did ? soDetailToOrder.get(did) : null;
            const so = oid ? soMap.get(oid) : null;
            return {
                orderNo: so?.orderNo || (oid ? `SO-${oid}` : `Detail #${did || "?"}`),
                allocatedQuantity: Number(a.allocated_quantity || 0),
                dueDate: so?.dueDate || null,
            };
        })
        .filter((x) => x.allocatedQuantity > 0);

    const dueDate =
        cleanText(jo.end_date) ||
        salesOrderSummary.map((s) => s.dueDate).filter((d): d is string => Boolean(d)).sort()[0] ||
        null;

    // Build progress data (Finished Goods + Raw Material Balances)
    const progress = buildJobOrderProgress({
        jobOrderId,
        jobOrderNo: cleanText(jo.job_order_no) || `JO-${jobOrderId}`,
        status: normalizeJobOrderStatus(jo.status) || cleanText(jo.status),
        targetQty,
        producedGood: out.good,
        producedRejected: out.rejected,
        materialRows,
        reservationRows,
        topUpRows,
        mmLotNameMap,
        productDescMap,
        salesOrderSummary,
    });

    const materials = materialRows.map((m) => {
        const joMatId = positiveInt(m.jo_material_id) || 0;
        const pid = positiveInt(m.product_id) || 0;
        const meta = productDescMap.get(pid);
        const matRes = reservationRows.filter((r) => positiveInt(r.jo_material_id) === joMatId);
        return {
            jo_material_id: joMatId || undefined,
            product_id: pid,
            product_description: meta?.description ?? null,
            unit_shortcut: meta?.unitShortcut ?? null,
            policy: meta?.policy ?? "FEFO",
            required_quantity: Number(m.allocated_quantity || 0),
            reservations: matRes.map((r) => ({
                reservation_id: positiveInt(r.jo_materials_reservation_id),
                batch_no: cleanText(r.batch_no),
                reservation_status: cleanText(r.reservation_status),
                reserved_quantity: Number(r.reserved_quantity || 0),
                staged_quantity: Number(r.staged_quantity || 0),
                issued_to_wip_quantity: Number(r.issued_to_wip_quantity || 0),
                remaining_wip_quantity: Number(r.remaining_wip_quantity || 0),
            })),
        };
    });

    const shiftSessions = yieldRows
        .filter((row) => String(row.commit_status || "COMMITTED").toUpperCase() === "COMMITTED")
        .map((row) => ({
            ledgerId: positiveInt(row.ledger_id) || 0,
            sessionKey: cleanText(row.session_key) || "-",
            shiftName: cleanText(row.shift_name) || "-",
            productionDate: cleanText(row.production_date),
            loggedAt: cleanText(row.logged_at),
            goodQuantity: Number(row.yield_quantity || 0),
            rejectedQuantity: Number(row.rejected_quantity || 0),
            qaStatus: cleanText(row.qa_status) || "Pending",
        }));

    const jobOrder = {
        order_id: jobOrderId,
        job_order_id: jobOrderId,
        jo_id: cleanText(jo.job_order_no) || `JO-${jobOrderId}`,
        job_order_no: cleanText(jo.job_order_no) || `JO-${jobOrderId}`,
        product_id: fgProductId,
        product_description: fgMeta?.description ?? null,
        product_code: fgMeta?.productCode ?? null,
        version_id: versionId,
        version_no: versionRow?.version_number !== undefined && versionRow?.version_number !== null ? String(versionRow.version_number) : null,
        recipe_code: cleanText(versionRow?.recipe_code),
        target_quantity: targetQty,
        quantity: targetQty,
        producedQty: out.good,
        completed_quantity: out.good,
        rejected_quantity: out.rejected,
        uom_shortcut: cleanText(uomObj?.unit_shortcut) ?? fgMeta?.unitShortcut ?? null,
        status: normalizeJobOrderStatus(jo.status) || cleanText(jo.status) || JOB_ORDER_STATUS.DRAFT,
        branch_id: positiveInt(jo.branch_id),
        start_date: cleanText(jo.start_date),
        due_date: dueDate,
        shift_option: cleanText(jo.shift_option),
        priority: Number(jo.priority || 0),
        remarks: cleanText(jo.remarks),
        assigned_personnel: assignedPersonnel,
        cancellation_reason: cleanText(jo.cancellation_reason),
        cancellation_image_url: localFileProxyUrl(directusFileUuid(jo.cancellation_image_id)),
        termination_image_url: localFileProxyUrl(directusFileUuid(jo.termination_image_id)),
        sales_orders: salesOrderSummary.map((s) => ({
            order_no: s.orderNo,
            allocated_quantity: s.allocatedQuantity,
        })),
        routing_tasks: enrichedTasks,
        routingTasks: enrichedTasks,
    };

    return {
        jobOrder,
        progress,
        materials,
        operators: {
            ...operatorRows,
            assignedPersonnel,
            assignmentState: { assignedPersonnel },
        },
        users,
        activeRunningOperators,
        breakdownTickets,
        shiftSessions,
    };
}

function buildJobOrderProgress(args: {
    jobOrderId: number;
    jobOrderNo: string;
    status: string | null;
    targetQty: number;
    producedGood: number;
    producedRejected: number;
    materialRows: DirectusRow[];
    reservationRows: DirectusRow[];
    topUpRows: DirectusRow[];
    mmLotNameMap: Map<number, string>;
    productDescMap: Map<number, { description: string | null; unitShortcut: string | null }>;
    salesOrderSummary: Array<{ orderNo: string; allocatedQuantity: number }>;
}) {
    // Parse top-up additional qty indexed by material and lot+batch
    const addByMaterial = new Map<number, number>();
    const addByLot = new Map<string, number>();
    for (const mv of args.topUpRows) {
        const qty = Math.abs(Number(mv.quantity || 0));
        if (qty <= 0) continue;
        const matId = positiveInt(mv.jo_material_id) || 0;
        const lotId = positiveInt(mv.mm_lot_id);
        const batchNo = cleanText(mv.batch_no) || "";
        if (matId > 0) {
            addByMaterial.set(matId, round6((addByMaterial.get(matId) || 0) + qty));
            const key = `${matId}:${lotId ?? "none"}:${batchNo}`;
            addByLot.set(key, round6((addByLot.get(key) || 0) + qty));
        }
    }

    const rawMaterialLines = args.materialRows.map((material) => {
        const materialId = positiveInt(material.jo_material_id) || 0;
        const productId = positiveInt(material.product_id) || 0;
        const meta = args.productDescMap.get(productId);
        const matRes = args.reservationRows.filter((r) => positiveInt(r.jo_material_id) === materialId);

        const sumRes = (field: string) =>
            round6(matRes.reduce((s, r) => s + Math.max(0, Number(r[field] || 0)), 0));
        const issued = sumRes("issued_to_wip_quantity");
        const staged = sumRes("staged_quantity");
        const reservedRaw = sumRes("reserved_quantity");
        const totalInWip = issued > 0 ? issued : staged > 0 ? staged : reservedRaw;
        const additional = round6(addByMaterial.get(materialId) || 0);
        const initialReserved = round6(Math.max(0, totalInWip - additional));
        const resConsumed = sumRes("actual_used_quantity");
        const consumed = resConsumed > 0 ? resConsumed : round6(Math.max(0, Number(material.actual_consumed_quantity || 0)));
        const returned = sumRes("returned_quantity");
        const remaining = round6(Math.max(0, totalInWip - consumed - returned));

        const nonSoft = matRes.filter((r) => String(r.reservation_status || "").trim().toUpperCase() !== "SOFT");
        const lotRes = nonSoft.length > 0 ? nonSoft : matRes;

        const lotGroups = new Map<string, { mmLotId: number | null; batchNo: string | null; rows: DirectusRow[]; statuses: string[] }>();
        for (const r of lotRes) {
            const mmLotId = positiveInt(r.mm_lot_id);
            const batchNo = cleanText(r.batch_no);
            const st = String(r.reservation_status || "").trim().toUpperCase();
            const key = `${mmLotId ?? "none"}:${batchNo ?? ""}`;
            const g = lotGroups.get(key) || { mmLotId, batchNo, rows: [], statuses: [] };
            g.rows.push(r);
            if (st) g.statuses.push(st);
            lotGroups.set(key, g);
        }

        const statusRank = ["WIP", "CONSUMED", "HARD", "PARTIAL", "SOFT"];
        const lots = [...lotGroups.values()].map((g) => {
            const sumLot = (field: string) => round6(g.rows.reduce((s, r) => s + Math.max(0, Number(r[field] || 0)), 0));
            const lIssued = sumLot("issued_to_wip_quantity");
            const lStaged = sumLot("staged_quantity");
            const lReserved = sumLot("reserved_quantity");
            const lTotal = lIssued > 0 ? lIssued : lStaged > 0 ? lStaged : lReserved;
            const lAdd = round6(addByLot.get(`${materialId}:${g.mmLotId ?? "none"}:${g.batchNo ?? ""}`) || 0);
            const lConsumed = sumLot("actual_used_quantity");
            const lReturned = sumLot("returned_quantity");
            const lotName = g.mmLotId ? args.mmLotNameMap.get(g.mmLotId) || null : null;
            return {
                mmLotId: g.mmLotId,
                lotName,
                storageLocation: lotName,
                batchNo: g.batchNo,
                status: statusRank.find((c) => g.statuses.includes(c)) || g.statuses[0] || null,
                allocated: round6(Math.max(0, lTotal - lAdd)),
                additional: lAdd,
                consumed: lConsumed,
                remaining: round6(Math.max(0, lTotal - lConsumed - lReturned)),
            };
        });

        return {
            materialId,
            productId,
            productDescription: meta?.description ?? null,
            unitShortcut: meta?.unitShortcut || "",
            reserved: initialReserved,
            additional,
            consumed,
            remaining,
            lots,
        };
    });

    const totalProduced = round6(args.producedGood + args.producedRejected);
    let remainingGood = args.producedGood;
    let remainingNad = args.producedRejected;

    const salesOrders = args.salesOrderSummary.map((so) => {
        const good = round6(Math.min(so.allocatedQuantity, remainingGood));
        remainingGood = round6(Math.max(0, remainingGood - good));
        const nad = round6(Math.min(Math.max(0, so.allocatedQuantity - good), remainingNad));
        remainingNad = round6(Math.max(0, remainingNad - nad));
        return {
            orderNo: so.orderNo,
            targetQuantity: so.allocatedQuantity,
            good,
            nad,
            totalProduced: round6(good + nad),
            remaining: round6(Math.max(0, so.allocatedQuantity - good)),
        };
    });

    const totalSoTarget = round6(args.salesOrderSummary.reduce((s, x) => s + x.allocatedQuantity, 0));
    const bufferTarget = round6(Math.max(0, args.targetQty - totalSoTarget));
    const bufferStock = bufferTarget > 0 || salesOrders.length === 0
        ? [
            {
                orderNo: "Unallocated Buffer / Stock",
                targetQuantity: bufferTarget > 0 ? bufferTarget : args.targetQty,
                good: remainingGood,
                nad: remainingNad,
                totalProduced: round6(remainingGood + remainingNad),
                remaining: round6(Math.max(0, (bufferTarget > 0 ? bufferTarget : args.targetQty) - remainingGood)),
            },
        ]
        : [];

    const remainingQuantity = round6(Math.max(0, args.targetQty - args.producedGood));
    const overrunQuantity = round6(Math.max(0, args.producedGood - args.targetQty));

    return {
        jobOrder: {
            jobOrderId: args.jobOrderId,
            jobOrderNo: args.jobOrderNo,
            status: args.status,
            targetQuantity: args.targetQty,
            producedQuantity: args.producedGood,
            nadQuantity: args.producedRejected,
            totalProducedQuantity: totalProduced,
            remainingQuantity,
        },
        rawMaterials: { lines: rawMaterialLines },
        finishedGoods: {
            salesOrders,
            bufferStock,
            totals: {
                targetQuantity: args.targetQty,
                goodQuantity: args.producedGood,
                nadQuantity: args.producedRejected,
                totalProducedQuantity: totalProduced,
                remainingQuantity,
                overrunQuantity,
            },
        },
    };
}

export async function loadUsersList() {
    const rows = await directusOptionalRows(
        "user",
        { fields: "user_id,user_fname,user_lname,user_email,user_position,role,is_deleted" },
        "Load users"
    );
    return rows
        .filter((u) => !Number(u.is_deleted || 0))
        .map((u) => ({
            user_id: positiveInt(u.user_id) || 0,
            user_fname: cleanText(u.user_fname) || undefined,
            user_lname: cleanText(u.user_lname) || undefined,
            user_email: cleanText(u.user_email) || undefined,
            user_position: cleanText(u.user_position) || undefined,
            role: cleanText(u.role) || undefined,
        }))
        .filter((u) => u.user_id > 0);
}

export async function loadRouteOperatorsForJobOrder(jobOrderId: number) {
    const routes = await directusOptionalRows(
        "manufacturing_job_order_routes",
        { "filter[job_order_id][_eq]": String(jobOrderId), fields: "jo_route_id,routing_id" },
        "Load job order route IDs for operators"
    );
    const routeIds = routes.map((r) => positiveInt(r.jo_route_id)).filter((id): id is number => id !== null);
    if (routeIds.length === 0) {
        return { data: [], summary: { total_hours: 0, total_labor_cost: 0 } };
    }

    const routingIdByTaskId = new Map<number, number>();
    for (const r of routes) {
        const tid = positiveInt(r.jo_route_id);
        const rid = positiveInt(r.routing_id);
        if (tid && rid) routingIdByTaskId.set(tid, rid);
    }

    const opRows = await directusOptionalRows(
        "manufacturing_job_order_route_operators",
        {
            "filter[jo_route_id][_in]": routeIds.join(","),
            fields: "jo_route_operator_id,jo_route_id,operator_id,logged_hours,hourly_rate,logged_at,started_at,stopped_at,is_active",
            sort: "jo_route_operator_id",
        },
        "Load route operator sessions"
    );

    const userIds = [...new Set(opRows.map((r) => positiveInt(r.operator_id)).filter((id): id is number => id !== null))];
    const userRows = userIds.length > 0
        ? await directusOptionalRows(
            "user",
            { "filter[user_id][_in]": userIds.join(","), fields: "user_id,user_fname,user_lname" },
            "Load operator names"
        )
        : [];
    const userMap = new Map<number, string>();
    for (const u of userRows) {
        const id = positiveInt(u.user_id);
        const full = [cleanText(u.user_fname), cleanText(u.user_lname)].filter(Boolean).join(" ");
        if (id && full) userMap.set(id, full);
    }

    let totalHours = 0;
    let totalLaborCost = 0;
    const data = opRows
        .filter((r) => isActiveFlag(r.is_active))
        .map((r) => {
            const id = positiveInt(r.jo_route_operator_id) || 0;
            const taskId = positiveInt(r.jo_route_id) || 0;
            const userId = positiveInt(r.operator_id) || 0;
            const actualHours = Math.max(0, Number(r.logged_hours || 0));
            const hourlyRate = Math.max(0, Number(r.hourly_rate || 0));
            const laborCost = Math.round(actualHours * hourlyRate * 100) / 100;
            totalHours += actualHours;
            totalLaborCost += laborCost;
            return {
                id,
                task_id: taskId,
                routing_id: routingIdByTaskId.get(taskId) || 0,
                user_id: userId,
                user_name: userMap.get(userId) || null,
                started_at: cleanText(r.started_at),
                stopped_at: cleanText(r.stopped_at),
                actual_hours: round6(actualHours),
                hourly_rate: hourlyRate,
                labor_cost: laborCost,
                is_active: true,
            };
        });

    return {
        data,
        summary: {
            total_hours: round6(totalHours),
            total_labor_cost: Math.round(totalLaborCost * 100) / 100,
        },
    };
}

export async function loadStatusHistory(jobOrderId: number) {
    const historyRows = await directusOptionalRows(
        "manufacturing_job_order_status_history",
        {
            "filter[job_order_id][_eq]": String(jobOrderId),
            fields: "history_id,job_order_id,old_status,new_status,changed_by,changed_at,remarks,workflow_action,work_center_id,jo_route_id,reported_yield_quantity,evidence_image_id",
            sort: "-changed_at,-history_id",
        },
        "Load status history"
    );

    if (historyRows.length === 0) return [];

    const historyIds = historyRows.map((r) => positiveInt(r.history_id)).filter((id): id is number => id !== null);
    const userIds = [...new Set(historyRows.map((r) => positiveInt(r.changed_by)).filter((id): id is number => id !== null))];
    const routeIds = [...new Set(historyRows.map((r) => positiveInt(r.jo_route_id)).filter((id): id is number => id !== null))];
    const wcIds = new Set<number>(historyRows.map((r) => positiveInt(r.work_center_id)).filter((id): id is number => id !== null));

    const [evidenceRows, userRows, routeRows] = await Promise.all([
        historyIds.length > 0
            ? directusOptionalRows(
                "manufacturing_job_order_status_history_evidence",
                {
                    "filter[status_history_id][_in]": historyIds.join(","),
                    fields: "evidence_id,status_history_id,directus_file_id,sort_order,directus_file_id.filename_download,directus_file_id.type,directus_file_id.filesize",
                    sort: "sort_order,evidence_id",
                },
                "Load status history evidence"
            )
            : Promise.resolve([]),
        userIds.length > 0
            ? directusOptionalRows("user", { "filter[user_id][_in]": userIds.join(","), fields: "user_id,user_fname,user_lname" }, "Load history actor names")
            : Promise.resolve([]),
        routeIds.length > 0
            ? directusOptionalRows("manufacturing_job_order_routes", { "filter[jo_route_id][_in]": routeIds.join(","), fields: "jo_route_id,work_center_id" }, "Load history route stations")
            : Promise.resolve([]),
    ]);

    const routeWcMap = new Map<number, number>();
    for (const rt of routeRows) {
        const rid = positiveInt(rt.jo_route_id);
        const wcid = positiveInt(rt.work_center_id);
        if (rid && wcid) {
            routeWcMap.set(rid, wcid);
            wcIds.add(wcid);
        }
    }

    const wcRows = wcIds.size > 0
        ? await directusOptionalRows(
            "manufacturing_work_centers",
            { "filter[work_center_id][_in]": [...wcIds].join(","), fields: "work_center_id,work_center_name" },
            "Load history work center names"
        )
        : [];

    const wcMap = new Map<number, string>();
    for (const wc of wcRows) {
        const id = positiveInt(wc.work_center_id);
        const name = cleanText(wc.work_center_name);
        if (id && name) wcMap.set(id, name);
    }

    const userMap = new Map<number, string>();
    for (const u of userRows) {
        const id = positiveInt(u.user_id);
        const full = [cleanText(u.user_fname), cleanText(u.user_lname)].filter(Boolean).join(" ");
        if (id && full) userMap.set(id, full);
    }

    const evidenceByHistory = new Map<
        number,
        Array<{ evidence_id: number | null; directus_file_id: string; file_name: string | null; mime_type: string | null; file_size: number | null; url: string | null }>
    >();
    for (const ev of evidenceRows) {
        const hid = positiveInt(ev.status_history_id);
        const fid = directusFileUuid(ev.directus_file_id);
        if (!hid || !fid) continue;
        const fObj = isRecord(ev.directus_file_id) ? ev.directus_file_id : null;
        const list = evidenceByHistory.get(hid) || [];
        list.push({
            evidence_id: positiveInt(ev.evidence_id),
            directus_file_id: fid,
            file_name: cleanText(fObj?.filename_download),
            mime_type: cleanText(fObj?.type),
            file_size: fObj?.filesize ? Number(fObj.filesize) : null,
            url: localFileProxyUrl(fid),
        });
        evidenceByHistory.set(hid, list);
    }

    return historyRows.map((rec) => {
        const hid = positiveInt(rec.history_id) || 0;
        const uid = positiveInt(rec.changed_by);
        const rid = positiveInt(rec.jo_route_id);
        const wcid = positiveInt(rec.work_center_id) || (rid ? routeWcMap.get(rid) || null : null);
        const wcName = wcid ? wcMap.get(wcid) || null : null;
        const files = [...(evidenceByHistory.get(hid) || [])];
        const legacyFid = directusFileUuid(rec.evidence_image_id);
        if (files.length === 0 && legacyFid) {
            files.push({
                evidence_id: null,
                directus_file_id: legacyFid,
                file_name: null,
                mime_type: null,
                file_size: null,
                url: localFileProxyUrl(legacyFid),
            });
        }

        return {
            history_id: hid,
            id: hid,
            job_order_id: jobOrderId,
            jo_route_id: rid,
            reported_yield_quantity:
                rec.reported_yield_quantity !== null && rec.reported_yield_quantity !== undefined
                    ? Number(rec.reported_yield_quantity)
                    : null,
            work_center_name: wcName,
            work_center_names: wcName ? [wcName] : [],
            previous_status: cleanText(rec.old_status),
            status: normalizeJobOrderStatus(rec.new_status) || cleanText(rec.new_status) || "-",
            changed_by_name: uid ? userMap.get(uid) || `User #${uid}` : null,
            changed_at: cleanText(rec.changed_at) || "",
            workflow_action: cleanText(rec.workflow_action),
            remarks: cleanText(rec.remarks),
            evidence_files: files,
        };
    });
}

export async function loadShiftMaterialsForJobOrder(jobOrderId: number, bearerToken: string) {
    const [jo, matRows] = await Promise.all([
        directusGetOne("manufacturing_job_orders", jobOrderId, "job_order_id,branch_id,version_id", "Load Job Order context"),
        directusRows(
            "manufacturing_job_order_materials",
            {
                "filter[job_order_id][_eq]": String(jobOrderId),
                fields: "jo_material_id,job_order_id,product_id,allocated_quantity,reserved_quantity,actual_consumed_quantity,uom_id",
            },
            "Load Job Order materials"
        ),
    ]);

    if (!jo) throw new TerminalApiError(404, `Job Order ${jobOrderId} was not found.`);
    const branchId = positiveInt(jo.branch_id);
    if (!branchId) throw new TerminalApiError(400, "Job Order has no branch assigned.");
    const versionId = positiveInt(jo.version_id);

    const joMatIds = matRows.map((m) => positiveInt(m.jo_material_id)).filter((id): id is number => id !== null);
    const productIds = [...new Set(matRows.map((m) => positiveInt(m.product_id)).filter((id): id is number => id !== null))];
    const productIdSet = new Set(productIds);

    const [versionRow, productDescMap, reservationRows, mmLotRows, rawBatchBalances] = await Promise.all([
        versionId
            ? directusGetOne("product_manufacturing_version", versionId, "version_id,material_consumption_variance_tolerance_pct", "Load recipe tolerance").catch(() => null)
            : Promise.resolve(null),
        fetchProductsDescriptionMap(productIds),
        joMatIds.length > 0
            ? directusOptionalRows(
                "manufacturing_job_order_materials_reservations",
                {
                    "filter[jo_material_id][_in]": joMatIds.join(","),
                    fields: "jo_materials_reservation_id,jo_material_id,product_id,branch_id,batch_no,mm_lot_id,inventory_lot_id,uom_id,reservation_status,reserved_quantity,staged_quantity,issued_to_wip_quantity,actual_used_quantity,returned_quantity,remaining_wip_quantity,staging_bin,expiry_date",
                },
                "Load shift material reservations"
            )
            : Promise.resolve([]),
        directusOptionalRows(
            "mm_lots",
            { "filter[branch_id][_eq]": String(branchId), fields: "lot_id,lot_name,unit_id,is_active" },
            "Load branch storage lots"
        ),
        productIds.length > 0
            ? fetchSpringBatchOnhand({ branch: branchId, inventoryCondition: "GOOD" }, bearerToken)
            : Promise.resolve([]),
    ]);

    const batchBalances = rawBatchBalances.filter((row) => {
        if (!productIdSet.has(row.product_id)) return false;
        if (row.branch_id !== null && row.branch_id !== branchId) return false;
        if (row.inventory_condition && row.inventory_condition.toUpperCase() !== "GOOD") return false;
        return true;
    });

    const toleranceRaw = Number(versionRow?.material_consumption_variance_tolerance_pct ?? 0);
    const varianceTolerancePct = Number.isFinite(toleranceRaw) && toleranceRaw >= 0 && toleranceRaw <= 100 ? toleranceRaw : 0;

    const lotNameById = new Map<number, string>();
    for (const l of mmLotRows) {
        const lid = positiveInt(l.lot_id);
        const name = cleanText(l.lot_name);
        if (lid && name) lotNameById.set(lid, name);
    }

    const stockBuckets = batchBalances.map((row) => ({
        productId: row.product_id,
        mmLotId: row.mm_lot_id,
        inventoryLotId: row.inventory_lot_id,
        batchNo: row.batch_no || "LOT-N/A",
        available: round6(Number(row.onhand_quantity)),
        expiryDate: row.expiration_date,
        manufacturingDate: row.manufacturing_date,
    }));

    return matRows.map((m) => {
        const joMatId = positiveInt(m.jo_material_id) || 0;
        const pid = positiveInt(m.product_id) || 0;
        const meta = productDescMap.get(pid);
        const policy = meta?.policy ?? "FEFO";

        const matRes = reservationRows
            .filter((r) => positiveInt(r.jo_material_id) === joMatId)
            .map((r) => {
                const staged = Math.max(0, Number(r.staged_quantity || 0));
                const issued = Math.max(0, Number(r.issued_to_wip_quantity || 0));
                const used = Math.max(0, Number(r.actual_used_quantity || 0));
                const returned = Math.max(0, Number(r.returned_quantity || 0));
                const mmLotId = positiveInt(r.mm_lot_id);
                const calcRem = round6(Math.max(0, (issued > 0 ? issued : staged) - used - returned));
                const remVal =
                    r.remaining_wip_quantity !== null && r.remaining_wip_quantity !== undefined && Number.isFinite(Number(r.remaining_wip_quantity))
                        ? Math.max(0, Number(r.remaining_wip_quantity))
                        : calcRem;
                return {
                    reservation_id: positiveInt(r.jo_materials_reservation_id),
                    jo_materials_reservation_id: positiveInt(r.jo_materials_reservation_id),
                    product_id: pid,
                    mm_lot_id: mmLotId,
                    mm_lot_name: mmLotId ? lotNameById.get(mmLotId) || null : null,
                    storage_lot_name: mmLotId ? lotNameById.get(mmLotId) || null : null,
                    inventory_lot_id: positiveInt(r.inventory_lot_id),
                    uom_id: positiveInt(r.uom_id) || positiveInt(m.uom_id),
                    unit_shortcut: meta?.unitShortcut || "",
                    batch_no: cleanText(r.batch_no),
                    reservation_status: cleanText(r.reservation_status),
                    allocated_quantity: Number(m.allocated_quantity || 0),
                    required_quantity: Number(m.allocated_quantity || 0),
                    reserved_quantity: Number(r.reserved_quantity || 0),
                    staged_quantity: staged,
                    issued_to_wip_quantity: issued,
                    actual_used_quantity: used,
                    returned_quantity: returned,
                    remaining_wip_quantity: remVal,
                    staging_bin: cleanText(r.staging_bin),
                    expiry_date: cleanText(r.expiry_date),
                    material_consumption_variance_tolerance_pct: varianceTolerancePct,
                };
            });

        const candidateLots = stockBuckets
            .filter((b) => b.productId === pid && b.available > 0)
            .sort((a, b) => {
                if (policy === "FIFO") {
                    const ad = a.manufacturingDate || "9999-12-31";
                    const bd = b.manufacturingDate || "9999-12-31";
                    return ad.localeCompare(bd);
                }
                const ae = a.expiryDate || "9999-12-31";
                const be = b.expiryDate || "9999-12-31";
                return ae.localeCompare(be);
            })
            .map((b) => ({
                receipt_id: null,
                source_type: "RAW_MATERIAL" as const,
                storage_lot_name: b.mmLotId ? lotNameById.get(b.mmLotId) || null : null,
                mm_lot_id: b.mmLotId,
                inventory_lot_id: b.inventoryLotId,
                lot_no: b.batchNo,
                available: b.available,
                expiry_date: b.expiryDate,
                manufacturing_date: b.manufacturingDate,
            }));

        return {
            jo_material_id: joMatId,
            product_id: pid,
            product_description: meta?.description ?? null,
            product_code: meta?.productCode ?? null,
            product_type_name: meta?.productTypeName ?? null,
            inventory_policy: policy,
            uom_id: positiveInt(m.uom_id),
            unit_shortcut: meta?.unitShortcut || "",
            allocated_quantity: Number(m.allocated_quantity || 0),
            required_quantity: Number(m.allocated_quantity || 0),
            material_consumption_variance_tolerance_pct: varianceTolerancePct,
            candidate_lots: candidateLots,
            reservations: matRes,
        };
    });
}

export async function loadGenealogyAndMovements(
    jobOrderId: number,
    batchNo: string | null,
    bearerToken: string
) {
    const genParams: Record<string, string> = {
        "filter[job_order_id][_eq]": String(jobOrderId),
        sort: "-created_at,-genealogy_id",
    };
    if (batchNo) {
        genParams["filter[batch_no][_eq]"] = batchNo;
    }

    const [joMeta, rawGen, fetchedMovements] = await Promise.all([
        directusGetOne("manufacturing_job_orders", jobOrderId, "job_order_id,job_order_no", "Load Job Order number for traceability").catch(() => null),
        directusRows("jo_material_genealogy", genParams, "Load material genealogy"),
        fetchSpringInventoryMovements({ referenceId: jobOrderId }, bearerToken),
    ]);

    const joNo = cleanText(joMeta?.job_order_no);
    const rawMovements = fetchedMovements.filter((m) => {
        if (m.source_document_id !== null && m.source_document_id !== jobOrderId) {
            return false;
        }
        // Prevent numeric referenceId collisions with non-Job-Order documents (e.g. PO receipts)
        if (joNo && m.source_document_no) {
            return m.source_document_no === joNo;
        }
        const src = String(m.source_module || "").toUpperCase();
        const tx = String(m.transaction_type || "").toUpperCase();
        if (src && !src.includes("JOB_ORDER") && !src.includes("MATERIAL_STAGING") && !src.includes("PRODUCTION")) {
            return tx.includes("JOB_ORDER") || tx.includes("MATERIAL_CONSUMPTION") || tx.includes("STAGING") || tx.includes("WIP");
        }
        return m.source_document_id === jobOrderId;
    });

    const productIds = new Set<number>();
    const userIds = new Set<number>();
    for (const g of rawGen) {
        const pid = positiveInt(g.component_product_id);
        if (pid) productIds.add(pid);
        const uid = positiveInt(g.created_by);
        if (uid) userIds.add(uid);
    }
    for (const m of rawMovements) {
        if (m.product_id) productIds.add(m.product_id);
        if (m.created_by) userIds.add(m.created_by);
    }

    const [descMap, userRows] = await Promise.all([
        fetchProductsDescriptionMap([...productIds]),
        userIds.size > 0
            ? directusOptionalRows(
                "user",
                { "filter[user_id][_in]": [...userIds].join(","), fields: "user_id,user_fname,user_lname" },
                "Load traceability actor names"
            )
            : Promise.resolve([]),
    ]);

    const userMap = new Map<number, string>();
    for (const u of userRows) {
        const id = positiveInt(u.user_id);
        const full = [cleanText(u.user_fname), cleanText(u.user_lname)].filter(Boolean).join(" ");
        if (id && full) userMap.set(id, full);
    }

    const genealogy = rawGen.map((row) => {
        const pid = positiveInt(row.component_product_id) || 0;
        const meta = descMap.get(pid);
        const uid = positiveInt(row.created_by);
        return {
            genealogy_id: positiveInt(row.genealogy_id) || undefined,
            id: positiveInt(row.genealogy_id) || undefined,
            job_order_id: jobOrderId,
            finished_batch_no: cleanText(row.batch_no),
            raw_product_id: pid,
            raw_product_description: meta?.description ?? null,
            raw_batch_no: cleanText(row.component_batch_no),
            quantity_consumed: Number(row.consumed_quantity || 0),
            unit_shortcut: meta?.unitShortcut ?? null,
            created_at: cleanText(row.created_at) || "",
            created_by_name: uid ? userMap.get(uid) || `User #${uid}` : null,
        };
    });

    const movements = rawMovements.map((m) => {
        const meta = descMap.get(m.product_id);
        return {
            id: m.movement_id || undefined,
            movement_id: m.movement_id || undefined,
            product_id: m.product_id,
            product_description: meta?.description ?? null,
            batch_no: m.batch_no,
            transaction_type: m.transaction_type,
            movement_type: m.movement_type,
            quantity: m.quantity,
            unit_shortcut: meta?.unitShortcut ?? null,
            remarks: m.remarks,
            created_at: m.created_at,
            created_by_name: m.created_by ? userMap.get(m.created_by) || `User #${m.created_by}` : null,
        };
    });

    return { genealogy, movements };
}
