export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import {
    CostingServerError,
    loadCloseOutHistory,
    requireProductionCostingAccess,
} from "../_shared/server-helpers";

export async function GET(request: Request) {
    try {
        await requireProductionCostingAccess();
        const { searchParams } = new URL(request.url);
        const dateFrom = searchParams.get("dateFrom") || undefined;
        const dateTo = searchParams.get("dateTo") || undefined;
        const data = await loadCloseOutHistory({ dateFrom, dateTo });
        return NextResponse.json(data);
    } catch (err) {
        if (err instanceof CostingServerError) {
            return NextResponse.json(
                { error: err.message, code: err.code, details: err.details },
                { status: err.status }
            );
        }
        return NextResponse.json(
            { error: err instanceof Error ? err.message : "Failed to load Close-Out History." },
            { status: 500 }
        );
    }
}
