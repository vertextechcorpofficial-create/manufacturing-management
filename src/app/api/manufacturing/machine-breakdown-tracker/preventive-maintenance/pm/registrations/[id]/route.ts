import { NextRequest, NextResponse } from "next/server";
import { pmRegistrationPatchSchema } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/pm.schema";
import { patchPmRegistration } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/pm.service";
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
        const regId = Number(id);
        if (!Number.isSafeInteger(regId) || regId <= 0) {
            return NextResponse.json({ error: "Invalid PM registration ID." }, { status: 400 });
        }
        const body = await req.json();
        const parsed = pmRegistrationPatchSchema.parse(body);
        const actor = await getAuthenticatedActor();
        const updated = await patchPmRegistration(regId, parsed, actor);
        return NextResponse.json({ data: updated });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
