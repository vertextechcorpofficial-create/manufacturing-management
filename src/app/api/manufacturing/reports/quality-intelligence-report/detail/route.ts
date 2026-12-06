import { NextResponse } from "next/server";
import { authorizeQualityIntelligenceReport } from "../auth";
import { fetchQualityJobOrderDetail } from "../_report-service";
import { aiJsonError } from "@/lib/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const access = await authorizeQualityIntelligenceReport(request.signal);
    if (!access.ok) {
        return NextResponse.json({ error: access.error }, { status: access.status });
    }

    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get("jobOrderId"));
    const unitMode = searchParams.get("unitMode") === "lowest" ? "lowest" : "highest";
    if (!Number.isSafeInteger(id) || id <= 0) {
        return NextResponse.json({ error: "Please select a valid job order." }, { status: 400 });
    }

    try {
        const detail = await fetchQualityJobOrderDetail(id, request.signal, unitMode);
        return NextResponse.json(detail);
    } catch (error: unknown) {
        return aiJsonError(error, {
            moduleName: "quality-intelligence-report",
            context: "detail"
        });
    }
}
