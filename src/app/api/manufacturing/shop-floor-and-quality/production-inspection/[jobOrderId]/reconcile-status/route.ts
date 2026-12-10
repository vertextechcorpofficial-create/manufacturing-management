import { NextResponse } from "next/server";
import {
    ProductionInspectionApiError,
    reconcileJobOrderStatus,
    requireProductionInspectionAccess,
} from "../../_shared/server-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
    _request: Request,
    context: { params: Promise<{ jobOrderId: string }> }
) {
    try {
        const [actor, params] = await Promise.all([
            requireProductionInspectionAccess(),
            context.params,
        ]);

        const jobOrderId = Number(params.jobOrderId);
        if (!Number.isSafeInteger(jobOrderId) || jobOrderId <= 0) {
            return NextResponse.json({ error: "A valid Job Order ID is required." }, { status: 400 });
        }

        const result = await reconcileJobOrderStatus(jobOrderId, actor);
        return NextResponse.json(result);
    } catch (error) {
        if (error instanceof ProductionInspectionApiError) {
            return NextResponse.json(
                { error: error.message, code: error.code },
                { status: error.status }
            );
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to update Job Order status." },
            { status: 500 }
        );
    }
}
