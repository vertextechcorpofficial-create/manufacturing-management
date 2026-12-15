import { NextRequest, NextResponse } from "next/server";
import { receiveDeliverySchema } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.schema";
import { receiveDelivery } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.service";
import {
    getAuthenticatedActor,
    handleBreakdownApiError,
} from "@/app/api/manufacturing/machine-breakdown-tracker/spare-parts/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const parsed = receiveDeliverySchema.parse(body);
        const actor = await getAuthenticatedActor();
        const created = await receiveDelivery(parsed, actor);
        return NextResponse.json({ data: created }, { status: 201 });
    } catch (err) {
        return handleBreakdownApiError(err);
    }
}
