import { NextResponse } from "next/server";
import { authorizeProductionPerformanceReport } from "../auth";
import { fetchProductionFilterCatalog } from "../_report-service";
import { aiJsonError } from "@/lib/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const access = await authorizeProductionPerformanceReport(request.signal);
    if (!access.ok) {
        return NextResponse.json({ error: access.error }, { status: access.status });
    }

    try {
        const catalog = await fetchProductionFilterCatalog(request.signal);
        return NextResponse.json(catalog);
    } catch (error: unknown) {
        return aiJsonError(error, {
            moduleName: "production-performance-report",
            context: "filters"
        });
    }
}
