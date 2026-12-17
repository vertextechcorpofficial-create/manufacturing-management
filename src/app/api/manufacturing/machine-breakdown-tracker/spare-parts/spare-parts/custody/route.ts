import { NextRequest, NextResponse } from "next/server";
import { custodyActionSchema } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.schema";
import { handleCustodyAction } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.service";
import {
    getAuthenticatedActor,
    handleBreakdownApiError,
} from "@/app/api/manufacturing/machine-breakdown-tracker/spare-parts/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const parsed = custodyActionSchema.parse(body);
        const actor = await getAuthenticatedActor();
        const created = await handleCustodyAction(parsed, actor);
        return NextResponse.json({ data: created }, { status: 201 });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
