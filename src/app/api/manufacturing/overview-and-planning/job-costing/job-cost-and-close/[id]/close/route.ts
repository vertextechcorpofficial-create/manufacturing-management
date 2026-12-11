export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";
import { nowUtcSql } from "@/lib/datetime";
import { authorizeJobCostClose } from "../../_auth";
import { fetchJobCostDetail } from "../../_data";
import { getConfiguredTimeZone } from "../../_timezone";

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
            { success: false, error: "Invalid job order ID.", code: "INVALID_JOB_ORDER_ID" },
            { status: 400 }
        );
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const idempotencyKey =
        typeof body.idempotencyKey === "string"
            ? body.idempotencyKey.trim()
            : typeof body.eventKey === "string"
              ? body.eventKey.trim()
              : "";

    if (!idempotencyKey || idempotencyKey.length < 1 || idempotencyKey.length > 128) {
        return NextResponse.json(
            {
                success: false,
                error: "An idempotency key between 1 and 128 characters is required to close a job order.",
                code: "IDEMPOTENCY_KEY_REQUIRED",
            },
            { status: 400 }
        );
    }

    const remarks =
        typeof body.remarks === "string" && body.remarks.trim().length > 0
            ? body.remarks.trim()
            : "Closed via Job Cost & Close";

    try {
        const timeZone = await getConfiguredTimeZone();

        // 1. Idempotency check against status history
        const existingHistQs = new URLSearchParams({
            "filter[job_order_id][_eq]": String(jobOrderId),
            "filter[event_key][_eq]": idempotencyKey,
            fields: "history_id,new_status,changed_at",
            limit: "1",
        });
        const existingHistRes = await fetch(
            `${DIRECTUS_URL}/items/manufacturing_job_order_status_history?${existingHistQs.toString()}`,
            { headers, cache: "no-store" }
        );
        if (existingHistRes.ok) {
            const existingHistJson = (await existingHistRes.json().catch(() => ({}))) as {
                data?: Array<{ history_id?: number; new_status?: string; changed_at?: string }>;
            };
            const existing = existingHistJson.data?.[0];
            if (existing?.history_id) {
                return NextResponse.json({
                    success: true,
                    data: {
                        idempotent: true,
                        jobOrderId,
                        status: existing.new_status || "Closed",
                        recordedAt: existing.changed_at || nowUtcSql(),
                        timeZone,
                    },
                });
            }
        }

        // 2. Live readiness & Production Inspection validation
        const detail = await fetchJobCostDetail(jobOrderId);
        if (!detail) {
            return NextResponse.json(
                { success: false, error: "Job order not found.", code: "JOB_ORDER_NOT_FOUND" },
                { status: 404 }
            );
        }

        if (detail.job.status === "Closed") {
            return NextResponse.json(
                {
                    success: false,
                    error: `Job order ${detail.job.jobOrderNo} is already Closed.`,
                    code: "ALREADY_CLOSED",
                },
                { status: 409 }
            );
        }

        if (!detail.closeReadiness.canClose || detail.job.status !== "For Closing") {
            const firstBlocker = detail.closeReadiness.blockers[0];
            return NextResponse.json(
                {
                    success: false,
                    error:
                        firstBlocker?.message ||
                        `Job order ${detail.job.jobOrderNo} is not ready to close.`,
                    code: firstBlocker?.code || "CLOSURE_BLOCKED",
                    details: { blockers: detail.closeReadiness.blockers },
                },
                { status: 422 }
            );
        }

        // 3. Guarded PATCH to Closed (UTC timestamp + synced verified good/bad quantities)
        const nowUtc = nowUtcSql();
        const patchQs = new URLSearchParams({
            "filter[job_order_id][_eq]": String(jobOrderId),
            "filter[status][_eq]": "For Closing",
            fields: "job_order_id,status,closed_at",
        });
        const patchRes = await fetch(
            `${DIRECTUS_URL}/items/manufacturing_job_orders?${patchQs.toString()}`,
            {
                method: "PATCH",
                headers,
                body: JSON.stringify({
                    status: "Closed",
                    closed_at: nowUtc,
                    closed_by: auth.user.userId,
                    actual_quantity_produced: detail.costCard.releasedUnits,
                    rejected_quantity: detail.costCard.rejectedUnits,
                }),
            }
        );

        if (!patchRes.ok) {
            const errBody = await patchRes.text().catch(() => "");
            return NextResponse.json(
                {
                    success: false,
                    error: `Failed to update job order status to Closed (HTTP ${patchRes.status}). ${errBody}`.trim(),
                    code: "STATUS_UPDATE_FAILED",
                },
                { status: 502 }
            );
        }

        const patchJson = (await patchRes.json().catch(() => ({}))) as { data?: unknown[] };
        const updatedRows = Array.isArray(patchJson.data) ? patchJson.data : [];
        if (updatedRows.length === 0) {
            return NextResponse.json(
                {
                    success: false,
                    error: "Job order status changed before closure completed. Refresh and try again.",
                    code: "CONCURRENT_STATUS_CHANGE",
                },
                { status: 409 }
            );
        }

        // 4. Record immutable status history (UTC timestamp)
        const historyRes = await fetch(
            `${DIRECTUS_URL}/items/manufacturing_job_order_status_history`,
            {
                method: "POST",
                headers,
                body: JSON.stringify({
                    job_order_id: jobOrderId,
                    old_status: "For Closing",
                    new_status: "Closed",
                    event_key: idempotencyKey,
                    workflow_action: "close",
                    changed_by: auth.user.userId,
                    changed_at: nowUtc,
                    remarks,
                }),
            }
        );

        if (!historyRes.ok) {
            const histErr = await historyRes.text().catch(() => "");
            console.error(
                `[job-cost-and-close] Job Order ${jobOrderId} closed, but status history write failed (HTTP ${historyRes.status}): ${histErr}`
            );
        }

        return NextResponse.json({
            success: true,
            data: {
                idempotent: false,
                jobOrderId,
                jobOrderNo: detail.job.jobOrderNo,
                previousStatus: "For Closing",
                status: "Closed",
                releasedUnits: detail.costCard.releasedUnits,
                rejectedUnits: detail.costCard.rejectedUnits,
                recordedAt: nowUtc,
                timeZone,
            },
        });
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Failed to close job order.";
        return NextResponse.json(
            { success: false, error: message, code: "CLOSE_FAILED" },
            { status: 500 }
        );
    }
}
