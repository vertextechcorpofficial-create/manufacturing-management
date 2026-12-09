import { NextRequest, NextResponse } from "next/server";
import { createTicketSchema } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/breakdown.schema";
import { createManualTicket } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/breakdown.service";
import { getAuthenticatedActor, handleBreakdownApiError } from "@/app/api/manufacturing/master-data/machine-breakdown-tracker/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const parsed = createTicketSchema.parse(body);
        const actor = await getAuthenticatedActor();
        const created = await createManualTicket(parsed, actor);
        return NextResponse.json({ data: created }, { status: 201 });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
