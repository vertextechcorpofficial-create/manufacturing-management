import { NextRequest, NextResponse } from "next/server";
import { pmOccurrencePatchSchema } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.schema";
import { patchPmOccurrence } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.service";
import {
    getAuthenticatedActor,
    handleBreakdownApiError,
} from "@/app/api/manufacturing/machine-breakdown-tracker/preventive-maintenance/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;
        const occId = Number(id);
        if (!Number.isSafeInteger(occId) || occId <= 0) {
            return NextResponse.json({ error: "Invalid PM occurrence ID." }, { status: 400 });
        }
        const body = await req.json();
        const parsed = pmOccurrencePatchSchema.parse(body);
        const actor = await getAuthenticatedActor();
        const result = await patchPmOccurrence(occId, parsed, actor);
        return NextResponse.json({ data: result });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
