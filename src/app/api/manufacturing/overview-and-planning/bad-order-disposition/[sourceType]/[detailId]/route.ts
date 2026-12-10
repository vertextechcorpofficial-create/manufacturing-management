export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { authorizeDispositionView } from "../../_auth";
import { fetchBadOrderDetail } from "../../_data";
import { sourceTypeSchema } from "../../_schema";

export async function GET(
    _request: Request,
    context: { params: Promise<{ sourceType: string; detailId: string }> }
) {
    const auth = await authorizeDispositionView();
    if (!auth.ok) return auth.response;

    const { sourceType, detailId } = await context.params;
    const parsedSource = sourceTypeSchema.safeParse(sourceType);
    const parsedDetailId = Number(detailId);

    if (!parsedSource.success || !Number.isSafeInteger(parsedDetailId) || parsedDetailId <= 0) {
        return NextResponse.json(
            { success: false, error: "Invalid bad order source or detail ID." },
            { status: 400 }
        );
    }

    try {
        const detail = await fetchBadOrderDetail(parsedSource.data, parsedDetailId);
        if (!detail) {
            return NextResponse.json(
                { success: false, error: "Bad order record not found." },
                { status: 404 }
            );
        }
        return NextResponse.json({ success: true, data: detail });
    } catch (error) {
        const message =
            error instanceof Error ? error.message : "Failed to load bad order details.";
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
