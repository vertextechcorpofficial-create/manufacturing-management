export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { authorizeDispositionCommit } from "../_auth";
import {
    createDirectusItem,
    fetchBadOrderDetail,
    findDispositionByIdempotencyKey,
} from "../_data";
import { commitDispositionSchema } from "../_schema";
import {
    generateDispositionNo,
    validateAndResolveReworkRoutes,
    validateDispositionQuantity,
} from "../_logic";

export async function POST(request: Request) {
    const auth = await authorizeDispositionCommit();
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
        body = await request.json();
    } catch {
        return NextResponse.json(
            { success: false, error: "Invalid JSON request body." },
            { status: 400 }
        );
    }

    const parsed = commitDispositionSchema.safeParse(body);
    if (!parsed.success) {
        return NextResponse.json(
            {
                success: false,
                error: parsed.error.issues[0]?.message ?? "Invalid disposition payload.",
                details: parsed.error.flatten(),
            },
            { status: 400 }
        );
    }

    const input = parsed.data;

    try {
        if (input.idempotencyKey) {
            const existing = await findDispositionByIdempotencyKey(input.idempotencyKey);
            if (existing) {
                const current = await fetchBadOrderDetail(input.sourceType, input.sourceDetailId);
                return NextResponse.json({
                    success: true,
                    deduplicated: true,
                    data: current,
                });
            }
        }

        const detail = await fetchBadOrderDetail(input.sourceType, input.sourceDetailId);
        if (!detail) {
            return NextResponse.json(
                { success: false, error: "Bad order source record not found." },
                { status: 404 }
            );
        }

        const qtyCheck = validateDispositionQuantity(input.quantity, detail.item.remainingQuantity);
        if (!qtyCheck.ok) {
            return NextResponse.json(
                { success: false, error: qtyCheck.error, data: detail },
                { status: 409 }
            );
        }

        let reworkVersionId: number | null = null;
        let resolvedRoutes: Array<{
            route_id: number;
            work_center_id: number | null;
            work_center_name: string | null;
            production_line_id: number | null;
            production_line_name: string | null;
            sequence_order: number;
        }> = [];

        if (input.action === "REWORK") {
            const routeCheck = validateAndResolveReworkRoutes(
                input.reworkRouteIds,
                detail.productRoutes
            );
            if (!routeCheck.ok) {
                return NextResponse.json(
                    { success: false, error: routeCheck.error },
                    { status: 422 }
                );
            }
            reworkVersionId = routeCheck.versionId;
            resolvedRoutes = routeCheck.resolved;
        }

        // Resolve & enforce Good Stock vs Bad Stock branch separation
        let targetBranchId = input.targetBranchId ?? null;
        if (input.action === "REJECT") {
            if (!targetBranchId) {
                const sourceBranch = detail.branches.find((b) => b.id === detail.item.branchId);
                targetBranchId =
                    sourceBranch?.badStockBranchId ??
                    detail.branches.find((b) => b.isBadStock)?.id ??
                    detail.item.branchId;
            }
            const tgt = detail.branches.find((b) => b.id === targetBranchId);
            if (tgt && !tgt.isBadStock) {
                return NextResponse.json(
                    {
                        success: false,
                        error: "Reject (Bad Order) must target a Bad Stock branch.",
                    },
                    { status: 422 }
                );
            }
        } else if (input.action === "APPROVE") {
            const tgt = detail.branches.find((b) => b.id === targetBranchId);
            if (tgt && tgt.isBadStock) {
                return NextResponse.json(
                    {
                        success: false,
                        error: "Approve (Good Stock) cannot target a Bad Stock branch.",
                    },
                    { status: 422 }
                );
            }
        }

        const actorId = auth.user.userId ?? 1;
        const dispositionNo = generateDispositionNo(input.action);

        const created = await createDirectusItem<{ disposition_id?: number }>(
            "mm_rejection_dispositions",
            {
                disposition_no: dispositionNo,
                source_type: input.sourceType,
                source_reference_id: detail.item.sourceReferenceId,
                source_detail_id: detail.item.sourceDetailId,
                source_reference_no: detail.item.sourceReferenceNo,
                product_id: detail.item.productId,
                unit_id: detail.item.unitId,
                source_branch_id: detail.item.branchId,
                target_branch_id: targetBranchId,
                source_mm_lot_id: detail.item.mmLotId,
                source_inventory_lot_id: detail.item.inventoryLotId,
                target_mm_lot_id: input.targetMmLotId ?? null,
                batch_no: detail.item.batchNo,
                manufacturing_date: detail.item.manufacturingDate,
                expiry_date: detail.item.expiryDate,
                unit_cost: detail.item.unitCost,
                quantity: input.quantity,
                disposition_action: input.action,
                rework_version_id: reworkVersionId,
                rework_routes_json: resolvedRoutes.length > 0 ? resolvedRoutes : null,
                rejection_reason_id: input.rejectionReasonId ?? null,
                remarks: input.remarks?.trim() || null,
                status: "POSTED",
                idempotency_key: input.idempotencyKey ?? null,
                created_by: actorId,
            }
        );

        const dispositionId = Number(created.disposition_id ?? 0);

        if (input.action === "REWORK" && dispositionId > 0 && resolvedRoutes.length > 0) {
            await Promise.all(
                resolvedRoutes.map((route, idx) =>
                    createDirectusItem("mm_rejection_disposition_routes", {
                        disposition_id: dispositionId,
                        route_id: route.route_id,
                        work_center_id: route.work_center_id,
                        production_line_id: route.production_line_id,
                        sequence_order: route.sequence_order || idx + 1,
                    })
                )
            );
        }

        const updated = await fetchBadOrderDetail(input.sourceType, input.sourceDetailId);
        const actionMsg =
            input.action === "REWORK"
                ? `Rework committed (${dispositionNo}) across ${resolvedRoutes.length} route(s).`
                : input.action === "REJECT"
                  ? `Moved to Bad Order (${dispositionNo}).`
                  : `Approved and moved to Good / Finished Goods Stock (${dispositionNo}).`;

        return NextResponse.json({
            success: true,
            message: actionMsg,
            data: updated,
        });
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Failed to commit disposition.";
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
