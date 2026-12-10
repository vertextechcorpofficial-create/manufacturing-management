import { nowUtcSql, parseUtc } from "@/lib/datetime";
import {
    canChangeJobOrderOperatorRoster,
    isCancelledJobOrderStatus,
    isJobOrderStatus,
    JOB_ORDER_STATUS,
} from "@/modules/manufacturing-management/shop-floor-and-quality/shop-floor-execution/shared/job-order-status";
import {
    cleanText,
    directusGetOne,
    directusOptionalRows,
    directusPatch,
    directusPost,
    directusRows,
    isActiveFlag,
    positiveInt,
    round6,
    TerminalApiError,
} from "./server-helpers";
import { parseAssignedPersonnel } from "./job-order-queries";

function elapsedHoursBetween(startedAt: unknown, stoppedAt: unknown): number {
    const startDate = parseUtc(startedAt);
    const stopDate = parseUtc(stoppedAt);
    if (!startDate || !stopDate) {
        throw new TerminalApiError(400, "Invalid operator timer timestamps.");
    }
    const diffMs = stopDate.getTime() - startDate.getTime();
    if (diffMs < 0) {
        throw new TerminalApiError(400, "Time Out must be after Time In.");
    }
    return round6(diffMs / 3_600_000);
}

async function resolveHourlyRate(userId: number): Promise<number> {
    const user = await directusGetOne("user", userId, "user_id,hourly_rate,daily_rate", "Load operator hourly rate").catch(() => null);
    const hourly = Number(user?.hourly_rate || 0);
    if (Number.isFinite(hourly) && hourly > 0) return hourly;
    const daily = Number(user?.daily_rate || 0);
    if (Number.isFinite(daily) && daily > 0) return Math.round((daily / 8) * 100) / 100;
    return 0;
}

async function recordRosterAudit(args: {
    jobOrderId: number;
    taskId: number;
    status: string;
    actorUserId: number;
    action: string;
    remarks: string;
    nowUtc: string;
}) {
    await directusPost(
        "manufacturing_job_order_status_history",
        {
            job_order_id: args.jobOrderId,
            old_status: args.status,
            new_status: args.status,
            changed_by: args.actorUserId,
            changed_at: args.nowUtc,
            workflow_action: args.action,
            jo_route_id: args.taskId,
            remarks: args.remarks,
        },
        "Record operator roster audit"
    ).catch(() => {});
}

export async function mutateStepOperator(body: Record<string, unknown>, actorUserId: number) {
    const action = cleanText(body.action);
    const taskId = positiveInt(body.taskId);
    const userId = positiveInt(body.userId);
    const replacementUserId = positiveInt(body.replacementUserId);
    const routeOperatorId = positiveInt(body.routeOperatorId);
    const changeReason = cleanText(body.changeReason) || "";

    if (!action || !taskId) {
        throw new TerminalApiError(400, "A valid operator action and production step ID are required.");
    }

    const route = await directusGetOne(
        "manufacturing_job_order_routes",
        taskId,
        "jo_route_id,job_order_id,routing_id,status,work_center_id",
        "Load production step"
    );
    if (!route) throw new TerminalApiError(404, "Production step was not found.");

    const jobOrderId = positiveInt(route.job_order_id);
    if (!jobOrderId) throw new TerminalApiError(404, "Parent Job Order was not found.");

    const jo = await directusGetOne(
        "manufacturing_job_orders",
        jobOrderId,
        "job_order_id,job_order_no,status,assigned_personnel",
        "Load Job Order"
    );
    if (!jo) throw new TerminalApiError(404, "Parent Job Order was not found.");

    if (isCancelledJobOrderStatus(jo.status)) {
        throw new TerminalApiError(409, "Cancelled Job Orders cannot be modified.");
    }

    const routeStatus = String(route.status || "Pending").trim().toLowerCase();
    if (["completed", "done", "closed"].includes(routeStatus) && action !== "edit-times") {
        throw new TerminalApiError(409, "This production step is already completed.");
    }

    const nowUtc = nowUtcSql();
    if (!nowUtc) throw new TerminalApiError(500, "Unable to generate a valid UTC timestamp.");

    const assigned = parseAssignedPersonnel(jo.assigned_personnel);
    const stepKey = String(taskId);
    const currentRoster = [...(assigned[stepKey] || [])];

    if (action === "assign-operator") {
        if (!userId) throw new TerminalApiError(400, "Select an operator to assign.");
        if (!canChangeJobOrderOperatorRoster(jo.status)) {
            throw new TerminalApiError(409, "Operators can only be assigned while the order is For Picking, Picked, or In Production.");
        }
        if (!currentRoster.includes(userId)) {
            assigned[stepKey] = [...currentRoster, userId];
            await directusPatch(
                "manufacturing_job_orders",
                jobOrderId,
                { assigned_personnel: assigned, modified_by: actorUserId, modified_at: nowUtc },
                "Assign operator to step"
            );
        }
        return { success: true, assignedPersonnel: assigned };
    }

    if (action === "remove-operator") {
        if (!userId) throw new TerminalApiError(400, "Select an operator to remove.");
        if (!changeReason) throw new TerminalApiError(400, "Provide a reason for removing this operator.");

        const stepOps = await directusOptionalRows(
            "manufacturing_job_order_route_operators",
            {
                "filter[jo_route_id][_eq]": String(taskId),
                "filter[operator_id][_eq]": String(userId),
                fields: "jo_route_operator_id,started_at,stopped_at,is_active",
            },
            "Check operator active timers before removal"
        );
        const running = stepOps.find((r) => isActiveFlag(r.is_active) && cleanText(r.started_at) && !cleanText(r.stopped_at));
        if (running) {
            throw new TerminalApiError(409, "Stop this operator's running timer before removing them from the step.");
        }

        assigned[stepKey] = currentRoster.filter((id) => id !== userId);
        await directusPatch(
            "manufacturing_job_orders",
            jobOrderId,
            { assigned_personnel: assigned, modified_by: actorUserId, modified_at: nowUtc },
            "Remove operator from step"
        );

        await recordRosterAudit({
            jobOrderId,
            taskId,
            status: cleanText(jo.status) || JOB_ORDER_STATUS.IN_PRODUCTION,
            actorUserId,
            action: "operator-remove",
            remarks: `Removed operator #${userId} from step #${taskId}: ${changeReason}`,
            nowUtc,
        });
        return { success: true, assignedPersonnel: assigned };
    }

    if (action === "swap-operator") {
        if (!userId || !replacementUserId) {
            throw new TerminalApiError(400, "Select both the current operator and replacement operator.");
        }
        if (userId === replacementUserId) {
            throw new TerminalApiError(400, "Replacement operator must be different from the current operator.");
        }
        if (!changeReason) throw new TerminalApiError(400, "Provide a reason for swapping operators.");

        const stepOps = await directusOptionalRows(
            "manufacturing_job_order_route_operators",
            {
                "filter[jo_route_id][_eq]": String(taskId),
                "filter[operator_id][_eq]": String(userId),
                fields: "jo_route_operator_id,started_at,stopped_at,is_active",
            },
            "Check operator active timers before swap"
        );
        const running = stepOps.find((r) => isActiveFlag(r.is_active) && cleanText(r.started_at) && !cleanText(r.stopped_at));
        if (running) {
            throw new TerminalApiError(409, "Stop the current operator's running timer before swapping.");
        }

        const nextRoster = currentRoster.filter((id) => id !== userId);
        if (!nextRoster.includes(replacementUserId)) nextRoster.push(replacementUserId);
        assigned[stepKey] = nextRoster;

        await directusPatch(
            "manufacturing_job_orders",
            jobOrderId,
            { assigned_personnel: assigned, modified_by: actorUserId, modified_at: nowUtc },
            "Swap operator on step"
        );

        await recordRosterAudit({
            jobOrderId,
            taskId,
            status: cleanText(jo.status) || JOB_ORDER_STATUS.IN_PRODUCTION,
            actorUserId,
            action: "operator-swap",
            remarks: `Swapped operator #${userId} with #${replacementUserId} on step #${taskId}: ${changeReason}`,
            nowUtc,
        });
        return { success: true, assignedPersonnel: assigned };
    }

    if (action === "start-timer") {
        if (!userId) throw new TerminalApiError(400, "Select an operator to clock in.");
        if (!isJobOrderStatus(jo.status, JOB_ORDER_STATUS.IN_PRODUCTION)) {
            throw new TerminalApiError(409, "Timers can only be started while the Job Order is In Production.");
        }

        const existingOps = await directusOptionalRows(
            "manufacturing_job_order_route_operators",
            {
                "filter[jo_route_id][_eq]": String(taskId),
                "filter[operator_id][_eq]": String(userId),
                fields: "jo_route_operator_id,started_at,stopped_at,is_active",
            },
            "Check existing operator timer"
        );
        const alreadyRunning = existingOps.find((r) => isActiveFlag(r.is_active) && cleanText(r.started_at) && !cleanText(r.stopped_at));
        if (alreadyRunning) {
            return { success: true, alreadyRunning: true, id: positiveInt(alreadyRunning.jo_route_operator_id) };
        }

        const hourlyRate = await resolveHourlyRate(userId);
        const created = await directusPost(
            "manufacturing_job_order_route_operators",
            {
                jo_route_id: taskId,
                operator_id: userId,
                started_at: nowUtc,
                stopped_at: null,
                logged_hours: 0,
                hourly_rate: hourlyRate,
                logged_at: nowUtc,
                is_active: 1,
            },
            "Start operator timer"
        );

        if (routeStatus === "pending") {
            await directusPatch("manufacturing_job_order_routes", taskId, { status: "Ongoing" }, "Mark step Ongoing").catch(() => {});
        }
        if (!currentRoster.includes(userId)) {
            assigned[stepKey] = [...currentRoster, userId];
            await directusPatch("manufacturing_job_orders", jobOrderId, { assigned_personnel: assigned }, "Sync assigned personnel").catch(() => {});
        }

        return { success: true, id: positiveInt(created.jo_route_operator_id ?? created.id), started_at: nowUtc };
    }

    if (action === "stop-timer") {
        if (!userId) throw new TerminalApiError(400, "Select an operator to stop.");

        const existingOps = await directusRows(
            "manufacturing_job_order_route_operators",
            {
                "filter[jo_route_id][_eq]": String(taskId),
                "filter[operator_id][_eq]": String(userId),
                fields: "jo_route_operator_id,started_at,stopped_at,logged_hours,is_active",
                sort: "-jo_route_operator_id",
            },
            "Load running operator timer"
        );
        const activeRow = existingOps.find((r) => isActiveFlag(r.is_active) && cleanText(r.started_at) && !cleanText(r.stopped_at));
        if (!activeRow) {
            throw new TerminalApiError(409, "No running timer was found for this operator on this step.");
        }

        const rowId = positiveInt(activeRow.jo_route_operator_id);
        if (!rowId) throw new TerminalApiError(500, "Invalid operator timer record.");

        const elapsed = elapsedHoursBetween(activeRow.started_at, nowUtc);
        await directusPatch(
            "manufacturing_job_order_route_operators",
            rowId,
            {
                stopped_at: nowUtc,
                logged_hours: elapsed,
                logged_at: nowUtc,
            },
            "Stop operator timer"
        );

        return { success: true, id: rowId, stopped_at: nowUtc, logged_hours: elapsed };
    }

    if (action === "edit-times") {
        if (!routeOperatorId) throw new TerminalApiError(400, "Select a timer log to edit.");
        if (!changeReason) throw new TerminalApiError(400, "Provide a reason for editing operator times.");

        const existing = await directusGetOne(
            "manufacturing_job_order_route_operators",
            routeOperatorId,
            "jo_route_operator_id,jo_route_id,operator_id,started_at,stopped_at",
            "Load operator timer log"
        );
        if (!existing || positiveInt(existing.jo_route_id) !== taskId) {
            throw new TerminalApiError(404, "Operator timer log was not found on this step.");
        }

        const parsedStart = parseUtc(body.startedAt);
        if (!parsedStart) throw new TerminalApiError(400, "Time In must be a valid timestamp.");
        const startSql = nowUtcSql(parsedStart);

        const hasStop = body.stoppedAt !== undefined && body.stoppedAt !== null && String(body.stoppedAt).trim() !== "";
        let stopSql: string | null = null;
        let nextHours = 0;

        if (hasStop) {
            const parsedStop = parseUtc(body.stoppedAt);
            if (!parsedStop) throw new TerminalApiError(400, "Time Out must be a valid timestamp.");
            stopSql = nowUtcSql(parsedStop);
            nextHours = elapsedHoursBetween(startSql, stopSql);
        }

        await directusPatch(
            "manufacturing_job_order_route_operators",
            routeOperatorId,
            {
                started_at: startSql,
                stopped_at: stopSql,
                ...(hasStop ? { logged_hours: nextHours } : {}),
                logged_at: nowUtc,
            },
            "Update operator time log"
        );

        await recordRosterAudit({
            jobOrderId,
            taskId,
            status: cleanText(jo.status) || JOB_ORDER_STATUS.IN_PRODUCTION,
            actorUserId,
            action: "operator-edit",
            remarks: `Edited timer log #${routeOperatorId} on step #${taskId}: ${changeReason}`,
            nowUtc,
        });

        return { success: true, id: routeOperatorId, started_at: startSql, stopped_at: stopSql, logged_hours: nextHours };
    }

    throw new TerminalApiError(400, `Unsupported operator action: ${action}`);
}
