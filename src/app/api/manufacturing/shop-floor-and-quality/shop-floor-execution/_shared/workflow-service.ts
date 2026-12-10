import { nowUtcSql } from "@/lib/datetime";
import {
    isJobOrderStatus,
    JOB_ORDER_STATUS,
    normalizeJobOrderStatus,
} from "@/modules/manufacturing-management/shop-floor-and-quality/shop-floor-execution/shared/job-order-status";
import {
    cleanText,
    directusDeleteFile,
    directusGetOne,
    directusOptionalRows,
    directusPatch,
    directusPost,
    directusUploadFile,
    fetchRouteManpowerMap,
    isActiveFlag,
    positiveInt,
    TerminalApiError,
} from "./server-helpers";
import { parseAssignedPersonnel } from "./job-order-queries";

async function checkCrewBeforeStart(jobOrderId: number): Promise<string | null> {
    const [jo, routeRows, opRows] = await Promise.all([
        directusGetOne("manufacturing_job_orders", jobOrderId, "job_order_id,version_id,assigned_personnel", "Load job order for crew check"),
        directusOptionalRows(
            "manufacturing_job_order_routes",
            { "filter[job_order_id][_eq]": String(jobOrderId), fields: "jo_route_id,routing_id,sequence_order,operation_id,status" },
            "Load job order steps for crew check"
        ),
        directusOptionalRows(
            "manufacturing_job_order_route_operators",
            { fields: "jo_route_operator_id,jo_route_id,operator_id,is_active" },
            "Load step operators for crew check"
        ),
    ]);

    if (!jo || routeRows.length === 0) return null;

    const versionId = positiveInt(jo.version_id);
    const opIds = routeRows.map((r) => positiveInt(r.operation_id)).filter((id): id is number => id !== null);
    const [manpowerMaps, operationRows] = await Promise.all([
        versionId ? fetchRouteManpowerMap([versionId]) : Promise.resolve({ byRoutingId: new Map(), byVersionSequence: new Map() }),
        opIds.length > 0
            ? directusOptionalRows("manufacturing_operations", { "filter[id][_in]": [...new Set(opIds)].join(","), fields: "id,operation_name" }, "Load operation names")
            : Promise.resolve([]),
    ]);

    const opNameMap = new Map<number, string>();
    for (const op of operationRows) {
        const id = positiveInt(op.id);
        const name = cleanText(op.operation_name);
        if (id && name) opNameMap.set(id, name);
    }

    const assignedMap = parseAssignedPersonnel(jo.assigned_personnel);
    const joRouteIdSet = new Set(routeRows.map((r) => positiveInt(r.jo_route_id)).filter((id): id is number => id !== null));
    const activeOpsByRoute = new Map<number, Set<number>>();
    for (const row of opRows) {
        const rtId = positiveInt(row.jo_route_id);
        const opId = positiveInt(row.operator_id);
        if (rtId && opId && isActiveFlag(row.is_active) && joRouteIdSet.has(rtId)) {
            if (!activeOpsByRoute.has(rtId)) activeOpsByRoute.set(rtId, new Set());
            activeOpsByRoute.get(rtId)!.add(opId);
        }
    }

    const understaffed: string[] = [];
    for (const route of routeRows) {
        const status = String(route.status || "").trim().toLowerCase();
        if (["completed", "done", "closed", "skipped"].includes(status)) continue;

        const joRouteId = positiveInt(route.jo_route_id) || 0;
        const routingId = positiveInt(route.routing_id);
        const seq = Number(route.sequence_order || 0);
        const required =
            (routingId ? manpowerMaps.byRoutingId.get(routingId) : undefined) ??
            (versionId && seq > 0 ? manpowerMaps.byVersionSequence.get(`${versionId}:${seq}`) : undefined) ??
            1;

        const assignedSet = new Set<number>([
            ...(assignedMap[String(joRouteId)] || []),
            ...(routingId ? assignedMap[String(routingId)] || [] : []),
            ...(activeOpsByRoute.get(joRouteId) || []),
        ]);

        if (assignedSet.size < required) {
            const opId = positiveInt(route.operation_id);
            const stepLabel = (opId ? opNameMap.get(opId) : null) || `Step ${seq || joRouteId}`;
            understaffed.push(`${stepLabel} (${assignedSet.size}/${required})`);
        }
    }

    if (understaffed.length === 0) return null;
    return `Assign required operators before starting production. Still understaffed: ${understaffed.join(", ")}.`;
}

async function markReservationsWip(jobOrderId: number, actorUserId: number, nowUtc: string) {
    const mats = await directusOptionalRows(
        "manufacturing_job_order_materials",
        { "filter[job_order_id][_eq]": String(jobOrderId), fields: "jo_material_id" },
        "Load JO materials to promote to WIP"
    );
    const matIds = mats.map((m) => positiveInt(m.jo_material_id)).filter((id): id is number => id !== null);
    if (matIds.length === 0) return;

    const reservations = await directusOptionalRows(
        "manufacturing_job_order_materials_reservations",
        {
            "filter[jo_material_id][_in]": matIds.join(","),
            fields: "jo_materials_reservation_id,reservation_status,staged_quantity,issued_to_wip_quantity,actual_used_quantity,returned_quantity",
        },
        "Load staged reservations to promote to WIP"
    );

    const toPromote = reservations.filter((r) => {
        const st = String(r.reservation_status || "").trim().toUpperCase();
        return ["HARD", "PARTIAL"].includes(st) && Number(r.staged_quantity || 0) > 0;
    });

    await Promise.all(
        toPromote.map((r) => {
            const id = positiveInt(r.jo_materials_reservation_id);
            if (!id) return Promise.resolve();
            const staged = Math.max(0, Number(r.staged_quantity || 0));
            const used = Math.max(0, Number(r.actual_used_quantity || 0));
            const returned = Math.max(0, Number(r.returned_quantity || 0));
            return directusPatch(
                "manufacturing_job_order_materials_reservations",
                id,
                {
                    reservation_status: "WIP",
                    issued_to_wip_quantity: staged,
                    remaining_wip_quantity: Math.max(0, staged - used - returned),
                    wip_started_at: nowUtc,
                    wip_started_by: actorUserId,
                },
                `Mark reservation ${id} WIP`
            ).catch(() => {});
        })
    );
}

export async function runJobOrderWorkflow(
    jobOrderId: number,
    body: Record<string, unknown>,
    evidenceFile: File | null,
    actorUserId: number
) {
    const action = cleanText(body.action);
    const remarks = cleanText(body.remarks) || cleanText(body.resolutionRemarks) || "";
    const joRouteId = positiveInt(body.joRouteId);
    const workCenterId = positiveInt(body.workCenterId);

    if (!action) throw new TerminalApiError(400, "Workflow action is required.");

    const jo = await directusGetOne(
        "manufacturing_job_orders",
        jobOrderId,
        "job_order_id,job_order_no,status",
        "Load Job Order for workflow transition"
    );
    if (!jo) throw new TerminalApiError(404, `Job Order ${jobOrderId} was not found.`);

    const currentStatus = normalizeJobOrderStatus(jo.status) || cleanText(jo.status) || JOB_ORDER_STATUS.DRAFT;
    const nowUtc = nowUtcSql();
    if (!nowUtc) throw new TerminalApiError(500, "Unable to generate a valid UTC timestamp.");

    let nextStatus: string = currentStatus;
    const joPatch: Record<string, unknown> = { modified_by: actorUserId, modified_at: nowUtc };

    if (action === "start-production") {
        if (!isJobOrderStatus(currentStatus, JOB_ORDER_STATUS.PICKED)) {
            throw new TerminalApiError(409, "Production can only be started once materials are Picked.");
        }
        const crewError = await checkCrewBeforeStart(jobOrderId);
        if (crewError) {
            throw new TerminalApiError(409, crewError, "CREW_ASSIGNMENT_REQUIRED");
        }
        nextStatus = JOB_ORDER_STATUS.IN_PRODUCTION;
        joPatch.status = nextStatus;
        joPatch.production_started_at = nowUtc;
        joPatch.production_started_by = actorUserId;
    } else if (action === "place-on-hold") {
        if (!isJobOrderStatus(currentStatus, JOB_ORDER_STATUS.IN_PRODUCTION)) {
            throw new TerminalApiError(409, "Only an In Production Job Order can be placed On Hold.");
        }
        if (!remarks) throw new TerminalApiError(400, "Provide a reason for placing this order on hold.");
        if (!evidenceFile) throw new TerminalApiError(422, "Attach photo or video evidence to place this order on hold.");
        nextStatus = JOB_ORDER_STATUS.ON_HOLD;
        joPatch.status = nextStatus;
    } else if (action === "resume-production") {
        if (!isJobOrderStatus(currentStatus, JOB_ORDER_STATUS.ON_HOLD, JOB_ORDER_STATUS.QA_HOLD)) {
            throw new TerminalApiError(409, "Only an On Hold or QA Hold order can be resumed.");
        }
        nextStatus = JOB_ORDER_STATUS.IN_PRODUCTION;
        joPatch.status = nextStatus;
    } else if (action === "complete-production") {
        if (!isJobOrderStatus(currentStatus, JOB_ORDER_STATUS.IN_PRODUCTION)) {
            throw new TerminalApiError(409, "Only an In Production order can be marked complete.");
        }
        const routes = await directusOptionalRows(
            "manufacturing_job_order_routes",
            { "filter[job_order_id][_eq]": String(jobOrderId), fields: "jo_route_id,status" },
            "Check steps before completing production"
        );
        const routeIds = routes.map((r) => positiveInt(r.jo_route_id)).filter((id): id is number => id !== null);
        if (routeIds.length > 0) {
            const timers = await directusOptionalRows(
                "manufacturing_job_order_route_operators",
                {
                    "filter[jo_route_id][_in]": routeIds.join(","),
                    "filter[started_at][_nnull]": "true",
                    "filter[stopped_at][_null]": "true",
                    fields: "jo_route_operator_id,is_active",
                },
                "Check running timers before completing production"
            );
            const activeTimers = timers.filter((t) => isActiveFlag(t.is_active));
            if (activeTimers.length > 0) {
                throw new TerminalApiError(409, `Stop all running operator timers (${activeTimers.length} active) before completing production.`);
            }
        }
        nextStatus = JOB_ORDER_STATUS.FOR_QA_RECONCILIATION;
        joPatch.status = nextStatus;
        joPatch.production_completed_at = nowUtc;
        joPatch.production_completed_by = actorUserId;
        joPatch.qa_started_at = nowUtc;
        joPatch.qa_started_by = actorUserId;
    } else if (action === "terminate-production") {
        if (!isJobOrderStatus(currentStatus, JOB_ORDER_STATUS.IN_PRODUCTION, JOB_ORDER_STATUS.ON_HOLD)) {
            throw new TerminalApiError(409, "Only an In Production or On Hold order can be terminated.");
        }
        if (!remarks) throw new TerminalApiError(400, "Provide a reason for terminating production.");
        if (!evidenceFile) throw new TerminalApiError(422, "Attach photo or video evidence to terminate production.");
        nextStatus = JOB_ORDER_STATUS.CANCELLED;
        joPatch.status = nextStatus;
        joPatch.cancelled_at = nowUtc;
        joPatch.cancelled_by = actorUserId;
        joPatch.cancellation_reason = remarks;
    } else if (action === "initialize") {
        if (!isJobOrderStatus(currentStatus, JOB_ORDER_STATUS.DRAFT)) {
            throw new TerminalApiError(409, "Only a Draft order can be initialized.");
        }
        nextStatus = JOB_ORDER_STATUS.FOR_PICKING;
        joPatch.status = nextStatus;
        joPatch.initialized_at = nowUtc;
        joPatch.initialized_by = actorUserId;
    } else {
        throw new TerminalApiError(400, `Unsupported workflow action: ${action}`);
    }

    let uploadedFileId: string | null = null;
    try {
        if (evidenceFile) {
            uploadedFileId = await directusUploadFile(evidenceFile, `JO-${jobOrderId}-${action}`);
            if (action === "terminate-production") {
                joPatch.termination_image_id = uploadedFileId;
            }
        }

        await directusPatch("manufacturing_job_orders", jobOrderId, joPatch, `Execute ${action}`);

        if (action === "start-production") {
            await markReservationsWip(jobOrderId, actorUserId, nowUtc);
        }

        const historyRow = await directusPost(
            "manufacturing_job_order_status_history",
            {
                job_order_id: jobOrderId,
                old_status: currentStatus,
                new_status: nextStatus,
                changed_by: actorUserId,
                changed_at: nowUtc,
                workflow_action: action,
                jo_route_id: joRouteId,
                work_center_id: workCenterId,
                remarks: remarks || null,
                evidence_image_id: uploadedFileId,
            },
            "Record workflow status history"
        );
        const historyId = positiveInt(historyRow.history_id ?? historyRow.id);
        if (historyId && uploadedFileId) {
            await directusPost(
                "manufacturing_job_order_status_history_evidence",
                { status_history_id: historyId, directus_file_id: uploadedFileId, sort_order: 1 },
                "Attach workflow evidence"
            ).catch(() => {});
        }

        return {
            success: true,
            jobOrderId,
            previousStatus: currentStatus,
            status: nextStatus,
            action,
            changedAt: nowUtc,
        };
    } catch (error) {
        if (uploadedFileId) await directusDeleteFile(uploadedFileId);
        throw error;
    }
}
