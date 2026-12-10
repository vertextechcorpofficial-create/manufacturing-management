import { NextResponse } from "next/server";
import { POST as legacyWorkflowPost } from "@/app/api/manufacturing/job-orders/[id]/workflow/route";
import {
    cleanText,
    directusOptionalRows,
    fetchRouteManpowerMap,
    positiveInt,
    requireAuthenticatedUser,
} from "../../../_shared/server-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function checkCrewBeforeStart(jobOrderId: number): Promise<string | null> {
    const [joRows, routeRows, opRows] = await Promise.all([
        directusOptionalRows(
            "manufacturing_job_orders",
            {
                "filter[job_order_id][_eq]": String(jobOrderId),
                fields: "job_order_id,version_id,assigned_personnel",
                limit: "1",
            },
            "Load job order for crew check"
        ),
        directusOptionalRows(
            "manufacturing_job_order_routes",
            {
                "filter[job_order_id][_eq]": String(jobOrderId),
                fields: "jo_route_id,routing_id,sequence_order,operation_id,status",
            },
            "Load job order steps for crew check"
        ),
        directusOptionalRows(
            "manufacturing_job_order_route_operators",
            {
                fields: "jo_route_operator_id,jo_route_id,operator_id,is_active",
            },
            "Load step operators for crew check"
        ),
    ]);

    const jo = joRows[0];
    if (!jo || routeRows.length === 0) return null;

    const versionId = positiveInt(jo.version_id);
    const opIds = routeRows.map((r) => positiveInt(r.operation_id)).filter((id): id is number => id !== null);
    const [manpowerMaps, operationRows] = await Promise.all([
        versionId ? fetchRouteManpowerMap([versionId]) : Promise.resolve({ byRoutingId: new Map(), byVersionSequence: new Map() }),
        opIds.length > 0
            ? directusOptionalRows(
                "manufacturing_operations",
                { "filter[id][_in]": [...new Set(opIds)].join(","), fields: "id,operation_name" },
                "Load operation names for crew check"
            )
            : Promise.resolve([]),
    ]);

    const opNameMap = new Map<number, string>();
    for (const op of operationRows) {
        const id = positiveInt(op.id);
        const name = cleanText(op.operation_name);
        if (id && name) opNameMap.set(id, name);
    }

    let assignedMap: Record<string, number[]> = {};
    if (jo.assigned_personnel && typeof jo.assigned_personnel === "object" && !Array.isArray(jo.assigned_personnel)) {
        assignedMap = jo.assigned_personnel as Record<string, number[]>;
    } else if (typeof jo.assigned_personnel === "string") {
        try {
            const parsed = JSON.parse(jo.assigned_personnel);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) assignedMap = parsed;
        } catch {
            assignedMap = {};
        }
    }

    const activeOpsByRoute = new Map<number, Set<number>>();
    const joRouteIdSet = new Set(routeRows.map((r) => positiveInt(r.jo_route_id)).filter((id): id is number => id !== null));
    for (const row of opRows) {
        const rtId = positiveInt(row.jo_route_id);
        const opId = positiveInt(row.operator_id);
        const active = !["0", "false", "no", "inactive"].includes(String(row.is_active ?? "1").trim().toLowerCase());
        if (rtId && opId && active && joRouteIdSet.has(rtId)) {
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

        const rosterSet = new Set<number>();
        const fromJson = assignedMap[String(joRouteId)] ?? (routingId ? assignedMap[String(routingId)] : undefined) ?? [];
        if (Array.isArray(fromJson)) {
            fromJson.forEach((uid) => {
                const parsed = positiveInt(uid);
                if (parsed) rosterSet.add(parsed);
            });
        }
        const fromTable = activeOpsByRoute.get(joRouteId);
        if (fromTable) {
            fromTable.forEach((uid) => rosterSet.add(uid));
        }

        if (rosterSet.size < required) {
            const opId = positiveInt(route.operation_id);
            const label = (opId ? opNameMap.get(opId) : null) || `Step ${seq || joRouteId}`;
            understaffed.push(`${label} (${rosterSet.size}/${required} operators)`);
        }
    }

    if (understaffed.length > 0) {
        return `Assign the required crew before starting production. Missing operators on: ${understaffed.join(", ")}.`;
    }
    return null;
}

export async function POST(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const { id } = await context.params;
        const jobOrderId = positiveInt(id);
        if (!jobOrderId) {
            return NextResponse.json({ error: "A valid Job Order ID is required." }, { status: 400 });
        }

        const contentType = request.headers.get("content-type")?.toLowerCase() || "";
        if (!contentType.includes("multipart/form-data")) {
            const cloned = request.clone();
            const body = (await cloned.json().catch(() => null)) as Record<string, unknown> | null;
            if (!body || typeof body !== "object" || !body.action) {
                return NextResponse.json({ error: "A valid workflow action is required." }, { status: 400 });
            }
            if (body.action === "start-production") {
                const crewError = await checkCrewBeforeStart(jobOrderId);
                if (crewError) {
                    return NextResponse.json(
                        { success: false, error: crewError, code: "CREW_REQUIREMENT_UNMET" },
                        { status: 409 }
                    );
                }
            }
        }

        return await legacyWorkflowPost(request, context);
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to run workflow action." },
            { status: 500 }
        );
    }
}
