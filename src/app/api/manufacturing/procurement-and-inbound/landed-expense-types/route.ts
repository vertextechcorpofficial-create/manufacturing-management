import { NextRequest, NextResponse } from "next/server";
import {
    LandedExpenseTypeError,
    createLandedExpenseType,
    getEligibleLandedAccounts,
    hasLandedExpenseTypeField,
    listLandedExpenseTypes,
} from "./_domain";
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

export async function GET(request: NextRequest) {
    try {
        const view = request.nextUrl.searchParams.get("view")?.trim().toLowerCase();
        if (view === "gl-accounts") {
            await requireExpenseTypeAdmin();
            return NextResponse.json({ data: await getEligibleLandedAccounts() });
        }

        await requireExpenseTypeAdmin();
        if (!(await hasLandedExpenseTypeField())) {
            return NextResponse.json({ data: [], needsSetup: true });
        }
        return NextResponse.json({
            data: await listLandedExpenseTypes({ includeInactive: true }),
            needsSetup: false,
        });
    } catch (error) {
        return errorResponse(error);
    }
}

export async function POST(request: Request) {
    try {
        const actorId = await requireExpenseTypeAdmin();
        const body = await request.json().catch(() => null) as Record<string, unknown> | null;
        const type = await createLandedExpenseType({
            name: body?.name,
            coaId: body?.coaId ?? body?.coa_id,
            description: body?.description,
        }, actorId);
        return NextResponse.json({ data: type }, { status: 201 });
    } catch (error) {
        return errorResponse(error);
    }
}
