import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RawMaterialsLandedCostAuthError, requireModuleAccess } from "./_auth";
import { RawMaterialsLandedCostError } from "./_fetch";
import { fetchLiveForexRates } from "./_forex";
import {
    buildSheetPreview,
    createDraftSheet,
    excludeAllocation,
    getComponentAnalysis,
    getItemTrend,
    getRegisterDetail,
    getSheetDetail,
    listExclusions,
    listFilterOptions,
    listItemMedians,
    listRegister,
    listSheets,
    restoreExclusion,
    transitionSheet,
    updateDraftSheet,
} from "./_domain";
import type { SheetAction } from "./_types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseOptionalInt(value: string | null): number | null {
    if (!value || !value.trim()) return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parseOptionalWindowMonths(value: string | null): number | null {
    if (!value || !value.trim() || value.trim().toLowerCase() === "all") return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parseOptionalNumber(value: string | null): number | undefined {
    if (!value || !value.trim()) return undefined;
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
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

const positiveInt = z.coerce.number().int().positive();

const previewBodySchema = z.object({
    action: z.literal("preview"),
    windowMonths: z.union([z.coerce.number().int().positive(), z.null()]).optional(),
    windowFromUtc: z.string().trim().optional().nullable(),
    windowToUtc: z.string().trim().optional().nullable(),
    productIds: z.array(positiveInt).min(1),
});

const createDraftBodySchema = z.object({
    action: z.literal("create-draft"),
    windowMonths: z.union([z.coerce.number().int().positive(), z.null()]).optional(),
    windowFromUtc: z.string().trim().optional().nullable(),
    windowToUtc: z.string().trim().min(1),
    productIds: z.array(positiveInt).min(1),
    previewHash: z.string().trim().min(1),
    remarks: z.string().max(500).optional().nullable(),
    idempotencyKey: z.string().trim().min(8).max(36),
    revisedFromSnapshotId: positiveInt.optional().nullable(),
    reversesSnapshotId: positiveInt.optional().nullable(),
});

const excludeBodySchema = z.object({
    action: z.literal("exclude"),
    allocationId: positiveInt,
    reason: z.string().trim().min(3).max(500),
});

const updateDraftBodySchema = z.object({
    action: z.literal("update-draft"),
    snapshotId: positiveInt,
    expectedRevision: positiveInt,
    remarks: z.string().max(500).optional().nullable(),
    refresh: z.boolean().optional(),
    windowMonths: z.union([z.coerce.number().int().positive(), z.null()]).optional(),
    windowFromUtc: z.string().trim().optional().nullable(),
    windowToUtc: z.string().trim().optional(),
    productIds: z.array(positiveInt).optional(),
    previewHash: z.string().trim().optional(),
});

const transitionBodySchema = z.object({
    action: z.enum([
        "submit",
        "return",
        "forward",
        "approve",
        "reject",
        "post",
        "finalize",
        "reverse",
        "cancel",
    ]),
    snapshotId: positiveInt,
    note: z.string().max(500).optional().nullable(),
});

const restoreExclusionBodySchema = z.object({
    action: z.literal("restore-exclusion"),
    exclusionId: positiveInt,
    reason: z.string().trim().min(3).max(500),
});

export async function GET(request: NextRequest) {
    try {
        await requireModuleAccess();
        const params = request.nextUrl.searchParams;
        const view = (params.get("view") || "register").trim().toLowerCase();

        switch (view) {
            case "filters": {
                const data = await listFilterOptions();
                return NextResponse.json({ data });
            }
            case "forex": {
                const base = (params.get("base") || "PHP").trim().toUpperCase();
                const force = params.get("force") === "true";
                try {
                    const data = await fetchLiveForexRates(base, force);
                    return NextResponse.json({ data });
                } catch (fxErr) {
                    return NextResponse.json(
                        {
                            error:
                                fxErr instanceof Error
                                    ? fxErr.message
                                    : "Unable to fetch live exchange rates.",
                            code: "FOREX_UNAVAILABLE",
                        },
                        { status: 502 }
                    );
                }
            }
            case "register": {
                const data = await listRegister({
                    q: params.get("q"),
                    supplierId: parseOptionalInt(params.get("supplierId")),
                    branchId: parseOptionalInt(params.get("branchId")),
                    poCurrencyCode: params.get("poCurrencyCode"),
                    dateFromUtc: params.get("dateFromUtc"),
                    dateToUtc: params.get("dateToUtc"),
                    page: parseOptionalInt(params.get("page")) ?? 1,
                    pageSize: parseOptionalInt(params.get("pageSize")) ?? 20,
                });
                return NextResponse.json({ data });
            }
            case "register-detail": {
                const computationId = parseOptionalInt(params.get("computationId"));
                if (!computationId) {
                    return NextResponse.json(
                        { error: "computationId is required.", code: "INVALID_COMPUTATION_ID" },
                        { status: 400 }
                    );
                }
                const data = await getRegisterDetail(computationId);
                return NextResponse.json({ data });
            }
            case "items": {
                const data = await listItemMedians({
                    windowMonths: parseOptionalWindowMonths(params.get("windowMonths")),
                    windowFromUtc: params.get("windowFromUtc"),
                    windowToUtc: params.get("windowToUtc"),
                    productTypeId: parseOptionalInt(params.get("productTypeId")),
                    q: params.get("q"),
                    driftThresholdPct: parseOptionalNumber(params.get("driftThresholdPct")),
                    onlyWithPrices: params.get("onlyWithPrices") === "true",
                    page: parseOptionalInt(params.get("page")) ?? 1,
                    pageSize: parseOptionalInt(params.get("pageSize")) ?? 25,
                });
                return NextResponse.json({ data });
            }
            case "item-trend": {
                const productId = parseOptionalInt(params.get("productId"));
                if (!productId) {
                    return NextResponse.json(
                        { error: "productId is required.", code: "INVALID_PRODUCT_ID" },
                        { status: 400 }
                    );
                }
                const data = await getItemTrend(productId);
                return NextResponse.json({ data });
            }
            case "components": {
                const data = await getComponentAnalysis({
                    windowMonths: parseOptionalWindowMonths(params.get("windowMonths")),
                    windowFromUtc: params.get("windowFromUtc"),
                    windowToUtc: params.get("windowToUtc"),
                    supplierId: parseOptionalInt(params.get("supplierId")),
                    branchId: parseOptionalInt(params.get("branchId")),
                    poCurrencyCode: params.get("poCurrencyCode"),
                });
                return NextResponse.json({ data });
            }
            case "exclusions": {
                const data = await listExclusions();
                return NextResponse.json({ data });
            }
            case "sheets": {
                const data = await listSheets({
                    status: params.get("status"),
                    q: params.get("q"),
                    page: parseOptionalInt(params.get("page")) ?? 1,
                    pageSize: parseOptionalInt(params.get("pageSize")) ?? 20,
                });
                return NextResponse.json({ data });
            }
            case "sheet-detail": {
                const snapshotId = parseOptionalInt(params.get("snapshotId"));
                if (!snapshotId) {
                    return NextResponse.json(
                        { error: "snapshotId is required.", code: "INVALID_SHEET_ID" },
                        { status: 400 }
                    );
                }
                const data = await getSheetDetail(snapshotId);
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

        const action = String(body.action || "");

        if (action === "preview") {
            const parsed = previewBodySchema.safeParse(body);
            if (!parsed.success) {
                return NextResponse.json(
                    { error: "Select at least one valid item to preview.", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
                    { status: 400 }
                );
            }
            const data = await buildSheetPreview({
                windowMonths: parsed.data.windowMonths ?? null,
                windowFromUtc: parsed.data.windowFromUtc ?? null,
                windowToUtc: parsed.data.windowToUtc ?? null,
                productIds: parsed.data.productIds,
            });
            return NextResponse.json({ data });
        }

        if (action === "create-draft") {
            const parsed = createDraftBodySchema.safeParse(body);
            if (!parsed.success) {
                return NextResponse.json(
                    { error: "Incomplete or invalid cost sheet draft details.", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
                    { status: 400 }
                );
            }
            const result = await createDraftSheet(
                {
                    windowMonths: parsed.data.windowMonths ?? null,
                    windowFromUtc: parsed.data.windowFromUtc ?? null,
                    windowToUtc: parsed.data.windowToUtc,
                    productIds: parsed.data.productIds,
                    previewHash: parsed.data.previewHash,
                    remarks: parsed.data.remarks ?? null,
                    idempotencyKey: parsed.data.idempotencyKey,
                    revisedFromSnapshotId: parsed.data.revisedFromSnapshotId ?? null,
                    reversesSnapshotId: parsed.data.reversesSnapshotId ?? null,
                },
                actor
            );
            return NextResponse.json(
                { data: result.detail, warning: result.historyWarning },
                { status: 201 }
            );
        }

        if (action === "exclude") {
            const parsed = excludeBodySchema.safeParse(body);
            if (!parsed.success) {
                return NextResponse.json(
                    { error: "An allocation line and a reason (at least 3 characters) are required.", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
                    { status: 400 }
                );
            }
            const data = await excludeAllocation(parsed.data.allocationId, parsed.data.reason, actor);
            return NextResponse.json({ data }, { status: 201 });
        }

        return NextResponse.json(
            { error: `Unsupported POST action "${action}".`, code: "UNKNOWN_ACTION" },
            { status: 400 }
        );
    } catch (error) {
        return errorResponse(error);
    }
}

export async function PATCH(request: NextRequest) {
    try {
        const actor = await requireModuleAccess();
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object") {
            return NextResponse.json(
                { error: "Invalid JSON request body.", code: "INVALID_BODY" },
                { status: 400 }
            );
        }

        const action = String(body.action || "");

        if (action === "update-draft") {
            const parsed = updateDraftBodySchema.safeParse(body);
            if (!parsed.success) {
                return NextResponse.json(
                    { error: "Invalid draft update request.", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
                    { status: 400 }
                );
            }
            const result = await updateDraftSheet(
                parsed.data.snapshotId,
                {
                    expectedRevision: parsed.data.expectedRevision,
                    remarks: parsed.data.remarks,
                    refresh: parsed.data.refresh,
                    windowMonths: parsed.data.windowMonths,
                    windowFromUtc: parsed.data.windowFromUtc,
                    windowToUtc: parsed.data.windowToUtc,
                    productIds: parsed.data.productIds,
                    previewHash: parsed.data.previewHash,
                },
                actor
            );
            return NextResponse.json({ data: result.detail, warning: result.historyWarning });
        }

        if (action === "restore-exclusion") {
            const parsed = restoreExclusionBodySchema.safeParse(body);
            if (!parsed.success) {
                return NextResponse.json(
                    { error: "An exclusion ID and restore reason (at least 3 characters) are required.", code: "VALIDATION_ERROR", details: parsed.error.flatten() },
                    { status: 400 }
                );
            }
            const data = await restoreExclusion(parsed.data.exclusionId, parsed.data.reason, actor);
            return NextResponse.json({ data });
        }

        const parsedTransition = transitionBodySchema.safeParse(body);
        if (parsedTransition.success) {
            const result = await transitionSheet(
                parsedTransition.data.snapshotId,
                {
                    action: parsedTransition.data.action as SheetAction,
                    note: parsedTransition.data.note ?? null,
                },
                actor
            );
            return NextResponse.json({ data: result.detail, warning: result.historyWarning });
        }

        return NextResponse.json(
            { error: `Unsupported PATCH action "${action}".`, code: "UNKNOWN_ACTION" },
            { status: 400 }
        );
    } catch (error) {
        return errorResponse(error);
    }
}
