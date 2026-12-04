import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RawMaterialsLandedCostAuthError, requireModuleAccess } from "../_auth";
import { RawMaterialsLandedCostError } from "../_fetch";
import { removeSheetAttachment, uploadSheetAttachment } from "../_domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const removeSchema = z.object({
    snapshotId: z.coerce.number().int().positive(),
    attachmentId: z.coerce.number().int().positive(),
});

function errorResponse(error: unknown) {
    if (error instanceof RawMaterialsLandedCostAuthError) {
        return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof RawMaterialsLandedCostError) {
        return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("[Raw Materials Landed Cost Attachments API] Unexpected error:", error);
    return NextResponse.json(
        { error: "Failed to process supporting document request.", code: "INTERNAL_ERROR" },
        { status: 500 }
    );
}

/**
 * Authenticated download proxy for Directus files (both PO landed-cost attachments
 * and reference cost sheet attachments) so DIRECTUS_STATIC_TOKEN stays server-side.
 */
export async function GET(request: NextRequest) {
    try {
        await requireModuleAccess();
        const fileId = (request.nextUrl.searchParams.get("fileId") || "").trim();
        const fileName = (request.nextUrl.searchParams.get("fileName") || "document").replace(/[\r\n"]/g, "");
        if (!UUID_RE.test(fileId)) {
            return NextResponse.json({ error: "Invalid file identifier.", code: "INVALID_FILE_ID" }, { status: 400 });
        }

        const directusBase = (process.env.NEXT_PUBLIC_API_BASE_URL || "").replace(/\/$/, "");
        const token = process.env.DIRECTUS_STATIC_TOKEN || "";
        if (!directusBase || !token) {
            return NextResponse.json({ error: "Directus storage is not configured.", code: "DIRECTUS_NOT_CONFIGURED" }, { status: 500 });
        }

        const assetRes = await fetch(`${directusBase}/assets/${encodeURIComponent(fileId)}`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
            signal: AbortSignal.timeout(30000),
        });

        if (!assetRes.ok) {
            return NextResponse.json(
                { error: "Unable to retrieve file from storage.", code: "FILE_FETCH_FAILED" },
                { status: assetRes.status === 404 ? 404 : 503 }
            );
        }

        const contentType = assetRes.headers.get("content-type") || "application/octet-stream";
        const bytes = await assetRes.arrayBuffer();
        return new NextResponse(bytes, {
            status: 200,
            headers: {
                "Content-Type": contentType,
                "Content-Disposition": `inline; filename="${fileName}"`,
                "Cache-Control": "private, no-store",
            },
        });
    } catch (error) {
        return errorResponse(error);
    }
}

export async function POST(request: NextRequest) {
    try {
        const actor = await requireModuleAccess();
        const formData = await request.formData();
        const snapshotId = Number(formData.get("snapshotId"));
        const file = formData.get("file");

        if (!Number.isSafeInteger(snapshotId) || snapshotId <= 0) {
            return NextResponse.json({ error: "A valid sheet ID is required.", code: "INVALID_SHEET_ID" }, { status: 400 });
        }
        if (!(file instanceof File)) {
            return NextResponse.json({ error: "Select a file to upload.", code: "FILE_REQUIRED" }, { status: 400 });
        }

        const result = await uploadSheetAttachment(snapshotId, file, actor);
        return NextResponse.json(
            { data: result.attachment, warning: result.historyWarning },
            { status: 201 }
        );
    } catch (error) {
        return errorResponse(error);
    }
}

export async function PATCH(request: NextRequest) {
    try {
        const actor = await requireModuleAccess();
        const body = await request.json().catch(() => null);
        const parsed = removeSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json({ error: "Valid sheet and attachment IDs are required.", code: "VALIDATION_ERROR" }, { status: 400 });
        }
        const result = await removeSheetAttachment(parsed.data.snapshotId, parsed.data.attachmentId, actor);
        return NextResponse.json({ ok: true, warning: result.historyWarning });
    } catch (error) {
        return errorResponse(error);
    }
}
