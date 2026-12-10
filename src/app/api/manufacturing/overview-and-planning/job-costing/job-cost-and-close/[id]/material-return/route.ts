export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";
import { authorizeJobCostClose } from "../../_auth";
import { fetchJobCostDetail } from "../../_data";
import { WIP_TOLERANCE, roundHalfUp2 } from "../../_costing";
import { formatDateTimeInTimeZone, getConfiguredTimeZone } from "../../_timezone";

export async function POST(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const auth = await authorizeJobCostClose();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const jobOrderId = Number(id);
    if (!Number.isSafeInteger(jobOrderId) || jobOrderId <= 0) {
        return NextResponse.json(
            { success: false, error: "Invalid job order ID." },
            { status: 400 }
        );
    }

    const body = (await request.json().catch(() => ({}))) as {
        mode?: "preview" | "confirm";
        reservationIds?: number[];
    };
    const mode = body.mode === "confirm" ? "confirm" : "preview";

    const detail = await fetchJobCostDetail(jobOrderId);
    if (!detail) {
        return NextResponse.json(
            { success: false, error: "Job order not found." },
            { status: 404 }
        );
    }

    const requestedIds = Array.isArray(body.reservationIds)
        ? new Set(body.reservationIds.map(Number))
        : null;

    const candidates = detail.closeReadiness.wipRows.filter(
        (row) =>
            row.remainingWipQuantity > WIP_TOLERANCE &&
            (!requestedIds || requestedIds.has(row.reservationId))
    );

    if (mode === "preview") {
        return NextResponse.json({
            success: true,
            mode: "preview",
            data: {
                jobOrderId,
                jobOrderNo: detail.job.jobOrderNo,
                returnDestination: candidates[0]?.branchName || "Main Store",
                lines: candidates.map((c) => ({
                    reservationId: c.reservationId,
                    productName: c.productName,
                    productCode: c.productCode,
                    batchNo: c.batchNo,
                    uomName: c.uomName,
                    returnQuantity: c.remainingWipQuantity,
                    branchName: c.branchName,
                })),
            },
        });
    }

    // Confirm: reconcile returned_quantity & remaining_wip_quantity on each selected reservation
    try {
        const timeZone = await getConfiguredTimeZone();
        const recordedAt = formatDateTimeInTimeZone(timeZone);
        const updated: number[] = [];
        for (const row of candidates) {
            const newReturned = roundHalfUp2(
                row.returnedQuantity + row.remainingWipQuantity
            );
            const res = await fetch(
                `${DIRECTUS_URL}/items/manufacturing_job_order_materials_reservations/${row.reservationId}`,
                {
                    method: "PATCH",
                    headers,
                    body: JSON.stringify({
                        returned_quantity: newReturned,
                        remaining_wip_quantity: 0,
                    }),
                }
            );
            if (!res.ok) {
                throw new Error(
                    `Failed to return WIP for reservation #${row.reservationId} (HTTP ${res.status})`
                );
            }
            updated.push(row.reservationId);
        }

        if (updated.length > 0) {
            await fetch(`${DIRECTUS_URL}/items/manufacturing_job_order_status_history`, {
                method: "POST",
                headers,
                body: JSON.stringify({
                    job_order_id: jobOrderId,
                    old_status: detail.job.status,
                    new_status: detail.job.status,
                    changed_by: auth.user.userId,
                    changed_at: recordedAt,
                    workflow_action: "material-return",
                    remarks: `Returned unused WIP (${updated.length} reservation(s)) to ${candidates[0]?.branchName || "Main Store"}`,
                }),
            }).catch(() => null);
        }

        return NextResponse.json({
            success: true,
            mode: "confirm",
            data: {
                jobOrderId,
                returnedReservationIds: updated,
                recordedAt,
                timeZone,
            },
        });
    } catch (error) {
        const message =
            error instanceof Error
                ? error.message
                : "Failed to confirm material return.";
        return NextResponse.json(
            { success: false, error: message },
            { status: 500 }
        );
    }
}
