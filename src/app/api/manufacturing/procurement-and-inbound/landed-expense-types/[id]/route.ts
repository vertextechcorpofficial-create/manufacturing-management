import { NextResponse } from "next/server";
import {
    LandedExpenseTypeError,
    asPositiveId,
    updateLandedExpenseType,
} from "../_domain";
import { ExpenseTypeAuthError, requireExpenseTypeAdmin } from "@/app/api/manufacturing/expense-types/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(error: unknown) {
    if (error instanceof ExpenseTypeAuthError || error instanceof LandedExpenseTypeError) {
        return NextResponse.json(
            {
                error: error.message,
                code: error instanceof LandedExpenseTypeError ? error.code : "UNAUTHORIZED",
            },
            { status: error.status },
        );
    }
    console.error("[Landed Expense Types API] Unexpected error:", error);
    return NextResponse.json({ error: "Failed to process Landed Expense Type request." }, { status: 500 });
}

export async function PATCH(
    request: Request,
    context: { params: Promise<{ id: string }> },
) {
    try {
        const actorId = await requireExpenseTypeAdmin();
        const id = asPositiveId((await context.params).id);
        if (!id) {
            return NextResponse.json({ error: "A valid Landed Expense Type ID is required." }, { status: 400 });
        }
        const body = await request.json().catch(() => null) as Record<string, unknown> | null;
        const type = await updateLandedExpenseType(id, {
            name: body?.name,
            coaId: body?.coaId ?? body?.coa_id,
            description: body?.description,
            isActive: body?.isActive ?? body?.is_active,
        }, actorId);
        return NextResponse.json({ data: type });
    } catch (error) {
        return errorResponse(error);
    }
}
