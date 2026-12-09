import { NextRequest, NextResponse } from "next/server";
import { createPmHolidaySchema } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/pm.schema";
import {
    createPmHoliday,
    deletePmHoliday,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/pm.service";
import {
    getAuthenticatedActor,
    handleBreakdownApiError,
} from "@/app/api/manufacturing/master-data/machine-breakdown-tracker/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const parsed = createPmHolidaySchema.parse(body);
        const actor = await getAuthenticatedActor();
        const created = await createPmHoliday(parsed, actor);
        return NextResponse.json({ data: created }, { status: 201 });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}

export async function DELETE(req: NextRequest) {
    try {
        const idParam = req.nextUrl.searchParams.get("id");
        const holidayId = Number(idParam);
        if (!Number.isSafeInteger(holidayId) || holidayId <= 0) {
            return NextResponse.json({ error: "Invalid holiday ID." }, { status: 400 });
        }
        await deletePmHoliday(holidayId);
        return NextResponse.json({ ok: true });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
