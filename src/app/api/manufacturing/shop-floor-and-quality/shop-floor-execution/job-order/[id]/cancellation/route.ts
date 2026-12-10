import { NextResponse } from "next/server";
import { errorToNextResponse, isRecord, positiveInt, requireAuthenticatedUser } from "../../../_shared/server-helpers";
import { executeCancelOrReturn, loadCancellationPreview } from "../../../_shared/cancellation-service";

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

        const preview = await loadCancellationPreview(jobOrderId);
        return NextResponse.json(preview);
    } catch (error) {
        return errorToNextResponse(error, "Failed to load cancellation preview.");
    }
}

export async function POST(
    request: Request,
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

        const contentType = request.headers.get("content-type")?.toLowerCase() || "";
        let body: Record<string, unknown>;
        let evidenceFile: File | null = null;

        if (contentType.includes("multipart/form-data")) {
            const formData = await request.formData();
            const rawPayload = formData.get("payload");
            if (typeof rawPayload !== "string") {
                return NextResponse.json({ error: "Cancellation payload is required." }, { status: 400 });
            }
            const parsed = JSON.parse(rawPayload);
            if (!isRecord(parsed)) {
                return NextResponse.json({ error: "Cancellation payload must be a JSON object." }, { status: 400 });
            }
            body = parsed;
            const img = formData.get("image");
            if (typeof File !== "undefined" && img instanceof File && img.size > 0) {
                evidenceFile = img;
            }
        } else {
            const parsed = await request.json().catch(() => null);
            if (!isRecord(parsed)) {
                return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
            }
            body = parsed;
        }

        const result = await executeCancelOrReturn(jobOrderId, body, evidenceFile, auth.user.userId);
        return NextResponse.json(result);
    } catch (error) {
        return errorToNextResponse(error, "Failed to process cancellation or material return.");
    }
}
