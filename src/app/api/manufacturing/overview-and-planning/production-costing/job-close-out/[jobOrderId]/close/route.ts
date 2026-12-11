export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import type { CloseJobOrderPayload } from "@/modules/manufacturing-management/overview-and-planning/production-costing/shared/types";
import {
    CostingServerError,
    executeJobCloseOut,
    requireProductionCostingAccess,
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
        const body = (await request.json().catch(() => null)) as CloseJobOrderPayload | null;
        if (!body || typeof body !== "object") {
            return NextResponse.json({ error: "Invalid close-out request payload." }, { status: 400 });
        }
        const result = await executeJobCloseOut(parsedId, body, actor);
        return NextResponse.json(result);
    } catch (err) {
        if (err instanceof CostingServerError) {
            return NextResponse.json(
                { error: err.message, code: err.code, details: err.details },
                { status: err.status }
            );
        }
        return NextResponse.json(
            { error: err instanceof Error ? err.message : "Failed to close Job Order." },
            { status: 500 }
        );
    }
}
