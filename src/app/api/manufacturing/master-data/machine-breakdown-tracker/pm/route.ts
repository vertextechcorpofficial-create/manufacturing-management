import { NextRequest, NextResponse } from "next/server";
import { createPmRegistrationSchema } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/pm.schema";
import {
    createPmRegistration,
    fetchPmSnapshot,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/pm.service";
import {
    getAuthenticatedActor,
    handleBreakdownApiError,
} from "@/app/api/manufacturing/master-data/machine-breakdown-tracker/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
    try {
        const snapshot = await fetchPmSnapshot();
        return NextResponse.json({ data: snapshot });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const parsed = createPmRegistrationSchema.parse(body);
        const actor = await getAuthenticatedActor();
        const created = await createPmRegistration(parsed, actor);
        return NextResponse.json({ data: created }, { status: 201 });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
