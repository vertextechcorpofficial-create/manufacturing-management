import { NextResponse } from "next/server";
import { handleGET as legacyPlanningGet } from "@/app/api/manufacturing/planning-engineering/handlers/get";
import { GET as legacyRouteOperatorsGet } from "@/app/api/manufacturing/production/route-operators/route";
import {
    buildInternalRequest,
    cleanText,
    directusOptionalRows,
    fetchActiveRunningOperators,
    fetchBreakdownTickets,
    fetchConfiguredTimeZone,
    fetchProductsDescriptionMap,
    fetchRouteManpowerMap,
    normalizeLegacyPhtToUtcIso,
    positiveInt,
    requireAuthenticatedUser,
} from "../../_shared/server-helpers";
import type { JobOrder, RoutingTask } from "@/modules/manufacturing-management/production-workflow/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function rewriteFileUrl(url: unknown): string | null {
    const str = cleanText(url);
    if (!str) return null;
    return str.replace("/api/manufacturing/files", "/api/manufacturing/shop-floor-and-quality/shop-floor-execution/files");
}

export async function GET(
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

        // Run all primary Job Order reads in parallel.
        const [
            detailRes,
            progressRes,
            materialsRes,
            operatorsRes,
            usersRes,
            activeRunningOperators,
            yieldRows,
            timeZone,
        ] = await Promise.all([
            legacyPlanningGet(
                buildInternalRequest(
                    request,
                    `/api/manufacturing/planning-engineering?action=terminal-job-order&joId=${jobOrderId}`,
                    { method: "GET" }
                )
            ),
            legacyPlanningGet(
                buildInternalRequest(
                    request,
                    `/api/manufacturing/planning-engineering?action=job-order-progress&joId=${jobOrderId}`,
                    { method: "GET" }
                )
            ),
            legacyPlanningGet(
                buildInternalRequest(
                    request,
                    `/api/manufacturing/planning-engineering?action=job-materials&joId=${jobOrderId}`,
                    { method: "GET" }
                )
            ),
            legacyRouteOperatorsGet(
                buildInternalRequest(
                    request,
                    `/api/manufacturing/production/route-operators?jobOrderId=${jobOrderId}`,
                    { method: "GET" }
                )
            ),
            legacyPlanningGet(
                buildInternalRequest(request, "/api/manufacturing/planning-engineering?action=users", { method: "GET" })
            ),
            fetchActiveRunningOperators(),
            directusOptionalRows(
                "manufacturing_job_order_yield_ledger",
                {
                    "filter[job_order_id][_eq]": String(jobOrderId),
                    fields: "ledger_id,session_key,shift_name,production_date,logged_at,yield_quantity,rejected_quantity,qa_status,commit_status",
                    sort: "-logged_at",
                },
                "Fetch yield ledger for timeline"
            ),
            fetchConfiguredTimeZone(),
        ]);

        const detailPayload = (await detailRes.json().catch(() => null)) as (JobOrder & { error?: string }) | null;
        if (!detailRes.ok || !detailPayload) {
            return NextResponse.json(
                { error: detailPayload?.error || "Failed to load Job Order details." },
                { status: detailRes.ok ? 502 : detailRes.status }
            );
        }

        const [progressPayload, materialsPayload, operatorsPayload, usersPayload] = await Promise.all([
            progressRes.ok ? progressRes.json().catch(() => null) : Promise.resolve(null),
            materialsRes.ok ? materialsRes.json().catch(() => []) : Promise.resolve([]),
            operatorsRes.ok ? operatorsRes.json().catch(() => ({ data: [], summary: { total_hours: 0, total_labor_cost: 0 } })) : Promise.resolve({ data: [], summary: { total_hours: 0, total_labor_cost: 0 } }),
            usersRes.ok ? usersRes.json().catch(() => []) : Promise.resolve([]),
        ]);

        const rawTasks: RoutingTask[] = detailPayload.routing_tasks || detailPayload.routingTasks || [];
        const versionId = positiveInt(detailPayload.version_id);

        // Gather all referenced product IDs (finished good, BOM items, progress materials, staged materials) & work centers/assets.
        const productIds = new Set<number>();
        const fgProductId = positiveInt(detailPayload.product_id);
        if (fgProductId) productIds.add(fgProductId);

        for (const task of rawTasks) {
            for (const bom of task.bom_items || []) {
                const pid = positiveInt(bom.product_id);
                if (pid) productIds.add(pid);
            }
        }
        if (Array.isArray(materialsPayload)) {
            for (const mat of materialsPayload) {
                const pid = positiveInt(mat?.product_id);
                if (pid) productIds.add(pid);
            }
        }
        const progressRawLines = Array.isArray(progressPayload?.rawMaterials?.lines)
            ? (progressPayload.rawMaterials.lines as Array<Record<string, unknown>>)
            : [];
        const progressMatIds = progressRawLines
            .map((line) => positiveInt(line.materialId))
            .filter((mid): mid is number => mid !== null);

        const joMatRows = progressMatIds.length > 0
            ? await directusOptionalRows(
                "manufacturing_job_order_materials",
                {
                    "filter[jo_material_id][_in]": progressMatIds.join(","),
                    fields: "jo_material_id,product_id",
                },
                "Resolve product IDs for progress material lines"
            )
            : [];
        const joMaterialToProductId = new Map<number, number>();
        for (const row of joMatRows) {
            const matId = positiveInt(row.jo_material_id);
            const pid = positiveInt(row.product_id);
            if (matId && pid) {
                joMaterialToProductId.set(matId, pid);
                productIds.add(pid);
            }
        }

        const workCenterIds = [
            ...new Set(
                rawTasks
                    .map((t) => positiveInt(t.work_center_id ?? t.work_center?.work_center_id))
                    .filter((wcId): wcId is number => wcId !== null)
            ),
        ];
        const assetIds = [
            ...new Set(
                rawTasks
                    .map((t) => positiveInt(t.work_center?.asset?.id ?? t.work_center?.asset_id))
                    .filter((aId): aId is number => aId !== null)
            ),
        ];

        // Parallel enrichment: products.description, default_manpower, and mm_breakdown_tickets.
        const [productDescMap, manpowerMaps, breakdownTickets] = await Promise.all([
            fetchProductsDescriptionMap([...productIds]),
            versionId ? fetchRouteManpowerMap([versionId]) : Promise.resolve({ byRoutingId: new Map(), byVersionSequence: new Map() }),
            workCenterIds.length > 0 || assetIds.length > 0
                ? fetchBreakdownTickets({ workCenterIds, assetIds })
                : Promise.resolve([]),
        ]);

        const fgMeta = fgProductId ? productDescMap.get(fgProductId) : undefined;

        const enrichedTasks = rawTasks.map((task) => {
            const routingId = positiveInt(task.routing_id);
            const requiredCrew =
                (routingId ? manpowerMaps.byRoutingId.get(routingId) : undefined) ??
                (versionId && task.sequence_order
                    ? manpowerMaps.byVersionSequence.get(`${versionId}:${task.sequence_order}`)
                    : undefined) ??
                1;

            const taskWcId = positiveInt(task.work_center_id ?? task.work_center?.work_center_id);
            const taskAssetId = positiveInt(task.work_center?.asset?.id ?? task.work_center?.asset_id);
            const stepTickets = breakdownTickets.filter((ticket) => {
                const matchWc = taskWcId && ticket.workCenterId === taskWcId;
                const matchAsset = taskAssetId && ticket.assetId === taskAssetId;
                return Boolean(matchWc || matchAsset);
            });
            const openBreakdown = stepTickets.find((t) => t.isOpen) || null;

            const enrichedBomItems = (task.bom_items || []).map((bom) => {
                const pid = positiveInt(bom.product_id);
                const meta = pid ? productDescMap.get(pid) : undefined;
                return {
                    ...bom,
                    product_description: meta?.description ?? null,
                    unit_shortcut: bom.unit_shortcut || meta?.unitShortcut || null,
                };
            });

            return {
                ...task,
                required_crew: requiredCrew,
                open_breakdown: openBreakdown,
                breakdown_tickets: stepTickets,
                bom_items: enrichedBomItems,
            };
        });

        const enrichedJobOrder = {
            ...detailPayload,
            product_description: fgMeta?.description ?? null,
            product_code: fgMeta?.productCode ?? null,
            uom_shortcut: detailPayload.uom_shortcut || fgMeta?.unitShortcut || null,
            cancellation_image_url: rewriteFileUrl(detailPayload.cancellation_image_url),
            termination_image_url: rewriteFileUrl(detailPayload.termination_image_url),
            routing_tasks: enrichedTasks,
            routingTasks: enrichedTasks,
        };

        const enrichedProgress = progressPayload
            ? {
                ...progressPayload,
                rawMaterials: progressPayload.rawMaterials
                    ? {
                        ...progressPayload.rawMaterials,
                        lines: progressRawLines.map((line) => {
                            const matId = positiveInt(line.materialId);
                            const pid = matId ? joMaterialToProductId.get(matId) : undefined;
                            const meta = pid ? productDescMap.get(pid) : undefined;
                            return {
                                ...line,
                                productId: pid ?? null,
                                productDescription: meta?.description ?? null,
                            };
                        }),
                    }
                    : null,
            }
            : null;

        const enrichedMaterials = Array.isArray(materialsPayload)
            ? materialsPayload.map((line: Record<string, unknown>) => {
                const pid = positiveInt(line.product_id);
                const meta = pid ? productDescMap.get(pid) : undefined;
                const requiredQty = line.allocated_quantity ?? line.required_quantity ?? line.quantity_required;
                return {
                    jo_material_id: positiveInt(line.jo_material_id ?? line.id) || undefined,
                    product_id: pid || 0,
                    product_description: meta?.description ?? null,
                    unit_shortcut: meta?.unitShortcut ?? null,
                    policy: meta?.policy ?? "FEFO",
                    required_quantity:
                        requiredQty === undefined || requiredQty === null || requiredQty === ""
                            ? undefined
                            : Number(requiredQty),
                    reservations: Array.isArray(line.reservations)
                        ? line.reservations.map((r: Record<string, unknown>) => ({
                            reservation_id: positiveInt(r.reservation_id ?? r.jo_materials_reservation_id ?? r.id),
                            batch_no: cleanText(r.batch_no),
                            reservation_status: cleanText(r.reservation_status),
                            reserved_quantity: Number(r.reserved_quantity || 0),
                            staged_quantity: Number(r.staged_quantity || 0),
                            issued_to_wip_quantity: Number(r.issued_to_wip_quantity || 0),
                            remaining_wip_quantity: Number(r.remaining_wip_quantity || 0),
                        }))
                        : [],
                };
            })
            : [];

        const shiftSessions = yieldRows
            .filter((row) => String(row.commit_status || "COMMITTED").toUpperCase() === "COMMITTED")
            .map((row) => ({
                ledgerId: positiveInt(row.ledger_id) || 0,
                sessionKey: cleanText(row.session_key) || "-",
                shiftName: cleanText(row.shift_name) || "-",
                productionDate: cleanText(row.production_date),
                loggedAt: normalizeLegacyPhtToUtcIso(row.logged_at),
                goodQuantity: Number(row.yield_quantity || 0),
                rejectedQuantity: Number(row.rejected_quantity || 0),
                qaStatus: cleanText(row.qa_status) || "Pending",
            }));

        const normalizedOperatorsPayload =
            operatorsPayload && typeof operatorsPayload === "object"
                ? {
                    ...operatorsPayload,
                    data: Array.isArray(operatorsPayload.data)
                        ? operatorsPayload.data.map((op: Record<string, unknown>) => ({
                            ...op,
                            started_at: normalizeLegacyPhtToUtcIso(op.started_at),
                            stopped_at: normalizeLegacyPhtToUtcIso(op.stopped_at),
                        }))
                        : [],
                }
                : operatorsPayload;

        return NextResponse.json({
            jobOrder: enrichedJobOrder,
            progress: enrichedProgress,
            materials: enrichedMaterials,
            operators: normalizedOperatorsPayload,
            users: Array.isArray(usersPayload) ? usersPayload : [],
            activeRunningOperators,
            breakdownTickets,
            shiftSessions,
            timeZone,
        });
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load Job Order details." },
            { status: 500 }
        );
    }
}
