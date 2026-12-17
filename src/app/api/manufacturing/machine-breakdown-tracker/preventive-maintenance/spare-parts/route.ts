import { NextRequest, NextResponse } from "next/server";
import { registerPartSchema } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.schema";
import {
    fetchSparePartsSnapshot,
    registerSparePart,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.service";
import {
    getAuthenticatedActor,
    handleBreakdownApiError,
} from "@/app/api/manufacturing/machine-breakdown-tracker/preventive-maintenance/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
    try {
        const snapshot = await fetchSparePartsSnapshot();
        return NextResponse.json({ data: snapshot });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const parsed = registerPartSchema.parse(body);
        const actor = await getAuthenticatedActor();
        const created = await registerSparePart(parsed, actor);
        return NextResponse.json({ data: created }, { status: 201 });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
