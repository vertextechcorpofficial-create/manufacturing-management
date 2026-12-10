import { NextResponse } from "next/server";
import {
    ProductionInspectionApiError,
    requireProductionInspectionAccess,
    voidInspectionRun,
} from "../../../../_shared/server-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
    request: Request,
    context: { params: Promise<{ jobOrderId: string; runId: string }> }
) {
    try {
        const [actor, params, body] = await Promise.all([
            requireProductionInspectionAccess(),
            context.params,
            request.json().catch(() => null),
        ]);

        const jobOrderId = Number(params.jobOrderId);
        const runId = Number(params.runId);
        if (!Number.isSafeInteger(jobOrderId) || jobOrderId <= 0 || !Number.isSafeInteger(runId) || runId <= 0) {
            return NextResponse.json({ error: "Valid Job Order and Inspection Run IDs are required." }, { status: 400 });
        }

        const voidReason =
            body && typeof body === "object" && typeof (body as Record<string, unknown>).void_reason === "string"
                ? String((body as Record<string, unknown>).void_reason)
                : "";

        const result = await voidInspectionRun(jobOrderId, runId, voidReason, actor);
        return NextResponse.json(result);
    } catch (error) {
        if (error instanceof ProductionInspectionApiError) {
            return NextResponse.json(
                { error: error.message, code: error.code },
                { status: error.status }
            );
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to void inspection record." },
            { status: 500 }
        );
    }
}
