import { NextRequest, NextResponse } from "next/server";
import { registerPartSchema } from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/types/spare-parts.schema";
import {
    fetchSparePartsSnapshot,
    registerSparePart,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/floor-status/services/spare-parts.service";
import {
    getAuthenticatedActor,
    handleBreakdownApiError,
} from "@/app/api/manufacturing/machine-breakdown-tracker/floor-status/_auth";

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
