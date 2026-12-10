export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";
import {
    executeJobOrderWorkflow,
    JobOrderWorkflowError,
} from "@/app/api/manufacturing/job-orders/_workflow-service";
import { authorizeJobCostClose } from "../../_auth";
import { formatDateTimeInTimeZone, getConfiguredTimeZone } from "../../_timezone";

export async function POST(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const auth = await authorizeJobCostClose();
    if (!auth.ok) return auth.response;

    const { id } = await params;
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
        const recordedAt = formatDateTimeInTimeZone(timeZone);

        const result = await executeJobOrderWorkflow(id, {
            action: "close",
            actorUserId: auth.user.userId,
            idempotencyKey,
            remarks,
        });

        // Stamp closed_at and the close status history entry in the configured general_setting.time_zone
        if (!result.idempotent) {
            await fetch(`${DIRECTUS_URL}/items/manufacturing_job_orders/${id}`, {
                method: "PATCH",
                headers,
                body: JSON.stringify({ closed_at: recordedAt }),
            }).catch(() => null);

            const histQs = new URLSearchParams({
                "filter[job_order_id][_eq]": String(id),
                "filter[event_key][_eq]": idempotencyKey,
                fields: "history_id",
                limit: "1",
            });
            const histRes = await fetch(
                `${DIRECTUS_URL}/items/manufacturing_job_order_status_history?${histQs.toString()}`,
                { headers, cache: "no-store" }
            ).catch(() => null);
            if (histRes?.ok) {
                const histJson = (await histRes.json().catch(() => ({}))) as {
                    data?: Array<{ history_id?: number }>;
                };
                const historyId = histJson.data?.[0]?.history_id;
                if (historyId) {
                    await fetch(
                        `${DIRECTUS_URL}/items/manufacturing_job_order_status_history/${historyId}`,
                        {
                            method: "PATCH",
                            headers,
                            body: JSON.stringify({ changed_at: recordedAt }),
                        }
                    ).catch(() => null);
                }
            }
        }

        return NextResponse.json({
            success: true,
            data: { ...result, recordedAt, timeZone },
        });
    } catch (error) {
        if (error instanceof JobOrderWorkflowError) {
            return NextResponse.json(
                {
                    success: false,
                    error: error.message,
                    code: error.code,
                    details: error.details,
                },
                { status: error.status }
            );
        }
        const message =
            error instanceof Error ? error.message : "Failed to close job order.";
        return NextResponse.json(
            { success: false, error: message, code: "CLOSE_FAILED" },
            { status: 500 }
        );
    }
}
