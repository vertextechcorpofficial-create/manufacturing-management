import { NextRequest, NextResponse } from "next/server";
import { ticketPatchSchema } from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/types/breakdown.schema";
import {
    BreakdownServiceError,
    fetchTicketById,
    patchTicket,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/services/breakdown.service";
import {
    getAuthenticatedActor,
    handleBreakdownApiError,
} from "@/app/api/manufacturing/machine-breakdown-tracker/floor-status/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseId(raw: string): number {
    const id = Number(raw);
    if (!Number.isSafeInteger(id) || id <= 0) {
        throw new BreakdownServiceError("Invalid ticket ID.", 400, "INVALID_ID");
    }
    return id;
}

export async function GET(
    _req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;
        const ticket = await fetchTicketById(parseId(id));
        if (!ticket) {
            return NextResponse.json({ error: "Ticket not found." }, { status: 404 });
        }
        return NextResponse.json({ data: ticket });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;
        const body = await req.json();
        const parsed = ticketPatchSchema.parse(body);
        const actor = await getAuthenticatedActor();
        const updated = await patchTicket(parseId(id), parsed, actor);
        return NextResponse.json({ data: updated });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
