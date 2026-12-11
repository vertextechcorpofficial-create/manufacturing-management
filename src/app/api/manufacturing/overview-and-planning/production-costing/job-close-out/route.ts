export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import {
    CostingServerError,
    loadJobCloseOutRegister,
    requireProductionCostingAccess,
} from "../_shared/server-helpers";

export async function GET() {
    try {
        await requireProductionCostingAccess();
        const data = await loadJobCloseOutRegister();
        return NextResponse.json(data);
    } catch (err) {
        if (err instanceof CostingServerError) {
            return NextResponse.json(
                { error: err.message, code: err.code, details: err.details },
                { status: err.status }
            );
        }
        return NextResponse.json(
            { error: err instanceof Error ? err.message : "Failed to load Job Close-Out register." },
            { status: 500 }
        );
    }
}
