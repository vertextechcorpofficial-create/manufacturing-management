import { NextResponse } from "next/server";
import { authorizeProductionPerformanceReport } from "../auth";
import { fetchJobOrderDetail } from "../_report-service";
import { aiJsonError } from "@/lib/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const access = await authorizeProductionPerformanceReport(request.signal);
    if (!access.ok) {
        return NextResponse.json({ error: access.error }, { status: access.status });
    }

    const { searchParams } = new URL(request.url);
    const jobOrderId = Number(searchParams.get("jobOrderId"));
    const unitMode = searchParams.get("unitMode") === "lowest" ? "lowest" : "highest";

    if (!Number.isSafeInteger(jobOrderId) || jobOrderId <= 0) {
        return NextResponse.json(
            { error: "Please select a valid job order." },
            { status: 400 }
        );
    }

    try {
        const detail = await fetchJobOrderDetail(jobOrderId, request.signal, unitMode);
        return NextResponse.json(detail);
    } catch (error: unknown) {
        return aiJsonError(error, {
            moduleName: "production-performance-report",
            context: "detail"
        });
    }
}
