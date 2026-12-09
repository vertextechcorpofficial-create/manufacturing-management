import { NextRequest, NextResponse } from "next/server";
import { authorizeKpiAccess } from "@/modules/shared/kpi/engine/auth-guard";
import { buildRndKpiReport } from "./_service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
    const auth = await authorizeKpiAccess(
        ["/bia/rnd-kpi-dashboard", "/sga/dashboard"],
        "view",
        request.signal
    );
    if (!auth.ok) {
        return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    try {
        const payload = await buildRndKpiReport(request.nextUrl.searchParams, request.signal);
        return NextResponse.json(payload);
    } catch (err) {
        if (request.signal.aborted) {
            return NextResponse.json({ error: "Request cancelled." }, { status: 499 });
        }
        const message =
            err instanceof Error ? err.message : "Unable to load R&D KPI Dashboard data.";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
