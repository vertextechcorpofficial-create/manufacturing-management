export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import {
    CostingServerError,
    requireProductionCostingAccess,
    returnJobOrderWipMaterials,
} from "../../../_shared/server-helpers";

export async function POST(
    request: Request,
    { params }: { params: Promise<{ jobOrderId: string }> }
) {
    try {
        const actor = await requireProductionCostingAccess();
        const { jobOrderId } = await params;
        const parsedId = Number(jobOrderId);
        if (!Number.isSafeInteger(parsedId) || parsedId <= 0) {
            return NextResponse.json({ error: "Invalid Job Order ID." }, { status: 400 });
        }
        const body = (await request.json().catch(() => ({}))) as { reservationIds?: number[] };
        const result = await returnJobOrderWipMaterials(parsedId, body.reservationIds, actor);
        return NextResponse.json(result);
    } catch (err) {
        if (err instanceof CostingServerError) {
            return NextResponse.json(
                { error: err.message, code: err.code, details: err.details },
                { status: err.status }
            );
        }
        return NextResponse.json(
            { error: err instanceof Error ? err.message : "Failed to return remaining WIP materials." },
            { status: 500 }
        );
    }
}
