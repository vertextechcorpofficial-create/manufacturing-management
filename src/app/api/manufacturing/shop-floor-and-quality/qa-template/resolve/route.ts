import { NextResponse } from "next/server";
import {
    QAApiError,
    resolveEffectiveInspectionTemplate,
} from "../_shared/server-helpers";

/**
 * Canonical QA Template Lookup / Resolution API
 * Priority:
 * 1. Active effective template matching exact (inspection_type, product_id)
 * 2. Fallback to active effective type-wide template matching (inspection_type, product_type_id, product_id IS NULL)
 * Excludes Archived, Obsolete, and future Scheduled revisions.
 */
export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const inspectionType = (searchParams.get("inspection_type") || "").trim().toLowerCase();
        if (!inspectionType) {
            throw new QAApiError("inspection_type query parameter is required.", 400, "VALIDATION_ERROR");
        }

        const productIdRaw = searchParams.get("product_id");
        const productTypeIdRaw = searchParams.get("product_type_id");

        const productId = productIdRaw && productIdRaw.trim() !== "" ? Number(productIdRaw) : null;
        const productTypeId = productTypeIdRaw && productTypeIdRaw.trim() !== "" ? Number(productTypeIdRaw) : null;

        if (productId !== null && (!Number.isSafeInteger(productId) || productId <= 0)) {
            throw new QAApiError("Invalid product_id query parameter.", 400, "VALIDATION_ERROR");
        }
        if (productTypeId !== null && (!Number.isSafeInteger(productTypeId) || productTypeId <= 0)) {
            throw new QAApiError("Invalid product_type_id query parameter.", 400, "VALIDATION_ERROR");
        }
        if (productId === null && productTypeId === null) {
            throw new QAApiError(
                "Provide at least one of product_id or product_type_id to resolve an inspection template.",
                400,
                "VALIDATION_ERROR"
            );
        }

        const result = await resolveEffectiveInspectionTemplate({
            inspectionType,
            productId,
            productTypeId,
        });

        return NextResponse.json(result);
    } catch (error) {
        if (error instanceof QAApiError) {
            return NextResponse.json({ error: error.message, code: error.code, meta: error.meta }, { status: error.status });
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to resolve QA inspection template." },
            { status: 500 }
        );
    }
}
