import { NextResponse } from "next/server";
import { handleGET as legacyPlanningGet } from "@/app/api/manufacturing/planning-engineering/handlers/get";
import {
    buildInternalRequest,
    cleanText,
    directusOptionalRows,
    fetchActiveRunningOperators,
    fetchBreakdownTickets,
    fetchConfiguredTimeZone,
    fetchProductsDescriptionMap,
    fetchRouteManpowerMap,
    positiveInt,
    requireAuthenticatedUser,
} from "../_shared/server-helpers";
import type { TerminalQueueJobOrder } from "@/modules/manufacturing-management/production-workflow/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        // Fetch queue, branches, active running operator timers, open breakdown tickets, and configured timezone in parallel.
        const [queueRes, branchesRows, activeOperators, openBreakdowns, timeZone] = await Promise.all([
            legacyPlanningGet(buildInternalRequest(request, "/api/manufacturing/planning-engineering?action=terminal-queue", { method: "GET" })),
            directusOptionalRows("branches", { fields: "id,branch_name,branch_code" }, "Fetch branches"),
            fetchActiveRunningOperators(),
            fetchBreakdownTickets({ openOnly: true }),
            fetchConfiguredTimeZone(),
        ]);

        const rawQueuePayload = await queueRes.json().catch(() => null);
        if (!queueRes.ok || !Array.isArray(rawQueuePayload)) {
            return NextResponse.json(
                { error: rawQueuePayload?.error || "Failed to load the production queue." },
                { status: queueRes.ok ? 502 : queueRes.status }
            );
        }

        const queue = rawQueuePayload as TerminalQueueJobOrder[];
        const productIds = queue.map((jo) => positiveInt(jo.product_id)).filter((id): id is number => id !== null);
        const versionIds = queue.map((jo) => positiveInt(jo.version_id)).filter((id): id is number => id !== null);
        const jobOrderIds = queue.map((jo) => positiveInt(jo.job_order_id ?? jo.order_id)).filter((id): id is number => id !== null);

        // Enrich with products.description, required crew headcount (default_manpower), and assigned personnel in parallel.
        const [productDescMap, manpowerMaps, joMetaRows] = await Promise.all([
            fetchProductsDescriptionMap(productIds),
            fetchRouteManpowerMap(versionIds),
            jobOrderIds.length > 0
                ? directusOptionalRows(
                    "manufacturing_job_orders",
                    {
                        "filter[job_order_id][_in]": jobOrderIds.join(","),
                        fields: "job_order_id,assigned_personnel,uom_id.unit_shortcut",
                    },
                    "Fetch job order crew and UOM metadata"
                )
                : Promise.resolve([]),
        ]);

        const joMetaMap = new Map<number, { assignedPersonnel: Record<string, number[]>; uomShortcut: string | null }>();
        for (const row of joMetaRows) {
            const joId = positiveInt(row.job_order_id);
            if (!joId) continue;
            let parsedPersonnel: Record<string, number[]> = {};
            if (row.assigned_personnel && typeof row.assigned_personnel === "object" && !Array.isArray(row.assigned_personnel)) {
                parsedPersonnel = row.assigned_personnel as Record<string, number[]>;
            } else if (typeof row.assigned_personnel === "string") {
                try {
                    const p = JSON.parse(row.assigned_personnel);
                    if (p && typeof p === "object" && !Array.isArray(p)) parsedPersonnel = p;
                } catch {
                    parsedPersonnel = {};
                }
            }
            const uomObj = row.uom_id as Record<string, unknown> | null | undefined;
            joMetaMap.set(joId, {
                assignedPersonnel: parsedPersonnel,
                uomShortcut: cleanText(uomObj?.unit_shortcut),
            });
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

        const enrichedQueue = queue.map((jo) => {
            const joId = positiveInt(jo.job_order_id ?? jo.order_id) || 0;
            const prodId = positiveInt(jo.product_id) || 0;
            const prodMeta = productDescMap.get(prodId);
            const joMeta = joMetaMap.get(joId);
            const versionId = positiveInt(jo.version_id) || 0;
            const tasks = jo.routing_tasks || jo.routingTasks || [];

            let requiredCrewTotal = 0;
            let staffedCrewTotal = 0;
            let understaffedSteps = 0;
            let openBreakdownCount = 0;
            const seenWc = new Set<number>();

            const enrichedTasks = tasks.map((task) => {
                const routeId = positiveInt(task.routing_id);
                const requiredCrew =
                    (routeId ? manpowerMaps.byRoutingId.get(routeId) : undefined) ??
                    (versionId && task.sequence_order
                        ? manpowerMaps.byVersionSequence.get(`${versionId}:${task.sequence_order}`)
                        : undefined) ??
                    1;
                const isDone = ["completed", "done", "closed"].includes(String(task.status || "").trim().toLowerCase());
                const assignedList =
                    joMeta?.assignedPersonnel[String(task.id)] ??
                    joMeta?.assignedPersonnel[String(task.jo_route_id)] ??
                    joMeta?.assignedPersonnel[String(task.routing_id ?? "")] ??
                    [];
                const assignedCount = Array.isArray(assignedList) ? assignedList.length : 0;

                if (!isDone) {
                    requiredCrewTotal += requiredCrew;
                    staffedCrewTotal += Math.min(assignedCount, requiredCrew);
                    if (assignedCount < requiredCrew) understaffedSteps += 1;
                }

                const wcId = positiveInt(task.work_center_id ?? task.work_center?.work_center_id);
                const taskOpenBreakdowns = wcId ? openBreakdownsByWc.get(wcId) || 0 : 0;
                if (wcId && !seenWc.has(wcId)) {
                    seenWc.add(wcId);
                    openBreakdownCount += taskOpenBreakdowns;
                }

                return {
                    ...task,
                    required_crew: requiredCrew,
                    assigned_crew_count: assignedCount,
                    open_breakdown_count: taskOpenBreakdowns,
                };
            });

            return {
                ...jo,
                // Strictly use products.description (never products.product_name); null when genuinely absent so UI displays "-".
                product_description: prodMeta?.description ?? null,
                product_code: prodMeta?.productCode ?? null,
                uom_shortcut: joMeta?.uomShortcut ?? prodMeta?.unitShortcut ?? null,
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

        return NextResponse.json({
            queue: enrichedQueue,
            branches,
            activeOperatorCount: new Set(activeOperators.map((o) => o.operatorId)).size,
            timeZone,
        });
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load the production queue." },
            { status: 500 }
        );
    }
}
