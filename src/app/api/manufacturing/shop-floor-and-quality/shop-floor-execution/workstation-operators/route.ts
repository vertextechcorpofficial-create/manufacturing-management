import { NextResponse } from "next/server";
import { GET as legacyWorkCentersGet } from "@/app/api/manufacturing/production/work-centers/route";
import { GET as legacyWorkCenterAvailabilityGet } from "@/app/api/manufacturing/production/work-center-availability/route";
import { GET as legacyBreakdownEligibilityGet } from "@/app/api/manufacturing/production/breakdown-eligibility/route";
import { POST as legacyRouteOperatorsPost } from "@/app/api/manufacturing/production/route-operators/route";
import { handlePATCH as legacyPlanningPatch } from "@/app/api/manufacturing/planning-engineering/handlers/patch";
import { nowUtcSql } from "@/lib/datetime";
import {
    buildInternalRequest,
    cleanText,
    directusOptionalRows,
    directusRows,
    fetchActiveRunningOperators,
    fetchBreakdownTickets,
    fetchProductsDescriptionMap,
    getDirectusBaseUrl,
    getDirectusHeaders,
    positiveInt,
    requireAuthenticatedUser,
    utcInputToLegacyPhtSql,
} from "../_shared/server-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const { searchParams } = new URL(request.url);
        const mode = searchParams.get("mode") || "workstations";

        if (mode === "breakdown-eligibility") {
            const jobOrderId = searchParams.get("jobOrderId") || "";
            const routeId = searchParams.get("routeId") || "";
            return await legacyBreakdownEligibilityGet(
                buildInternalRequest(
                    request,
                    `/api/manufacturing/production/breakdown-eligibility?jobOrderId=${encodeURIComponent(jobOrderId)}&routeId=${encodeURIComponent(routeId)}`,
                    { method: "GET" }
                )
            );
        }

        if (mode === "availability") {
            const params = new URLSearchParams({ action: "work-center-availability" });
            const wcId = searchParams.get("workCenterId");
            const branchId = searchParams.get("branchId");
            if (wcId) params.set("workCenterId", wcId);
            if (branchId) params.set("branchId", branchId);

            const res = await legacyWorkCenterAvailabilityGet(
                buildInternalRequest(
                    request,
                    `/api/manufacturing/production/work-center-availability?${params.toString()}`,
                    { method: "GET" }
                )
            );
            const payload = (await res.json().catch(() => null)) as { success?: boolean; data?: Array<Record<string, unknown>>; error?: string } | null;
            if (!res.ok || !payload) {
                return NextResponse.json(
                    { error: payload?.error || "Failed to load workstation availability." },
                    { status: res.ok ? 502 : res.status }
                );
            }

            const items = Array.isArray(payload.data) ? payload.data : [];
            const productIds = new Set<number>();
            for (const wc of items) {
                for (const key of ["availableJobOrders", "inProgressJobOrders"] as const) {
                    const list = Array.isArray(wc[key]) ? (wc[key] as Array<Record<string, unknown>>) : [];
                    for (const jo of list) {
                        const pid = positiveInt(jo.productId);
                        if (pid) productIds.add(pid);
                    }
                }
            }
            const descMap = await fetchProductsDescriptionMap([...productIds]);
            const enriched = items.map((wc) => {
                const mapList = (list: unknown) =>
                    Array.isArray(list)
                        ? (list as Array<Record<string, unknown>>).map((jo) => {
                            const pid = positiveInt(jo.productId);
                            return {
                                ...jo,
                                productDescription: pid ? (descMap.get(pid)?.description ?? null) : null,
                            };
                        })
                        : [];
                return {
                    ...wc,
                    availableJobOrders: mapList(wc.availableJobOrders),
                    inProgressJobOrders: mapList(wc.inProgressJobOrders),
                };
            });

            return NextResponse.json({ success: true, data: enriched });
        }

        // Default mode: assignable workstations for a Job Order or all workstations
        const joId = searchParams.get("joId");
        const query = joId ? `?joId=${encodeURIComponent(joId)}` : "";
        return await legacyWorkCentersGet(
            buildInternalRequest(request, `/api/manufacturing/production/work-centers${query}`, { method: "GET" })
        );
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load workstation data." },
            { status: 500 }
        );
    }
}

export async function POST(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const contentType = request.headers.get("content-type")?.toLowerCase() || "";

        // Report workstation breakdown (multipart FormData) -> delegate to planning PATCH handler
        // Strip incoming Content-Type/Content-Length via buildInternalRequest so FormData boundary stays valid.
        if (contentType.includes("multipart/form-data")) {
            const formData = await request.formData();
            return await legacyPlanningPatch(
                buildInternalRequest(request, "/api/manufacturing/planning-engineering", {
                    method: "PATCH",
                    body: formData,
                })
            );
        }

        const cloned = request.clone();
        const body = (await cloned.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object") {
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

        // Block starting a timer if the step's workstation currently has an open breakdown or is not in Good condition.
        if (action === "start-timer" && taskId) {
            const routeRows = await directusOptionalRows(
                "manufacturing_job_order_routes",
                {
                    "filter[jo_route_id][_eq]": String(taskId),
                    fields: "jo_route_id,work_center_id",
                    limit: "1",
                },
                "Check step workstation before starting timer"
            );
            const wcId = positiveInt(routeRows[0]?.work_center_id);
            if (wcId) {
                const [openTickets, wcRows] = await Promise.all([
                    fetchBreakdownTickets({ workCenterIds: [wcId], openOnly: true }),
                    directusOptionalRows(
                        "manufacturing_work_centers",
                        {
                            "filter[work_center_id][_eq]": String(wcId),
                            fields: "work_center_id,work_center_name,asset_id.id,asset_id.condition",
                            limit: "1",
                        },
                        "Check workstation condition before starting timer"
                    ),
                ]);
                const wc = wcRows[0];
                const asset = wc?.asset_id as Record<string, unknown> | null | undefined;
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

        if (action === "edit-times") {
            const phtStart = utcInputToLegacyPhtSql(body.startedAt);
            const hasStop = body.stoppedAt !== undefined && body.stoppedAt !== null && String(body.stoppedAt).trim() !== "";
            const phtStop = hasStop ? utcInputToLegacyPhtSql(body.stoppedAt) : null;
            if (!phtStart) {
                return NextResponse.json(
                    { error: "Time In must be a valid timestamp." },
                    { status: 400 }
                );
            }
            if (hasStop && !phtStop) {
                return NextResponse.json(
                    { error: "Time Out must be a valid timestamp." },
                    { status: 400 }
                );
            }
            return await legacyRouteOperatorsPost(
                buildInternalRequest(request, "/api/manufacturing/production/route-operators", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        ...body,
                        startedAt: phtStart,
                        ...(hasStop ? { stoppedAt: phtStop } : {}),
                    }),
                })
            );
        }

        return await legacyRouteOperatorsPost(request);
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to update operator or workstation action." },
            { status: 500 }
        );
    }
}

export async function PATCH(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object") {
            return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
        }

        const action = cleanText(body.action);

        if (action === "assign-route-workstations" || action === "assign-route-workcenters") {
            return await legacyPlanningPatch(
                buildInternalRequest(request, "/api/manufacturing/planning-engineering", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        action: "assign-route-workcenters",
                        jobOrderId: body.jobOrderId,
                        assignments: body.assignments,
                    }),
                })
            );
        }

        if (action === "complete-step") {
            const taskId = positiveInt(body.taskId);
            if (!taskId) {
                return NextResponse.json({ error: "A valid production step ID is required." }, { status: 400 });
            }

            // 1. Load step, running timers on this step, and workstation asset info in parallel.
            const [routeRows, stepTimers] = await Promise.all([
                directusRows(
                    "manufacturing_job_order_routes",
                    {
                        "filter[jo_route_id][_eq]": String(taskId),
                        fields: "jo_route_id,job_order_id,work_center_id,status",
                        limit: "1",
                    },
                    "Load production step for completion check"
                ),
                directusRows(
                    "manufacturing_job_order_route_operators",
                    {
                        "filter[jo_route_id][_eq]": String(taskId),
                        fields: "jo_route_operator_id,operator_id,started_at,stopped_at,logged_hours,is_active",
                    },
                    "Check active timers on step before completion"
                ),
            ]);

            const step = routeRows[0];
            if (!step) {
                return NextResponse.json({ error: "Production step was not found." }, { status: 404 });
            }

            const currentStatus = String(step.status || "").trim().toLowerCase();
            if (["completed", "done", "closed"].includes(currentStatus)) {
                return NextResponse.json({ success: true, alreadyCompleted: true });
            }

            // Confirmed business rule #1: Require all operator timers on this step to be stopped first!
            const runningTimers = stepTimers.filter((t) => {
                const isActive = !["0", "false", "no", "inactive"].includes(String(t.is_active ?? "1").trim().toLowerCase());
                return isActive && Boolean(cleanText(t.started_at)) && !cleanText(t.stopped_at);
            });
            if (runningTimers.length > 0) {
                return NextResponse.json(
                    {
                        error: `Stop all running operator timers on this step (${runningTimers.length} active) before marking it complete.`,
                        code: "ACTIVE_TIMERS_RUNNING",
                    },
                    { status: 409 }
                );
            }

            // Confirmed business rule #2: Block completing a step while an open breakdown exists on its workstation.
            const wcId = positiveInt(step.work_center_id);
            if (wcId) {
                const [openTickets, wcRows] = await Promise.all([
                    fetchBreakdownTickets({ workCenterIds: [wcId], openOnly: true }),
                    directusOptionalRows(
                        "manufacturing_work_centers",
                        {
                            "filter[work_center_id][_eq]": String(wcId),
                            fields: "work_center_id,work_center_name,asset_id.id,asset_id.condition",
                            limit: "1",
                        },
                        "Check workstation condition before completing step"
                    ),
                ]);
                const asset = wcRows[0]?.asset_id as Record<string, unknown> | null | undefined;
                const assetId = positiveInt(asset?.id);
                const assetTickets = assetId
                    ? await fetchBreakdownTickets({ assetIds: [assetId], openOnly: true })
                    : [];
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

            // Check parent Job Order is in an editable production state.
            const joId = positiveInt(step.job_order_id);
            if (joId) {
                const joRows = await directusRows(
                    "manufacturing_job_orders",
                    {
                        "filter[job_order_id][_eq]": String(joId),
                        fields: "job_order_id,status",
                        limit: "1",
                    },
                    "Check Job Order status before completing step"
                );
                const joStatus = String(joRows[0]?.status || "").trim().toLowerCase();
                if (joStatus !== "in production") {
                    return NextResponse.json(
                        {
                            error: "Production steps can only be completed while the Job Order is In Production.",
                            code: "JOB_ORDER_NOT_IN_PRODUCTION",
                        },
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

            const directusBase = getDirectusBaseUrl();
            const patchRes = await fetch(
                `${directusBase}/items/manufacturing_job_order_routes/${encodeURIComponent(String(taskId))}`,
                {
                    method: "PATCH",
                    headers: getDirectusHeaders(),
                    cache: "no-store",
                    body: JSON.stringify({
                        status: "Completed",
                        completed_at: completedAtUtc,
                        actual_run_hours: Math.round(totalLoggedHours * 10000) / 10000,
                    }),
                }
            );
            if (!patchRes.ok) {
                const errText = await patchRes.text().catch(() => "");
                return NextResponse.json(
                    { error: `Failed to complete production step (${patchRes.status})${errText ? `: ${errText}` : ""}` },
                    { status: 502 }
                );
            }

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
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to update production step." },
            { status: 500 }
        );
    }
}
