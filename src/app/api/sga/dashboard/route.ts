import { NextRequest, NextResponse } from "next/server";
import { authorizeKpiAccess } from "@/modules/shared/kpi/engine/auth-guard";
import { buildSgaOverview } from "./_service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
    const auth = await authorizeKpiAccess(["/sga/dashboard"], "view", request.signal);
    if (!auth.ok) {
        return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    try {
        const payload = await buildSgaOverview(auth, request.nextUrl.searchParams, request.signal);
        return NextResponse.json(payload);
    } catch (err) {
        const message =
            err instanceof Error ? err.message : "Unable to load SGA Governance Dashboard.";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
