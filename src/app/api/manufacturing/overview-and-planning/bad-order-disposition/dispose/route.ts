export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { authorizeDispositionCommit } from "../_auth";
import {
    createDirectusItem,
    createReworkJobOrder,
    fetchBadOrderDetail,
    findDispositionByIdempotencyKey,
    resolveOrCreateTargetInventoryLot,
} from "../_data";
import { commitDispositionSchema } from "../_schema";
import {
    generateDispositionNo,
    validateAndResolveReworkRoutes,
    validateDispositionQuantity,
} from "../_logic";
import {
    formatDateTimeInTimeZone,
    formatYmdCompactInTimeZone,
    getConfiguredTimeZone,
} from "../_timezone";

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
        const timeZone = await getConfiguredTimeZone();
        const nowTimestamp = formatDateTimeInTimeZone(timeZone);
        const ymdCompact = formatYmdCompactInTimeZone(timeZone);
        const baseDispositionNo = generateDispositionNo(input.action, ymdCompact);

        // Multi-lot allocation path for APPROVE / REJECT
        if (
            (input.action === "APPROVE" || input.action === "REJECT") &&
            input.allocations &&
            input.allocations.length > 0
        ) {
            const allocSum = input.allocations.reduce((sum, a) => sum + a.quantity, 0);
            if (Math.abs(allocSum - input.quantity) > 0.0005) {
                return NextResponse.json(
                    {
                        success: false,
                        error: `Allocated lot quantities (${allocSum}) must equal disposition quantity (${input.quantity}).`,
                    },
                    { status: 400 }
                );
            }

            const multi = input.allocations.length > 1;
            for (let idx = 0; idx < input.allocations.length; idx++) {
                const alloc = input.allocations[idx];
                const dispNo = multi ? `${baseDispositionNo}-${idx + 1}` : baseDispositionNo;
                const idemKey = input.idempotencyKey
                    ? multi
                        ? `${input.idempotencyKey}-${idx + 1}`
                        : input.idempotencyKey
                    : null;
                const batchNo =
                    alloc.targetBatchNo?.trim() || detail.item.batchNo?.trim() || dispNo;
                const mfgDate =
                    alloc.targetManufacturingDate !== undefined
                        ? alloc.targetManufacturingDate
                        : detail.item.manufacturingDate;
                const expDate =
                    alloc.targetExpiryDate !== undefined
                        ? alloc.targetExpiryDate
                        : detail.item.expiryDate;

                let targetMmLotId: number | null = alloc.targetMmLotId ?? null;
                let targetInventoryLotId: number | null = null;

                if (targetBranchId) {
                    const lotResolution = await resolveOrCreateTargetInventoryLot({
                        targetBranchId,
                        requestedMmLotId: alloc.targetMmLotId ?? null,
                        productId: detail.item.productId,
                        batchNo,
                        manufacturingDate: mfgDate,
                        expiryDate: expDate,
                        unitCost: detail.item.unitCost,
                        action: input.action,
                        dispositionNo: dispNo,
                        remarks: input.remarks?.trim() || null,
                        actorId,
                        createdAt: nowTimestamp,
                    });
                    targetMmLotId = lotResolution.targetMmLotId;
                    targetInventoryLotId = lotResolution.targetInventoryLotId;
                }

                await createDirectusItem("mm_rejection_dispositions", {
                    disposition_no: dispNo,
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
                    target_mm_lot_id: targetMmLotId,
                    target_inventory_lot_id: targetInventoryLotId,
                    batch_no: batchNo,
                    manufacturing_date: mfgDate,
                    expiry_date: expDate,
                    unit_cost: detail.item.unitCost,
                    quantity: alloc.quantity,
                    disposition_action: input.action,
                    rework_version_id: null,
                    rework_routes_json: null,
                    rework_job_order_id: null,
                    rejection_reason_id: input.rejectionReasonId ?? null,
                    remarks: input.remarks?.trim() || null,
                    status: "POSTED",
                    idempotency_key: idemKey,
                    created_by: actorId,
                    created_at: nowTimestamp,
                });
            }

            const updated = await fetchBadOrderDetail(input.sourceType, input.sourceDetailId);
            return NextResponse.json({
                success: true,
                message:
                    input.action === "REJECT"
                        ? `Moved to Bad Order (${baseDispositionNo}) across ${input.allocations.length} lot(s).`
                        : `Approved to Good Stock (${baseDispositionNo}) across ${input.allocations.length} lot(s).`,
                data: updated,
            });
        }

        const dispositionNo = baseDispositionNo;

        let targetMmLotId: number | null = input.targetMmLotId ?? null;
        let targetInventoryLotId: number | null = null;
        const effectiveBatchNo =
            input.targetBatchNo?.trim() || detail.item.batchNo?.trim() || dispositionNo;
        const effectiveMfgDate =
            input.targetManufacturingDate !== undefined
                ? input.targetManufacturingDate
                : detail.item.manufacturingDate;
        const effectiveExpDate =
            input.targetExpiryDate !== undefined
                ? input.targetExpiryDate
                : detail.item.expiryDate;

        if ((input.action === "APPROVE" || input.action === "REJECT") && targetBranchId) {
            const lotResolution = await resolveOrCreateTargetInventoryLot({
                targetBranchId,
                requestedMmLotId: input.targetMmLotId ?? null,
                productId: detail.item.productId,
                batchNo: effectiveBatchNo,
                manufacturingDate: effectiveMfgDate,
                expiryDate: effectiveExpDate,
                unitCost: detail.item.unitCost,
                action: input.action,
                dispositionNo,
                remarks: input.remarks?.trim() || null,
                actorId,
                createdAt: nowTimestamp,
            });
            targetMmLotId = lotResolution.targetMmLotId;
            targetInventoryLotId = lotResolution.targetInventoryLotId;
        }

        let reworkJobOrderId: number | null = null;
        let reworkJobOrderNo: string | null = null;

        if (input.action === "REWORK" && reworkVersionId) {
            const routeOpMap = new Map(
                detail.productRoutes.map((r) => [r.routeId, r.operationId])
            );
            const createdJo = await createReworkJobOrder({
                sourceType: input.sourceType,
                sourceReferenceId: detail.item.sourceReferenceId,
                sourceReferenceNo: detail.item.sourceReferenceNo,
                dispositionNo,
                branchId: detail.item.branchId,
                productId: detail.item.productId,
                versionId: reworkVersionId,
                quantity: input.quantity,
                unitId: detail.item.unitId,
                routes: resolvedRoutes.map((r) => ({
                    route_id: r.route_id,
                    work_center_id: r.work_center_id,
                    operation_id: routeOpMap.get(r.route_id) ?? 1,
                    sequence_order: r.sequence_order,
                })),
                remarks: input.remarks?.trim() || null,
                actorId,
                createdAt: nowTimestamp,
                ymdCompact,
            });
            reworkJobOrderId = createdJo.jobOrderId || null;
            reworkJobOrderNo = createdJo.jobOrderNo;
        }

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
                target_mm_lot_id: targetMmLotId,
                target_inventory_lot_id: targetInventoryLotId,
                batch_no: effectiveBatchNo,
                manufacturing_date: effectiveMfgDate,
                expiry_date: effectiveExpDate,
                unit_cost: detail.item.unitCost,
                quantity: input.quantity,
                disposition_action: input.action,
                rework_version_id: reworkVersionId,
                rework_routes_json: resolvedRoutes.length > 0 ? resolvedRoutes : null,
                rework_job_order_id: reworkJobOrderId,
                rejection_reason_id: input.rejectionReasonId ?? null,
                remarks: input.remarks?.trim() || null,
                status: "POSTED",
                idempotency_key: input.idempotencyKey ?? null,
                created_by: actorId,
                created_at: nowTimestamp,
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
                ? `Rework committed (${dispositionNo})${reworkJobOrderNo ? ` — Draft JO ${reworkJobOrderNo} created` : ""} across ${resolvedRoutes.length} route(s).`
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
