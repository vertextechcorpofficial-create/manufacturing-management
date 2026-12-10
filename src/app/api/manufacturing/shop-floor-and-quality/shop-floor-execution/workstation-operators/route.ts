import { NextResponse } from "next/server";
import { nowUtcSql } from "@/lib/datetime";
import {
    cleanText,
    directusOptionalRows,
    directusPatch,
    directusRows,
    errorToNextResponse,
    fetchActiveRunningOperators,
    fetchBreakdownTickets,
    isActiveFlag,
    isRecord,
    positiveInt,
    requireAuthenticatedUser,
} from "../_shared/server-helpers";
import {
    assignRouteWorkstations,
    checkBreakdownEligibility,
    loadAssignableWorkstations,
    loadWorkCenterAvailability,
    reportWorkstationBreakdown,
} from "../_shared/workstation-service";
import { mutateStepOperator } from "../_shared/operator-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const { searchParams } = new URL(request.url);
        const mode = searchParams.get("mode") || "workstations";

        if (mode === "breakdown-eligibility") {
            const jobOrderId = positiveInt(searchParams.get("jobOrderId"));
            const routeId = positiveInt(searchParams.get("routeId"));
            if (!jobOrderId || !routeId) {
                return NextResponse.json({ error: "A valid Job Order and production step are required." }, { status: 400 });
            }
            return NextResponse.json(await checkBreakdownEligibility(jobOrderId, routeId));
        }

        if (mode === "availability") {
            const wcId = positiveInt(searchParams.get("workCenterId"));
            const branchId = positiveInt(searchParams.get("branchId"));
            return NextResponse.json(await loadWorkCenterAvailability(wcId, branchId));
        }

        const joId = positiveInt(searchParams.get("joId"));
        return NextResponse.json(await loadAssignableWorkstations(joId));
    } catch (error) {
        return errorToNextResponse(error, "Failed to load workstation data.");
    }
}

export async function POST(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const contentType = request.headers.get("content-type")?.toLowerCase() || "";
        if (contentType.includes("multipart/form-data")) {
            const formData = await request.formData();
            return NextResponse.json(await reportWorkstationBreakdown(formData, auth.user.userId));
        }

        const body = await request.json().catch(() => null);
        if (!isRecord(body)) {
            return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
        }

        const action = cleanText(body.action);
        const taskId = positiveInt(body.taskId);
        const targetOperatorId =
            action === "swap-operator" ? positiveInt(body.replacementUserId) : positiveInt(body.userId);

        // Enforce busy-operator guard on assign-operator, swap-operator, and start-timer
        if (action && ["assign-operator", "swap-operator", "start-timer"].includes(action) && targetOperatorId && taskId) {
            const activeOperators = await fetchActiveRunningOperators();
            const runningElsewhere = activeOperators.find(
                (entry) => entry.operatorId === targetOperatorId && entry.taskId !== taskId
            );
            if (runningElsewhere) {
                const where = [runningElsewhere.jobOrderNo, runningElsewhere.stepName].filter(Boolean).join(" - ");
                return NextResponse.json(
                    {
                        error: `This operator currently has a running timer on another production step${where ? ` (${where})` : ""}. Stop that timer first before assigning or clocking them in here.`,
                        code: "OPERATOR_BUSY_ON_ANOTHER_STEP",
                    },
                    { status: 409 }
                );
            }
        }

        // Block starting a timer if the step's workstation has an open breakdown or is not in Good condition
        if (action === "start-timer" && taskId) {
            const routeRows = await directusOptionalRows(
                "manufacturing_job_order_routes",
                { "filter[jo_route_id][_eq]": String(taskId), fields: "jo_route_id,work_center_id", limit: "1" },
                "Check step workstation before starting timer"
            );
            const wcId = positiveInt(routeRows[0]?.work_center_id);
            if (wcId) {
                const [openTickets, wcRows] = await Promise.all([
                    fetchBreakdownTickets({ workCenterIds: [wcId], openOnly: true }),
                    directusOptionalRows(
                        "manufacturing_work_centers",
                        { "filter[work_center_id][_eq]": String(wcId), fields: "work_center_id,work_center_name,asset_id.id,asset_id.condition", limit: "1" },
                        "Check workstation condition before starting timer"
                    ),
                ]);
                const asset = isRecord(wcRows[0]?.asset_id) ? wcRows[0].asset_id : null;
                const condition = String(asset?.condition || "").trim().toLowerCase();
                if (openTickets.length > 0 || ["under maintenance", "bad", "discontinued"].includes(condition)) {
                    const ticketLabel = openTickets[0]?.ticketNo ? ` (${openTickets[0].ticketNo})` : "";
                    return NextResponse.json(
                        {
                            error: `Cannot start an operator timer while this workstation has an open breakdown${ticketLabel}. Restore the machine in Machine Breakdown Tracker first.`,
                            code: "OPEN_BREAKDOWN_EXISTS",
                        },
                        { status: 409 }
                    );
                }
            }
        }

        const result = await mutateStepOperator(body, auth.user.userId);
        return NextResponse.json(result);
    } catch (error) {
        return errorToNextResponse(error, "Failed to update operator or workstation action.");
    }
}

export async function PATCH(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const body = await request.json().catch(() => null);
        if (!isRecord(body)) {
            return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
        }

        const action = cleanText(body.action);

        if (action === "assign-route-workstations" || action === "assign-route-workcenters") {
            const jobOrderId = positiveInt(body.jobOrderId);
            const rawAssignments = Array.isArray(body.assignments) ? body.assignments : [];
            const assignments = rawAssignments
                .filter(isRecord)
                .map((a) => ({
                    joRouteId: positiveInt(a.joRouteId) || 0,
                    workCenterId: positiveInt(a.workCenterId) || 0,
                }));
            return NextResponse.json(await assignRouteWorkstations(jobOrderId || 0, assignments));
        }

        if (action === "complete-step") {
            const taskId = positiveInt(body.taskId);
            if (!taskId) {
                return NextResponse.json({ error: "A valid production step ID is required." }, { status: 400 });
            }

            const [routeRows, stepTimers] = await Promise.all([
                directusRows(
                    "manufacturing_job_order_routes",
                    { "filter[jo_route_id][_eq]": String(taskId), fields: "jo_route_id,job_order_id,work_center_id,status", limit: "1" },
                    "Load production step for completion check"
                ),
                directusRows(
                    "manufacturing_job_order_route_operators",
                    { "filter[jo_route_id][_eq]": String(taskId), fields: "jo_route_operator_id,operator_id,started_at,stopped_at,logged_hours,is_active" },
                    "Check active timers on step before completion"
                ),
            ]);

            const step = routeRows[0];
            if (!step) return NextResponse.json({ error: "Production step was not found." }, { status: 404 });

            const currentStatus = String(step.status || "").trim().toLowerCase();
            if (["completed", "done", "closed"].includes(currentStatus)) {
                return NextResponse.json({ success: true, alreadyCompleted: true });
            }

            const runningTimers = stepTimers.filter((t) => isActiveFlag(t.is_active) && Boolean(cleanText(t.started_at)) && !cleanText(t.stopped_at));
            if (runningTimers.length > 0) {
                return NextResponse.json(
                    {
                        error: `Stop all running operator timers on this step (${runningTimers.length} active) before marking it complete.`,
                        code: "ACTIVE_TIMERS_RUNNING",
                    },
                    { status: 409 }
                );
            }

            const wcId = positiveInt(step.work_center_id);
            if (wcId) {
                const [openTickets, wcRows] = await Promise.all([
                    fetchBreakdownTickets({ workCenterIds: [wcId], openOnly: true }),
                    directusOptionalRows(
                        "manufacturing_work_centers",
                        { "filter[work_center_id][_eq]": String(wcId), fields: "work_center_id,work_center_name,asset_id.id,asset_id.condition", limit: "1" },
                        "Check workstation condition before completing step"
                    ),
                ]);
                const asset = isRecord(wcRows[0]?.asset_id) ? wcRows[0].asset_id : null;
                const assetId = positiveInt(asset?.id);
                const assetTickets = assetId ? await fetchBreakdownTickets({ assetIds: [assetId], openOnly: true }) : [];
                const allOpen = [...openTickets, ...assetTickets];
                const condition = String(asset?.condition || "").trim().toLowerCase();

                if (allOpen.length > 0 || ["under maintenance", "bad", "discontinued"].includes(condition)) {
                    const ticketCode = allOpen[0]?.ticketNo ? ` (${allOpen[0].ticketNo})` : "";
                    return NextResponse.json(
                        {
                            error: `This step cannot be completed while an open machine breakdown${ticketCode} is active. Resolve and restore the machine in Machine Breakdown Tracker first.`,
                            code: "OPEN_BREAKDOWN_EXISTS",
                        },
                        { status: 409 }
                    );
                }
            }

            const joId = positiveInt(step.job_order_id);
            if (joId) {
                const joRows = await directusRows(
                    "manufacturing_job_orders",
                    { "filter[job_order_id][_eq]": String(joId), fields: "job_order_id,status", limit: "1" },
                    "Check Job Order status before completing step"
                );
                const joStatus = String(joRows[0]?.status || "").trim().toLowerCase();
                if (joStatus !== "in production") {
                    return NextResponse.json(
                        { error: "Production steps can only be completed while the Job Order is In Production.", code: "JOB_ORDER_NOT_IN_PRODUCTION" },
                        { status: 409 }
                    );
                }
            }

            const completedAtUtc = nowUtcSql();
            if (!completedAtUtc) {
                return NextResponse.json({ error: "Unable to generate a valid UTC completion timestamp." }, { status: 500 });
            }

            const totalLoggedHours = stepTimers.reduce((sum, row) => {
                const h = Number(row.logged_hours || 0);
                return sum + (Number.isFinite(h) && h > 0 ? h : 0);
            }, 0);

            await directusPatch(
                "manufacturing_job_order_routes",
                taskId,
                {
                    status: "Completed",
                    completed_at: completedAtUtc,
                    actual_run_hours: Math.round(totalLoggedHours * 10000) / 10000,
                },
                "Complete production step"
            );

            return NextResponse.json({
                success: true,
                taskId,
                status: "Completed",
                completedAt: completedAtUtc,
                actualRunHours: Math.round(totalLoggedHours * 10000) / 10000,
            });
        }

        return NextResponse.json({ error: "Unsupported patch action." }, { status: 400 });
    } catch (error) {
        return errorToNextResponse(error, "Failed to update production step.");
    }
}
