import { NextResponse } from "next/server";
import { fetchTrackerSnapshot } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.service";
import { getAuthenticatedActor, handleBreakdownApiError } from "@/app/api/manufacturing/machine-breakdown-tracker/preventive-maintenance/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
    try {
        const actor = await getAuthenticatedActor();
        const snapshot = await fetchTrackerSnapshot(actor);
        return NextResponse.json({ data: snapshot });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
