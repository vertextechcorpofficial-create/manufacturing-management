export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { authorizeJobCostView } from "../_auth";
import { fetchJobCostDetail } from "../_data";

export async function GET(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const auth = await authorizeJobCostView();
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const jobOrderId = Number(id);
    if (!Number.isSafeInteger(jobOrderId) || jobOrderId <= 0) {
        return NextResponse.json(
            { success: false, error: "Invalid job order ID.", code: "INVALID_JOB_ORDER_ID" },
            { status: 400 }
        );
    }

    try {
        const detail = await fetchJobCostDetail(jobOrderId);
        if (!detail) {
            return NextResponse.json(
                { success: false, error: "Job order not found.", code: "JOB_ORDER_NOT_FOUND" },
                { status: 404 }
            );
        }
        return NextResponse.json({ success: true, data: detail });
    } catch (error) {
        const message =
            error instanceof Error
                ? error.message
                : "Failed to load job cost detail.";
        return NextResponse.json(
            { success: false, error: message },
            { status: 500 }
        );
    }
}
