import { NextRequest, NextResponse } from "next/server";
import { authorizeKpiAccess } from "@/modules/shared/kpi/engine/auth-guard";
import { buildRndFilterCatalog } from "../_service";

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
        const catalog = await buildRndFilterCatalog(request.signal);
        return NextResponse.json(catalog);
    } catch (err) {
        const message = err instanceof Error ? err.message : "Unable to load filter options.";
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
