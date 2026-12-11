import { nowUtcSql } from "@/lib/datetime";
import {
    isJobOrderStatus,
    JOB_ORDER_STATUS,
} from "@/modules/manufacturing-management/shop-floor-and-quality/shop-floor-execution/shared/job-order-status";
import {
    cleanText,
    directusDeleteFile,
    directusGetOne,
    directusOptionalRows,
    directusPatch,
    directusPost,
    directusRows,
    directusUploadFile,
    fetchProductsDescriptionMap,
    isActiveFlag,
    isRecord,
    positiveInt,
    TerminalApiError,
} from "./server-helpers";
import { normalizeWorkCenterRow } from "./job-order-queries";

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

const UNAVAILABLE_MACHINE_CONDITIONS = new Set(["under maintenance", "bad", "discontinued"]);

export async function loadAssignableWorkstations(jobOrderId?: number | null) {
    const [wcRows, lineRows] = await Promise.all([
        directusRows(
            "manufacturing_work_centers",
            { fields: WORK_CENTER_FIELDS, sort: "work_center_name" },
            "Load workstations"
        ),
        directusOptionalRows(
            "manufacturing_production_lines",
            { fields: "production_line_id,line_name,is_active", sort: "line_name" },
            "Load production lines"
        ),
    ]);

    const productionLines = lineRows
        .filter((row) => isActiveFlag(row.is_active))
        .map((row) => ({
            production_line_id: positiveInt(row.production_line_id) || 0,
            line_name: cleanText(row.line_name) || "",
        }))
        .filter((row) => row.production_line_id > 0 && row.line_name.length > 0);

    const lineNameById = new Map<number, string>(
        productionLines.map((pl) => [pl.production_line_id, pl.line_name])
    );

    const allWorkCenters = wcRows.map((row) => normalizeWorkCenterRow(row, lineNameById));

    if (!jobOrderId) {
        return { success: true, data: allWorkCenters, productionLines };
    }

    const [jo, joRoutes] = await Promise.all([
        directusGetOne("manufacturing_job_orders", jobOrderId, "job_order_id,version_id", "Load Job Order version"),
        directusOptionalRows(
            "manufacturing_job_order_routes",
            { "filter[job_order_id][_eq]": String(jobOrderId), fields: "jo_route_id,sequence_order,status,work_center_id", sort: "sequence_order,jo_route_id" },
            "Load Job Order routes"
        ),
    ]);
    if (!jo) throw new TerminalApiError(404, `Job Order ${jobOrderId} was not found.`);

    const activeWorkCenters = allWorkCenters.filter((w) => w.is_active);
    const activeIds = activeWorkCenters.map((w) => w.work_center_id);

    const routeOptions = joRoutes.map((rt) => ({
        joRouteId: positiveInt(rt.jo_route_id) || 0,
        sequenceOrder: Number(rt.sequence_order || 0),
        status: cleanText(rt.status),
        currentWorkCenterId: positiveInt(rt.work_center_id),
        workCenterIds: activeIds,
    }));

    return {
        success: true,
        data: activeWorkCenters,
        productionLines,
        applicableWorkCenterIds: activeIds,
        source: "ALL",
        routeOptions,
    };
}

export async function loadWorkCenterAvailability(workCenterId?: number | null, branchId?: number | null) {
    const wcParams: Record<string, string> = { fields: WORK_CENTER_FIELDS, sort: "work_center_name" };
    if (workCenterId) wcParams["filter[work_center_id][_eq]"] = String(workCenterId);

    const joParams: Record<string, string> = {
        "filter[status][_in]": "Picked,In Production,On Hold",
        fields: "job_order_id,job_order_no,product_id,status,branch_id,target_quantity",
    };
    if (branchId) joParams["filter[branch_id][_eq]"] = String(branchId);

    const [wcRows, joRows] = await Promise.all([
        directusRows("manufacturing_work_centers", wcParams, "Load workstation availability"),
        directusOptionalRows("manufacturing_job_orders", joParams, "Load active job orders for availability"),
    ]);

    const joIds = joRows.map((j) => positiveInt(j.job_order_id)).filter((id): id is number => id !== null);
    const productIds = joRows.map((j) => positiveInt(j.product_id)).filter((id): id is number => id !== null);

    const [routeRows, descMap] = await Promise.all([
        joIds.length > 0
            ? directusOptionalRows(
                "manufacturing_job_order_routes",
                { "filter[job_order_id][_in]": joIds.join(","), fields: "jo_route_id,job_order_id,work_center_id,status" },
                "Load routes for workstation availability"
            )
            : Promise.resolve([]),
        fetchProductsDescriptionMap(productIds),
    ]);

    const joById = new Map<number, Record<string, unknown>>();
    for (const j of joRows) {
        const id = positiveInt(j.job_order_id);
        if (id) joById.set(id, j);
    }

    const data = wcRows.map((row) => {
        const wc = normalizeWorkCenterRow(row);
        const linkedJoIds = new Set(
            routeRows
                .filter((r) => positiveInt(r.work_center_id) === wc.work_center_id)
                .map((r) => positiveInt(r.job_order_id))
                .filter((id): id is number => id !== null)
        );

        const availableJobOrders: Array<Record<string, unknown>> = [];
        const inProgressJobOrders: Array<Record<string, unknown>> = [];

        for (const jid of linkedJoIds) {
            const jo = joById.get(jid);
            if (!jo) continue;
            const pid = positiveInt(jo.product_id);
            const item = {
                jobOrderId: jid,
                jobOrderNo: cleanText(jo.job_order_no) || `JO-${jid}`,
                productId: pid,
                productDescription: pid ? descMap.get(pid)?.description ?? null : null,
                status: cleanText(jo.status),
                targetQuantity: Number(jo.target_quantity || 0),
            };
            if (isJobOrderStatus(jo.status, JOB_ORDER_STATUS.IN_PRODUCTION)) {
                inProgressJobOrders.push(item);
            } else {
                availableJobOrders.push(item);
            }
        }

        return {
            ...wc,
            availableJobOrders,
            inProgressJobOrders,
        };
    });

    return { success: true, data };
}

export async function checkBreakdownEligibility(jobOrderId: number, routeId: number) {
    const [jo, route] = await Promise.all([
        directusGetOne("manufacturing_job_orders", jobOrderId, "job_order_id,job_order_no,status", "Load Job Order for breakdown check"),
        directusGetOne("manufacturing_job_order_routes", routeId, "jo_route_id,job_order_id,work_center_id,status", "Load route for breakdown check"),
    ]);

    if (!jo || !isJobOrderStatus(jo.status, JOB_ORDER_STATUS.IN_PRODUCTION)) {
        return {
            eligible: false,
            code: "JOB_ORDER_NOT_IN_PRODUCTION",
            message: "Only an In Production Job Order can report a workstation breakdown.",
        };
    }
    if (!route || positiveInt(route.job_order_id) !== jobOrderId) {
        return {
            eligible: false,
            code: "JOB_ORDER_ROUTE_MISMATCH",
            message: "The selected step does not belong to this Job Order.",
        };
    }

    const routeStatus = String(route.status || "Pending").trim().toLowerCase();
    if (!["pending", "ongoing", "in progress", "completed"].includes(routeStatus)) {
        return {
            eligible: false,
            code: "ROUTE_STEP_NOT_USED",
            message: "A breakdown can only be reported against a Pending, Ongoing, or Completed production step.",
        };
    }

    const wcId = positiveInt(route.work_center_id);
    if (!wcId) {
        return {
            eligible: false,
            code: "ROUTE_WORK_CENTER_REQUIRED",
            message: "Assign a workstation to this step before reporting a machine breakdown.",
        };
    }

    const wc = await directusGetOne("manufacturing_work_centers", wcId, WORK_CENTER_FIELDS, "Load workstation asset");
    const asset = wc && isRecord(wc.asset_id) ? wc.asset_id : null;
    const assetId = positiveInt(asset?.id);
    const assetType = cleanText(asset?.asset_type);
    const stationLabel = `WC-${wcId} - ${cleanText(wc?.work_center_name) || "Workstation"}`;

    if (!assetId || assetType !== "Production") {
        const assetItem = asset && isRecord(asset.item_id) ? asset.item_id : null;
        const machineName = cleanText(assetItem?.item_name) || "asset";
        const message = !assetId
            ? `${stationLabel} has no linked machine. Ask an administrator to link a Production machine in Work Centers.`
            : `${stationLabel} is linked to ${machineName} (asset type: ${assetType || "Unknown"}). A Production asset is required.`;
        return {
            eligible: false,
            code: "PRODUCTION_ASSET_REQUIRED",
            message,
        };
    }

    const assetItem = isRecord(asset?.item_id) ? asset.item_id : null;
    return {
        eligible: true,
        assetId,
        workCenterId: wcId,
        workCenterName: cleanText(wc?.work_center_name) || "-",
        assetType: "Production",
        assetName: cleanText(assetItem?.item_name) || "Production machine",
    };
}

export async function assignRouteWorkstations(
    jobOrderId: number,
    assignments: Array<{ joRouteId: number; workCenterId: number }>
) {
    if (!jobOrderId || !Array.isArray(assignments) || assignments.length === 0) {
        throw new TerminalApiError(400, "Provide at least one step workstation assignment.");
    }

    const [jo, existingRoutes] = await Promise.all([
        directusGetOne(
            "manufacturing_job_orders",
            jobOrderId,
            "job_order_id,status",
            "Load Job Order for workstation assignment"
        ),
        directusRows(
            "manufacturing_job_order_routes",
            { "filter[job_order_id][_eq]": String(jobOrderId), fields: "jo_route_id,status,work_center_id" },
            "Load routes for workstation assignment"
        ),
    ]);
    if (!jo) throw new TerminalApiError(404, `Job Order ${jobOrderId} was not found.`);

    if (
        isJobOrderStatus(
            jo.status,
            JOB_ORDER_STATUS.CLOSED,
            JOB_ORDER_STATUS.CANCELLED,
            JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
            JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
            JOB_ORDER_STATUS.FOR_CLOSING
        )
    ) {
        throw new TerminalApiError(
            409,
            `Workstations cannot be changed while this Job Order is ${cleanText(jo.status) || "locked"}.`
        );
    }

    const routeById = new Map<number, Record<string, unknown>>();
    for (const r of existingRoutes) {
        const rid = positiveInt(r.jo_route_id);
        if (rid) routeById.set(rid, r);
    }

    const wcIds = [...new Set(assignments.map((a) => positiveInt(a.workCenterId)).filter((id): id is number => id !== null))];
    const targetRouteIds = [...new Set(assignments.map((a) => positiveInt(a.joRouteId)).filter((id): id is number => id !== null))];

    const [wcRows, activeTimerRows] = await Promise.all([
        wcIds.length > 0
            ? directusRows(
                "manufacturing_work_centers",
                {
                    "filter[work_center_id][_in]": wcIds.join(","),
                    fields: "work_center_id,work_center_name,is_active,asset_id.condition,asset_id.is_active",
                },
                "Verify work centers"
            )
            : Promise.resolve([]),
        targetRouteIds.length > 0
            ? directusOptionalRows(
                "manufacturing_job_order_route_operators",
                {
                    "filter[jo_route_id][_in]": targetRouteIds.join(","),
                    "filter[started_at][_nnull]": "true",
                    "filter[stopped_at][_null]": "true",
                    fields: "jo_route_operator_id,jo_route_id,is_active",
                },
                "Check active timers before reassigning workstation"
            )
            : Promise.resolve([]),
    ]);

    const wcById = new Map<number, Record<string, unknown>>();
    for (const w of wcRows) {
        const id = positiveInt(w.work_center_id);
        if (id) wcById.set(id, w);
    }

    const runningTimerRouteIds = new Set(
        activeTimerRows
            .filter((t) => isActiveFlag(t.is_active))
            .map((t) => positiveInt(t.jo_route_id))
            .filter((id): id is number => id !== null)
    );

    const changedAssignments: Array<{ joRouteId: number; workCenterId: number }> = [];

    for (const item of assignments) {
        const rid = positiveInt(item.joRouteId);
        const wcid = positiveInt(item.workCenterId);
        const routeRow = rid ? routeById.get(rid) : null;
        if (!rid || !routeRow) {
            throw new TerminalApiError(422, `Route step #${item.joRouteId} does not belong to Job Order ${jobOrderId}.`);
        }

        const currentWcId = positiveInt(routeRow.work_center_id);
        if (wcid && currentWcId === wcid) {
            continue; // Unchanged — skip validation/write
        }

        const routeStatus = String(routeRow.status || "").trim().toLowerCase();
        if (["completed", "done", "closed"].includes(routeStatus)) {
            throw new TerminalApiError(409, `Completed step #${rid} cannot change its workstation.`);
        }

        if (runningTimerRouteIds.has(rid)) {
            throw new TerminalApiError(
                409,
                "Stop all running operator timers on a step before changing its workstation."
            );
        }

        const wcRow = wcid ? wcById.get(wcid) : null;
        if (!wcid || !wcRow || !isActiveFlag(wcRow.is_active)) {
            throw new TerminalApiError(422, `Workstation #${item.workCenterId} is inactive or does not exist.`);
        }

        const asset = isRecord(wcRow.asset_id) ? wcRow.asset_id : null;
        const condition = String(asset?.condition || "").trim().toLowerCase();
        if (UNAVAILABLE_MACHINE_CONDITIONS.has(condition) || (asset && !isActiveFlag(asset.is_active))) {
            const label = cleanText(wcRow.work_center_name) || `Workstation #${wcid}`;
            throw new TerminalApiError(
                409,
                `${label} is currently unavailable (${cleanText(asset?.condition) || "Inactive"}). Pick another machine.`
            );
        }

        changedAssignments.push({ joRouteId: rid, workCenterId: wcid });
    }

    if (changedAssignments.length > 0) {
        await Promise.all(
            changedAssignments.map((item) =>
                directusPatch(
                    "manufacturing_job_order_routes",
                    item.joRouteId,
                    { work_center_id: item.workCenterId },
                    `Assign workstation to step ${item.joRouteId}`
                )
            )
        );
    }

    return { success: true, updated: changedAssignments.length };
}

export async function reportWorkstationBreakdown(formData: FormData, actorUserId: number) {
    const rawPayload = formData.get("payload");
    if (typeof rawPayload !== "string") {
        throw new TerminalApiError(400, "Breakdown payload is required.");
    }
    let body: Record<string, unknown>;
    try {
        const parsed = JSON.parse(rawPayload);
        if (!isRecord(parsed)) throw new Error("not object");
        body = parsed;
    } catch {
        throw new TerminalApiError(400, "Breakdown payload must be valid JSON.");
    }

    const jobOrderId = positiveInt(body.jobOrderId);
    const routeId = positiveInt(body.joRouteId ?? body.routeId);
    const reason = cleanText(body.reason) || cleanText(body.haltReason) || cleanText(body.rootCause);
    const category = cleanText(body.breakdownCategory) || "Mechanical / Equipment Breakdown";
    const reportedYield = Number(body.reportedYieldQuantity ?? body.yieldQty ?? 0);

    if (!jobOrderId || !routeId) {
        throw new TerminalApiError(400, "A valid Job Order and production step are required.");
    }
    if (!reason) {
        throw new TerminalApiError(400, "Describe the machine breakdown reason before submitting.");
    }
    if (!Number.isFinite(reportedYield) || reportedYield < 0) {
        throw new TerminalApiError(400, "Reported output before breakdown must be 0 or greater.");
    }

    const evidenceFiles = [
        ...formData.getAll("evidenceFiles"),
        ...formData.getAll("image"),
    ].filter((f): f is File => typeof File !== "undefined" && f instanceof File && f.size > 0);

    if (evidenceFiles.length === 0) {
        throw new TerminalApiError(422, "Attach at least one breakdown photo or video.", "WORKFLOW_EVIDENCE_REQUIRED");
    }

    const eligibility = await checkBreakdownEligibility(jobOrderId, routeId);
    if (!eligibility.eligible || !("assetId" in eligibility) || !eligibility.assetId) {
        throw new TerminalApiError(422, eligibility.message || "Workstation is not eligible for breakdown reporting.", eligibility.code);
    }

    const nowUtc = nowUtcSql();
    if (!nowUtc) {
        throw new TerminalApiError(500, "Unable to generate a valid UTC timestamp.");
    }

    const uploadedIds: string[] = [];
    try {
        for (const file of evidenceFiles) {
            uploadedIds.push(await directusUploadFile(file, `JO-${jobOrderId}-breakdown`));
        }

        const [jo, actorUser] = await Promise.all([
            directusGetOne("manufacturing_job_orders", jobOrderId, "job_order_id,job_order_no,status", "Load Job Order"),
            directusGetOne("user", actorUserId, "user_id,user_fname,user_lname", "Load actor name").catch(() => null),
        ]);
        const actorName =
            [cleanText(actorUser?.user_fname), cleanText(actorUser?.user_lname)].filter(Boolean).join(" ") ||
            `User #${actorUserId}`;

        // 1. Create maintenance history episode
        const episode = await directusPost(
            "manufacturing_asset_maintenance_history",
            {
                asset_id: eligibility.assetId,
                started_at: nowUtc,
                started_by: actorUserId,
                source_type: "job_order",
                source_job_order_id: jobOrderId,
                source_route_id: routeId,
                start_reason: reason,
                breakdown_category: category,
                root_cause: reason,
                recorded_at: nowUtc,
                open_asset_key: String(eligibility.assetId),
            },
            "Create breakdown maintenance episode"
        );
        const episodeId = positiveInt(episode.id);

        // 2. Mark asset Under Maintenance
        await directusPatch(
            "assets_and_equipment",
            eligibility.assetId,
            { condition: "Under Maintenance" },
            "Mark machine Under Maintenance"
        );

        // 3. Place Job Order On Hold + log status history & evidence
        const prevStatus = cleanText(jo?.status) || JOB_ORDER_STATUS.IN_PRODUCTION;
        await directusPatch(
            "manufacturing_job_orders",
            jobOrderId,
            { status: JOB_ORDER_STATUS.ON_HOLD, modified_by: actorUserId, modified_at: nowUtc },
            "Place Job Order On Hold for breakdown"
        );

        const historyRow = await directusPost(
            "manufacturing_job_order_status_history",
            {
                job_order_id: jobOrderId,
                old_status: prevStatus,
                new_status: JOB_ORDER_STATUS.ON_HOLD,
                changed_by: actorUserId,
                changed_at: nowUtc,
                workflow_action: "workstation-breakdown",
                work_center_id: eligibility.workCenterId,
                jo_route_id: routeId,
                reported_yield_quantity: reportedYield,
                remarks: reason,
                evidence_image_id: uploadedIds[0] || null,
            },
            "Record breakdown status history"
        );
        const historyId = positiveInt(historyRow.history_id ?? historyRow.id);

        if (historyId) {
            await Promise.all(
                uploadedIds.map((fid, idx) =>
                    directusPost(
                        "manufacturing_job_order_status_history_evidence",
                        { status_history_id: historyId, directus_file_id: fid, sort_order: idx + 1 },
                        "Attach breakdown evidence"
                    ).catch(() => {})
                )
            );
        }

        // 4. Create mm_breakdown_tickets entry for Machine Breakdown Tracker
        const ticketNo = `BD-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${String(Date.now()).slice(-4)}`;
        const ticket = await directusPost(
            "mm_breakdown_tickets",
            {
                ticket_no: ticketNo,
                asset_id: eligibility.assetId,
                work_center_id: eligibility.workCenterId,
                stage: "reported",
                category,
                severity: "high",
                description: reason,
                production_stopped: 1,
                reported_by_id: actorUserId,
                reported_by_name: actorName,
                sfe_yield_at_halt: reportedYield,
                sfe_route_code: `ROUTE-${routeId}`,
                sfe_source_history_id: historyId,
                sfe_source_episode_id: episodeId,
                reported_at: nowUtc,
            },
            "Create breakdown ticket"
        ).catch(() => null);

        const ticketId = positiveInt(ticket?.id);
        if (ticketId) {
            await Promise.all(
                uploadedIds.map((fid, idx) =>
                    directusPost(
                        "mm_breakdown_ticket_media",
                        {
                            ticket_id: ticketId,
                            directus_file_id: fid,
                            media_type: (evidenceFiles[idx]?.type || "").startsWith("video/") ? "video" : "image",
                            file_name: evidenceFiles[idx]?.name || null,
                        },
                        "Attach breakdown ticket media"
                    ).catch(() => {})
                )
            );
        }

        return {
            success: true,
            status: JOB_ORDER_STATUS.ON_HOLD,
            ticketNo,
            episodeId,
            historyId,
        };
    } catch (error) {
        await Promise.all(uploadedIds.map((fid) => directusDeleteFile(fid)));
        throw error;
    }
}
