import { NextRequest, NextResponse } from "next/server";
import { authorizeKpiAccess } from "@/modules/shared/kpi/engine/auth-guard";
import { buildManufacturingKpiDetail } from "../_service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
    const auth = await authorizeKpiAccess(
        ["/bia/manufacturing-kpi-dashboard", "/sga/dashboard"],
        "view",
        request.signal
    );
    if (!auth.ok) {
        return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const calculationKey = request.nextUrl.searchParams.get("calculationKey")?.trim() || "";
    if (!calculationKey) {
        return NextResponse.json({ error: "Missing calculationKey parameter." }, { status: 400 });
    }

    try {
        const detail = await buildManufacturingKpiDetail(
            calculationKey,
            request.nextUrl.searchParams,
            request.signal
        );
        return NextResponse.json(detail);
    } catch (err) {
        const message = err instanceof Error ? err.message : "Unable to load KPI detail.";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
