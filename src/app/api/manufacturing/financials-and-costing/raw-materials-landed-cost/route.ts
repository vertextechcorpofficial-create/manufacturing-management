import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RawMaterialsLandedCostAuthError, requireModuleAccess } from "./_auth";
import { RawMaterialsLandedCostError } from "./_fetch";
import {
    addSupplierQuote,
    listAuditLog,
    listFilterOptions,
    listItemLandedCosts,
    saveItemQuotes,
    softDeleteSupplierQuote,
} from "./_domain";
import type { QuoteStatus } from "./_types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseOptionalInt(value: string | null): number | null {
    if (!value || !value.trim()) return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function errorResponse(error: unknown) {
    if (error instanceof RawMaterialsLandedCostAuthError) {
        return NextResponse.json(
            { error: error.message, code: error.code },
            { status: error.status }
        );
    }
    if (error instanceof RawMaterialsLandedCostError) {
        return NextResponse.json(
            {
                error: error.message,
                code: error.code,
                ...(Object.keys(error.details).length > 0 ? { details: error.details } : {}),
            },
            { status: error.status }
        );
    }
    console.error("[Raw Materials Landed Cost API] Unexpected error:", error);
    return NextResponse.json(
        { error: "An unexpected server error occurred.", code: "INTERNAL_ERROR" },
        { status: 500 }
    );
}

const quoteLineSchema = z.object({
    id: z.union([z.coerce.number().int().positive(), z.null()]).optional(),
    supplierId: z.coerce.number().int().positive(),
    currencyCode: z.string().trim().min(3).max(10),
    inputAmount: z.string().trim().min(1),
    fxRate: z.string().trim().min(1),
    effectiveDate: z.string().trim().min(10).max(10),
    status: z.enum(["Active", "Inactive"]),
    remarks: z.string().max(500).nullable().optional(),
    expectedUpdatedAtUtc: z.string().nullable().optional(),
});

const saveItemQuotesSchema = z.object({
    action: z.literal("save-item-quotes"),
    productId: z.coerce.number().int().positive(),
    quotes: z.array(quoteLineSchema).min(1),
});

const addSupplierQuoteSchema = z.object({
    action: z.literal("add-supplier-quote"),
    productId: z.coerce.number().int().positive(),
    quote: z.object({
        supplierId: z.coerce.number().int().positive(),
        currencyCode: z.string().trim().min(3).max(10),
        inputAmount: z.string().trim().min(1),
        fxRate: z.string().trim().min(1),
        effectiveDate: z.string().trim().min(10).max(10),
        remarks: z.string().max(500).nullable().optional(),
    }),
});

const softDeleteQuoteSchema = z.object({
    action: z.literal("soft-delete-quote"),
    productId: z.coerce.number().int().positive(),
    quoteId: z.coerce.number().int().positive(),
    reason: z.string().trim().min(3).max(500),
});

export async function GET(request: NextRequest) {
    try {
        const actor = await requireModuleAccess();
        const params = request.nextUrl.searchParams;
        const view = (params.get("view") || "list").trim().toLowerCase();

        switch (view) {
            case "filters": {
                const data = await listFilterOptions(actor);
                return NextResponse.json({ data });
            }
            case "list": {
                const data = await listItemLandedCosts({
                    q: params.get("q"),
                    productTypeId: parseOptionalInt(params.get("productTypeId")),
                    supplierId: parseOptionalInt(params.get("supplierId")),
                    onlyWithQuotes: params.get("onlyWithQuotes") === "true",
                    underThreeSuppliers: params.get("underThreeSuppliers") === "true",
                    sortBy: params.get("sortBy") || undefined,
                    page: parseOptionalInt(params.get("page")) ?? 1,
                    pageSize: parseOptionalInt(params.get("pageSize")) ?? 20,
                    exportAll: params.get("exportAll") === "true",
                });
                return NextResponse.json({ data });
            }
            case "audit": {
                const productId = parseOptionalInt(params.get("productId"));
                if (!productId) {
                    return NextResponse.json(
                        {
                            error: "A valid productId is required to view audit history.",
                            code: "INVALID_PRODUCT_ID",
                        },
                        { status: 400 }
                    );
                }
                const data = await listAuditLog({
                    productId,
                    actionType: params.get("actionType"),
                    q: params.get("q"),
                    page: parseOptionalInt(params.get("page")) ?? 1,
                    pageSize: parseOptionalInt(params.get("pageSize")) ?? 20,
                    exportAll: params.get("exportAll") === "true",
                });
                return NextResponse.json({ data });
            }
            default: {
                return NextResponse.json(
                    { error: `Unknown view "${view}".`, code: "UNKNOWN_VIEW" },
                    { status: 400 }
                );
            }
        }
    } catch (error) {
        return errorResponse(error);
    }
}

export async function POST(request: NextRequest) {
    try {
        const actor = await requireModuleAccess();
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object") {
            return NextResponse.json(
                { error: "Invalid JSON request body.", code: "INVALID_BODY" },
                { status: 400 }
            );
        }

        const action = typeof body.action === "string" ? body.action.trim() : "";

        if (action === "add-supplier-quote") {
            const parsed = addSupplierQuoteSchema.safeParse(body);
            if (!parsed.success) {
                const firstIssue = parsed.error.issues[0];
                const issueHint = firstIssue
                    ? ` (${firstIssue.path.join(".")}: ${firstIssue.message})`
                    : "";
                return NextResponse.json(
                    {
                        error: `Please fix invalid or missing quote fields before adding${issueHint}.`,
                        code: "VALIDATION_ERROR",
                        details: parsed.error.flatten(),
                    },
                    { status: 400 }
                );
            }
            const data = await addSupplierQuote(
                {
                    productId: parsed.data.productId,
                    quote: {
                        supplierId: parsed.data.quote.supplierId,
                        currencyCode: parsed.data.quote.currencyCode,
                        inputAmount: parsed.data.quote.inputAmount,
                        fxRate: parsed.data.quote.fxRate,
                        effectiveDate: parsed.data.quote.effectiveDate,
                        remarks: parsed.data.quote.remarks ?? null,
                    },
                },
                actor
            );
            return NextResponse.json({ data }, { status: 201 });
        }

        if (action === "soft-delete-quote") {
            const parsed = softDeleteQuoteSchema.safeParse(body);
            if (!parsed.success) {
                return NextResponse.json(
                    {
                        error: "A valid quote and a delete reason (at least 3 characters) are required.",
                        code: "VALIDATION_ERROR",
                        details: parsed.error.flatten(),
                    },
                    { status: 400 }
                );
            }
            const data = await softDeleteSupplierQuote(
                {
                    productId: parsed.data.productId,
                    quoteId: parsed.data.quoteId,
                    reason: parsed.data.reason,
                },
                actor
            );
            return NextResponse.json({ data });
        }

        if (action === "save-item-quotes") {
            const parsed = saveItemQuotesSchema.safeParse(body);
            if (!parsed.success) {
                const firstIssue = parsed.error.issues[0];
                const issueHint = firstIssue
                    ? ` (${firstIssue.path.join(".")}: ${firstIssue.message})`
                    : "";
                return NextResponse.json(
                    {
                        error: `Please fix invalid or missing supplier quote fields before saving${issueHint}.`,
                        code: "VALIDATION_ERROR",
                        details: parsed.error.flatten(),
                    },
                    { status: 400 }
                );
            }

            const data = await saveItemQuotes(
                {
                    productId: parsed.data.productId,
                    quotes: parsed.data.quotes.map((q) => ({
                        id: q.id ?? null,
                        supplierId: q.supplierId,
                        currencyCode: q.currencyCode,
                        inputAmount: q.inputAmount,
                        fxRate: q.fxRate,
                        effectiveDate: q.effectiveDate,
                        status: q.status as QuoteStatus,
                        remarks: q.remarks ?? null,
                        expectedUpdatedAtUtc: q.expectedUpdatedAtUtc ?? null,
                    })),
                },
                actor
            );
            return NextResponse.json({ data });
        }

        return NextResponse.json(
            { error: `Unsupported POST action "${action}".`, code: "UNKNOWN_ACTION" },
            { status: 400 }
        );
    } catch (error) {
        return errorResponse(error);
    }
}
