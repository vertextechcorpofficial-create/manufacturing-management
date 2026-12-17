import { NextResponse } from "next/server";
import { syncShopFloorExecution } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.service";
import { getAuthenticatedActor, handleBreakdownApiError } from "@/app/api/manufacturing/machine-breakdown-tracker/preventive-maintenance/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
    try {
        const actor = await getAuthenticatedActor();
        const result = await syncShopFloorExecution(actor);
        return NextResponse.json({ data: result });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
