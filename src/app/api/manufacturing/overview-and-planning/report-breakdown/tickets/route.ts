import { NextRequest, NextResponse } from "next/server";
import { createTicketSchema } from "@/modules/manufacturing-management/overview-and-planning/report-breakdown/types/breakdown.schema";
import { createManualTicket } from "@/modules/manufacturing-management/overview-and-planning/report-breakdown/services/breakdown.service";
import { getAuthenticatedActor, handleBreakdownApiError } from "@/app/api/manufacturing/overview-and-planning/report-breakdown/_auth";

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
