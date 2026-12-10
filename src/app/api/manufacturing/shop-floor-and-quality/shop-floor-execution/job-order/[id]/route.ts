import { NextResponse } from "next/server";
import { errorToNextResponse, positiveInt, requireAuthenticatedUser } from "../../_shared/server-helpers";
import { loadTerminalJobOrderDetail } from "../../_shared/job-order-queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
    _request: Request,
    context: { params: Promise<{ id: string }> }
) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const { id } = await context.params;
        const jobOrderId = positiveInt(id);
        if (!jobOrderId) {
            return NextResponse.json({ error: "A valid Job Order ID is required." }, { status: 400 });
        }

        const detail = await loadTerminalJobOrderDetail(jobOrderId);
        return NextResponse.json(detail);
    } catch (error) {
        return errorToNextResponse(error, "Failed to load Job Order details.");
    }
}
