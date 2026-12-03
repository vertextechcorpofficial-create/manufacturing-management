import { NextResponse } from "next/server";
import {
    LandedExpenseTypeError,
    backfillLandedExpenseTypes,
    ensureLandedExpenseTypeField,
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
    console.error("[Landed Expense Types Setup] Unexpected error:", error);
    return NextResponse.json({ error: "Failed to initialize Landed Expense Types." }, { status: 500 });
}

export async function POST() {
    try {
        await requireExpenseTypeAdmin();
        const fieldCreated = await ensureLandedExpenseTypeField();
        const backfill = await backfillLandedExpenseTypes();
        return NextResponse.json({
            data: {
                fieldCreated,
                marked: backfill.marked,
                names: backfill.names,
            },
        });
    } catch (error) {
        return errorResponse(error);
    }
}
