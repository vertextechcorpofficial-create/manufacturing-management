import { NextResponse } from "next/server";
import type { SubmitInspectionRunPayload } from "@/modules/manufacturing-management/shop-floor-and-quality/production-inspection/types";
import {
    ProductionInspectionApiError,
    requireProductionInspectionAccess,
    submitInspectionRun,
} from "../../_shared/server-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
    request: Request,
    context: { params: Promise<{ jobOrderId: string }> }
) {
    try {
        const [actor, params, body] = await Promise.all([
            requireProductionInspectionAccess(),
            context.params,
            request.json().catch(() => null),
        ]);

        const jobOrderId = Number(params.jobOrderId);
        if (!Number.isSafeInteger(jobOrderId) || jobOrderId <= 0) {
            return NextResponse.json({ error: "A valid Job Order ID is required." }, { status: 400 });
        }
        if (!body || typeof body !== "object") {
            return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
        }

        const result = await submitInspectionRun(jobOrderId, body as SubmitInspectionRunPayload, actor);
        return NextResponse.json(result, { status: 201 });
    } catch (error) {
        if (error instanceof ProductionInspectionApiError) {
            return NextResponse.json(
                { error: error.message, code: error.code, meta: error.meta },
                { status: error.status }
            );
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to save inspection record." },
            { status: 500 }
        );
    }
}
