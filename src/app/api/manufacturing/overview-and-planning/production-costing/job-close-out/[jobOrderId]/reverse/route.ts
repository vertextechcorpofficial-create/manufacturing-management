export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import {
    CostingServerError,
    requireProductionCostingAccess,
    reverseJobCloseOut,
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
        const body = (await request.json().catch(() => null)) as {
            closeRunId?: number;
            confirmJobOrderNo?: string;
            reason?: string;
        } | null;
        if (!body || !Number.isSafeInteger(Number(body.closeRunId))) {
            return NextResponse.json({ error: "Invalid reversal request payload." }, { status: 400 });
        }
        const result = await reverseJobCloseOut(
            parsedId,
            {
                closeRunId: Number(body.closeRunId),
                confirmJobOrderNo: String(body.confirmJobOrderNo || ""),
                reason: String(body.reason || ""),
            },
            actor
        );
        return NextResponse.json(result);
    } catch (err) {
        if (err instanceof CostingServerError) {
            return NextResponse.json(
                { error: err.message, code: err.code, details: err.details },
                { status: err.status }
            );
        }
        return NextResponse.json(
            { error: err instanceof Error ? err.message : "Failed to reverse Job Close-Out." },
            { status: 500 }
        );
    }
}
