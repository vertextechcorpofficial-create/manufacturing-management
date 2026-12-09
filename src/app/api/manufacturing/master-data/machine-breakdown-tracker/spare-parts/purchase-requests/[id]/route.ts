import { NextRequest, NextResponse } from "next/server";
import { purchaseRequestPatchSchema } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/spare-parts.schema";
import { patchPurchaseRequest } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/spare-parts.service";
import { BreakdownServiceError } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/breakdown.service";
import {
    getAuthenticatedActor,
    handleBreakdownApiError,
} from "@/app/api/manufacturing/master-data/machine-breakdown-tracker/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;
        const prId = Number(id);
        if (!Number.isSafeInteger(prId) || prId <= 0) {
            throw new BreakdownServiceError("Invalid purchase request ID.", 400);
        }
        const body = await req.json();
        const parsed = purchaseRequestPatchSchema.parse(body);
        const actor = await getAuthenticatedActor();
        const updated = await patchPurchaseRequest(prId, parsed, actor);
        return NextResponse.json({ data: updated });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
